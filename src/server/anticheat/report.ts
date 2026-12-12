import { characters, type Character } from '../character/character';
import { logAnticheat } from '../core/gamelog';
import { notify } from '../core/notify';
import { adminLevel } from '../core/permissions';

/**
 * Gemeinsame Melde-Bausteine des Anti-Cheats (vormals `admin/anticheat.ts`). Im Bestand stand derselbe Block
 * (Team informieren, log_anticheat) in jeder Prüfung kopiert.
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
