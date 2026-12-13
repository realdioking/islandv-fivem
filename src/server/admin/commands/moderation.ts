import { findCharacterByName, rpLabel, rpName } from '../../character/lookup';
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
  // /kick Vorname Nachname Grund (Level 3+)
  command('/kick', async ({ p, c, check }) => {
    if (check.length < 4) return;
    const firstname = check[1]!;
    const lastname = check[2]!;
    const reason = check[3]!;
    if (!can(p, R.kick)) return;
    let forum = '';
    const t = findCharacterByName(firstname, lastname);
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
  command('/ban', async ({ p, c, check }) => {
    if (check.length < 4) return;
    const firstname = check[1]!;
    const lastname = check[2]!;
    const reason = check[3]!;
    if (!can(p, R.ban)) return;
    let forum = '';
    const t = findCharacterByName(firstname, lastname);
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
    if (check.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /unban [Vorname] [Nachname] ODER /unban [Username]');
    const usernameMode = check.length === 2;
    if (usernameMode) await db().execute('UPDATE `account` SET `banned` = 0, `timeban` = NULL WHERE `username` = ?', [check[1]!]);
    else await db().execute('UPDATE `account` a INNER JOIN `characters` c ON a.`id` = c.`account_id` SET a.`banned` = 0, a.`timeban` = NULL WHERE c.`firstname` = ? AND c.`lastname` = ?', [check[1]!, check[2]!]);
    const label = usernameMode ? check[1]! : `${check[1]!} ${check[2]!}`;
    notify(p, 'green', 'Erfolg', `Der Spieler ${label} wurde entbannt.`);
    logAdmin(p, 'Unban', `${p.accountName ?? ''} hat ${label} entbannt.`, true);
  });
}
