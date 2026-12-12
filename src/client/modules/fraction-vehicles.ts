import { callRemote, onEvent } from '../core/events';
import { callComponent, windows } from '../core/nui';

/** Fraktionsfahrzeug-Panel (/fraktionsfahrzeuge): Aktionen an den Server, neue Übersicht ans Fenster. Rechte und Prüfung macht der Server. */
export function initFractionVehicles(): void {
  for (const name of ['fv_set', 'fv_delete', 'fv_refresh']) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  onEvent('fv_setVehicles', (data: string) => windows.window === 'FractionVehicles' && callComponent('FractionVehicles', 'setVehicles', [String(data)]));
}
