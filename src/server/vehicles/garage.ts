import { arg } from '../../shared/validation';
import { characterOf, type Character } from '../character/character';
import { playAnimation } from '../character/animation';
import type { Queryable, Row } from '../core/db';
import { db } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { logTow } from '../core/gamelog';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { addBlip, createWorldPed, removeWorldItem } from '../core/world-entities';
import { world } from '../core/world';
import { fractionBankTransaction } from '../fraction/bank';
import { memberRight } from '../fraction/member-rights';
import { RIGHT_LEADER_GARAGE, RIGHT_TOW_SERVICE } from '../fraction/economy-rights';
import { garageRankOk } from '../fraction/access-rights';
import { onPressE } from '../keypress/press-e';
import { canLockOutside, hasBusinessKey, rentalLookup, rentedToOther } from './access';
import { spawnVehicleFromDb } from './loading';
import { allVehicles, despawnAndForget, vehicleByEntity, vehicleById, type IvVehicle } from './vehicle';
import { STATE_FRACTIONS } from '../../shared/fractions';
import { defineSetting } from '../core/server-settings';
import { scaledSetting, SECONDS_MS } from '../core/tuning';

/**
 * VEH-02 Garagen & Abschleppen: Load/LoadGarages.cs, Handler/Garages/GarageHandler.cs, Objects/Garage.cs,
 * RemoteEvent/Garage/GarageEvent.cs, Einparken aus dem X-Menü (MenuVehicleEvent/MenuInVehicleEvent ParkIn),
 * Abschleppen (menu_veh_tow), Verwahrstelle (PressE + NativeUITowedGarageEvent).
 *
 * SEC-43: garage_getVehicle/garage_parkVehicle nahmen Garage und Fahrzeug-ID vom Client ohne jede Prüfung –
 * man konnte jedes eingeparkte Fahrzeug jedes Spielers an jeder Garage ausparken und jedes Fraktionsfahrzeug
 * von überall einparken. Jetzt: nur an der geöffneten Garage (in Reichweite) und nur Fahrzeuge aus der Liste,
 * die der Bestand dem Spieler dort anzeigte. Ausparken setzt `inGarage` atomar, damit nie zwei Kopien entstehen.
 * Hausgaragen (ID ≥ 1001) hängen sich mit dem Haussystem (WRL) über setHouseGarages ein.
 */
const log = createLogger('garage');
const OPEN_RANGE = 1.5;
/** Fenster bleibt offen: Abfragen nur in der Nähe der Garage, mit Spielraum */
const WINDOW_RANGE = 6;
const PARK_RANGE = 25;
const MENU_RANGE = 15;
/** Phase 3: Einparken per X-Menü nur im Stand (m/s, ≈ 3,6 km/h) */
export const PARK_MAX_SPEED = 1;
const SPAWN_BUSY = 1.5;
const TUNING_GARAGE = 66;
const HOUSE_OFFSET = 1000;
const TOW_FRACTION = 4;
/* 13.12.2026 (Betreiberwunsch): Abschleppdauer, Abholgebühr und Fraktionsanteil live über /settings (Kategorie „Garagen“) */
const GARAGE_CATEGORY = 'Garagen';
const TOW_MS = scaledSetting('garage.towSeconds', 'Abschleppen: Dauer', GARAGE_CATEGORY, SECONDS_MS, 25_000, { min: 3, max: 300 });
const TOW_PRICE = defineSetting({ key: 'garage.impoundFee', label: 'Verwahrstelle: Abholgebühr ($)', category: GARAGE_CATEGORY, type: 'int', default: 5000, min: 1, max: 1_000_000, hint: 'gestohlen verwahrte Fahrzeuge holt der Eigentümer weiter kostenlos ab' });
const TOW_FRACTION_SHARE = defineSetting({ key: 'garage.impoundFractionShare', label: 'Verwahrstelle: Anteil an Fraktion 4 je Abholung ($)', category: GARAGE_CATEGORY, type: 'int', default: 500, min: 0, max: 1_000_000, hint: '0 = kein Anteil' });
/** Verwahrstelle (PressEEvent, 2,5 m). Der zweite „Verwahrstelle“-Punkt in Paleto ist die Business-Warenabholung (business/index.ts). */
export const IMPOUNDS: Vec3[] = [{ x: -351.81357, y: -56.9197, z: 54.42265 }];

export interface SpawnPoint {
  x: number;
  y: number;
  z: number;
  r: number;
}
export interface Garage {
  id: number;
  x: number;
  y: number;
  z: number;
  r: number;
  name: string;
  /** 0 Auto, 1 LKW, 2 Boot, 3 Heli, 4 Flugzeug, 5 alles */
  type: number;
  fractionId: number;
  fractionGarage: boolean;
  invisible: boolean;
  ped: string;
  spawns: SpawnPoint[];
}
export interface GarageVehicle {
  id: number;
  displayName: string;
  plate: string;
  note: string;
}

/** Hausgaragen (WRL): Position, Stellplätze, Limit und Liste kommen vom Haussystem */
export interface HouseGarage {
  houseId: number;
  position: Vec3;
  spawns: SpawnPoint[];
  vehLimit: number;
  parkedVehicles(c: Character): Promise<GarageVehicle[]>;
  canOpen(c: Character): boolean;
  /** Gesamtprüfung 13.12.2026: gehört der Charakter (Eigentümer/Schlüsselinhaber) aktuell zum Haushalt dieses Hauses? */
  isResident?(characterId: number): boolean;
}
let houseGarages: () => Iterable<HouseGarage> = () => [];
export function setHouseGarages(fn: () => Iterable<HouseGarage>): void {
  houseGarages = fn;
}
const houseGarage = (garageId: number) => [...houseGarages()].find((h) => h.houseId + HOUSE_OFFSET === garageId);


const garages = new Map<number, Garage>();
/** Account → zuletzt geöffnete Garage */
const openGarage = new Map<number, number>();

export function setGarages(list: Garage[]): void {
  garages.clear();
  for (const g of list) garages.set(g.id, g);
}
export const garageById = (id: number) => garages.get(id);
/** STARTER 17.12.2026: alle geladenen Garagen (Startpaket: nächste öffentliche Garage am Einreise-Spawn) */
export const allGarages = (): IterableIterator<Garage> => garages.values();

function garageFromRow(r: Row, spawnRows: readonly Row[]): Garage {
  const fractionId = Number(r.fractionID ?? 0) || 0;
  return {
    id: Number(r.id),
    x: Number(r.x),
    y: Number(r.y),
    z: Number(r.z),
    r: Number(r.r),
    name: String(r.garageName ?? ''),
    type: Number(r.garageType ?? 0),
    fractionId,
    fractionGarage: fractionId !== 0,
    invisible: Number(r.invisible) === 1,
    ped: String(r.ped ?? 's_m_y_airworker'),
    spawns: spawnRows.filter((s) => Number(s.garageID) === Number(r.id)).map((s) => ({ x: Number(s.x), y: Number(s.y), z: Number(s.z), r: Number(s.r) })),
  };
}

