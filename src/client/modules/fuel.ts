import { callRemote, onEvent } from '../core/events';
import { windows } from '../core/nui';

/**
 * ECO-07 clientseitig (module/window/fuelstation, module/window/oilpump): Fenster-Aktionen an den Server.
 * `fuelstation_responseData` hatte im Bestand keinen erreichbaren Empfänger (Fenstername „fuelstation“ passte nie,
 * Fuelstation.vue hat kein setData) und wird deshalb nicht verarbeitet.
 */
export function initFuel(): void {
  onEvent('fuelstation_request', () => callRemote('fuelstation_request', String(windows.extra ?? '')));
  onEvent('fuelstation_pay', (fuel: number, vehId: number, stationId: number, type: string) => callRemote('fuelStation_pay', Number(fuel), Number(vehId), Number(stationId), String(type ?? '')));
  onEvent('oilpump_fill', (id: number) => callRemote('oilpump_fill', Number(id)));
}
