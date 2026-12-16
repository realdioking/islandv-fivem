import { resolveTargetArgs, rpLabel, rpName, takeOnlineTarget, TARGET_NOT_FOUND } from '../../character/lookup';
import { db } from '../../core/db';
import { announceAll, notify } from '../../core/notify';
import { logAdmin } from '../log';
import { command } from '../../chat/registry';
import { teamRecipients } from './shared';
import { can, defineRights } from '../../core/rights';
import { canTarget, TARGET_DENIED } from '../target';

const R = defineRights('Moderation', {
  kick: { label: '/kick – Spieler kicken', minRank: 3 },
  ban: { label: '/ban – Spieler bannen', minRank: 4 },
  unban: { label: '/unban – Bann aufheben', minRank: 4 },
});

/** ADM-01 / PLY-07 – Kick und Bann (/kick, /ban, /unban). Quelle: ChatEvent.chat_send (Abschnitt "TEAM COMMANDS"). */
export function registerModerationCommands(): void {
  // /kick Vorname Nachname|Accountname Grund (Level 3+)
  // PLAYERARG 16.12.2026: auch per Accountname; Grund = alle weiteren Wörter. Nicht gefunden → Meldung statt Ansage
  // eines Kicks, der nicht stattfand.
  command('/kick', async ({ p, c, check, words }) => {
    if (check.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /kick [Vorname Nachname|Accountname] [Grund]');
    if (!can(p, R.kick)) return;
    const { target: t, used } = takeOnlineTarget(check);
    if (!t) return notify(p, 'red', 'Kick', TARGET_NOT_FOUND);
    const reason = words.slice(1 + used).join(' ');
    if (!reason) return notify(p, 'red', 'Syntax', 'Benutzung: /kick [Vorname Nachname|Accountname] [Grund]');
    const firstname = t.firstname;
    const lastname = t.lastname;
    let forum = '';
    if (t && !(await canTarget(p, t.accountId))) return notify(p, 'red', 'Kick', TARGET_DENIED);
    if (t) {
      forum = t.player.accountName ?? '';
      t.player.kick('Du wurdest gekickt!');
      notify(p, 'red', 'Kick', `Du hast ${forum} gekickt!`);
      logAdmin(p, 'Kick', `${rpLabel(c)} hat ${rpLabel(t)} gekickt!`, true);
    }
    // Bestand rief Announce.sendAll einmal pro Spieler auf (Mehrfach-Ansage) – siehe KNOWN_ISSUES BUG-17.
    announceAll('Administration', `Der Spieler ${firstname} ${lastname} wurde von ${p.accountName ?? ''} vom Server Gekickt! Grund: ${reason}`, '773f3f', 20);
    for (const r of teamRecipients(3)) notify(r.player, 'red', 'Kick', `${rpLabel(c)} hat ${firstname} ${lastname}(${forum}) gekickt!`, 15);
  });

  // /ban Vorname Nachname Grund (Level 4+)
  // PLAYERARG 16.12.2026: wie /kick – Accountname möglich, Grund = alle weiteren Wörter, nicht gefunden → Meldung
  command('/ban', async ({ p, c, check, words }) => {
    if (check.length < 3) return notify(p, 'red', 'Syntax', 'Benutzung: /ban [Vorname Nachname|Accountname] [Grund]');
    if (!can(p, R.ban)) return;
    const { target: t, used } = takeOnlineTarget(check);
    if (!t) return notify(p, 'red', 'Bann', TARGET_NOT_FOUND);
    const reason = words.slice(1 + used).join(' ');
    if (!reason) return notify(p, 'red', 'Syntax', 'Benutzung: /ban [Vorname Nachname|Accountname] [Grund]');
    const firstname = t.firstname;
    const lastname = t.lastname;
    let forum = '';
    // 13.12.2026: nie sich selbst dauerhaft bannen (wie /tban) – auch nicht Rang 8 oder auf dem Testserver
    if (t && t.accountId === p.accountId) return notify(p, 'red', 'Bann', 'Du kannst dich nicht selbst bannen!');
    if (t && !(await canTarget(p, t.accountId))) return notify(p, 'red', 'Bann', TARGET_DENIED);
    if (t) {
      await db().execute('UPDATE `account` SET `banned` = 1 WHERE `id` = ?', [t.accountId]);
      notify(p, 'red', 'Bann', `Du hast ${t.player.accountName ?? ''} gebannt!`);
      logAdmin(p, 'Kick', `${rpLabel(c)} hat ${rpLabel(t)} gebannt!`, true);
      forum = t.player.accountName ?? '';
      t.player.dimension = 100;
      // Bestand: SendChatMessage("Du wurdest gebannt!") (Chat war ausgeblendet) + GTA-Feed "BANN"
      notify(t.player, 'red', 'Bann', 'BANN');
      const target = t.player;
      setTimeout(() => target.kick('Du wurdest gebannt!'), 10_000);
    }
    announceAll('Administration', `Der Spieler ${firstname} ${lastname} wurde von ${rpName(c)} vom Server Gebannt! Grund: ${reason}`, '773f3f', 20);
    for (const r of teamRecipients(1)) notify(r.player, 'red', 'Bann', `${rpLabel(c)} hat ${firstname} ${lastname}(${forum}) gebannt!`, 15);
  });

  // /unban [Vorname Nachname | Username] (Level 4+) – hebt seit Phase 1c auch einen Zeitbann (/tban) auf
  command('/unban', async ({ p, check }) => {
    if (!can(p, R.unban)) return;
    if (check.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /unban [Vorname Nachname|Accountname]');
    // PLAYERARG 16.12.2026: gemeinsame Zielsuche (Name oder Accountname, online oder Datenbank) – entbannt den Account
    const r = await resolveTargetArgs(check);
    if (!r.ok) return notify(p, 'red', 'Fehler', r.error);
    await db().execute('UPDATE `account` SET `banned` = 0, `timeban` = NULL WHERE `id` = ?', [r.target.accountId]);
    const label = r.target.displayName;
    notify(p, 'green', 'Erfolg', `Der Spieler ${label} wurde entbannt.`);
    logAdmin(p, 'Unban', `${p.accountName ?? ''} hat ${label} entbannt.`, true);
  });
}
