import { callRemote, onEvent } from '../core/events';
import { callComponent, windows } from '../core/nui';
import { handlingToGame, handlingToMeta } from '../../shared/handling-units';

/**
 * Phase 2b – Balancing clientseitig.
 * Handling: Der Server schickt dem Fahrer die Werte seines Modells (beim Einsteigen und bei jeder Änderung).
 * `null` = Feld auf den Fahrzeug-Standard zurück; dafür wird der Originalwert je Modell beim ersten Überschreiben
 * gemerkt. SetVehicleHandlingFloat wirkt nur auf dieses Fahrzeug, andere Fahrzeuge desselben Modells bleiben gleich.
 * Panel (/balance): Aktionen an den Server, neue Daten an das Fenster. Rechte prüft der Server.
 *
 * HANDLING2 19.12.2026: Werte kommen in handling.meta-Einheiten und werden vor dem Setzen in Spieleinheiten
 * umgerechnet (shared/handling-units.ts) – vorher landete z. B. Höchstgeschwindigkeit 160 als 160 m/s (576 km/h-Basis)
 * und Lenkeinschlag 40 als 40 Bogenmaß im Spiel. Das gesetzte Feld überschreibt den Wert aus der handling.meta.
 * `balance_current`: das Panel fragt die handling.meta-Werte des eigenen Fahrzeugs ab (Gegenprobe und Ausgangswert).
 */
const FIELD = /^f[A-Za-z]{2,40}$/;
/** Modell → Feld → Originalwert in Spieleinheiten (vor dem ersten Überschreiben) */
const originals = new Map<number, Map<string, number>>();

/** Eigenes Fahrzeug: handling.meta-Wert (Original) und aktuell wirksamer Wert je Feld, beide in meta-Einheiten */
export function currentHandling(veh: number, fields: readonly string[]): { model: number; values: Record<string, { meta: number; now: number }> } {
  const model = GetEntityModel(veh) >>> 0;
  const orig = originals.get(model);
  const values: Record<string, { meta: number; now: number }> = {};
  for (const field of fields) {
    if (!FIELD.test(field)) continue;
    const now = GetVehicleHandlingFloat(veh, 'CHandlingData', field);
    const base = orig?.get(field) ?? now;
    values[field] = { meta: handlingToMeta(field, base), now: handlingToMeta(field, now) };
  }
  // Speedcap ist kein handling.meta-Feld: der zuletzt gesetzte, wirksame Wert (inkl. Chip-Tuning) zur Anzeige
  const cap = appliedCap.get(veh);
  if (fields.includes('speedCap') && cap !== undefined && cap > 0) values.speedCap = { meta: cap, now: cap };
  return { model, values };
}

/** HANDLING2: vom Speedcap angehobene Motor-Endgeschwindigkeit je Fahrzeug (Spielwert vor dem Anheben) */
const raised = new Map<number, number>();
/** wirksamer Speedcap je Fahrzeug (Tacho-km/h, 0 = keiner) – nur für die Anzeige im Balancing-Panel */
const appliedCap = new Map<number, number>();
const FLAT_VEL = 'fInitialDriveMaxFlatVel';

/**
 * HANDLING2 19.12.2026: Speedcap setzen. `kmh` in Tacho-km/h (Faktor `tacho`, wie der Tacho des Projekts), 0 = kein
 * Speedcap aus dem Modell. `reach`: der Wert kommt aus dem Balancing → das Fahrzeug soll ihn auch erreichen.
 * `bonus`: Aufschlag in km/h (Chip-Tuning) auf das, was das Fahrzeug sonst schafft.
 * Reicht die Motor-Endgeschwindigkeit nicht, wird sie für dieses Fahrzeug anteilig angehoben und später, wenn nicht mehr
 * nötig, auf den vorherigen Wert zurückgesetzt. Liefert die gesetzte Höchstgeschwindigkeit (km/h, 0 = keine).
 */