/** Garage-ID → Ped und Blip (13.12.2026: zum Verschieben/Entfernen per Bau-Befehl ohne Neustart) */
const garageWorld = new Map<number, { ped: number; blip: number | null }>();
function spawnGarageWorld(g: Garage): void {
  const ped = createWorldPed(GetHashKey(g.ped), g, g.r, 'Garagen');
  const blip = !g.fractionGarage && !g.invisible ? addBlip(524, g, 1.0, 37, 'Öffentliche Garage', 255, true, 'garages') : null;
  garageWorld.set(g.id, { ped, blip });
}

export async function loadGarages(q: Queryable): Promise<void> {
  const [rows, spawnRows] = await Promise.all([q.query('SELECT * FROM `garages`'), q.query('SELECT * FROM `garages_spawnpoint`')]);
  const list: Garage[] = rows.map((r) => garageFromRow(r, spawnRows));
  setGarages(list);
  for (const g of list) spawnGarageWorld(g);
  log.info(`Garagen geladen (${list.length}), Stellplätze (${spawnRows.length})`);
}

/**
 * 13.12.2026 (Bau-Befehle ohne Neustart): eine Garage samt Stellplätzen neu aus der Datenbank laden – nach Anlegen,
 * Verschieben, neuem Stellplatz oder Löschen. Ped und Blip werden ersetzt; fehlt die Zeile, ist die Garage entfernt.
 */
export async function reloadGarage(q: Queryable, id: number): Promise<void> {
  const old = garageWorld.get(id);
  garageWorld.delete(id);
  if (old) {
    if (DoesEntityExist(old.ped)) DeleteEntity(old.ped);
    if (old.blip !== null) removeWorldItem(old.blip);
  }
  const [r] = await q.query('SELECT * FROM `garages` WHERE `id` = ?', [id]);
  if (!r) {
    garages.delete(id);
    return;
  }
  const g = garageFromRow(r, await q.query('SELECT * FROM `garages_spawnpoint` WHERE `garageID` = ?', [id]));
  garages.set(id, g);
  spawnGarageWorld(g);
}

/* ---------- Zugang (PressEEvent: GARAGE) ---------- */
const SPECIAL_NAMES = ['swat', 'hrt', 'special forces', 'secret service'];
export function canOpenGarage(c: Character, g: Garage): boolean {
  const name = g.name.toLowerCase();
  const special = SPECIAL_NAMES.some((n) => name.includes(n));
  // RANKACCESS 19.12.2026: Fraktionsgaragen im öffentlichen Dienst erst ab der Rangschwelle (Vorgabe Rang 1, Leitung änderbar)
  if (g.fractionGarage && !garageRankOk(c)) return false;
  if (g.fractionGarage && c.fractionId !== g.fractionId) {
    const unitGarage = STATE_FRACTIONS.includes(g.fractionId);
    // FRAKRECHTE 16.12.2026: bisher Rang 10+ → Recht leaderGarage der eigenen Fraktion (Vorgabe 10)
    const crossAccess = STATE_FRACTIONS.includes(c.fractionId) && (c.specialduty || memberRight(c, RIGHT_LEADER_GARAGE));
    if (!unitGarage || !crossAccess || !special) return false;
  }
  // FRAKRECHTE 16.12.2026: Rang 10+ → Recht leaderGarage; Spezialdienst (GTF) und Chef-Rollen bleiben eigene Zugänge
  if (name.includes('leader')) return c.fractionId === g.fractionId && memberRight(c, RIGHT_LEADER_GARAGE);
  if (special) return (c.gtf && c.specialduty) || memberRight(c, RIGHT_LEADER_GARAGE) || c.swatchief || c.hrtchief || c.sfchief || c.secrservchief;
  return true;
}

/* ---------- Listen (Objects/Garage.requestData, garage_requestGarageData) ---------- */
const LIST_COLS = 'SELECT cv.`id`, cv.`numberPlate`, cv.`note`, v.`displayName` FROM `character_vehicles` cv ';
const JOIN_VEH = 'INNER JOIN `vehicles` v ON cv.`vehicleID` = v.`id` ';
const PARKED = 'AND cv.`garageID` = ? AND cv.`inGarage` = 1 AND cv.`towed` = 0';
const toEntry = (r: Row): GarageVehicle => ({ id: Number(r.id), displayName: String(r.displayName ?? ''), plate: String(r.numberPlate ?? ''), note: r.note == null ? '' : String(r.note) });

function merge(into: GarageVehicle[], rows: Row[]): void {
  for (const r of rows) if (!into.some((x) => x.id === Number(r.id))) into.push(toEntry(r));
}

/** Ausparken-Liste */
export async function parkedList(c: Character, garageId: number): Promise<GarageVehicle[]> {
  const q = db();
  const h = garageId > HOUSE_OFFSET ? houseGarage(garageId) : undefined;
  if (h) return h.parkedVehicles(c);
  const g = garages.get(garageId);
  if (!g) return [];
  const out: GarageVehicle[] = [];
  if (g.fractionGarage) {
    merge(out, await q.query(`${LIST_COLS}${JOIN_VEH}WHERE cv.\`fractionID\` = ? ${PARKED} AND cv.\`tuning\` = 0`, [g.fractionId, g.id]));
    return out;
  }
  const tuning = g.id === TUNING_GARAGE;
  const tf = tuning ? ' AND cv.`tuning` = 0' : '';
  // BUG-53: in der Tuning-Garage sah ein Zivilist (Fraktion 0) alle Privatfahrzeuge dort, weil auch nach fractionID = 0 gesucht wurde
  if (tuning && c.fractionId > 0) merge(out, await q.query(`${LIST_COLS}${JOIN_VEH}WHERE cv.\`fractionID\` = ? ${PARKED} AND cv.\`tuning\` = 0`, [c.fractionId, g.id]));
  merge(out, await q.query(`${LIST_COLS}${JOIN_VEH}WHERE cv.\`ownerCharacterID\` = ? ${PARKED}${tf}`, [c.characterId, g.id]));
  merge(out, await q.query(`${LIST_COLS}INNER JOIN \`vehicle_key\` k ON cv.\`id\` = k.\`vehicleID\` ${JOIN_VEH}WHERE k.\`characterID\` = ? ${PARKED}${tf}`, [c.characterId, g.id]));
  if (c.inBusiness) merge(out, await q.query(`${LIST_COLS}${JOIN_VEH}WHERE cv.\`businessID\` = ? ${PARKED} AND cv.\`tuning\` = 0`, [c.businessId, g.id]));
  return out;
}

const entryOf = (v: IvVehicle): GarageVehicle => ({ id: v.id, displayName: v.displayName, plate: v.plate, note: v.note ?? '' });
const typeFits = (garageType: number, v: IvVehicle) => garageType === 5 || garageType === v.vehicleType;

