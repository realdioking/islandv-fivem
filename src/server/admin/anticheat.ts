import { characters, type Character } from '../character/character';
import { db } from '../core/db';
import { logAnticheat } from '../core/gamelog';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { adminLevel } from '../core/permissions';
import { isConnected, type IvPlayer } from '../core/player';

const log = createLogger('anticheat');

/**
 * Gemeinsame Anti-Cheat-Bausteine. Im Bestand stand derselbe Block (Team informieren, `banned`=1, log_acp,
 * „Bye Bye!“, Kick nach 500 ms) in jeder Prüfung kopiert.
 */

/** Teammitglieder ab Level 3 informieren; im Bestand meist nur bei eingeschaltetem Teamchat. */
export function notifyTeam(header: string, text: string, opts: { onlyToggleChat?: boolean; color?: string; seconds?: number } = {}): void {
  const { onlyToggleChat = true, color = 'white', seconds } = opts;
  for (const t of characters.values()) {
    if (adminLevel(t.player) < 3 || (onlyToggleChat && !t.toggleChat)) continue;
    if (seconds === undefined) notify(t.player, color, header, text);
    else notify(t.player, color, header, text, seconds);
  }
}

/** Log.logAnticheat für einen Charakter */
export function anticheatLog(c: Character, text: string): void {
  logAnticheat(c.accountId, c.characterId, text);
}

/** Automatischer Bann durch das System (account.banned, log_acp mit adminID -1), dann Kick. */
export async function systemBan(p: IvPlayer, reason: string): Promise<void> {
  if (p.accountId === null) return;
  log.warn(`Systembann: ${p.accountName ?? p.id} – ${reason}`);
  try {
    await db().execute('UPDATE `account` SET `banned` = 1 WHERE `id` = ?', [p.accountId]);
    await db().execute('INSERT INTO `log_acp` (`accountID`, `sanktion`, `count`, `reason`, `adminID`) VALUES (?, 1, 0, ?, -1)', [p.accountId, reason]);
  } catch (e) {
    log.error('Systembann konnte nicht gespeichert werden', e);
  }
  notify(p, 'red', 'Bann', 'Bye Bye!');
  setTimeout(() => isConnected(p) && p.kick(`Gebannt: ${reason}`), 500);
}
