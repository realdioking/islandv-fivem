import { characterOf } from '../character/character';
import { rpLabel } from '../character/lookup';
import { command } from '../chat/registry';
import type { Queryable } from '../core/db';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { despawnAndForget, vehicleById } from '../vehicles/vehicle';
import { arg } from '../../shared/validation';
import { logAdmin } from './log';

/**
 * Fraktionsfahrzeug-Panel (Betreiberwunsch 12.12.2026): /fraktionsfahrzeuge öffnet ein Fenster mit zwei Reitern.
 * „Setzen“: Fraktion, Garage, Fahrzeugmodell und Menge aus der Datenbank wählen – angelegt wird exakt wie mit /sfv
 * (gleiche Spalten und Werte, eingeparkt in der gewählten Garage, Kennzeichen leer). „Übersicht“: alle
 * Fraktionsfahrzeuge, filterbar nach Fraktion, Löschen mit Bestätigung im Fenster.
 *
 * Abgrenzung zu /sfv (bleibt unverändert erhalten): Das Panel prüft zusätzlich, dass Fraktion, Garage und Modell
 * existieren, dass die Garage eine Garage DIESER Fraktion ist (nur dort listet garage.ts Fraktionsfahrzeuge zum
 * Ausparken – `garages.fractionID`) und dass der Fahrzeugtyp in die Garage passt (Garagentyp 5 = alles, sonst gleicher
 * Typ wie beim Einparken, garage.ts typeFits). Jede Aktion prüft die Rechte erneut und steht im Admin-Log.
 *
 * Löschen: nur Fahrzeuge mit Fraktion. Kofferraum, Camper-Inventar und Schlüssel werden wie beim Export-Händler
 * (housing/broker.ts) mitgelöscht, alles in einer Transaktion; übrige Untertabellen hängen per ON DELETE CASCADE an
 * `character_vehicles`. Ein ausgeparktes Fahrzeug verschwindet aus der Welt (Leitstelle/Streifen über onVehicleRemoved).
 */
export const FRACTION_VEHICLES_WINDOW = 'FractionVehicles';
/** Höchstmenge je Aufruf – gleiche Grenze wie /sfv */
export const FV_MAX = 100;
/** GTA-Farbindex (0–160) */
const COLOR_MAX = 160;
const OVERVIEW_LIMIT = 5000;
const log = createLogger('fraction-vehicles');

const R = defineRights('Fahrzeuge', {
  fvPanel: { label: '/fraktionsfahrzeuge – Fraktionsfahrzeuge ansehen und setzen', minRank: 6 },
  fvDelete: { label: '/fraktionsfahrzeuge – Fraktionsfahrzeuge löschen', minRank: 6 },
});
export const FV_RIGHTS = R;

export interface FractionVehicleSpec {
  vehicleId: number;
  primary: number;
  secondary: number;
  garageId: number;
  fractionId: number;
}

/**
 * Fraktionsfahrzeuge anlegen – Spalten und Werte wie /sfv im Bestand (ChatEvent.cs): eingeparkt (`inGarage` 1),
 * ohne Besitzer, Kennzeichen leer, 15 l Tank, Alarm und GPS an. Aufrufer übergibt die Transaktion.
 */
export async function insertFractionVehicles(tx: Queryable, s: FractionVehicleSpec, amount: number): Promise<number[]> {
  const ids: number[] = [];
  for (let i = 0; i < amount; i++) {
    const res = await tx.execute(
      'INSERT INTO `character_vehicles` (`id`, `vehicleID`, `ownerCharacterID`, `numberPlate`, `buyTime`, `lastUsed`, `x`, `y`, `z`, `r`, `fuel`, `km`, `door`, `engine`, `primaryColor`, `secondaryColor`, `inGarage`, `garageID`, `fractionID`, `businessID`, `towed`, `alarm`, `gps`, `tuning`, `request`, `sender`, `hasNeon`, `neonRed`, `neonGreen`, `neonBlue`, `colorHeadlights`, `nontradeable`) ' +
        "VALUES (NULL, ?, NULL, '', current_timestamp(), current_timestamp(), '0', '0', '0', '0', '15.00', '0.000', '1', '0', ?, ?, '1', ?, ?, NULL, '0', '1', '1', '0', '0', '0', '0', '0', '0', '0', '0', '0')",
      [s.vehicleId, s.primary, s.secondary, s.garageId, s.fractionId],
    );
    ids.push(res.insertId);
  }
  return ids;
}