/** Einparken-Liste: ausgeparkte Fahrzeuge in 25 m um den Spieler */
export function parkableList(p: IvPlayer, c: Character, garageId: number): GarageVehicle[] {
  const near = [...allVehicles()].filter((v) => v.id >= 0 && v.exists() && /* Bestand: adminVEH nie einparken */ p.distanceTo(v.position()) <= PARK_RANGE);
  if (garageId > HOUSE_OFFSET) {
    // Hausgarage: nur Autos (vehicleType 0); 19 m wie im Bestand
    return near
      .filter((v) => p.distanceTo(v.position()) <= 19 && v.vehicleType === 0)
      .filter((v) => v.ownerCharacterId === c.characterId || hasBusinessKey(c, v) || v.keys.has(c.characterId))
      .map(entryOf);
  }
  const g = garages.get(garageId);
  if (!g) return [];
  if (g.fractionGarage) return near.filter((v) => v.fractionId === g.fractionId).map(entryOf);
  return near
    .filter((v) => (v.ownerCharacterId === c.characterId || hasBusinessKey(c, v) || v.keys.has(c.characterId)) && typeFits(g.type, v))
    .map(entryOf);
}

/* ---------- Sperre je Fahrzeug (12.12.2026) ---------- */
/**
 * 12.12.2026: Einparken, Abschleppen, Ausparken und Verwahrstelle desselben Fahrzeugs schließen sich gegenseitig aus.
 * Zwischen Prüfung und Despawn/UPDATE liegen awaits – parallel liefen sonst z. B. Einparken und Abschleppen beide durch.
 */
const vehicleBusy = new Set<number>();
/**
 * Führt fn unter der Sperre der Fahrzeug-ID aus; ist sie belegt, Meldung und undefined.
 * 12.12.2026: exportiert (Mietwagen/Fahrzeugdiebstahl nutzen dieselbe Sperre); p = null für Server-Abläufe ohne Spieler.
 */
export async function withVehicleLock<T>(p: IvPlayer | null, vehId: number, title: string, fn: () => Promise<T>): Promise<T | undefined> {
  if (vehicleBusy.has(vehId)) {
    if (p) notify(p, 'red', title, 'Mit diesem Fahrzeug passiert gerade schon etwas – versuche es gleich erneut.');
    return undefined;
  }
  vehicleBusy.add(vehId);
  try {
    return await fn();
  } finally {
    vehicleBusy.delete(vehId);
  }
}
/** Ist das Fahrzeug noch dieselbe registrierte Instanz (nicht inzwischen eingeparkt/abgeschleppt)? Nach awaits erneut prüfen */
export const stillSpawned = (v: IvVehicle) => vehicleById(v.id) === v;

/* ---------- Ausparken ---------- */
export function freeSpawn(spawns: SpawnPoint[]): SpawnPoint | undefined {
  const ents = (GetAllVehicles() as number[]) ?? [];
  return spawns.find((s) =>
    ents.every((e) => {
      const [x, y, z] = GetEntityCoords(e);
      return Math.hypot(x! - s.x, y! - s.y, z! - s.z) > SPAWN_BUSY;
    }),
  );
}

/**
 * Audit 12.12.2026: evtl. noch vorhandene Kopie entfernen, deren Behälter-Schreibvorgänge abwarten, dann aus der DB
 * spawnen. Fehler werden abgefangen (null), damit Aufrufer Zustand und Geld zurücksetzen können.
 */
async function respawnFromDb(vehId: number, spot: SpawnPoint): Promise<IvVehicle | null> {
  try {
    const old = vehicleById(vehId);
    if (old) {
      despawnAndForget(old);
      await old.flushStorage();
    }
    return await spawnVehicleFromDb(db(), vehId, spot);
  } catch (e) {
    log.error(`Fahrzeug ${vehId} spawnen`, e);
    return null;
  }
}

async function takeOut(p: IvPlayer, vehId: number, spawns: SpawnPoint[]): Promise<boolean> {
  return (await withVehicleLock(p, vehId, 'Garage', () => takeOutLocked(p, vehId, spawns))) ?? false;
}

async function takeOutLocked(p: IvPlayer, vehId: number, spawns: SpawnPoint[]): Promise<boolean> {
  const spot = freeSpawn(spawns);
  if (!spot) {
    notify(p, 'red', 'Garage', 'Es ist kein Parkplatz frei!');
    return false;
  }
  // isParked + UPDATE in einem Schritt: verhindert doppeltes Ausparken (Doppelklick, zwei Spieler)
  const res = await db().execute('UPDATE `character_vehicles` SET `inGarage` = 0, `x` = ?, `y` = ?, `z` = ?, `r` = ? WHERE `id` = ? AND `inGarage` = 1 AND `towed` = 0', [spot.x, spot.y, spot.z, spot.r, vehId]);
  if (res.affectedRows !== 1) return false;
  // Audit 12.12.2026: Fehler beim Laden/Spawnen abfangen und den Garagenzustand zurücksetzen
  const v = await respawnFromDb(vehId, spot);
  if (!v) {
    await db().execute('UPDATE `character_vehicles` SET `inGarage` = 1 WHERE `id` = ?', [vehId]).catch((e) => log.error(`Ausparken ${vehId}: Zurücksetzen`, e));
    notify(p, 'red', 'Garage', 'Das Fahrzeug konnte nicht ausgeparkt werden!');
    return false;
  }
  notify(p, 'green', 'Garage', 'Das Fahrzeug wurde ausgeparkt!');
  return true;
}

/**
 * 12.12.2026 (Mietwagen-Flotte): eingeparktes Fahrzeug ohne Garagenfenster an einen freien Stellplatz holen – gleiche
 * Sperre und gleiche atomare inGarage-Prüfung wie beim Ausparken, ohne Meldungen (der Aufrufer meldet selbst).
 * Liefert das Fahrzeug, 'busy' (Sperre belegt), 'noSpot' (kein Platz frei) oder null (nicht eingeparkt/Spawn-Fehler).
 */
export async function takeOutSilently(vehId: number, spawns: SpawnPoint[]): Promise<IvVehicle | 'busy' | 'noSpot' | null> {
  const res = await withVehicleLock(null, vehId, 'Garage', async (): Promise<IvVehicle | 'noSpot' | null> => {
    const spot = freeSpawn(spawns);
    if (!spot) return 'noSpot';
    const upd = await db().execute('UPDATE `character_vehicles` SET `inGarage` = 0, `x` = ?, `y` = ?, `z` = ?, `r` = ? WHERE `id` = ? AND `inGarage` = 1 AND `towed` = 0', [spot.x, spot.y, spot.z, spot.r, vehId]);
    if (upd.affectedRows !== 1) return null;
    const v = await respawnFromDb(vehId, spot);
    if (!v) {
      await db().execute('UPDATE `character_vehicles` SET `inGarage` = 1 WHERE `id` = ?', [vehId]).catch((e) => log.error(`Ausparken ${vehId}: Zurücksetzen`, e));
      return null;
    }
    return v;
  });
  return res === undefined ? 'busy' : res;
}

