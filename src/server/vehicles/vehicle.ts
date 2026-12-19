import { trackEntity } from '../core/entity-registry';
import type { Queryable, Row } from '../core/db';
import { db } from '../core/db';
import { createLogger } from '../core/logger';
import type { Vec3 } from '../core/player';
import { PersistentBag } from '../inventory/bag';
import { spawnType } from './model-type';
import { round2 as r2 } from '../../shared/math';
import { dbNum as num, dbBool as bool } from '../core/db-values';

/**
 * VEH-01 Fahrzeug (Handler/Vehicles/VehicleHandler.cs). Ein Objekt je ausgeparktem Spieler-/Fraktions-/
 * Business-Fahrzeug. RAGE-SharedData → State Bags am Fahrzeug (Entity(veh).state), Schloss serverseitig
 * (SetVehicleDoorsLocked), Motor über den State Bag `engine` (der Fahrer-Client setzt ihn um).
 */
const log = createLogger('vehicles');
/** Wagen mit kugelsicheren Reifen (VehicleHandler.loadVehicleTuning) */
const BULLETPROOF_TYRES = new Set([295, 296, 297, 899]);
/** Camper mit eigenem Lager (VehicleHandler: vehicleTypeID 668/671) */
export const CAMPER_TYPES = new Set([668, 671]);
/** character_vehicles_tuning: Sonderwerte für Lackierung */
const TUNING_PRIMARY = 66;
const TUNING_SECONDARY = 67;

export const VEHICLE_SELECT =
  'SELECT cv.`note`, cv.`nontradeable`, cv.`colorHeadlights`, cv.`sender`, cv.`businessID`, cv.`neonBlue`, cv.`neonGreen`, cv.`neonRed`, cv.`hasNeon`, ' +
  'v.`id` AS typeId, v.`price`, v.`engineMultiplier`, v.`fuelKm`, v.`vehiclePayment`, v.`vehicleType`, v.`maxWeight`, v.`fuelType`, v.`fuelMax`, v.`alternative`, v.`deactivated`, ' +
  'cv.`fractionID`, cv.`gps`, cv.`alarm`, cv.`chip_tuning`, cv.`km`, cv.`fuel`, cv.`ownerCharacterID`, cv.`primaryColor`, cv.`secondaryColor`, cv.`numberPlate`, cv.`x`, cv.`y`, cv.`z`, cv.`r`, ' +
  'v.`displayName`, v.`vehicleName`, cv.`id` ' +
  'FROM `character_vehicles` cv INNER JOIN `vehicles` v ON cv.`vehicleID` = v.`id`';

const r4 = (n: number) => Math.round(n * 10000) / 10000;

export class IvVehicle {
  id: number;
  typeId: number;
  modelName: string;
  displayName: string;
  ownerCharacterId: number;
  fractionId: number;
  businessId: number;
  plate: string;
  primaryColor: number;
  secondaryColor: number;
  x: number;
  y: number;
  z: number;
  r: number;
  engineMultiplier: number;
  fuel: number;
  km: number;
  fuelKm: number;
  maxFuel: number;
  fuelType: number;
  vehiclePayment: number;
  vehicleType: number;
  maxWeight: number;
  price: number;
  gps: boolean;
  alarm: boolean;
  sender: boolean;
  /** CHIPTUNE 19.12.2026: Chip Tuning verbaut (character_vehicles.chip_tuning) – Speedcap + chiptuning.bonusKmh */
  chipTuning: boolean;
  nontradeable: boolean;
  hasNeon: boolean;
  hasNeonActive = false;
  neon: [number, number, number];
  colorHeadlights: number;
  note: string;
  /** Bestand: beim Ausparken immer abgeschlossen und Motor aus (DB-Spalten door/engine werden nicht übernommen) */
  locked = true;
  engine = false;
  defect = false;
  health = 1000;
  wheels = [0, 0, 0, 0];
  doors = [0, 0, 0, 0];
  windows = [3, 3, 3, 3];
  carWashed = false;
  airCleanerAmount = 0;
  /** Kofferraum offen (SetData("Trunk")) */
  trunkOpen = false;
  readonly keys = new Set<number>();
  readonly tuning = new Map<number, number>();
  readonly trunk: PersistentBag;
  readonly gloveBox: PersistentBag;
  readonly camper: PersistentBag | null;
  entity = 0;
  /** letzte Position für die Kilometer-Messung */
  lastPos: Vec3 | null = null;
  statsDirty = false;

