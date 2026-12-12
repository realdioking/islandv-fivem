import { characters } from '../character/character';
import { setPedModel } from '../character/skin';
import { loadConfig } from '../core/config';
import { db } from '../core/db';
import { sendWebhook } from '../core/discord';
import { createLogger } from '../core/logger';
import { announceAll, notify } from '../core/notify';
import { hashPassword } from '../core/password';
import { adminLevel } from '../core/permissions';
import { players } from '../core/player';
import { world } from '../core/world';
import { md5 } from '../../shared/md5';
import { addSupportCall } from '../admin/support';
import { logSupport } from '../admin/log';
import { command, joinFrom } from './registry';
import { rpLabel } from '../character/lookup';
import { round2 } from '../../shared/math';
import { Fraction, STATE_FRACTIONS } from '../../shared/fractions';
import { tryParseAmount } from '../../shared/validation';

/** PLY-07 – Spielerbefehle aus ChatEvent.chat_send (Abschnitt "Spieler COMMANDS"). */
const log = createLogger('chat');

/** Speichert ein neues Passwort (scrypt über MD5, wie beim Login gesendet); SEC-09: kein SHA1-Althash mehr. */
export async function storePassword(accountId: number, plain: string): Promise<void> {
  const md5hex = md5(plain);
  await db().execute('UPDATE `account` SET `password` = ?, `password_v2` = ? WHERE `id` = ?', ['', await hashPassword(md5hex), accountId]);
}

/** Math.Round(x, 2) */

export function registerPlayerCommands(): void {
  // /changepw neu neuBestätigen
  command('/changepw', async ({ p, words }) => {
    try {
      const accId = p.accountId ?? -1;
      if (accId <= 0) return notify(p, 'red', 'Fehler', 'Du bist nicht eingeloggt.');
      if (words.length < 3) return notify(p, 'red', 'Fehler', 'Verwendung: /changepw [neuesPasswort] [neuesPasswortBestätigen]');
      // Bestand nahm die kleingeschriebene Nachricht (checkWord) → Passwort wurde klein gespeichert (KNOWN_ISSUES BUG-19).
      const newPw = words[1]!;
      if (newPw !== words[2]) return notify(p, 'red', 'Fehler', 'Die neuen Passwörter stimmen nicht überein.');
      if (newPw.length < 6 || newPw.length > 32) return notify(p, 'red', 'Fehler', 'Das neue Passwort muss zwischen 6 und 32 Zeichen lang sein.');
      await storePassword(accId, newPw);
      notify(p, 'green', 'System', 'Dein Passwort wurde erfolgreich geändert.');
    } catch (e) {
      notify(p, 'red', 'Fehler', 'Beim Ändern des Passworts ist ein Fehler aufgetreten.');
      log.error('/changepw fehlgeschlagen', e);
    }
  });

  // /jailtime
  command('/jailtime', ({ p, c }) => {
    if (!c.inPrison) return;
    const minutes = Math.trunc(c.prisonTime / 60);
    notify(p, 'yellow', 'Gefängnis', `Du bist noch ${minutes} Minuten im Gefängnis!`);
  });

  // /refreshped
  command('/refreshped', ({ p, c }) => {
    if (c.pedId !== 0) setPedModel(p, c.pedId);
  });

  // /dropmoney Betrag – Bargeld verbrennen
  command('/dropmoney', ({ p, c, check }) => {
    const amount = tryParseAmount(String(check[1] ?? '').replace(',', '.'));
    if (amount === null) return;
    if (c.moneyHand - amount < 0) return;
    for (const other of players.all()) {
      if (other.distanceTo(p.position) <= 5) notify(other, 'purple', 'Bargeld', `${c.firstname} ${c.lastname} hat ${amount}$ verbrannt!`);
    }
    c.handTransaction('Geld verbrannt!', -amount);
  });

  // /support Text
  command('/support', ({ p, c, words }) => {
    const chat = joinFrom(words, 1);
    for (const a of characters.values()) {
      if (adminLevel(a.player) >= 4 && a.toggleChat) notify(a.player, 'pink', 'Support', 'Neue Supportanfrage', 5);
    }
    const here = p.position;
    const near = players
      .all()
      .filter((o) => o.distanceTo(here) <= 35)
      .map((o) => `${o.accountName ?? o.displayName}( ${round2(o.distanceTo(here))}m )`)
      .join(', ');
    const cleaned = chat.replace(/[^0-9a-zA-Z:,. üöäÜÄÖß?!]+/g, '');
    addSupportCall(p.accountName ?? '', `${c.firstname} ${c.lastname}`, ` Text: ${cleaned} - Spieler in der Nähe: ${near}`, here.x, here.y, here.z);
    logSupport(p, c.characterId, 'Support', `${rpLabel(c)} im Support:${chat}`);
    notify(p, 'green', 'Support', 'Nachricht gesendet!', 5);
    const cfg = loadConfig();
    if (!cfg.testServer) {
      sendWebhook(cfg.webhooks.support, `${c.firstname} ${c.lastname}(${p.accountName ?? ''})`, {
        title: 'Supportanfrage',
        description: ` Text: ${chat} - Spieler in der Nähe: ${near}`,
        color: '1127128',
      });
    }
  });

  // /ooc Text – 10 m Umkreis
  command('/ooc', ({ p, c, words }) => {
    const chat = joinFrom(words, 1);
    if (chat === '') return;
    const here = p.position;
    for (const other of characters.values()) {
      if (other.player.distanceTo(here) <= 10) notify(other.player, 'grey', 'OOC', `${p.accountName ?? ''}: ${chat}`, 15);
    }
    logSupport(p, c.characterId, 'OOC', `${rpLabel(c)} im OOC:${chat}`);
  });

  // /gwd – Army-Ausbildung (Fraktion 7, Rang 10+)
  command('/gwd', ({ p, c }) => {
    if (c.fractionId !== Fraction.ARMY || c.fracRank < 10) return;
    world.gwd = !world.gwd;
    notify(p, 'yellow', 'Ausbildung', `Du hast die Ausbildung ${world.gwd ? 'gestartet!' : 'beendet!'}`);
  });

  // /defcon 1-5 (Fraktionen 2, 3, 6, 7 ab Rang 11)
  command('/defcon', ({ p, c, words }) => {
    const allowed = STATE_FRACTIONS.includes(c.fractionId) && c.fracRank >= 11;
    if (!allowed) return notify(p, 'red', 'DEFCON', 'Du hast keine Berechtigung, die DEFCON-Stufe zu ändern.');
    if (words.length < 2) return notify(p, 'red', 'Syntax', `Benutzung: /defcon <1-5> (Aktuelle Stufe: ${world.defconLevel})`);
    const stufe = Number(words[1]);
    if (!/^\s*[+-]?\d+\s*$/.test(words[1]!) || stufe < 1 || stufe > 5) return notify(p, 'red', 'DEFCON', 'Die DEFCON-Stufe muss zwischen 1 und 5 liegen.');
    world.defconLevel = stufe;
    announceAll('DEFCON', `Es wurde DEFCON ${stufe} ausgerufen!`, '773f3f', 20);
    notify(p, 'green', 'DEFCON', `DEFCON-Stufe auf ${stufe} gesetzt.`);
  });
}