/**
 * 12.12.2026 (Mietwagen-Flotte): Fahrzeug ohne Spieler in seine bisherige Garage zurückstellen (garageID bleibt).
 * Ablauf wie Einparken: speichern, despawnen, Behälter abschließen, dann inGarage = 1. false = gesperrt/schon weg.
 */
export async function returnToGarage(v: IvVehicle): Promise<boolean> {
  const res = await withVehicleLock(null, v.id, 'Garage', async () => {
    if (!stillSpawned(v)) return false;
    await Promise.all([v.saveSync(), v.savePosition(false), v.saveStats()]).catch((e) => log.error(`Fahrzeug ${v.id} speichern`, e));
    if (!stillSpawned(v)) return false;
    despawnAndForget(v);
    await v.flushStorage();
    await db().execute('UPDATE `character_vehicles` SET `inGarage` = 1 WHERE `id` = ?', [v.id]);
    return true;
  });
  return res === true;
}

export async function getVehicle(p: IvPlayer, c: Character, garageId: number, vehId: number): Promise<boolean> {
  if (!nearOpenGarage(p, c, garageId)) return false;
  if (!(await parkedList(c, garageId)).some((x) => x.id === vehId)) return false;
  // Gesamtprüfung 13.12.2026: Die Hausgaragen-Liste zeigt alle dort geparkten Fahrzeuge (Bestand). Ausparken jetzt
  // nur mit Recht am Fahrzeug – sonst konnte z. B. ein neuer Hausbesitzer die Autos des Vorbesitzers mitnehmen.
  if (garageId > HOUSE_OFFSET && !(await mayTakeOutFromHouse(c, vehId, houseGarage(garageId)))) {
    notify(p, 'red', 'Garage', 'Du hast keinen Schlüssel für dieses Fahrzeug!');
    return false;
  }
  const spawns =garageId > HOUSE_OFFSET ? houseGarage(garageId)?.spawns : garages.get(garageId)?.spawns;
  return takeOut(p, vehId, spawns ?? []);
}

/* ---------- Einparken (GarageEvent.garage_parkVehicle) ---------- */
export async function park(p: IvPlayer, v: IvVehicle, garageId: number): Promise<void> {
  await withVehicleLock(p, v.id, 'Garage', async () => {
    if (!stillSpawned(v)) return; // 12.12.2026: inzwischen abgeschleppt/eingeparkt
    await Promise.all([v.saveSync(), v.savePosition(false), v.saveStats()]).catch((e) => log.error(`Fahrzeug ${v.id} speichern`, e));
    if (!stillSpawned(v)) return; // 12.12.2026: nach dem await erneut prüfen
    despawnAndForget(v);
    // Audit 12.12.2026: Behälter-Schreibvorgänge abschließen, bevor das Fahrzeug als eingeparkt gilt (Ausparken lädt neu)
    await v.flushStorage();
    await db().execute('UPDATE `character_vehicles` SET `inGarage` = 1, `garageID` = ? WHERE `id` = ?', [garageId, v.id]);
    notify(p, 'green', 'Garage', 'Das Fahrzeug wurde eingeparkt!');
  });
}

async function parkChecked(p: IvPlayer, c: Character, garageId: number, v: IvVehicle): Promise<void> {
  if (rentedToOther(c, v)) {
    // 12.12.2026: vermieteter Firmenwagen – nur der Mieter darf ihn einparken (sonst Kaution an die Firma)
    notify(p, 'red', 'Garage', 'Fahrzeug ist vermietet');
    return;
  }
  if (garageId > HOUSE_OFFSET) {
    const h = houseGarage(garageId);
    if (!h || !h.canOpen(c)) return;
    // Gesamtprüfung 13.12.2026: Zählung und Einparken je Hausgarage unter einer gemeinsamen Sperre – zwei
    // gleichzeitige Einparkvorgänge sahen sonst beide noch einen freien Platz und überschritten das Limit.
    await withHouseGarageLock(garageId, async () => {
      if (!h.canOpen(c)) return; // nach dem Warten erneut prüfen (Eigentümerwechsel)
      // Gesamtprüfung 13.12.2026: das Fahrzeug selbst nicht mitzählen – ausgeparkt behält es seine garageID, und der
      // Bestand nahm Fahrzeuge aus dieser Hausgarage (inHouseVehicles) von der Prüfung aus. Sonst „Garage voll“ beim
      // Zurückparken des eigenen Autos.
      const [{ n } = { n: 0 }] = await db().query('SELECT COUNT(*) AS n FROM `character_vehicles` WHERE `garageID` = ? AND `id` <> ?', [garageId, v.id]);
      if (Number(n) >= h.vehLimit) {
        notify(p, 'red', 'Parken', 'Die Garage ist voll!');
        return;
      }
      if (v.ownerCharacterId === 0) return;
      await parkAllowed(p, c, garageId, v);
    });
    return;
  } else {
    if (garageId === TUNING_GARAGE) {
      notify(p, 'red', 'Parken', 'Du kannst hier nichts einparken');
      return;
    }
    if (!garages.has(garageId)) {
      notify(p, 'red', 'Garage', 'Ungültige Garage!');
      return;
    }
  }
  await parkAllowed(p, c, garageId, v);
}

/** Letzter Schritt von parkChecked (Recht am Fahrzeug, Mieter, Einparken) – für Haus- und öffentliche Garagen gleich */
async function parkAllowed(p: IvPlayer, c: Character, garageId: number, v: IvVehicle): Promise<void> {
  if (v.ownerCharacterId !== 0 && v.ownerCharacterId !== c.characterId && !hasBusinessKey(c, v) && !v.keys.has(c.characterId)) return;
  // 12.12.2026: Mieter parkt selbst ein – Mietende gilt dann nicht als Entfernen durch Dritte
  if (rentalLookup().renterOf(v.id) === c.characterId) rentalLookup().parkedByRenter(v.id);
  await park(p, v, garageId);
}

/* ---------- Hausgaragen: Sperre, Ausparkrecht, Eigentümerwechsel (Gesamtprüfung 13.12.2026) ---------- */
/** Warteschlange je Hausgarage: Einparken (Zählung + UPDATE) und Umsetzen beim Eigentümerwechsel laufen nacheinander */
const houseGarageQueue = new Map<number, Promise<unknown>>();
async function withHouseGarageLock<T>(garageId: number, fn: () => Promise<T>): Promise<T> {
  const prev = houseGarageQueue.get(garageId) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.catch(() => undefined);
  houseGarageQueue.set(garageId, tail);
  try {
    return await run;
  } finally {
    if (houseGarageQueue.get(garageId) === tail) houseGarageQueue.delete(garageId);
  }
}

/**
 * Gesamtprüfung 13.12.2026: Darf c dieses Fahrzeug aus einer Hausgarage holen? Wie in öffentlichen Garagen: Eigentümer,
 * Fahrzeugschlüssel, Firmenfahrzeug der eigenen Firma (im Firmendienst) oder Fahrzeug der eigenen Fraktion.
 */