  constructor(row: Row) {
    this.id = num(row.id);
    this.typeId = num(row.typeId);
    this.modelName = bool(row.deactivated) ? String(row.alternative ?? '') : String(row.vehicleName ?? '');
    this.displayName = String(row.displayName ?? '');
    this.ownerCharacterId = num(row.ownerCharacterID);
    this.fractionId = num(row.fractionID);
    this.businessId = num(row.businessID);
    this.plate = String(row.numberPlate ?? '');
    this.primaryColor = num(row.primaryColor);
    this.secondaryColor = num(row.secondaryColor);
    this.x = num(row.x);
    this.y = num(row.y);
    this.z = num(row.z);
    this.r = num(row.r);
    this.engineMultiplier = num(row.engineMultiplier, 1);
    this.fuel = num(row.fuel);
    this.km = num(row.km);
    this.fuelKm = num(row.fuelKm);
    this.maxFuel = num(row.fuelMax);
    this.fuelType = num(row.fuelType);
    this.vehiclePayment = num(row.vehiclePayment);
    this.vehicleType = num(row.vehicleType);
    this.maxWeight = num(row.maxWeight);
    this.price = num(row.price);
    this.gps = bool(row.gps);
    this.alarm = bool(row.alarm);
    this.chipTuning = bool(row.chip_tuning); // CHIPTUNE V129
    this.sender = bool(row.sender);
    this.nontradeable = bool(row.nontradeable);
    this.hasNeon = bool(row.hasNeon);
    this.neon = [num(row.neonRed), num(row.neonGreen), num(row.neonBlue)];
    this.colorHeadlights = num(row.colorHeadlights);
    this.note = String(row.note ?? '');
    this.trunk = new PersistentBag('trunk', this.id);
    this.gloveBox = new PersistentBag('gloveBox', this.id);
    this.camper = CAMPER_TYPES.has(this.typeId) ? new PersistentBag('camper', this.id) : null;
  }

  /**
   * loadVehicleSync, -Items, -GloveBoxItems, -Keys, CamperInv, Tuning.
   * Audit 12.12.2026: Schlüssel immer laden wie im Bestand (VehicleHandler.loadVehicleKeys ohne Bedingung) – die
   * frühere Bedingung fractionId === -1 griff nie (character_vehicles.fractionID ist unsigned).
   */
  async loadDetails(q: Queryable): Promise<void> {
    const [sync, keys, tuning] = await Promise.all([
      q.query('SELECT * FROM `character_vehicles_sync` WHERE `vehID` = ?', [this.id]),
      q.query('SELECT `characterID` FROM `vehicle_key` WHERE `vehicleID` = ?', [this.id]),
      q.query('SELECT `type`, `value` FROM `character_vehicles_tuning` WHERE `vehicleID` = ?', [this.id]),
      this.trunk.loadFrom(q),
      this.gloveBox.loadFrom(q),
      this.camper?.loadFrom(q),
    ]);
    const s = sync[0];
    if (s) {
      this.health = num(s.health, 1000);
      this.wheels = [0, 1, 2, 3].map((i) => num(s[`wheel${i}`]));
      this.doors = [0, 1, 2, 3].map((i) => num(s[`door${i}`]));
      this.windows = [0, 1, 2, 3].map((i) => num(s[`window${i}`], 3));
    }
    for (const k of keys) this.keys.add(num(k.characterID));
    for (const t of tuning) this.tuning.set(num(t.type), num(t.value));
  }

