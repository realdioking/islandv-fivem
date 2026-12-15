import { callRemote, onEvent } from '../core/events';
import { callComponent, windows } from '../core/nui';

/** Phase 4 – Einstellungs-Panel (/settings): Aktionen an den Server, neue Daten ans Fenster. Rechte prüft der Server. */
export function initSettingsPanel(): void {
  for (const name of ['settings_set', 'settings_reset', 'settings_tool', 'settings_ranks_load', 'settings_ranks_save']) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  onEvent('settings_setData', (data: string) => windows.window === 'SettingsPanel' && callComponent('SettingsPanel', 'setData', [String(data)]));
  // RANKNAMES 15.12.2026: Ränge der gewählten Fraktion
  onEvent('settings_setRanks', (data: string) => windows.window === 'SettingsPanel' && callComponent('SettingsPanel', 'setRanks', [String(data)]));
}
