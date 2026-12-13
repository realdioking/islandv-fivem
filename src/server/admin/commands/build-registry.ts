import type { Queryable, Row } from '../../core/db';
import type { Vec3 } from '../../core/player';
import { addBlip, addMarker, removeWorldItem } from '../../core/world-entities';
import { reloadClothChanges } from '../../appearance/clothes';
import { loadHospitals } from '../../death/hospital';
import { reloadFarming } from '../../economy/farming';
import { loadFishingSpots } from '../../economy/fishing';
import { reloadJob } from '../../economy/jobs';
import { reloadShop } from '../../economy/shop';
import { loadFractionPoints } from '../../fraction/core';
import { loadCells } from '../../fraction/prison';
import { reloadFractionSpindPoints, reloadStorage } from '../../housing/storage';
import { loadNavigation } from '../../phone/apps';
import { reloadDealer, reloadDisplayVehicle } from '../../vehicles/dealer';
import { fillingJobs, reloadFuelStation, reloadOilPump, unloadingJobs } from '../../vehicles/fuel';
import { reloadGarage } from '../../vehicles/garage';
import { loadSpeedCameras } from '../../vehicles/speedcam';
import { refreshMapObject, reloadPeds } from '../../world/places';

/**
 * 13.12.2026 (Betreiberwunsch) – Register der per Bau-Befehl angelegten Dinge (admin/commands/build.ts).
 *
 * Je Typ: Tabelle, ID-/Positionsspalten, das Recht des zugehörigen /create…-Befehls (gilt auch für /buildlist,
 * /buildremove, /buildmove), Abhängigkeiten, die ein Löschen verhindern, und `apply` – das gezielte Nachladen im
 * zuständigen Modul, damit Anlegen, Verschieben und Löschen sofort wirken (Bestand: erst nach Neustart).
 *
 * Nicht im Register (kein eigener Primärschlüssel, nur über das übergeordnete Ding erreichbar): Garagen-Ausparkpunkte
 * (`garages_spawnpoint`, Schlüssel garageID+x+y+z) und Fraktionsbanken (`fraction_bank`, Schlüssel x+y+z+fractionID).
 * Beide wirken nach dem Anlegen sofort, lassen sich aber nicht per /buildremove oder /buildmove ansprechen.
 * Das Fraktionslager (/sfs) ist eine Spalte der Fraktion und kein eigenes Ding.
 */

export interface BuildType {
  /** Typname in /buildlist, /buildremove, /buildmove */
  key: string;
  label: string;
  table: string;
  idCol: string;
  /** Spalte für die Anzeige in /buildlist */
  nameCol?: string;
  x: string;
  y: string;
  /** fehlt bei Navi-Zielen (nur x/y) */
  z?: string;
  /** Blickrichtung (wird bei /buildmove mitgesetzt) */
  r?: string;
  /** Höhenversatz beim Setzen (Blitzer-Objekt: 1,2 m tiefer, wie /createcam) */
  zOffset?: number;
  /** Nachkommastellen wie beim Anlegen */
  digits: 4 | 5;
  /** Name des /create…-Rechts in build.ts (R) */
  right: string;
  /** Gründe, die ein Löschen verhindern (leer = löschbar) */
  blockers?: (q: Queryable, id: number, row: Row) => Promise<string[]>;
  /** Live-Zustand nach Anlegen/Verschieben/Löschen nachziehen; `row` ist die Zeile vor dem Löschen bzw. die aktuelle */
  apply: (q: Queryable, id: number, row: Row | undefined) => Promise<void>;
  /** Zusätzliche, nur zur Laufzeit gesetzte Blips/Marker des Bau-Befehls (Bestand: beim Anlegen, nicht beim Start) */
  extraWorld?: (pos: Vec3, row: Row) => number[];
}

const count = async (q: Queryable, sql: string, params: (string | number)[]): Promise<number> => Number((await q.query(sql, params))[0]?.n ?? 0);
/** Hinweistext, wenn `n` > 0 */
const reason = (n: number, text: string): string[] => (n > 0 ? [`${n} ${text}`] : []);
const num = (v: unknown) => Number(v ?? 0) || 0;