  /** NAPI.Vehicle.CreateVehicle + SharedData/Data; Lackierung 66/67 aus dem Tuning, übrige Teile per State Bag */
  spawn(): number {
    const hash = GetHashKey(this.modelName);
    const ent = trackEntity(CreateVehicleServerSetter(hash, spawnType(this.modelName, this.vehicleType), this.x, this.y, this.z, this.r), 'vehicle', 'Fahrzeuge (ausgeparkt)');
    if (!ent || !DoesEntityExist(ent)) {
      log.warn(`Fahrzeug ${this.id} (${this.modelName}) konnte nicht erzeugt werden`);
      return 0;
    }
    this.entity = ent;
    SetEntityRoutingBucket(ent, 0);
    SetVehicleColours(ent, this.tuning.get(TUNING_PRIMARY) ?? this.primaryColor, this.tuning.get(TUNING_SECONDARY) ?? this.secondaryColor);
    SetVehicleNumberPlateText(ent, this.plate);
    SetVehicleDoorsLocked(ent, this.locked ? 2 : 1);
    const st = Entity(ent).state;
    st.set('isPlayer', false, true);
    st.set('id', this.id, true);
    st.set('displayName', this.displayName, true);
    st.set('IndicatorLeft', false, true);
    st.set('IndicatorRight', false, true);
    st.set('colorHeadlights', this.colorHeadlights, true);
    st.set('neon', this.hasNeon && this.hasNeonActive ? this.neon : false, true);
    st.set('vehicleType', this.vehicleType, true);
    st.set('engine', this.engine, true);
    st.set('engineMultiplier', this.engineMultiplier, true);
    st.set('bulletproofTyres', BULLETPROOF_TYRES.has(this.id), true);
    st.set('mods', [...this.tuning].filter(([t]) => t !== TUNING_PRIMARY && t !== TUNING_SECONDARY), true);
    this.publishDamage();
    this.lastPos = null;
    return ent;
  }

  exists(): boolean {
    return this.entity !== 0 && DoesEntityExist(this.entity);
  }

  /** Audit 12.12.2026: offene Schreibvorgänge von Kofferraum/Handschuhfach/Camper abwarten (vor Despawn/Neuladen) */
  async flushStorage(): Promise<void> {
    await Promise.all([this.trunk.flush(), this.gloveBox.flush(), this.camper?.flush()]);
  }

  despawn(): void {
    if (this.exists()) DeleteEntity(this.entity);
    this.entity = 0;
  }

  position(): Vec3 {
    if (!this.exists()) return { x: this.x, y: this.y, z: this.z };
    const [x, y, z] = GetEntityCoords(this.entity);
    return { x: x!, y: y!, z: z! };
  }

  /** SharedData health/wheel0–3/door0–3/window0–3 */
  publishDamage(): void {
    if (!this.exists()) return;
    const st = Entity(this.entity).state;
    st.set('health', this.health, true);
    for (let i = 0; i < 4; i++) {
      st.set(`wheel${i}`, this.wheels[i], true);
      st.set(`door${i}`, this.doors[i], true);
      st.set(`window${i}`, this.windows[i], true);
    }
  }

  setLocked(locked: boolean, persist: boolean): void {
    this.locked = locked;
    if (this.exists()) SetVehicleDoorsLocked(this.entity, locked ? 2 : 1);
    if (persist) void db().execute('UPDATE `character_vehicles` SET `door` = ? WHERE `id` = ?', [locked ? 1 : 0, this.id]).catch((e) => log.error('Schloss speichern', e));
  }

  setEngine(on: boolean, persist: boolean): void {
    this.engine = on;
    if (this.exists()) Entity(this.entity).state.set('engine', on, true);
    if (persist) void db().execute('UPDATE `character_vehicles` SET `engine` = ? WHERE `id` = ?', [on ? 1 : 0, this.id]).catch((e) => log.error('Motor speichern', e));
  }

  /** fix() */
  fix(): void {
    this.health = 1000;
    this.wheels = [0, 0, 0, 0];
    this.doors = [0, 0, 0, 0];
    this.windows = [3, 3, 3, 3];
    this.publishDamage();
  }

  /** Vehicles.saveStats: Motor, km, Tank */
  async saveStats(): Promise<void> {
    this.statsDirty = false;
    await db().execute('UPDATE `character_vehicles` SET `engine` = ?, `km` = ?, `fuel` = ? WHERE `id` = ?', [this.engine ? 1 : 0, Math.round(this.km * 1000) / 1000, r2(this.fuel), this.id]);
  }