async function mayTakeOutFromHouse(c: Character, vehId: number, hg?: HouseGarage): Promise<boolean> {
  const [r] = await db().query(
    'SELECT cv.`ownerCharacterID` AS owner, cv.`fractionID` AS fraction, cv.`businessID` AS business, EXISTS(SELECT 1 FROM `vehicle_key` k WHERE k.`vehicleID` = cv.`id` AND k.`characterID` = ?) AS hasKey FROM `character_vehicles` cv WHERE cv.`id` = ? LIMIT 1',
    [c.characterId, vehId],
  );
  if (!r) return false;
  const owner = Number(r.owner ?? 0);
  const fraction = Number(r.fraction ?? 0);
  const business = Number(r.business ?? 0);
  if (owner > 0 && owner === c.characterId) return true;
  // Gesamtprüfung 13.12.2026: wie im Bestand dürfen Haushaltsmitglieder (Eigentümer + Hausschlüssel) die Autos des
  // Haushalts ausparken – gesperrt sind nur Fahrzeuge Haushaltsfremder (z. B. des Vorbesitzers).
  if (owner > 0 && hg?.isResident?.(owner)) return true;
  if (Number(r.hasKey ?? 0) > 0) return true;
  if (c.inBusiness && business > 0 && business === c.businessId) return true;
  return fraction > 0 && fraction === c.fractionId;
}

/** Nächste öffentliche Autogarage (keine Fraktions-/Tuning-/unsichtbare Garage, Typ Auto oder alles, mit Stellplätzen) */
function nearestPublicCarGarage(near: Vec3): Garage | undefined {
  let best: Garage | undefined;
  let dist = Infinity;
  for (const g of garages.values()) {
    if (g.fractionGarage || g.invisible || g.id === TUNING_GARAGE || g.spawns.length === 0 || (g.type !== 0 && g.type !== 5)) continue;
    const d = Math.hypot(g.x - near.x, g.y - near.y);
    if (d < dist) {
      best = g;
      dist = d;
    }
  }
  return best;
}

/**
 * Gesamtprüfung 13.12.2026: Beim Eigentümerwechsel eines Hauses blieben Fahrzeuge Dritter (Vorbesitzer, Mieter,
 * Schlüsselinhaber) in der Hausgarage stehen; der neue Besitzer konnte sie ausparken und sie belegten seine Plätze.
 * Sie werden in die nächste öffentliche Autogarage umgesetzt – nur `garageID` ändert sich (eingeparkt bleibt
 * eingeparkt, ausgeparkt bzw. verwahrt bleibt es ebenso, nichts wird gelöscht). Fahrzeuge des neuen Besitzers
 * (keepOwnerId; 0 = Staat → alle) bleiben. Liefert Zielgarage und betroffene Eigentümer; null, wenn nichts umzusetzen war
 * oder keine öffentliche Autogarage geladen ist (dann bleibt alles unverändert, Fehlerlog).
 */
export async function relocateForeignHouseGarageVehicles(houseId: number, keepOwnerId: number, near: Vec3): Promise<{ garage: Garage; owners: number[] } | null> {
  const garageId = houseId + HOUSE_OFFSET;
  return withHouseGarageLock(garageId, async () => {
    const where = '`garageID` = ? AND (`ownerCharacterID` IS NULL OR `ownerCharacterID` <> ?)';
    const rows = await db().query(`SELECT \`id\`, \`ownerCharacterID\` FROM \`character_vehicles\` WHERE ${where}`, [garageId, keepOwnerId]);
    if (rows.length === 0) return null;
    const target = nearestPublicCarGarage(near);
    if (!target) {
      log.error(`Hausgarage ${garageId}: ${rows.length} fremde Fahrzeuge, aber keine öffentliche Autogarage zum Umsetzen geladen`);
      return null;
    }
    await db().execute(`UPDATE \`character_vehicles\` SET \`garageID\` = ? WHERE ${where}`, [target.id, garageId, keepOwnerId]);
    const owners = [...new Set(rows.map((r) => Number(r.ownerCharacterID ?? 0)).filter((id) => id > 0))];
    log.info(`Hausgarage ${garageId}: ${rows.length} Fahrzeug(e) (${rows.map((r) => r.id).join(', ')}) nach Eigentümerwechsel in Garage ${target.id} „${target.name}“ umgesetzt`);
    return { garage: target, owners };
  });
}

export async function parkFromWindow(p: IvPlayer, c: Character, garageId: number, vehId: number): Promise<void> {
  if (!nearOpenGarage(p, c, garageId)) return;
  if (!parkableList(p, c, garageId).some((x) => x.id === vehId)) return;
  const v = vehicleById(vehId);
  if (v) await parkChecked(p, c, garageId, v);
}

/** menu_veh_ParkIn / menu_in_veh_ParkIn */
export async function parkFromMenu(p: IvPlayer, c: Character, v: IvVehicle, inside: boolean): Promise<void> {
  // Phase 3 (Betreiberwunsch 12.12.2026): von außen nur zu Fuß, von innen nur im stehenden Fahrzeug – kein Einparken im
  // Vorbeifahren und kein Einparken fremder Fahrzeuge aus dem eigenen Wagen heraus.
  if (!inside && GetVehiclePedIsIn(p.ped, false) !== 0) {
    notify(p, 'red', 'Garage', 'Steig zuerst aus, um dieses Fahrzeug einzuparken!');
    return;
  }
  if (v.entity && GetEntitySpeed(v.entity) > PARK_MAX_SPEED) {
    notify(p, 'red', 'Garage', 'Das Fahrzeug muss stehen, um eingeparkt zu werden!');
    return;
  }
  const pos = p.position;
  let garage: Garage | undefined;
  for (const g of garages.values()) {
    if (Math.hypot(pos.x - g.x, pos.y - g.y, pos.z - g.z) <= PARK_RANGE) {
      garage = g;
      break;
    }
  }
  // BUG-63: Bestand nahm das erste Haus in 25 m – in Wohngebieten oft das Nachbarhaus, dessen Garage man nicht öffnen kann
  const house = garage ? undefined : [...houseGarages()].filter((h) => h.canOpen(c) && p.distanceTo(h.position) <= PARK_RANGE).sort((a, b) => p.distanceTo(a.position) - p.distanceTo(b.position))[0];
  if (!garage && !house) {
    notify(p, 'red', 'Garage', 'Keine Garage in der Nähe!');
    return;
  }
  // Auch das Fahrzeug selbst muss an der Garage stehen (nicht nur der Spieler)
  const at = garage ? { x: garage.x, y: garage.y, z: garage.z } : house!.position;
  const vp = v.position();
  if (Math.hypot(vp.x - at.x, vp.y - at.y, vp.z - at.z) > PARK_RANGE) {
    notify(p, 'red', 'Garage', 'Das Fahrzeug steht zu weit von der Garage entfernt!');
    return;
  }
  if (rentedToOther(c, v)) {
    notify(p, 'red', 'Garage', 'Fahrzeug ist vermietet'); // 12.12.2026
    return;
  }
  if (!canLockOutside(c, v)) {
    notify(p, 'red', 'Garage', 'Du hast keinen Schlüssel für dieses Fahrzeug!');
    return;
  }
  if (v.fractionId !== 0) {
    if (!garage || !garage.fractionGarage || garage.fractionId !== v.fractionId) {
      notify(p, 'red', 'Garage', 'Fraktionsfahrzeuge müssen in der eigenen Fraktionsgarage geparkt werden!');
      return;
    }
  } else if (garage?.fractionGarage) {
    notify(p, 'red', 'Garage', 'Dies ist eine Fraktionsgarage!');
    return;
  }
  const garageType = garage ? garage.type : 0;
  if (!typeFits(garageType, v)) {
    notify(p, 'red', 'Garage', inside ? 'Dieser Fahrzeugtyp passt hier nicht rein!' : 'Dieses Fahrzeug passt nicht in diese Garage!');
    return;
  }
  await parkChecked(p, c, garage ? garage.id : house!.houseId + HOUSE_OFFSET, v);
}