export const BUILD_TYPES: readonly BuildType[] = [
  {
    key: 'zelle',
    label: 'Gefängniszelle (Innenpunkt)',
    table: 'prison_cell',
    idCol: 'cell_ID',
    x: 'inX',
    y: 'inY',
    z: 'inZ',
    digits: 4,
    right: 'ci',
    apply: async (q) => loadCells(q),
  },
  {
    key: 'entlassung',
    label: 'Gefängnis-Entlassungspunkt',
    table: 'prison_leave',
    idCol: 'leave_ID',
    x: 'x',
    y: 'y',
    z: 'z',
    digits: 4,
    right: 'cl',
    blockers: async (q, id) => reason(await count(q, 'SELECT COUNT(*) AS n FROM `prison_cell` WHERE `leaveID` = ?', [id]), 'Zelle(n) verweisen auf diesen Entlassungspunkt'),
    apply: async (q) => loadCells(q),
  },
  { key: 'umkleide', label: 'Umkleide', table: 'cloth_change', idCol: 'id', nameCol: 'Name', x: 'x', y: 'y', z: 'z', digits: 4, right: 'createcc', apply: async (q) => reloadClothChanges(q) },
  {
    key: 'garage',
    label: 'Garage',
    table: 'garages',
    idCol: 'id',
    nameCol: 'garageName',
    x: 'x',
    y: 'y',
    z: 'z',
    r: 'r',
    digits: 4,
    right: 'creategarage',
    blockers: async (q, id) => [
      ...reason(await count(q, 'SELECT COUNT(*) AS n FROM `character_vehicles` WHERE `garageID` = ?', [id]), 'Fahrzeug(e) sind dieser Garage zugeordnet'),
      ...reason(await count(q, 'SELECT COUNT(*) AS n FROM `garages_spawnpoint` WHERE `garageID` = ?', [id]), 'Ausparkpunkt(e) gehören zu dieser Garage'),
      ...reason(await count(q, 'SELECT COUNT(*) AS n FROM `fraction` WHERE `fractionGarage` = ?', [id]), 'Fraktion(en) nutzen sie als Fraktionsgarage'),
    ],
    apply: async (q, id) => reloadGarage(q, id),
  },
  { key: 'opraum', label: 'OP-Raum', table: 'hospital_operating_room', idCol: 'id', nameCol: 'name', x: 'x', y: 'y', z: 'z', digits: 4, right: 'hi', apply: async (q) => void (await loadHospitals(q)) },
  // respawn_point wird im Port nirgends gelesen (Bestand ebenso) – Anlegen/Verschieben/Löschen nur in der Datenbank
  { key: 'respawn', label: 'Respawnpunkt', table: 'respawn_point', idCol: 'id', nameCol: 'insurance', x: 'x', y: 'y', z: 'z', r: 'r', digits: 4, right: 'hs', apply: async () => undefined },
  { key: 'farmfeld', label: 'Farmspot', table: 'farming_field', idCol: 'id', nameCol: 'name', x: 'x', y: 'y', z: 'z', digits: 4, right: 'createfarming', apply: async (q) => reloadFarming(q) },
  {
    key: 'verarbeiter',
    label: 'Verarbeiter',
    table: 'farming_processor',
    idCol: 'id',
    nameCol: 'name',
    x: 'x',
    y: 'y',
    z: 'z',
    digits: 4,
    right: 'createfarmingprocess',
    blockers: async (q, id) =>
      reason(await count(q, 'SELECT COUNT(DISTINCT `characterID`) AS n FROM `farming_process_inventory` WHERE `farmingProcessID` = ? AND `amount` > 0', [id]), 'Charakter(e) haben noch Ware im Verarbeiter'),
    apply: async (q) => reloadFarming(q),
  },
  { key: 'farmhaendler', label: 'Farm-Händler', table: 'farming_sell', idCol: 'id', nameCol: 'name', x: 'x', y: 'y', z: 'z', r: 'r', digits: 4, right: 'createfarmingsell', apply: async (q) => reloadFarming(q) },
  {
    key: 'blitzer',
    label: 'Blitzer',
    table: 'speed_camera',
    idCol: 'id',
    nameCol: 'kmh',
    x: 'x',
    y: 'y',
    z: 'z',
    digits: 4,
    right: 'createspeedcam',
    apply: async (q) => loadSpeedCameras(q),
    // Bestand: Marker und Blip nur beim Anlegen (nicht beim Start)
    extraWorld: (pos, row) => [addMarker(1, pos, 40, { r: 206, g: 73, b: 45, a: 255 }), addBlip(3, pos, 1, 3, `Blitzer ${num(row.kmh)}KM/h`)],
  },
  { key: 'objekt', label: 'Map-Objekt', table: 'map_objects', idCol: 'id', nameCol: 'object', x: 'x', y: 'y', z: 'z', r: 'r', zOffset: -1.2, digits: 4, right: 'createcam', apply: async (q, id) => refreshMapObject(q, id) },
  {
    key: 'tankstelle',
    label: 'Tankstelle',
    table: 'fuelstation',
    idCol: 'id',
    nameCol: 'fuelname',
    x: 'x',
    y: 'y',
    z: 'z',
    digits: 4,
    right: 'createfuel',
    blockers: async (q, id, row) => [
      ...reason(await count(q, 'SELECT COUNT(*) AS n FROM `fuelstation_fuelpumps` WHERE `fuelstationID` = ?', [id]), 'Zapfsäule(n) gehören zu dieser Tankstelle'),
      ...(num(row.owningBusinessID) > 0 ? [`gehört Business ${num(row.owningBusinessID)}`] : []),
      ...([...unloadingJobs().values()].includes(id) ? ['eine Öllieferung läuft gerade dorthin'] : []),
    ],
    apply: async (q, id) => reloadFuelStation(q, id),
  },
  {
    key: 'zapfsaeule',
    label: 'Zapfsäule',
    table: 'fuelstation_fuelpumps',
    idCol: 'id',
    nameCol: 'fuelstationID',
    x: 'x',
    y: 'y',
    z: 'z',
    digits: 4,
    right: 'createpump',
    apply: async (q, _id, row) => {
      if (row) await reloadFuelStation(q, num(row.fuelstationID));
    },
  },
  {
    key: 'oelpumpe',
    label: 'Ölpumpe',
    table: 'oilstation',
    idCol: 'id',
    x: 'x',
    y: 'y',
    z: 'z',
    digits: 4,
    right: 'createoil',
    blockers: async (_q, id, row) => [
      ...(num(row.ownerBusinessID) > 0 ? [`gehört Business ${num(row.ownerBusinessID)}`] : []),
      ...([...fillingJobs().values()].includes(id) ? ['ein Fahrzeug wird gerade daran befüllt'] : []),
    ],
    apply: async (q, id) => reloadOilPump(q, id),
  },
  {
    key: 'lager',
    label: 'Lagerhalle',
    table: 'storage',
    idCol: 'id',
    nameCol: 'ownerCharacterID',
    x: 'x',
    y: 'y',
    z: 'z',
    digits: 5,
    right: 'createstorage',
    blockers: async (q, id, row) => [
      ...(num(row.ownerCharacterID) > 0 ? [`gehört Charakter ${num(row.ownerCharacterID)}`] : []),
      ...reason(await count(q, 'SELECT COUNT(*) AS n FROM `storage_inventory` WHERE `storageID` = ? AND `amount` > 0', [id]), 'Gegenstand/Gegenstände liegen darin'),
      ...reason(await count(q, 'SELECT COUNT(*) AS n FROM `storage_key` WHERE `storageID` = ?', [id]), 'Schlüssel sind vergeben'),
      ...reason(await count(q, 'SELECT COUNT(*) AS n FROM `storage_upgrade` WHERE `storageID` = ?', [id]), 'Ausbau läuft'),
    ],
    apply: async (q, id) => reloadStorage(q, id),
    // Bestand: Blip „Lager NEU“ nur beim Anlegen (nicht beim Start)
    extraWorld: (pos) => [addBlip(50, pos, 1.0, 10, 'Lager NEU', 255, true)],
  },
  {
    key: 'job',
    label: 'Job',
    table: 'jobs',
    idCol: 'jobID',
    nameCol: 'name',
    x: 'x',
    y: 'y',
    z: 'z',
    r: 'r',
    digits: 4,
    right: 'createjob',
    blockers: async (q, id) => [
      ...reason(await count(q, 'SELECT COUNT(*) AS n FROM `characters` WHERE `jobID` = ?', [id]), 'Charakter(e) haben diesen Job'),
      ...reason(await count(q, 'SELECT COUNT(*) AS n FROM `job_position` WHERE `jobID` = ?', [id]), 'Job-Punkt(e) gehören zu diesem Job'),
    ],
    apply: async (q, id) => reloadJob(q, id),
  },
  {
    key: 'jobpunkt',
    label: 'Job-Punkt',
    table: 'job_position',
    idCol: 'id',
    nameCol: 'jobID',
    x: 'x',
    y: 'y',
    z: 'z',
    digits: 5,
    right: 'addjobpoint',
    apply: async (q, _id, row) => {
      if (row) await reloadJob(q, num(row.jobID));
    },
  },
  { key: 'angelspot', label: 'Angelspot', table: 'fishing_position', idCol: 'id', x: 'x', y: 'y', z: 'z', digits: 5, right: 'addfishingspot', apply: async (q) => loadFishingSpots(q) },
  { key: 'navi', label: 'Navi-Ziel', table: 'navigation', idCol: 'id', nameCol: 'name', x: 'x', y: 'y', digits: 5, right: 'createnavi', apply: async () => loadNavigation() },
  { key: 'ped', label: 'Ped', table: 'ped', idCol: 'id', nameCol: 'pedName', x: 'x', y: 'y', z: 'z', r: 'r', digits: 4, right: 'createped', apply: async (q) => reloadPeds(q) },
  {
    key: 'shop',
    label: 'Shop',
    table: 'shop',
    idCol: 'id',
    nameCol: 'name',
    x: 'x',
    y: 'y',
    z: 'z',
    r: 'r',
    digits: 4,
    right: 'createshop',
    blockers: async (q, id, row) => [
      ...reason(await count(q, 'SELECT COUNT(*) AS n FROM `shop_item` WHERE `shop_id` = ?', [id]), 'Artikel sind eingetragen'),
      ...(num(row.ownerBusinessID) > 0 ? [`gehört Business ${num(row.ownerBusinessID)}`] : []),
      ...(num(row.owningFrac) > 0 ? [`zahlt Schutzgeld an Fraktion ${num(row.owningFrac)}`] : []),
    ],
    apply: async (q, id) => reloadShop(q, id),
  },
  {
    key: 'autohaus',
    label: 'Fahrzeughändler',
    table: 'vehicleshop',
    idCol: 'id',
    nameCol: 'name',
    x: 'x',
    y: 'y',
    z: 'z',
    r: 'r',
    digits: 5,
    right: 'cvs',
    blockers: async (q, id, row) => [
      ...reason(await count(q, 'SELECT COUNT(*) AS n FROM `vehicleshop_vehicles` WHERE `vehicleshopID` = ?', [id]), 'Fahrzeug(e) im aktuellen Angebot'),
      ...reason(await count(q, 'SELECT COUNT(*) AS n FROM `vehicleshop_vehicles_rotation` WHERE `vehicleshopID` = ?', [id]), 'Fahrzeug(e) in der Rotation'),
      ...(num(row.money) > 0 ? [`Kasse enthält ${num(row.money)}$`] : []),
    ],
    apply: async (q, id) => reloadDealer(q, id),
  },
  { key: 'ausstellung', label: 'Ausstellungsfahrzeug', table: 'vehicleshop_displayvehicle', idCol: 'id', nameCol: 'model', x: 'x', y: 'y', z: 'z', r: 'r', digits: 5, right: 'createdv', apply: async (q, id) => reloadDisplayVehicle(q, id) },
  {
    key: 'fraktionspunkt',
    label: 'Fraktions-Interaktionspunkt',
    table: 'fraction_interaction',
    idCol: 'id',
    nameCol: 'name',
    x: 'x',
    y: 'y',
    z: 'z',
    digits: 4,
    right: 'sfi',
    apply: async (q) => {
      await loadFractionPoints(q);
      await reloadFractionSpindPoints(q);
    },
  },
  { key: 'fraktionseingang', label: 'Fraktionseingang', table: 'fraction_enter', idCol: 'id', nameCol: 'name', x: 'x', y: 'y', z: 'z', digits: 4, right: 'sfe', apply: async (q) => loadFractionPoints(q) },
];

