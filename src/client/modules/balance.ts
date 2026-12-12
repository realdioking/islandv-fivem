import { callRemote, onEvent } from '../core/events';
import { callComponent, windows } from '../core/nui';

/**
 * Phase 2b – Balancing clientseitig.
 * Handling: Der Server schickt dem Fahrer die Werte seines Modells (beim Einsteigen und bei jeder Änderung).
 * `null` = Feld auf den Fahrzeug-Standard zurück; dafür wird der Originalwert je Modell beim ersten Überschreiben
 * gemerkt. SetVehicleHandlingFloat wirkt nur auf dieses Fahrzeug, andere Fahrzeuge desselben Modells bleiben gleich.
 * Panel (/balance): Aktionen an den Server, neue Daten an das Fenster. Rechte prüft der Server.
 */
const FIELD = /^f[A-Za-z]{2,40}$/;
const originals = new Map<number, Map<string, number>>();

export function initBalance(): void {
  onEvent('iv:handling:apply', (json: string) => {
    const ped = PlayerPedId();
    const veh = GetVehiclePedIsIn(ped, false);
    if (!veh || GetPedInVehicleSeat(veh, -1) !== ped) return;
    const model = GetEntityModel(veh) >>> 0;
    let orig = originals.get(model);
    if (!orig) originals.set(model, (orig = new Map()));
    let values: Record<string, unknown>;
    try {
      values = JSON.parse(String(json)) as Record<string, unknown>;
    } catch {
      return;
    }
    for (const [field, raw] of Object.entries(values)) {
      if (!FIELD.test(field)) continue;
      if (!orig.has(field)) orig.set(field, GetVehicleHandlingFloat(veh, 'CHandlingData', field));
      const value = raw === null ? orig.get(field)! : Number(raw);
      if (Number.isFinite(value)) SetVehicleHandlingFloat(veh, 'CHandlingData', field, value);
    }
  });

  for (const name of ['balance_setWeapon', 'balance_setHandling', 'balance_undo']) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  onEvent('balance_setData', (data: string) => windows.window === 'BalancePanel' && callComponent('BalancePanel', 'setData', [String(data)]));
}