/** Garagentyp 5 nimmt alles auf, sonst nur den gleichen Fahrzeugtyp (wie typeFits in vehicles/garage.ts) */
export const garageFits = (garageType: number, vehicleType: number) => garageType === 5 || garageType === vehicleType;

function adminLabel(p: IvPlayer): string {
  const c = characterOf(p);
  return c ? rpLabel(c) : p.accountName ?? `Spieler ${p.id}`;
}

/* ---------- Daten ---------- */

interface FractionRow {
  id: number;
  name: string;
  vehColor: number;
}
interface GarageRow {
  id: number;
  name: string;
  type: number;
  fractionId: number;
  spawns: number;
}
interface ModelRow {
  id: number;
  name: string;
  displayName: string;
  type: number;
  deactivated: boolean;
}

async function fractions(): Promise<FractionRow[]> {
  const rows = await db().query('SELECT `id`, `name`, `vehColor` FROM `fraction` ORDER BY `id`');
  return rows.map((r) => ({ id: Number(r.id), name: String(r.name ?? ''), vehColor: Number(r.vehColor ?? 0) || 0 }));
}

async function fractionGarages(): Promise<GarageRow[]> {
  const rows = await db().query(
    'SELECT g.`id`, g.`garageName`, g.`garageType`, g.`fractionID`, (SELECT COUNT(*) FROM `garages_spawnpoint` s WHERE s.`garageID` = g.`id`) AS `spawns` ' +
      'FROM `garages` g WHERE g.`fractionID` IS NOT NULL AND g.`fractionID` <> 0 ORDER BY g.`garageName`',
  );
  return rows.map((r) => ({ id: Number(r.id), name: String(r.garageName ?? ''), type: Number(r.garageType ?? 0), fractionId: Number(r.fractionID), spawns: Number(r.spawns ?? 0) }));
}

async function models(): Promise<ModelRow[]> {
  const rows = await db().query('SELECT `id`, `vehicleName`, `displayName`, `vehicleType`, `deactivated` FROM `vehicles` ORDER BY `displayName`, `id`');
  return rows.map((r) => ({ id: Number(r.id), name: String(r.vehicleName ?? ''), displayName: String(r.displayName ?? ''), type: Number(r.vehicleType ?? 0), deactivated: Number(r.deactivated) === 1 }));
}

export interface OverviewEntry {
  id: number;
  fractionId: number;
  garageId: number;
  garage: string;
  model: string;
  displayName: string;
  plate: string;
  inGarage: boolean;
  towed: boolean;
  /** gerade als Fahrzeug in der Welt */
  spawned: boolean;
}

export async function overview(): Promise<OverviewEntry[]> {
  const rows = await db().query(
    'SELECT cv.`id`, cv.`fractionID`, cv.`garageID`, cv.`numberPlate`, cv.`inGarage`, cv.`towed`, v.`vehicleName`, v.`displayName`, g.`garageName` ' +
      'FROM `character_vehicles` cv LEFT JOIN `vehicles` v ON v.`id` = cv.`vehicleID` LEFT JOIN `garages` g ON g.`id` = cv.`garageID` ' +
      'WHERE cv.`fractionID` IS NOT NULL AND cv.`fractionID` <> 0 ORDER BY cv.`fractionID`, cv.`id` LIMIT ' +
      OVERVIEW_LIMIT,
  );
  return rows.map((r) => {
    const id = Number(r.id);
    const live = vehicleById(id);
    return {
      id,
      fractionId: Number(r.fractionID),
      garageId: Number(r.garageID ?? 0),
      garage: String(r.garageName ?? ''),
      model: String(r.vehicleName ?? ''),
      displayName: String(r.displayName ?? ''),
      plate: String(r.numberPlate ?? ''),
      inGarage: Number(r.inGarage) === 1,
      towed: Number(r.towed) === 1,
      spawned: !!live && live.exists(),
    };
  });
}

