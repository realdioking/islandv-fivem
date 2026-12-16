import type { Character } from '../character/character';
import type { Queryable, Row } from '../core/db';
import { runLimited } from '../core/concurrency';
import { createLogger } from '../core/logger';
import { defineSetting } from '../core/server-settings';
import { addVehicle, IvVehicle, VEHICLE_SELECT } from './vehicle';
import { setExtraBikes } from './model-type';

/**
 * VEH-01 Fahrzeugkern: Laden/Ausparken beim Start (Load/LoadVehicles.cs), Tempolimit je Modell, Aussteige-Hörer.
 * Phase 1c aus `vehicles/index.ts` herausgelöst, damit Händler/Garage nicht mehr `index.ts` importieren
 * (Import-Zyklen index ↔ dealer, index ↔ garage). `index.ts` exportiert alles weiter wie bisher.
 */
const log = createLogger('vehicles');
/** Fahrzeuge mit dieser ID-Spanne bleiben 86 h ausgeparkt, alle anderen 20 h (LoadVehicles) */
const LONG_PARK_IDS = { from: 100, to: 3200 };
/** 13.12.2026 (Betreiberwunsch): Ausparkdauer über Neustarts live über /settings (wirkt beim nächsten Laden) */
const S_PARK = defineSetting({ key: 'vehicles.parkOutHours', label: 'Ausgeparkte Fahrzeuge bleiben nach Neustart stehen (Stunden)', category: 'Fahrzeuge', type: 'int', default: 20, min: 1, max: 720, hint: 'seit dem letzten Fahren; danach zurück in die Garage' });
const S_PARK_LONG = defineSetting({ key: 'vehicles.parkOutHoursLong', label: 'Wie oben, Fahrzeug-IDs 100–3200 (Stunden)', category: 'Fahrzeuge', type: 'int', default: 86, min: 1, max: 720 });

/* ---------- Tempolimit je Modell (SpeedCapManager / SpeedCapScript) ---------- */
const speedCaps = new Map<number, number>();
export function setSpeedCaps(rows: { vehicleHash: unknown; speedcap: unknown }[]): void {
  speedCaps.clear();
  for (const r of rows) {
    const hash = Number.parseInt(String(r.vehicleHash ?? '').replace(/^0x/i, ''), 16);
    const cap = Math.trunc(Number(r.speedcap));
    if (Number.isFinite(hash) && cap > 0) speedCaps.set(hash >>> 0, cap);
  }
}
export const speedCapFor = (modelHash: number) => speedCaps.get(modelHash >>> 0) ?? 0;

/** ADDVEH 16.12.2026: eigene Motorräder/Fahrräder (vehicles.modelClass 8/13, V111) für spawnType */
export async function loadExtraBikes(q: Queryable): Promise<void> {
  try {
    const rows = await q.query('SELECT `vehicleName` FROM `vehicles` WHERE `modelClass` IN (8, 13)');
    setExtraBikes(rows.map((r) => String(r.vehicleName ?? '')).filter(Boolean));
  } catch {
    // Spalte fehlt noch (V111 nicht gelaufen) – dann gilt nur die feste Liste
  }
}

/* ---------- Laden ---------- */
export function parkHours(vehicleId: number): number {
  return vehicleId >= LONG_PARK_IDS.from && vehicleId <= LONG_PARK_IDS.to ? S_PARK_LONG.get() : S_PARK.get();
}

export async function loadVehicles(q: Queryable): Promise<void> {
  setSpeedCaps((await q.query('SELECT `vehicleHash`, `speedcap` FROM `vehicles` WHERE `speedcap` IS NOT NULL AND `speedcap` > 0')) as never);
  await loadExtraBikes(q);
  const rows = await q.query('SELECT `id`, `lastUsed` FROM `character_vehicles` WHERE `inGarage` = 0');
  const expired: number[] = [];
  const spawn: number[] = [];
  const now = Date.now();
  for (const r of rows) {
    const id = Number(r.id);
    const last = r.lastUsed ? new Date(String(r.lastUsed).replace(' ', 'T')).getTime() : 0;
    if (Number.isFinite(last) && now < last + parkHours(id) * 3_600_000) spawn.push(id);
    else expired.push(id);
  }
  if (expired.length > 0) await q.execute(`UPDATE \`character_vehicles\` SET \`inGarage\` = 1 WHERE \`id\` IN (${expired.map(() => '?').join(',')})`, expired);
  let ok = 0;
  // Gesamtprüfung 13.12.2026 (Perf., Fund 3): vorher je Fahrzeug eine Stammzeilen-Abfrage + 6 Detailabfragen, alle
  // Fahrzeuge streng nacheinander (600 Fahrzeuge ≈ 1 200 Rundreisen in Folge). Jetzt Stammzeilen blockweise per IN,
  // Details begrenzt parallel; gespawnt wird danach in der bisherigen Reihenfolge. Ergebnis je Fahrzeug unverändert
  // (gleiche Abfrage VEHICLE_SELECT, gleiches loadDetails, Fehler eines Fahrzeugs betreffen nur dieses).
  for (let i = 0; i < spawn.length; i += LOAD_BLOCK) {
    const block = spawn.slice(i, i + LOAD_BLOCK);
    let rows: Row[];
    try {
      rows = await q.query(`${VEHICLE_SELECT} WHERE cv.\`id\` IN (${block.map(() => '?').join(',')})`, block);
    } catch (e) {
      for (const id of block) log.error(`Fahrzeug kann nicht gespawnt werden: ${id}`, e);
      continue;
    }
    const byId = new Map(rows.map((r) => [Number(r.id), r]));
    const ready = new Map<number, IvVehicle>();
    await runLimited(block.filter((id) => byId.has(id)), LOAD_DETAILS_CONCURRENCY, async (id) => {
      const v = new IvVehicle(byId.get(id)!);
      try {
        await v.loadDetails(q);
        ready.set(id, v);
      } catch (e) {
        log.error(`Fahrzeug kann nicht gespawnt werden: ${id}`, e);
      }
    });
    for (const id of block) {
      const v = ready.get(id);
      if (!v) continue;
      try {
        if (!v.spawn()) continue;
        addVehicle(v);
        ok++;
      } catch (e) {
        log.error(`Fahrzeug kann nicht gespawnt werden: ${id}`, e);
      }
    }
  }
  log.info(`Fahrzeuge ausgeparkt (${ok}), in die Garage zurück (${expired.length})`);
}
/** Gesamtprüfung 13.12.2026 (Perf., Fund 3): Fahrzeuge je IN-Abfrage und gleichzeitig geladene Fahrzeugdetails */
export const LOAD_BLOCK = 200;
export const LOAD_DETAILS_CONCURRENCY = 8;

/** new VehicleHandler(vehicleID[, x, y, z, r]) */
export async function spawnVehicleFromDb(q: Queryable, id: number, at?: { x: number; y: number; z: number; r: number }): Promise<IvVehicle | null> {
  const [row] = await q.query(`${VEHICLE_SELECT} WHERE cv.\`id\` = ?`, [id]);
  if (!row) return null;
  const v = new IvVehicle(at ? { ...row, ...at } : row);
  await v.loadDetails(q);
  if (!v.spawn()) return null;
  addVehicle(v);
  return v;
}

/* ---------- Ein-/Aussteigen ---------- */
/** PlayerExitVehicle: andere Systeme (Probefahrt, Jobs) hängen sich ein */
export const exitListeners: ((c: Character, ent: number, wasDriver: boolean) => void)[] = [];
export function onVehicleExit(fn: (c: Character, ent: number, wasDriver: boolean) => void): void {
  exitListeners.push(fn);
}