export function applySpeedCap(veh: number, kmh: number, reach: boolean, bonus: number, tacho: number): number {
  const cap = Number.isFinite(kmh) && kmh > 0 ? kmh : 0;
  const plus = Number.isFinite(bonus) && bonus > 0 ? bonus : 0;
  const before = raised.get(veh);
  if (before !== undefined) {
    SetVehicleHandlingFloat(veh, 'CHandlingData', FLAT_VEL, before);
    raised.delete(veh);
  }
  if (cap === 0 && plus === 0) {
    SetVehicleMaxSpeed(veh, 0);
    appliedCap.delete(veh);
    return 0;
  }
  // Normalfall (Speedcap aus vehicles, kein Chip): wie bisher nur begrenzen, ohne Motorschätzung
  if (!reach && plus === 0) {
    SetVehicleMaxSpeed(veh, cap / tacho);
    appliedCap.set(veh, cap);
    return cap;
  }
  const engine = GetVehicleEstimatedMaxSpeed(veh) * tacho;
  let target = cap > 0 ? (reach ? cap : Math.min(cap, engine > 0 ? engine : cap)) : engine;
  target += plus;
  if (engine > 0 && target > engine + 0.5) {
    const flat = GetVehicleHandlingFloat(veh, 'CHandlingData', FLAT_VEL);
    raised.set(veh, flat);
    SetVehicleHandlingFloat(veh, 'CHandlingData', FLAT_VEL, flat * (target / engine));
  }
  SetVehicleMaxSpeed(veh, target / tacho);
  appliedCap.set(veh, Math.round(target));
  return target;
}

export function applyHandling(veh: number, values: Record<string, unknown>): void {
  // Neuer Motorwert aus dem Balancing: ein vom Speedcap angehobener Wert gilt nicht mehr
  if (Object.prototype.hasOwnProperty.call(values, FLAT_VEL)) raised.delete(veh);
  const model = GetEntityModel(veh) >>> 0;
  let orig = originals.get(model);
  if (!orig) originals.set(model, (orig = new Map()));
  for (const [field, raw] of Object.entries(values)) {
    if (!FIELD.test(field)) continue;
    if (!orig.has(field)) orig.set(field, GetVehicleHandlingFloat(veh, 'CHandlingData', field));
    const value = raw === null ? orig.get(field)! : handlingToGame(field, Number(raw));
    if (Number.isFinite(value)) SetVehicleHandlingFloat(veh, 'CHandlingData', field, value);
  }
}

export function initBalance(): void {
  onEvent('iv:handling:apply', (json: string) => {
    const ped = PlayerPedId();
    const veh = GetVehiclePedIsIn(ped, false);
    if (!veh || GetPedInVehicleSeat(veh, -1) !== ped) return;
    let values: Record<string, unknown>;
    try {
      values = JSON.parse(String(json)) as Record<string, unknown>;
    } catch {
      return;
    }
    if (values && typeof values === 'object') applyHandling(veh, values);
  });

  for (const name of ['balance_setWeapon', 'balance_setHandling', 'balance_undo']) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  onEvent('balance_setData', (data: string) => windows.window === 'BalancePanel' && callComponent('BalancePanel', 'setData', [String(data)]));
  // HANDLING2: Panel fragt die Werte des eigenen Fahrzeugs ab (nur lokal, nichts geht an den Server)
  onEvent('balance_current', (json: unknown) => {
    if (windows.window !== 'BalancePanel') return;
    let fields: unknown;
    try {
      fields = JSON.parse(String(json));
    } catch {
      return;
    }
    const veh = GetVehiclePedIsIn(PlayerPedId(), false);
    const list = Array.isArray(fields) ? fields.filter((f): f is string => typeof f === 'string').slice(0, 50) : [];
    callComponent('BalancePanel', 'setCurrent', [veh ? JSON.stringify(currentHandling(veh, list)) : ''], true);
  });
}