function nearOpenGarage(p: IvPlayer, c: Character, garageId: number): boolean {
  if (openGarage.get(c.accountId) !== garageId) return false;
  const pos = garageId > HOUSE_OFFSET ? houseGarage(garageId)?.position : garages.get(garageId);
  return !!pos && p.distanceTo(pos) <= WINDOW_RANGE + (garageId > HOUSE_OFFSET ? PARK_RANGE : 0);
}

/** Fenster öffnen (PressE bzw. Haussystem) */
export async function openGarageWindow(p: IvPlayer, c: Character, garageId: number): Promise<void> {
  openGarage.set(c.accountId, garageId);
  p.triggerEvent('window_show', 'Garage', JSON.stringify({ garageID: garageId, vehicles: await parkedList(c, garageId) }));
  p.triggerEvent('mouse_set', true);
}

/* ---------- Abschleppen (menu_veh_tow) ---------- */
export function tow(p: IvPlayer, c: Character, v: IvVehicle): void {
  // SEC-43: Bestand prüfte das nur im Client-Menü. FRAKRECHTE 16.12.2026: Rang 3+ → Recht towService (Vorgabe 3)
  if (c.fractionId !== TOW_FRACTION) return;
  if (!memberRight(c, RIGHT_TOW_SERVICE)) {
    notify(p, 'red', 'Garage', 'Du darfst noch nicht abschleppen (Rang oder Recht fehlt).'); // Menüpunkt sehen jetzt alle DMV-Mitglieder
    return;
  }
  if (rentedToOther(c, v)) {
    notify(p, 'red', 'Garage', 'Fahrzeug ist vermietet'); // 12.12.2026: vermieteter Firmenwagen nicht abschleppbar
    return;
  }
  if (c.itemUse) return;
  c.itemUse = true;
  const towMs = TOW_MS();
  playAnimation(c, 'amb@medic@standing@timeofdeath@base', 'base', { flag: 49, duration: towMs, progressbar: true, freeze: true });
  setTimeout(() => {
    void (async () => {
      try {
        if (c.dead || !stillSpawned(v) || !v.exists()) return;
        await withVehicleLock(p, v.id, 'Garage', async () => {
          if (rentedToOther(c, v)) return; // 12.12.2026: nach der Wartezeit erneut prüfen
          if (rentalLookup().renterOf(v.id) === c.characterId) rentalLookup().parkedByRenter(v.id); // Mieter schleppt selbst ab
          if (!(await impoundLocked(v))) return;
          notify(p, 'red', 'Garage', 'Das Fahrzeug wurde abgeschleppt!');
          logTow(c.characterId, v.id);
        });
      } catch (e) {
        log.error(`Abschleppen ${v.id}`, e);
      } finally {
        p.triggerEvent('player_itemUse', false);
        c.itemUse = false;
        p.triggerEvent('progress_visible', false);
      }
    })();
  }, towMs);
}

/**
 * Abschleppen in die Verwahrstelle (Kern von menu_veh_tow, 12.12.2026 herausgelöst). Läuft unter der Fahrzeugsperre
 * des Aufrufers; false = inzwischen eingeparkt/abgeschleppt (nichts geändert).
 */
async function impoundLocked(v: IvVehicle, stolen = false): Promise<boolean> {
  if (!stillSpawned(v)) return false; // 12.12.2026: unter der Sperre erneut prüfen
  // 13.12.2026: gestohlen? (verlassen nach dem Diebstahl oder vom Abschleppdienst während des Diebstahls abgeschleppt)
  const wasStolen = stolen || stolenCheck(v);
  await Promise.all([v.saveSync(), v.savePosition(false), v.saveStats()]);
  if (!stillSpawned(v)) return false; // 12.12.2026: nach dem await erneut prüfen (parallel eingeparkt o. Ä.)
  despawnAndForget(v);
  await v.flushStorage(); // Audit 12.12.2026: Behälter-Schreibvorgänge vor towed = 1 abschließen
  if (v.sender) {
    v.sender = false;
    await db().execute('UPDATE `character_vehicles` SET `sender` = 0 WHERE `id` = ?', [v.id]);
  }
  const stolenOwner = wasStolen && v.ownerCharacterId !== 0 ? v.ownerCharacterId : null;
  await db().execute('UPDATE `character_vehicles` SET `inGarage` = 1, `towed` = 1 WHERE `id` = ?', [v.id]);
  // 13.12.2026: Markierung dauerhaft (V046), damit sie einen Neustart übersteht; Fehler (Spalte fehlt) nur protokollieren
  await db()
    .execute('UPDATE `character_vehicles` SET `stolenImpoundOwner` = ? WHERE `id` = ?', [stolenOwner, v.id])
    .catch((e) => log.error(`Verwahrstelle ${v.id}: Diebstahl-Markierung nicht gespeichert`, e));
  if (stolenOwner !== null) stolenImpound.set(v.id, stolenOwner);
  else stolenImpound.delete(v.id);
  return true;
}

/**
 * 12.12.2026 (Fahrzeugdiebstahl): verlassenes gestohlenes Spielerfahrzeug ohne Abschleppdienst in die Verwahrstelle –
 * der Eigentümer holt es dort wie jedes abgeschleppte Fahrzeug ab. true = abgeschleppt.
 * 13.12.2026: `stolen` = Diebstahl (Gebühr entfällt für den Eigentümer, siehe stolenImpound).
 */
export async function impoundVehicle(v: IvVehicle, stolen = false): Promise<boolean> {
  try {
    return (await withVehicleLock(null, v.id, 'Garage', () => impoundLocked(v, stolen))) === true;
  } catch (e) {
    log.error(`Verwahrstelle ${v.id}`, e);
    return false;
  }
}

