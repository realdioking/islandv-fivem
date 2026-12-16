import { characters } from '../character/character';
import { setPedModel } from '../character/skin';
import { loadConfig } from '../core/config';
import { db } from '../core/db';
import { sendWebhook } from '../core/discord';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { hashPassword } from '../core/password';
import { players } from '../core/player';
import { world } from '../core/world';
import { changeDefcon, defconLaptopError } from '../fraction/defcon';
import { md5 } from '../../shared/md5';
import { logSupport } from '../admin/log';
import { submitSupportRequest, supportRequestCooldownMs, takeCooldown } from '../laptop/tickets';
import { TICKET_LIMITS } from '../laptop/ticket-store';
import { command, joinFrom } from './registry';
import { rpLabel } from '../character/lookup';
import { round2 } from '../../shared/math';
import { Fraction } from '../../shared/fractions';
import { memberRight } from '../fraction/member-rights';
import { R_ARMY_TRAINING } from '../fraction/gameplay-rights';
import { cleanText, tryParseAmount } from '../../shared/validation';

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
  // 12.12.2026 Ticketsystem (laptop/tickets.ts): Anfrage wird als Ticket gespeichert (bzw. an das offene Ticket
  // angehängt); Team-Hinweis, Live-Liste, Log und Discord-Webhook wie bisher. Neu: leerer Text wird abgelehnt und
  // zwischen zwei Anfragen liegen mindestens 30 Sekunden (Spam-Schutz).
  command('/support', async ({ p, c, words }) => {
    const chat = joinFrom(words, 1);
    const text = cleanText(chat, TICKET_LIMITS.text);
    if (!text) return notify(p, 'red', 'Support', 'Verwendung: /support [Text] – beschreibe kurz dein Anliegen.', 8);
    const wait = takeCooldown('support', c.accountId, supportRequestCooldownMs());
    if (wait > 0) return notify(p, 'red', 'Support', `Bitte warte noch ${wait} Sekunden vor der nächsten Anfrage.`, 5);
    const here = p.position;
    const near = players
      .all()
      .filter((o) => o.distanceTo(here) <= 35)
      .map((o) => `${o.accountName ?? o.displayName}( ${round2(o.distanceTo(here))}m )`)
      .join(', ');
    const cleaned = chat.replace(/[^0-9a-zA-Z:,. üöäÜÄÖß?!]+/g, '');
    const ticketId = await submitSupportRequest(p, c, {
      text,
      nearby: near,
      pos: { x: here.x, y: here.y, z: here.z },
      liveText: ` Text: ${cleaned} - Spieler in der Nähe: ${near}`,
    });
    logSupport(p, c.characterId, 'Support', `${rpLabel(c)} im Support${ticketId !== null ? ` (Ticket #${ticketId})` : ''}:${chat}`);
    const cfg = loadConfig();
    if (!cfg.testServer) {
      sendWebhook(cfg.webhooks.support, `${c.firstname} ${c.lastname}(${p.accountName ?? ''})`, {
        title: ticketId !== null ? `Supportanfrage – Ticket #${ticketId}` : 'Supportanfrage',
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

  // /gwd – Army-Ausbildung (Fraktion 7; FRAKRECHTE 16.12.2026: Recht „Army-Ausbildung“, Vorgabe Rang 10)
  command('/gwd', ({ p, c }) => {
    if (c.fractionId !== Fraction.ARMY || !memberRight(c, R_ARMY_TRAINING)) return;
    world.gwd = !world.gwd;
    notify(p, 'yellow', 'Ausbildung', `Du hast die Ausbildung ${world.gwd ? 'gestartet!' : 'beendet!'}`);
  });

  // /defcon 1-5 (Fraktionen 2, 3, 6, 7 ab Rang 11)
  command('/defcon', ({ p, c, words }) => {
    // Betreiberentscheidung 14.12.2026: gleiche Rechte wie im Laptop – SAPD/FIB/Regierung/Army ab defcon.laptopMinRank
    // (Standard 10, vorher fest Rang 11) und nicht suspendiert.
    const denied = defconLaptopError(c);
    if (denied) return notify(p, 'red', 'DEFCON', denied);
    if (words.length < 2) return notify(p, 'red', 'Syntax', `Benutzung: /defcon <1-5> (Aktuelle Stufe: ${world.defconLevel})`);
    const stufe = Number(words[1]);
    if (!/^\s*[+-]?\d+\s*$/.test(words[1]!) || stufe < 1 || stufe > 5) return notify(p, 'red', 'DEFCON', 'Die DEFCON-Stufe muss zwischen 1 und 5 liegen.');
    // DEFCON per Laptop 14.12.2026: gemeinsame Wirkung mit dem Laptop (fraction/defcon.ts) – Stufe setzen (inkl. Army-
    // Streifendienst-Freigabe), Durchsage, Rückmeldung, Dienstprotokoll. Gleiche Stufe → Hinweis ohne Durchsage.
    changeDefcon(p, c, stufe, 'command');
  });
}
