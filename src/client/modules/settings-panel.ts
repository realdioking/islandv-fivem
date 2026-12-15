import { callRemote, onEvent } from '../core/events';
import { callComponent, windows } from '../core/nui';

/** Phase 4 – Einstellungs-Panel (/settings): Aktionen an den Server, neue Daten ans Fenster. Rechte prüft der Server. */
export function initSettingsPanel(): void {
  for (const name of ['settings_set', 'settings_reset', 'settings_tool']) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  onEvent('settings_setData', (data: string) => windows.window === 'SettingsPanel' && callComponent('SettingsPanel', 'setData', [String(data)]));
}