  /** saveVehiclePos (Schäden; die Position schrieb der Bestand hier nie, s. exitVehicle) */
  async saveSync(): Promise<void> {
    if (this.health < 0) this.health = 0;
    const [w, d, win] = [this.wheels, this.doors, this.windows];
    await db().execute(
      'INSERT INTO `character_vehicles_sync` (`vehID`, `wheel0`, `wheel1`, `wheel2`, `wheel3`, `door0`, `door1`, `door2`, `door3`, `window0`, `window1`, `window2`, `window3`, `health`) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE `wheel0` = VALUES(`wheel0`), `wheel1` = VALUES(`wheel1`), `wheel2` = VALUES(`wheel2`), `wheel3` = VALUES(`wheel3`), ' +
        '`door0` = VALUES(`door0`), `door1` = VALUES(`door1`), `door2` = VALUES(`door2`), `door3` = VALUES(`door3`), `window0` = VALUES(`window0`), `window1` = VALUES(`window1`), `window2` = VALUES(`window2`), `window3` = VALUES(`window3`), `health` = VALUES(`health`)',
      [this.id, ...w, ...d, ...win, r4(this.health)],
    );
  }

  /** exitVehicle: Tank, Position, lastUsed (touch=false beim Server-Stopp: lastUsed unverändert) */
  async savePosition(touch = true): Promise<void> {
    const p = this.position();
    this.x = p.x;
    this.y = p.y;
    this.z = p.z;
    if (this.exists()) this.r = GetEntityHeading(this.entity);
    await db().execute(
      `UPDATE \`character_vehicles\` SET \`fuel\` = ?, \`x\` = ?, \`y\` = ?, \`z\` = ?, \`r\` = ?${touch ? ', `lastUsed` = CURRENT_TIMESTAMP()' : ''} WHERE \`id\` = ?`,
      [r2(this.fuel), r4(this.x), r4(this.y), r4(this.z), r4(this.r), this.id],
    );
  }

  /** giveKey / removeKeys */
  async giveKey(characterId: number): Promise<void> {
    this.keys.add(characterId);
    await db().execute('INSERT IGNORE INTO `vehicle_key` (`vehicleID`, `characterID`) VALUES (?, ?)', [this.id, characterId]);
  }
  async removeKeys(): Promise<void> {
    this.keys.clear();
    await db().execute('DELETE FROM `vehicle_key` WHERE `vehicleID` = ?', [this.id]);
  }

  /** Gewicht der Lager (getInventoryWeight / getGloveBoxWeight / getCamperInventoryWeight) */
  trunkWeight(): number {
    return this.trunk.weight();
  }
}

/* ---------- Register ---------- */
const byId = new Map<number, IvVehicle>();
const byEntity = new Map<number, IvVehicle>();

export function addVehicle(v: IvVehicle): void {
  byId.set(v.id, v);
  if (v.entity) byEntity.set(v.entity, v);
}
export function indexEntity(v: IvVehicle): void {
  for (const [e, x] of byEntity) if (x === v) byEntity.delete(e);
  if (v.entity) byEntity.set(v.entity, v);
}
export function removeVehicle(v: IvVehicle): void {
  byId.delete(v.id);
  for (const [e, x] of byEntity) if (x === v) byEntity.delete(e);
}
export const vehicleById = (id: number) => byId.get(id);
export const vehicleByEntity = (ent: number) => byEntity.get(ent);
export const allVehicles = () => byId.values();
export function clearVehicles(): void {
  byId.clear();
  byEntity.clear();
}

/** Fahrzeug verschwindet (Einparken, Abschleppen): Leitstelle/Streifen (FRA) hängen sich hier ein */
const removedListeners: ((v: IvVehicle) => void)[] = [];
export function onVehicleRemoved(fn: (v: IvVehicle) => void): void {
  removedListeners.push(fn);
}
export function despawnAndForget(v: IvVehicle): void {
  v.despawn();
  removeVehicle(v);
  for (const fn of removedListeners) fn(v);
}
