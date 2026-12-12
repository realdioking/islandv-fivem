import { callRemote, onEvent } from '../core/events';

/**
 * ECO-07 clientseitig (module/window/fuelstation, module/window/oilpump): Fenster-Aktionen an den Server.
 * `fuelstation_request`/`fuelstation_responseData` entfernt 12.12.2026 (tot): die Oberfläche löste die Anfrage nie
 * aus, Fuelstation.vue hat kein setData – die Fensterdaten kommen mit window_show.
 */
export function initFuel(): void {
  onEvent('fuelstation_pay', (fuel: number, vehId: number, stationId: number, type: string) => callRemote('fuelStation_pay', Number(fuel), Number(vehId), Number(stationId), String(type ?? '')));
  onEvent('oilpump_fill', (id: number) => callRemote('oilpump_fill', Number(id)));
}