/** Startdaten des Fensters: Auswahllisten aus der Datenbank, Übersicht, Höchstmenge und Löschrecht */
export async function panelData(p: IvPlayer): Promise<string> {
  const [f, g, m, o] = await Promise.all([fractions(), fractionGarages(), models(), overview()]);
  return JSON.stringify({ fractions: f, garages: g, models: m, vehicles: o, max: FV_MAX, colorMax: COLOR_MAX, canDelete: can(p, R.fvDelete) });
}

async function sendOverview(p: IvPlayer): Promise<void> {
  if (!can(p, R.fvPanel)) return;
  p.triggerEvent('fv_setVehicles', JSON.stringify({ vehicles: await overview(), canDelete: can(p, R.fvDelete) }));
}

/* ---------- Aktionen ---------- */

/** Doppelklick/zwei Anfragen gleichzeitig: pro Spieler nur eine Aktion auf einmal */
const busy = new Set<number>();
async function exclusive(p: IvPlayer, fn: () => Promise<string | null>): Promise<string | null> {
  if (busy.has(p.id)) return 'Bitte warte, die letzte Aktion läuft noch.';
  busy.add(p.id);
  try {
    return await fn();
  } finally {
    busy.delete(p.id);
  }
}

/** Fraktionsfahrzeuge setzen. Liefert Fehlertext oder null. */
export async function setVehicles(p: IvPlayer, fractionId: number, garageId: number, vehicleId: number, amount: number, primary: number, secondary: number): Promise<string | null> {
  if (!can(p, R.fvPanel)) return 'Dazu fehlt dir das Recht.';
  if (!Number.isInteger(amount) || amount < 1 || amount > FV_MAX) return `Die Menge muss zwischen 1 und ${FV_MAX} liegen.`;
  if (![primary, secondary].every((c) => Number.isInteger(c) && c >= 0 && c <= COLOR_MAX)) return `Farben müssen zwischen 0 und ${COLOR_MAX} liegen.`;
  return exclusive(p, async () => {
    const [frac] = await db().query('SELECT `id`, `name` FROM `fraction` WHERE `id` = ?', [fractionId]);
    if (!frac) return 'Diese Fraktion existiert nicht.';
    const [garage] = await db().query('SELECT `id`, `garageName`, `garageType`, `fractionID` FROM `garages` WHERE `id` = ?', [garageId]);
    if (!garage) return 'Diese Garage existiert nicht.';
    if (Number(garage.fractionID ?? 0) !== fractionId) return 'Diese Garage gehört nicht zur gewählten Fraktion.';
    const [model] = await db().query('SELECT `id`, `vehicleName`, `displayName`, `vehicleType` FROM `vehicles` WHERE `id` = ?', [vehicleId]);
    if (!model) return 'Dieses Fahrzeugmodell existiert nicht.';
    if (!garageFits(Number(garage.garageType ?? 0), Number(model.vehicleType ?? 0))) return 'Dieser Fahrzeugtyp passt nicht in die gewählte Garage.';
    const ids = await db().transaction((tx) => insertFractionVehicles(tx, { vehicleId, primary, secondary, garageId, fractionId }, amount));
    logAdmin(
      p,
      'Fahrzeuge',
      `${adminLabel(p)} hat ${amount}x ${String(model.displayName)} (${String(model.vehicleName)}, FahrzeugID ${vehicleId}) in die Fraktion ${String(frac.name)} (ID ${fractionId}) gesetzt. Garage: ${String(garage.garageName)} (ID ${garageId}), Farben ${primary}/${secondary}, IDs: ${ids.join(', ')}`,
      true,
      { after: { fractionId, garageId, vehicleId, amount, primary, secondary, ids } },
    );
    return null;
  });
}