const byKey = new Map(BUILD_TYPES.map((t) => [t.key, t]));
export const buildType = (key: string | undefined): BuildType | undefined => (key === undefined ? undefined : byKey.get(key.toLowerCase()));
export const buildTypeKeys = (): string[] => BUILD_TYPES.map((t) => t.key);

/** Zeile per ID lesen (Tabellen-/Spaltennamen stammen nur aus dem Register, nie aus Eingaben) */
export async function fetchBuildRow(q: Queryable, t: BuildType, id: number): Promise<Row | undefined> {
  const [r] = await q.query(`SELECT * FROM \`${t.table}\` WHERE \`${t.idCol}\` = ? LIMIT 1`, [id]);
  return r;
}

export interface BuildEntry {
  type: BuildType;
  id: number;
  name: string;
  pos: Vec3;
  distance: number;
}

/** Einträge eines Typs im Umkreis (Vorauswahl über ein Rechteck in SQL, genaue Entfernung danach) */
export async function listNear(q: Queryable, t: BuildType, center: Vec3, radius: number): Promise<BuildEntry[]> {
  const name = t.nameCol ? `, \`${t.nameCol}\` AS \`name\`` : '';
  const z = t.z ? `, \`${t.z}\` AS \`pz\`` : '';
  const rows = await q.query(
    `SELECT \`${t.idCol}\` AS \`id\`, \`${t.x}\` AS \`px\`, \`${t.y}\` AS \`py\`${z}${name} FROM \`${t.table}\` WHERE \`${t.x}\` BETWEEN ? AND ? AND \`${t.y}\` BETWEEN ? AND ?`,
    [center.x - radius, center.x + radius, center.y - radius, center.y + radius],
  );
  const out: BuildEntry[] = [];
  for (const r of rows) {
    const pos = { x: num(r.px), y: num(r.py), z: t.z ? num(r.pz) : center.z };
    const distance = Math.hypot(pos.x - center.x, pos.y - center.y, pos.z - center.z);
    if (distance <= radius) out.push({ type: t, id: num(r.id), name: r.name == null ? '' : String(r.name), pos, distance });
  }
  return out;
}