/* ---------- Verwahrstelle ---------- */
/**
 * 13.12.2026 (Betreiberwunsch): Fahrzeuge, die wegen/nach einem Diebstahl in die Verwahrstelle kamen – der Eigentümer
 * holt sie ohne die übliche Gebühr ab. Fahrzeug-ID → Eigentümer zum Zeitpunkt der Verwahrung. Gespeichert in
 * `character_vehicles.stolenImpoundOwner` (V046) und beim Start geladen (loadStolenImpounds). Die Markierung endet mit
 * der Abholung.
 */
const stolenImpound = new Map<number, number>();
/** Diebstahlszustand – vehicles/theft.ts meldet sich an (kein Import von dort, sonst Ringabhängigkeit theft ↔ garage) */
let stolenCheck: (v: IvVehicle) => boolean = () => false;
export function setStolenCheck(fn: (v: IvVehicle) => boolean): void {
  stolenCheck = fn;
}
/** Holt dieser Charakter dieses Fahrzeug gebührenfrei ab? (Eigentümer eines gestohlen verwahrten Fahrzeugs) */
/** Start: gestohlen verwahrte Fahrzeuge aus der DB (V046); fehlt die Spalte noch, bleibt die Liste leer */
export async function loadStolenImpounds(q: Queryable): Promise<number> {
  stolenImpound.clear();
  try {
    const rows = await q.query('SELECT `id`, `stolenImpoundOwner` FROM `character_vehicles` WHERE `towed` = 1 AND `stolenImpoundOwner` IS NOT NULL');
    for (const row of rows) stolenImpound.set(Number(row.id), Number(row.stolenImpoundOwner));
  } catch (e) {
    log.error('Diebstahl-Markierungen der Verwahrstelle nicht geladen (Spalte stolenImpoundOwner vorhanden?)', e);
  }
  return stolenImpound.size;
}
export const towFeeWaived = (c: Character, vehId: number): boolean => stolenImpound.get(vehId) === c.characterId;
const towFeeFor = (c: Character, vehId: number): number => (towFeeWaived(c, vehId) ? 0 : TOW_PRICE.get());
/**
 * 13.12.2026 Kredite (economy/loans.ts): gepfändete Fahrzeuge bleiben bis zur Begleichung der Restschuld in der
 * Verwahrstelle. Per Setter angemeldet (kein Import von loans.ts – Ringabhängigkeit loans → garage).
 */
let impoundHold: (vehId: number) => boolean = () => false;
export function setImpoundHold(fn: (vehId: number) => boolean): void {
  impoundHold = fn;
}

export async function towedList(c: Character): Promise<GarageVehicle[]> {
  const q = db();
  const out: GarageVehicle[] = [];
  const cols = 'SELECT cv.`id`, cv.`numberPlate`, v.`displayName` FROM `character_vehicles` cv ';
  // Bestand: auch Fraktion 0 – zeigte Zivilisten alle abgeschleppten Privatfahrzeuge (BUG-53)
  if (c.fractionId > 0) merge(out, await q.query(`${cols}${JOIN_VEH}WHERE cv.\`fractionID\` = ? AND cv.\`towed\` = 1`, [c.fractionId]));
  merge(out, await q.query(`${cols}${JOIN_VEH}WHERE cv.\`ownerCharacterID\` = ? AND cv.\`towed\` = 1`, [c.characterId]));
  merge(out, await q.query(`${cols}INNER JOIN \`vehicle_key\` k ON cv.\`id\` = k.\`vehicleID\` ${JOIN_VEH}WHERE k.\`characterID\` = ? AND cv.\`towed\` = 1`, [c.characterId]));
  if (c.inBusiness) merge(out, await q.query(`${cols}${JOIN_VEH}WHERE cv.\`businessID\` = ? AND cv.\`towed\` = 1`, [c.businessId]));
  return out;
}

const nearImpound = (p: IvPlayer) => IMPOUNDS.find((i) => p.distanceTo(i) <= 2.5);

/**
 * Freikaufen. BUG-52: Var.towedLoc wurde nie befüllt – Freikaufen holte nie ein Fahrzeug, die Abschleppfirma
 * bekam trotzdem 500 $ (ohne dass der Spieler zahlte). Jetzt: Stellplätze der nächsten öffentlichen Garage an
 * der Verwahrstelle, 5000 $ vom Spieler, 500 $ an die Fraktion 4 – nur bei Erfolg.
 */
export async function freeTowed(p: IvPlayer, c: Character, vehId: number): Promise<void> {
  await withVehicleLock(p, vehId, 'Verwahrstelle', () => freeTowedLocked(p, c, vehId));
}

async function freeTowedLocked(p: IvPlayer, c: Character, vehId: number): Promise<void> {
  const impound = nearImpound(p);
  if (!impound) return;
  if (!(await towedList(c)).some((x) => x.id === vehId)) return;
  if (impoundHold(vehId)) {
    // 13.12.2026 Kredite: gepfändet – erst nach Begleichung der Restschuld abholbar
    notify(p, 'red', 'Verwahrstelle', 'Dieses Fahrzeug ist gepfändet. Begleiche zuerst die Restschuld deines Kredits (/kredit).');
    p.triggerEvent('window_close', 'NativeUI');
    return;
  }
  const fee = towFeeFor(c, vehId); // 13.12.2026: Eigentümer eines gestohlen verwahrten Fahrzeugs zahlt nichts
  if (c.moneyHand - fee < 0) {
    notify(p, 'red', 'Verwahrstelle', 'Du hast nicht genug Geld dabei!');
    p.triggerEvent('window_close', 'NativeUI');
    return;
  }
  const spot = freeSpawn(impoundSpawns(impound));
  if (!spot) {
    notify(p, 'red', 'Verwahrstelle', 'Das Auto kann nicht abgeholt werden!');
    p.triggerEvent('window_close', 'NativeUI');
    return;
  }
  // Audit 12.12.2026: Geld vor dem await abziehen (zwei Abholungen gleichzeitig ließen das Bargeld negativ werden)
  if (c.moneyHand - fee < 0) return;
  if (fee > 0) c.handTransaction('Auto aus der Verwahrstelle geholt!', -fee);
  const res = await db().execute('UPDATE `character_vehicles` SET `inGarage` = 0, `towed` = 0, `x` = ?, `y` = ?, `z` = ?, `r` = ? WHERE `id` = ? AND `towed` = 1', [spot.x, spot.y, spot.z, spot.r, vehId]);
  if (res.affectedRows !== 1) {
    if (fee > 0) c.handTransaction('Verwahrstelle: Erstattung', fee);
    return;
  }
  // Audit 12.12.2026: Spawn-Fehler absichern – Fahrzeug zurück in die Verwahrstelle, Geld erstatten
  const v = await respawnFromDb(vehId, spot);
  if (!v) {
    await db()
      .execute('UPDATE `character_vehicles` SET `inGarage` = 1, `towed` = 1 WHERE `id` = ?', [vehId])
      .catch((e) => log.error(`Verwahrstelle ${vehId}: Zurücksetzen`, e));
    if (fee > 0) c.handTransaction('Verwahrstelle: Erstattung', fee);
    notify(p, 'red', 'Verwahrstelle', 'Das Auto konnte nicht abgeholt werden!');
    p.triggerEvent('window_close', 'NativeUI');
    return;
  }
  stolenImpound.delete(vehId); // 13.12.2026: abgeholt – Markierung endet
  await db()
    .execute('UPDATE `character_vehicles` SET `stolenImpoundOwner` = NULL WHERE `id` = ?', [vehId])
    .catch((e) => log.error(`Verwahrstelle ${vehId}: Diebstahl-Markierung nicht gelöscht`, e));
  // 13.12.2026: Anteil der Abschleppfirma nur aus einer gezahlten Gebühr (gebührenfrei kein Geld aus dem Nichts)
  const share = TOW_FRACTION_SHARE.get();
  if (fee > 0 && share > 0) await fractionBankTransaction(TOW_FRACTION, share).catch((e) => log.error('Verwahrstelle: Fraktionsanteil', e));
  notify(p, 'green', 'Verwahrstelle', fee > 0 ? 'Du hast dein Auto abgeholt!' : 'Du hast dein gestohlenes Auto kostenlos abgeholt!');
  p.triggerEvent('player_freeze', false);
  p.triggerEvent('window_close', 'NativeUI');
}