/** Fraktionsfahrzeug löschen (inkl. ausgeparktem Fahrzeug in der Welt). Liefert Fehlertext oder null. */
export async function deleteVehicle(p: IvPlayer, id: number): Promise<string | null> {
  if (!can(p, R.fvPanel) || !can(p, R.fvDelete)) return 'Dazu fehlt dir das Recht.';
  return exclusive(p, async () => {
    const [row] = await db().query(
      'SELECT cv.`id`, cv.`fractionID`, cv.`garageID`, cv.`numberPlate`, v.`displayName`, f.`name` AS `fractionName` FROM `character_vehicles` cv ' +
        'LEFT JOIN `vehicles` v ON v.`id` = cv.`vehicleID` LEFT JOIN `fraction` f ON f.`id` = cv.`fractionID` WHERE cv.`id` = ? AND cv.`fractionID` IS NOT NULL AND cv.`fractionID` <> 0',
      [id],
    );
    if (!row) return 'Dieses Fraktionsfahrzeug existiert nicht (mehr).';
    const deleted = await db().transaction(async (tx) => {
      await tx.execute('DELETE FROM `vehicle_inventory` WHERE `vehicle_ID` = ?', [id]);
      await tx.execute('DELETE FROM `camper_inv` WHERE `vehID` = ?', [id]);
      await tx.execute('DELETE FROM `vehicle_key` WHERE `vehicleID` = ?', [id]);
      const res = await tx.execute('DELETE FROM `character_vehicles` WHERE `id` = ? AND `fractionID` IS NOT NULL AND `fractionID` <> 0', [id]);
      return res.affectedRows === 1;
    });
    if (!deleted) return 'Dieses Fraktionsfahrzeug existiert nicht (mehr).';
    const live = vehicleById(id);
    const wasSpawned = !!live && live.exists();
    if (live) despawnAndForget(live);
    logAdmin(
      p,
      'Fahrzeuge',
      `${adminLabel(p)} hat das Fraktionsfahrzeug ${id} (${String(row.displayName ?? '')}, Kennzeichen „${String(row.numberPlate ?? '')}“) der Fraktion ${String(row.fractionName ?? '')} (ID ${Number(row.fractionID)}) gelöscht${wasSpawned ? ' – war ausgeparkt und wurde aus der Welt entfernt' : ''}.`,
      true,
      { before: { vehicleId: id, fractionId: Number(row.fractionID), garageId: Number(row.garageID ?? 0), plate: String(row.numberPlate ?? '') } },
    );
    return null;
  });
}

export function registerFractionVehiclePanel(): void {
  command('/fraktionsfahrzeuge', async ({ p }) => {
    if (!can(p, R.fvPanel)) return notify(p, 'red', 'Fehler', 'Dazu fehlt dir das Recht.');
    p.triggerEvent('window_show', FRACTION_VEHICLES_WINDOW, await panelData(p));
  });
  const id = arg.int(1, 2_147_483_647);
  const answer = async (p: IvPlayer, error: string | null, ok: string) => {
    if (error) notify(p, 'red', 'Fraktionsfahrzeuge', error);
    else notify(p, 'green', 'Fraktionsfahrzeuge', ok);
    try {
      await sendOverview(p);
    } catch (e) {
      log.error('Übersicht laden', e);
    }
  };
  onClient('fv_set', [id, id, id, arg.int(1, FV_MAX), arg.int(0, COLOR_MAX), arg.int(0, COLOR_MAX)] as const, async (p, fractionId, garageId, vehicleId, amount, primary, secondary) =>
    answer(p, await setVehicles(p, fractionId, garageId, vehicleId, amount, primary, secondary), amount === 1 ? 'Fahrzeug gesetzt.' : `${amount} Fahrzeuge gesetzt.`),
  );
  onClient('fv_delete', [id] as const, async (p, vehId) => answer(p, await deleteVehicle(p, vehId), `Fahrzeug ${vehId} gelöscht.`));
  onClient('fv_refresh', [] as const, sendOverview);
}