/* ---------- Laufzeit-Blips/-Marker der Bau-Befehle (Blitzer, Lager) ---------- */
const extras = new Map<string, number[]>();
const extraKey = (t: BuildType, id: number) => `${t.key}:${id}`;

/** Zusätzliche Blips/Marker setzen (ersetzt vorhandene derselben ID) */
export function placeExtras(t: BuildType, id: number, pos: Vec3, row: Row): void {
  clearExtras(t, id);
  if (t.extraWorld) extras.set(extraKey(t, id), t.extraWorld(pos, row));
}
export function clearExtras(t: BuildType, id: number): void {
  const k = extraKey(t, id);
  for (const w of extras.get(k) ?? []) removeWorldItem(w);
  extras.delete(k);
}

/* ---------- Löschbestätigung (zweiter Aufruf) ---------- */
export const CONFIRM_MS = 30_000;
const pendingRemovals = new Map<number, { key: string; id: number; until: number }>();

/** true = bestätigt (zweiter gleicher Aufruf binnen CONFIRM_MS); sonst wird die Anfrage vorgemerkt */
export function confirmRemoval(accountId: number, key: string, id: number, now = Date.now()): boolean {
  const p = pendingRemovals.get(accountId);
  if (p && p.key === key && p.id === id && now <= p.until) {
    pendingRemovals.delete(accountId);
    return true;
  }
  pendingRemovals.set(accountId, { key, id, until: now + CONFIRM_MS });
  return false;
}
export function dropPendingRemoval(accountId: number): void {
  pendingRemovals.delete(accountId);
}

