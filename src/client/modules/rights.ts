import { callRemote, onEvent } from '../core/events';
import { callComponent, windows } from '../core/nui';

/** Phase 1c – Rechte-Panel (/rechte): Aktionen an den Server, neue Daten an das Fenster. Der Server prüft Rang 8. */
export function initRights(): void {
  // RIGHTS 14.12.2026: Mindestrang je Recht (rights_setMinRank/rights_reset/rights_resetCategory) ersetzt rights_toggle/rights_resetRank
  for (const name of ['rights_setMinRank', 'rights_reset', 'rights_resetCategory', 'rights_role']) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  onEvent('rights_setData', (data: string) => windows.window === 'RightsPanel' && callComponent('RightsPanel', 'setData', [String(data)]));
}
