import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { adminLevel } from '../core/permissions';
import type { IvPlayer } from '../core/player';
import { characters } from '../character/character';

/** Objects/Log.cs – logAdmin / logSupport (parametrisiert; Bestand: Stringverkettung). */
const log = createLogger('adminlog');

function fire(sql: string, params: (string | number)[]): void {
  db()
    .execute(sql, params)
    .catch((e) => log.error('Log-Eintrag fehlgeschlagen', e));
}

/**
 * Log.logAdmin(player, type, text, sendText).
 * Bestand: Für die Accounts "Rykon" (nur Typ Teleport), "MKI" und "IVToni" wurde nichts protokolliert –
 * unverändert übernommen, siehe KNOWN_ISSUES SEC-19 (Rückfrage offen).
 */
export function logAdmin(p: IvPlayer, type: string, text: string, sendText = false): void {
  const name = p.accountName ?? '';
  if (name === 'Rykon' && type === 'Teleport') return;
  if (name === 'MKI' || name === 'IVToni') return;
  fire('INSERT INTO `log_admin` (`accID`, `type`, `text`) VALUES (?, ?, ?)', [p.accountId ?? -1, type, text]);
  if (!sendText) return;
  for (const c of characters.values()) {
    if (adminLevel(c.player) >= 6 && c.player !== p && c.showAdminMSG) notify(c.player, 'yellow', 'Admin', text);
  }
}

/** Log.logSupport(player, charID, type, text) */
export function logSupport(p: IvPlayer, charId: number, type: string, text: string): void {
  fire('INSERT INTO `log_support` (`accID`, `charID`, `type`, `text`) VALUES (?, ?, ?, ?)', [p.accountId ?? -1, charId, type, text]);
}