export function impoundSpawns(impound: Vec3): SpawnPoint[] {
  let best: Garage | undefined;
  let dist = Infinity;
  for (const g of garages.values()) {
    if (g.fractionGarage || g.id === TUNING_GARAGE || g.spawns.length === 0) continue;
    const d = Math.hypot(g.x - impound.x, g.y - impound.y);
    if (d < dist) {
      best = g;
      dist = d;
    }
  }
  return best?.spawns ?? [];
}

export function registerGarages(): void {
  // Audit 12.12.2026: geöffnete Garage beim Verlassen vergessen (Map wuchs sonst unbegrenzt)
  hooks.playerLeaving.add('garage', (p) => {
    const c = characterOf(p);
    if (c) openGarage.delete(c.accountId);
  });
  onPressE('garage', async (p, c) => {
    for (const g of garages.values()) {
      if (p.distanceTo(g) > OPEN_RANGE) continue;
      if (world.eventName === 'halloween') return true;
      if (!canOpenGarage(c, g)) continue;
      await openGarageWindow(p, c, g.id);
      return true;
    }
    return false;
  });
  onPressE('impound', (p) => {
    if (!nearImpound(p)) return false;
    expectCallback(p, 'nativeUI_getTowedVehicle', 10 * 60_000);
    p.triggerEvent(
      'window_show',
      'NativeUI',
      JSON.stringify({
        windowTitle: 'Verwahrstelle',
        options: [
          { id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' },
          { id: 1, title: 'Auto abholen', description: `Auto für $${TOW_PRICE.get().toLocaleString('de-DE')} freikaufen!`, function: 'nativeUI_getTowedVehicle' },
        ],
      }),
    );
    return true;
  });

  const withChar = <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) => async (p: IvPlayer, ...a: A) => {
    const c = characterOf(p);
    if (c) await fn(p, c, ...a);
  };

  onClient('garage_requestGarageData', [arg.int(), arg.str(32)] as const, withChar(async (p, c, garageId: number, window: string) => {
    if (!nearOpenGarage(p, c, garageId)) return;
    const vehicles = window === 'Ausparken' ? await parkedList(c, garageId) : parkableList(p, c, garageId);
    p.triggerEvent('garage_responseGarageData', JSON.stringify({ garageID: garageId, vehicles }));
  }));
  onClient('garage_getVehicle', [arg.int(), arg.int()] as const, withChar((p, c, garageId: number, vehId: number) => getVehicle(p, c, garageId, vehId)));
  onClient('garage_parkVehicle', [arg.int(), arg.int()] as const, withChar((p, c, garageId: number, vehId: number) => parkFromWindow(p, c, garageId, vehId)));

  onClient('menu_veh_ParkIn', [arg.int()] as const, withChar(async (p, c, vehId: number) => {
    const v = vehicleById(vehId);
    if (!v || !v.exists() || p.distanceTo(v.position()) > MENU_RANGE) {
      notify(p, 'red', 'Garage', 'Fahrzeug nicht gefunden!');
      return;
    }
    await parkFromMenu(p, c, v, false);
  }));
  onClient('menu_in_veh_ParkIn', [], withChar(async (p, c) => {
    const ent = GetVehiclePedIsIn(p.ped, false);
    if (!ent) {
      notify(p, 'red', 'Garage', 'Du sitzt in keinem Fahrzeug!');
      return;
    }
    if (GetPedInVehicleSeat(ent, -1) !== p.ped) return;
    const v = vehicleByEntity(ent);
    if (!v) {
      notify(p, 'red', 'Garage', 'Ungültiges Fahrzeug!');
      return;
    }
    await parkFromMenu(p, c, v, true);
  }));
  onClient('menu_veh_tow', [arg.int()] as const, withChar((p, c, vehId: number) => {
    const v = vehicleById(vehId);
    if (v && v.exists() && p.distanceTo(v.position()) <= MENU_RANGE) tow(p, c, v);
  }));

  onClient(
    'nativeUI_getTowedVehicle',
    [],
    withChar(async (p, c) => {
      if (!nearImpound(p)) return;
      expectCallback(p, 'nativeUI_freeTowedVehicle', 10 * 60_000);
      const options = [
        { id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' },
        ...(await towedList(c)).map((v) => ({
          id: v.id,
          title: `${v.displayName} ${v.plate}`,
          // 13.12.2026: gestohlen verwahrt → für den Eigentümer kostenlos
          // 13.12.2026 Kredite: gepfändete Fahrzeuge als gesperrt kennzeichnen
          description: impoundHold(v.id) ? 'Gepfändet – erst nach Tilgung des Kredits abholbar (/kredit)' : towFeeWaived(c, v.id) ? 'Gestohlenes Fahrzeug – kostenlos abholen' : `Freikaufen für $${TOW_PRICE.get().toLocaleString('de-DE')}`,
          function: 'nativeUI_freeTowedVehicle',
        })),
      ];
      p.triggerEvent('nativeUI_sendData', JSON.stringify({ windowTitle: 'Verwahrstelle', options }));
    }),
    { requireExpectation: true },
  );
  onClient('nativeUI_freeTowedVehicle', [arg.int()] as const, withChar((p, c, vehId: number) => freeTowed(p, c, vehId)), { requireExpectation: true });
}

/** Für Tests */
export function clearOpenGarages(): void {
  openGarage.clear();
  vehicleBusy.clear();
  houseGarageQueue.clear();
  stolenImpound.clear();
  stolenCheck = () => false;
}
