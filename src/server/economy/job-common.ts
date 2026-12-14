import { trackEntity } from '../core/entity-registry';
import { expectCallback } from '../core/events';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { spawnType } from '../vehicles/model-type';
import { addSpecialVehicle, removeSpecialVehicle } from '../vehicles/special';
import { distance3 as dist } from '../../shared/math';

/**
 * ECO-06 Nebenjobs – gemeinsame Bausteine für die Bestandsjobs (economy/jobs.ts) und die Routenjobs
 * (economy/route-jobs.ts: Trucker, Lieferfahrer, Busfahrer; 12.12.2026).
 *
 * Herausgelöst aus jobs.ts (12.12.2026), damit beide Module dieselbe Spawn-Mechanik, dieselbe Fahrzeugverwaltung und
 * dasselbe Job-Menü nutzen, ohne sich gegenseitig zu importieren. Verhalten der Bestandsjobs unverändert:
 * Platz frei = kein Fahrzeug in 2 m, Fahrzeug abgeschlossen und Motor aus, Kennzeichen „JOB“, Sonderfahrzeug −1002.
 * Neu: optionaler Anhänger (Trucker), der direkt hinter dem Zugfahrzeug erzeugt und mit ihm zusammen gelöscht wird.
 * 12.12.2026 (Prüfung): Der Anhänger ist ebenfalls abgeschlossen und als Sonderfahrzeug −1002 desselben Accounts
 * registriert (andere können ihn nicht nutzen). Wird die Zugmaschine anderweitig gelöscht (Admin, Aufräumen), räumt
 * cleanupOrphanTrailers (Abtastung der Routenjobs alle 10 s) den Anhänger mit ab.
 */
export const JOB_VEHICLE_ID = -1002;
export const JOB_MENU_TTL = 10 * 60_000;

export interface JobSpawn extends Vec3 {
  /** Ausrichtung des Fahrzeugs (Grad); ohne Angabe gilt `heading` der Definition */
  h?: number;
}
export interface JobVehicleDef {
  model: string;
  heading: number;
  spawns: JobSpawn[];
  /** Anhänger hinter dem Zugfahrzeug: Modell und Abstand der Mittelpunkte (m) */
  trailer?: { model: string; offset: number };
}

/** Account → [Zugfahrzeug, ggf. Anhänger] */
const jobVehicles = new Map<number, { vehicle: number; trailer?: number }>();

/**
 * NativeUI-Menü „Job starten / Job beenden“ (Bestand NativeUI.cs Menü „J“).
 * HOME2 14.12.2026: optionale Info-Zeile (Routenjobs: Berufserfahrung); Auswahl schließt nur das Fenster.
 */
export function showJobMenu(p: IvPlayer, title: string, info?: { title: string; description: string }): void {
  expectCallback(p, 'nativeUI_startJob', JOB_MENU_TTL);
  expectCallback(p, 'nativeUI_stopJob', JOB_MENU_TTL);
  const options = [
    { id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' },
    { id: 1, title: 'Job starten', description: 'Den Job starten!', function: 'nativeUI_startJob' },
    { id: 2, title: 'Job beenden', description: 'Den Job beenden!', function: 'nativeUI_stopJob' },
  ];
  if (info) options.push({ id: 3, title: info.title, description: info.description, function: 'nativeUI_close' });
  p.triggerEvent('window_show', 'NativeUI', JSON.stringify({ windowTitle: title, options }));
}

export function deleteJobVehicles(accountId: number): void {
  const entry = jobVehicles.get(accountId);
  if (!entry) return;
  jobVehicles.delete(accountId);
  removeSpecialVehicle(entry.vehicle);
  if (entry.trailer !== undefined) removeSpecialVehicle(entry.trailer);
}

/** Jobfahrzeuge, deren Zugmaschine nicht mehr existiert: Anhänger (und Eintrag) aufräumen. Liefert die Anzahl. */
export function cleanupOrphanTrailers(): number {
  let removed = 0;
  for (const [accountId, entry] of [...jobVehicles]) {
    if (entry.trailer === undefined || DoesEntityExist(entry.vehicle)) continue;
    deleteJobVehicles(accountId);
    removed++;
  }
  return removed;
}

const occupied = (pos: Vec3) =>
  (GetAllVehicles() as number[]).some((v) => {
    const [x, y, z] = GetEntityCoords(v);
    return dist({ x: x!, y: y!, z: z! }, pos) < 2;
  });

/** Position hinter dem Fahrzeug (GTA: Vorwärts = (−sin h, cos h)) */
export function behind(pos: Vec3, heading: number, offset: number): Vec3 {
  const rad = (heading * Math.PI) / 180;
  return { x: pos.x + Math.sin(rad) * offset, y: pos.y - Math.cos(rad) * offset, z: pos.z };
}

/**
 * Jobfahrzeug (und ggf. Anhänger) auf dem ersten freien Platz erzeugen. Ein altes Jobfahrzeug des Accounts wird vorher
 * entfernt. false = kein Platz frei / Erzeugen fehlgeschlagen (Spieler wurde informiert).
 */
export function spawnJobVehicles(p: IvPlayer, accountId: number, def: JobVehicleDef): boolean {
  const spawn = def.spawns.find((s) => {
    if (occupied(s)) return false;
    return !def.trailer || !occupied(behind(s, s.h ?? def.heading, def.trailer.offset));
  });
  if (!spawn) {
    notify(p, 'red', 'Arbeit', 'Es ist kein Parkplatz frei!');
    return false;
  }
  deleteJobVehicles(accountId);
  const heading = spawn.h ?? def.heading;
  const veh = trackEntity(CreateVehicleServerSetter(GetHashKey(def.model), spawnType(def.model, 0), spawn.x, spawn.y, spawn.z, heading), 'vehicle', 'Job-Fahrzeuge');
  if (!veh) return false;
  SetVehicleColours(veh, 0, 0);
  SetVehicleNumberPlateText(veh, 'JOB');
  addSpecialVehicle({ entity: veh, id: JOB_VEHICLE_ID, accountId, locked: true, engine: false, info: `ID: ${p.id} Name: Biff`, lockLabel: 'Job-Fahrzeug' });
  const entry: { vehicle: number; trailer?: number } = { vehicle: veh };
  if (def.trailer) {
    const t = behind(spawn, heading, def.trailer.offset);
    const trailer = trackEntity(CreateVehicleServerSetter(GetHashKey(def.trailer.model), spawnType(def.trailer.model, 0), t.x, t.y, t.z, heading), 'vehicle', 'Job-Fahrzeuge (Anhänger)');
    if (!trailer) {
      removeSpecialVehicle(veh);
      return false;
    }
    SetVehicleNumberPlateText(trailer, 'JOB');
    // abgeschlossen (SetVehicleDoorsLocked 2 in addSpecialVehicle) und dem Account zugeordnet wie die Zugmaschine
    addSpecialVehicle({ entity: trailer, id: JOB_VEHICLE_ID, accountId, locked: true, engine: false, info: `ID: ${p.id} Name: Biff`, lockLabel: 'Job-Anhänger' });
    entry.trailer = trailer;
  }
  jobVehicles.set(accountId, entry);
  return true;
}

export const jobVehicleOf = (accountId: number) => jobVehicles.get(accountId)?.vehicle;
export const jobTrailerOf = (accountId: number) => jobVehicles.get(accountId)?.trailer;

/** Für Tests */
export function resetJobVehicles(): void {
  jobVehicles.clear();
}