export const hasExtras = (t: BuildType, id: number): boolean => extras.has(extraKey(t, id));

/* ---------- /buildlist-Fenster (vorhandenes NativeUI-Listenfenster, nur Anzeige) ---------- */
export const LIST_RADIUS = 50;
export const MAX_LIST_RADIUS = 500;
export const MAX_LIST_ENTRIES = 40;

export function buildListMenu(entries: readonly BuildEntry[], total: number, radius: number) {
  const options = [{ id: 0, title: 'Schließen', description: 'Fenster schließen', function: 'nativeUI_close' }];
  if (entries.length === 0) options.push({ id: 1, title: 'Nichts gefunden', description: `Im Umkreis von ${radius} m ist nichts angelegt.`, function: 'nativeUI_close' });
  entries.forEach((e, i) =>
    options.push({
      id: i + 1,
      title: `${e.type.key} ${e.id}${e.name ? ` – ${e.name}` : ''}`,
      description: `${e.type.label}, ${Math.round(e.distance)} m entfernt · /buildmove ${e.type.key} ${e.id} · /buildremove ${e.type.key} ${e.id}`,
      function: 'nativeUI_close',
    }),
  );
  if (total > entries.length) {
    options.push({ id: entries.length + 1, title: `… und ${total - entries.length} weitere`, description: 'Radius verkleinern oder einen Typ angeben.', function: 'nativeUI_close' });
  }
  return { windowTitle: `Bauten im Umkreis von ${radius} m`, options };
}
