import { arg } from '../../shared/validation';
import { businessBankTransaction } from '../business/bank';
import { characterOf, type Character } from '../character/character';
import { loadConfig } from '../core/config';
import type { Queryable, Row } from '../core/db';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { every } from '../core/timers';
import { addBlip, removeWorldItem } from '../core/world-entities';
import { onPressE } from '../keypress/press-e';
import { ownSpecialVehicle } from './special';
import { allVehicles, vehicleByEntity, vehicleById, type IvVehicle } from './vehicle';
import { round2, roundMoney, distance3 as dist } from '../../shared/math';
import { dbNum as n } from '../core/db-values';
import { defineSetting } from '../core/server-settings';

/**
 * ECO-07 Tankstellen und Ölpumpen (Handler/FuelStation, Handler/OilPump, Load/LoadFuelstations.cs, LoadOilPump.cs,
 * RemoteEvent/Fuelstation, RemoteEvent/Oilpump, MenuVehicleEvent.menu_veh_fillFuel, PressE „Ölpumpe“ /
 * „Tankstelle füllen“, SaveThreads.pumpOil / fillOil / fillOilInFuelstation).
 *
 * Ablauf: Ölpumpen in Business-Besitz fördern alle 45 min 35–83 Liter (max. 4800). Ein Tanklaster (Typ 795) wird an
 * der Pumpe befüllt (alle 12 s ein Ölfass, Item 212, in den Kofferraum) und an einer Tankstelle entladen (alle 6 s ein
 * Fass = 1,6912 Liter in den Tankstellenvorrat). Tanken über das X-Menü an einer passenden Zapfsäule.
 *
 * Abweichungen mit Grund (KNOWN_ISSUES):
 * - SEC-56: `fuelStation_pay` nahm Menge, Fahrzeug, Tankstelle und Kraftstoffart vom Client – ohne Entfernung,
 *   negative Menge zahlte Geld aus, „Elektro“ umging den Vorrat und zahlte nur 25 % an das Business. Jetzt gilt
 *   nur das Fenster, das der Server an dieser Zapfsäule geöffnet hat, Art aus dem Fahrzeug, Menge > 0.
 *   `oilpump_fill` nahm jede Fahrzeug-ID und prüfte die Berechtigung nur in der Oberfläche – jetzt nur Tanklaster
 *   an dieser Pumpe und nur Mitglieder des besitzenden Business.
 * - BUG-71: Der Befüll-Thread beendete nie (er entfernte statt des Auftrags die Ölpumpe mit der Fahrzeug-ID aus
 *   der Liste). Jetzt endet der Auftrag, wenn Pumpe leer, Kofferraum voll oder der Laster weggefahren ist.
 */
const log = createLogger('fuel');

export const TANKER_TYPE = 795;
export const OIL_ITEM = 212;
const OIL_ITEM_WEIGHT = 0.5;
const LITERS_PER_BARREL = 1.6912;
/* 13.12.2026 (Betreiberwunsch): Förderung, Pumpenkapazität und Elektro-Anteil live über /settings (Kategorie „Tankstellen“) */
const FUEL_CATEGORY = 'Tankstellen';
const S_OIL_MAX = defineSetting({ key: 'fuel.oilPumpCapacity', label: 'Ölpumpe: Kapazität (Liter)', category: FUEL_CATEGORY, type: 'int', default: 4800, min: 100, max: 1_000_000 });
const S_OIL_MIN = defineSetting({ key: 'fuel.oilPerTickMin', label: 'Ölpumpe: Förderung je Takt mindestens (Liter)', category: FUEL_CATEGORY, type: 'int', default: 35, min: 0, max: 10_000, hint: 'Takt alle 45 min' });
const S_OIL_RANDOM = defineSetting({ key: 'fuel.oilPerTickRandom', label: 'Ölpumpe: Zufallszuschlag je Takt (Liter, 0 … Wert−1)', category: FUEL_CATEGORY, type: 'int', default: 49, min: 1, max: 10_000, hint: 'Standard 35 + 0…48 = 35–83 Liter' });
const S_ELECTRIC_SHARE = defineSetting({ key: 'fuel.electricBusinessPercent', label: 'Elektro-Laden: Anteil des Tankstellen-Business am Preis (%)', category: FUEL_CATEGORY, type: 'int', default: 25, min: 0, max: 100, hint: 'Benzin/Diesel: 100 % (Vorrat der Tankstelle)' });
const PUMP_RANGE = 4;
const PUMP_VEHICLE_RANGE = 15;
const PUMP_FILL_RANGE = 10;
const STATION_RANGE = 50;
const UNLOAD_RANGE = 25;
/** MenuVehicleEvent: maxDistance 1.7 × 4 */
const NOZZLE_RANGE = 6.8;
const MENU_RANGE = 15;
const FUEL_KEY = 'fuelWindow';
const OIL_KEY = 'oilpumpWindow';

export interface FuelPump {
  x: number;
  y: number;
  z: number;
  type: number;
}
export interface FuelStation {
  id: number;
  x: number;
  y: number;
  z: number;
  name: string;
  price: number;
  liters: number;
  benzin: number;
  diesel: number;
  electro: number;
  kerosin: number;
  ownerBusinessId: number;
  sellable: boolean;
  pumps: FuelPump[];
}
export interface OilPump {
  id: number;
  x: number;
  y: number;
  z: number;
  amount: number;
  price: number;
  ownerBusinessId: number;
}

const stations = new Map<number, FuelStation>();
const oilPumps = new Map<number, OilPump>();
/** Fahrzeug-ID → Ölpumpe (Var.fillOil) */
const filling = new Map<number, number>();
/** Fahrzeug-ID → Tankstelle (Var.fillOilFuelstation) */
const unloading = new Map<number, number>();

const pos = (s: { x: number; y: number; z: number }): Vec3 => ({ x: s.x, y: s.y, z: s.z });

export const stationById = (id: number) => stations.get(id);
export const oilPumpById = (id: number) => oilPumps.get(id);
export const allStations = () => stations.values();
export const allOilPumps = () => oilPumps.values();
export const fillingJobs = () => filling;
export const unloadingJobs = () => unloading;
export function setFuel(s: FuelStation[], o: OilPump[] = []): void {
  stations.clear();
  oilPumps.clear();
  filling.clear();
  unloading.clear();
  for (const x of s) stations.set(x.id, x);
  for (const x of o) oilPumps.set(x.id, x);
}

const pumpsOf = (pumps: readonly Row[], id: number) => pumps.filter((p) => n(p.fuelstationID) === id).map((p) => ({ x: n(p.x), y: n(p.y), z: n(p.z), type: n(p.type) }));
function stationFromRow(r: Row, pumps: readonly Row[]): FuelStation {
  const id = n(r.id);
  return {
    id,
    x: n(r.x),
    y: n(r.y),
    z: n(r.z),
    name: String(r.fuelname ?? ''),
    price: n(r.price),
    liters: n(r.liters),
    benzin: n(r.benzin),
    diesel: n(r.diesel),
    electro: n(r.electro),
    kerosin: n(r.kersoin),
    ownerBusinessId: n(r.owningBusinessID),
    sellable: Boolean(n(r.sellable)),
    pumps: pumpsOf(pumps, id),
  };
}
const oilFromRow = (r: Row): OilPump => ({
  id: n(r.id),
  x: n(r.x),
  y: n(r.y),
  z: n(r.z),
  amount: n(r.amount),
  price: n(r.price),
  ownerBusinessId: n(r.ownerBusinessID),
});
/** Tankstellen-/Ölpumpen-ID → Blip (13.12.2026: Bau-Befehle ohne Neustart) */
const stationBlips = new Map<number, number>();
const oilBlips = new Map<number, number>();
const stationBlip = (s: FuelStation) => stationBlips.set(s.id, addBlip(361, pos(s), 1.0, 44, 'Tankstelle', 255, true, 'fuel'));
const oilBlip = (o: OilPump) => {
  if (loadConfig().testServer) oilBlips.set(o.id, addBlip(415, pos(o), 1.0, 3, 'Ölpumpe', 255, true, 'farming'));
};

export async function loadFuel(q: Queryable, spawn = true): Promise<void> {
  const pumps = await q.query('SELECT * FROM `fuelstation_fuelpumps`');
  const list: FuelStation[] = [];
  for (const r of await q.query('SELECT * FROM `fuelstation`')) {
    const s = stationFromRow(r, pumps);
    list.push(s);
    if (spawn) stationBlip(s);
  }
  const oil: OilPump[] = (await q.query('SELECT * FROM `oilstation`')).map(oilFromRow);
  if (spawn) for (const o of oil) oilBlip(o);
  setFuel(list, oil);
  log.info(`Tankstellen (${stations.size}), Zapfsäulen (${pumps.length}), Ölpumpen (${oilPumps.size}) geladen`);
}

/**
 * 13.12.2026 (Bau-Befehle ohne Neustart): Tankstelle nach Anlegen, Verschieben, neuer Zapfsäule oder Löschen aus der
 * Datenbank nachziehen. Eine geladene Tankstelle behält ihren Laufzeitzustand (Literstand, Preise, laufende Lieferungen);
 * nur Position, Name und Zapfsäulen werden übernommen. Fehlt die Zeile, ist sie entfernt.
 */
export async function reloadFuelStation(q: Queryable, id: number): Promise<void> {
  const blip = stationBlips.get(id);
  stationBlips.delete(id);
  if (blip !== undefined) removeWorldItem(blip);
  const [r] = await q.query('SELECT * FROM `fuelstation` WHERE `id` = ?', [id]);
  if (!r) {
    stations.delete(id);
    return;
  }
  const fresh = stationFromRow(r, await q.query('SELECT * FROM `fuelstation_fuelpumps` WHERE `fuelstationID` = ?', [id]));
  const s = stations.get(id);
  if (s) Object.assign(s, { x: fresh.x, y: fresh.y, z: fresh.z, name: fresh.name, pumps: fresh.pumps });
  else stations.set(id, fresh);
  stationBlip(stations.get(id)!);
}

/** 13.12.2026: Ölpumpe nachziehen (wie reloadFuelStation – Füllstand und Besitz bleiben, nur die Position wird übernommen). */
export async function reloadOilPump(q: Queryable, id: number): Promise<void> {
  const blip = oilBlips.get(id);
  oilBlips.delete(id);
  if (blip !== undefined) removeWorldItem(blip);
  const [r] = await q.query('SELECT * FROM `oilstation` WHERE `id` = ?', [id]);
  if (!r) {
    oilPumps.delete(id);
    return;
  }
  const fresh = oilFromRow(r);
  const o = oilPumps.get(id);
  if (o) Object.assign(o, { x: fresh.x, y: fresh.y, z: fresh.z });
  else oilPumps.set(id, fresh);
  oilBlip(oilPumps.get(id)!);
}

/* ---------- Tanken ---------- */
/** FuelPumpHandler.checkType: Säule 3 alles, 0 → Diesel/Benzin, 1 → Elektro, 2 → Kerosin */
export function pumpAccepts(pumpType: number, fuelType: number): boolean {
  if (pumpType === 3) return true;
  if (pumpType === 0) return fuelType === 1 || fuelType === 2;
  if (pumpType === 1) return fuelType === 0;
  if (pumpType === 2) return fuelType === 3;
  return false;
}
export const fuelTypeName = (t: number) => (t === 0 ? 'Elektro' : t === 1 ? 'Diesel' : t === 2 ? 'Benzin' : 'Kerosin');
export const fuelPrice = (s: FuelStation, t: number) => (t === 0 ? s.electro : t === 1 ? s.diesel : t === 2 ? s.benzin : s.kerosin);

async function companyName(businessId: number): Promise<string> {
  if (businessId <= 0) return 'Staat';
  const [r] = await db().query('SELECT `name` FROM `business` WHERE `id` = ?', [businessId]);
  return String(r?.name ?? '');
}

async function stationData(s: FuelStation, v: IvVehicle): Promise<string> {
  const missing = v.maxFuel - v.fuel >= 0.01 ? v.maxFuel - v.fuel : 0;
  return JSON.stringify({
    id: s.id,
    name: s.name,
    type: fuelTypeName(v.fuelType),
    company: await companyName(s.ownerBusinessId),
    price: fuelPrice(s, v.fuelType),
    fuelAmount: 0,
    fuel: round2(s.liters),
    maxFuel: missing,
    vehicleID: v.id,
  });
}

/** menu_veh_fillFuel */
export async function openFuelWindow(p: IvPlayer, vehId: number): Promise<void> {
  // Bestand: Jobfahrzeug (−1002, nur das eigene) und −1003 können nicht getankt werden (MenuVehicleEvent.cs:423-437)
  if (vehId === -1003 || (vehId === -1002 && p.accountId != null && ownSpecialVehicle(p.accountId, -1002))) {
    notify(p, 'red', 'Fahrzeuginformation', 'Der Fahrzeug kann nicht getankt werden!');
    return;
  }
  const v = vehicleById(vehId);
  if (!v || !v.exists() || p.distanceTo(v.position()) > MENU_RANGE) return;
  const at = v.position();
  for (const s of stations.values()) {
    if (dist(at, pos(s)) > STATION_RANGE) continue;
    for (const pump of s.pumps) {
      if (dist(at, pos(pump)) > NOZZLE_RANGE) continue;
      if (!pumpAccepts(pump.type, v.fuelType)) return notify(p, 'red', 'Fahrzeuginformation', 'Du steht an der falschen Tanksäule!');
      if (v.engine) return notify(p, 'red', 'Fahrzeuginformation', 'Der Motor vom Fahrzeug muss ausgemacht werden!');
      if (v.locked) return notify(p, 'red', 'Fahrzeuginformation', 'Das Fahrzeug muss offen sein!');
      p.data.set(FUEL_KEY, { stationId: s.id, vehId: v.id });
      p.triggerEvent('window_show', 'Fuelstation', await stationData(s, v));
      p.triggerEvent('mouse_set', true);
      return;
    }
  }
}

/** Fenster gilt nur für diese Tankstelle und dieses Fahrzeug, beide noch in Reichweite */
function fuelSession(p: IvPlayer, stationId: number, vehId: number): { s: FuelStation; v: IvVehicle } | undefined {
  const w = p.data.get(FUEL_KEY) as { stationId: number; vehId: number } | undefined;
  if (!w || w.stationId !== stationId || w.vehId !== vehId) return undefined;
  const s = stations.get(stationId);
  const v = vehicleById(vehId);
  if (!s || !v || !v.exists()) return undefined;
  if (dist(v.position(), pos(s)) > STATION_RANGE || p.distanceTo(v.position()) > MENU_RANGE) return undefined;
  return { s, v };
}

// fuelstation_request/fuelstation_responseData entfernt 12.12.2026 (tot): kein Client/UI fragte an, Daten kommen per window_show

export async function payFuel(p: IvPlayer, c: Character, fuel: number, vehId: number, stationId: number): Promise<void> {
  const found = fuelSession(p, stationId, vehId);
  if (!found || !Number.isFinite(fuel) || fuel <= 0) return;
  const { s, v } = found;
  const type = fuelTypeName(v.fuelType);
  const price = roundMoney(fuelPrice(s, v.fuelType) * fuel); // Literpreis bleibt mit Cent, Rechnung in ganzen Dollar
  if (price === 0) return;
  if (c.moneyHand - price < 0) return notify(p, 'red', 'Tankstelle', 'Du hast nicht genug Bargeld mit!');
  const employer = v.fractionId >= 1 && v.fractionId <= 6;
  if (employer) {
    if (!c.duty) return notify(p, 'red', 'Tankstelle', 'Du bist nicht im Dienst!');
    if (c.fractionId < 1 || c.fractionId > 6) return notify(p, 'red', 'Tankstelle', 'Du hast keinen Schlüssel für das Fahrzeug!');
  }
  const owned = s.ownerBusinessId > 0;
  if (owned && s.liters - fuel < 0 && type !== 'Elektro') return notify(p, 'red', 'Tankstelle', 'Die Tankstelle ist leer!');
  if (v.fuel + fuel > v.maxFuel + 0.25) return notify(p, 'red', 'Tankstelle', 'So viel passt nicht in den Tank!');
  v.fuel += fuel;
  v.statsDirty = true;
  if (employer) notify(p, 'green', 'Tankstelle', `Kosten fürs Tanken $${price} vom Arbeitgeber übernommen!`);
  else {
    c.handTransaction('Tanken', -price);
    notify(p, 'green', 'Tankstelle', `Du hast $${price} bezahlt!`);
  }
  p.data.delete(FUEL_KEY);
  if (!owned) return;
  // Bestand: Strom kommt nicht aus dem Vorrat, das Business erhält dafür 25 %
  if (type !== 'Elektro') await setLiters(s, s.liters - fuel);
  await businessBankTransaction(s.ownerBusinessId, 'Tankeinnahmen', type !== 'Elektro' ? price : (price * S_ELECTRIC_SHARE.get()) / 100, c.characterId).catch((e) =>
    log.error(`Tankeinnahmen für Business ${s.ownerBusinessId} nicht gebucht`, e),
  );
}

async function setLiters(s: FuelStation, liters: number): Promise<void> {
  s.liters = liters;
  await db().execute('UPDATE `fuelstation` SET `liters` = ? WHERE `id` = ?', [round2(liters), s.id]);
}

/* ---------- Ölpumpe ---------- */
async function isMember(businessId: number, characterId: number): Promise<boolean> {
  if (businessId <= 0) return false;
  return (await db().query('SELECT 1 FROM `business_member` WHERE `businessID` = ? AND `memberCharacterID` = ?', [businessId, characterId])).length > 0;
}
const tankersNear = (o: OilPump) => [...allVehicles()].filter((v) => v.exists() && v.typeId === TANKER_TYPE && dist(v.position(), pos(o)) <= PUMP_VEHICLE_RANGE);

async function pressEOilPump(p: IvPlayer, c: Character): Promise<boolean> {
  for (const o of oilPumps.values()) {
    if (p.distanceTo(pos(o)) > PUMP_RANGE) continue;
    const vehicles = tankersNear(o).map((v) => ({ displayName: v.displayName, id: v.id, numplate: v.plate }));
    const owner = o.ownerBusinessId > 0 ? await companyName(o.ownerBusinessId) : '';
    const permission = await isMember(o.ownerBusinessId, c.characterId);
    p.data.set(OIL_KEY, o.id);
    p.triggerEvent('window_show', 'Oilpump', JSON.stringify({ id: o.id, owner: owner || 'Staat', liters: o.amount, permission, vehicles }));
    p.triggerEvent('mouse_set', true);
    return true;
  }
  return false;
}

export async function startFilling(p: IvPlayer, c: Character, vehId: number): Promise<void> {
  const o = oilPumps.get(Number(p.data.get(OIL_KEY) ?? -1));
  if (!o || p.distanceTo(pos(o)) > PUMP_RANGE) return;
  if (o.amount < 40) return notify(p, 'red', 'Ölpump', 'Die Pumpe hat noch nicht genug Öl!');
  const v = vehicleById(vehId);
  if (!v || !tankersNear(o).includes(v) || !(await isMember(o.ownerBusinessId, c.characterId))) return;
  if (filling.has(vehId)) return notify(p, 'red', 'Ölpumpe', 'Der Tanklaster wird schon befüllt!');
  filling.set(vehId, o.id);
  notify(p, 'green', 'Ölpumpe', 'Der Tanklaster wird befüllt!');
}

/** PressE „Tankstelle füllen“: im Tanklaster an einer Tankstelle Entladen an/aus */
function pressEUnload(p: IvPlayer): boolean {
  const ent = GetVehiclePedIsIn(p.ped, false);
  if (!ent) return false;
  for (const s of stations.values()) {
    if (p.distanceTo(pos(s)) > UNLOAD_RANGE) continue;
    const v = vehicleByEntity(ent);
    if (!v || v.typeId !== TANKER_TYPE) continue;
    if (unloading.has(v.id)) {
      unloading.delete(v.id);
      notify(p, 'red', 'Tankstelle', 'Der Tanklaster wird nicht mehr entladen!');
    } else {
      unloading.set(v.id, s.id);
      notify(p, 'green', 'Tankstelle', 'Der Tanklaster wird entladen!');
    }
    return true;
  }
  return false;
}

/* ---------- Hintergrund ---------- */
/** OilPumpHandler.fill (alle 45 min): nur Pumpen in Business-Besitz */
export async function pumpOil(rand: () => number = Math.random): Promise<void> {
  for (const o of oilPumps.values()) {
    if (o.ownerBusinessId < 1) continue;
    const max = S_OIL_MAX.get();
    const add = S_OIL_MIN.get() + Math.floor(rand() * S_OIL_RANDOM.get());
    if (o.amount + add <= max) o.amount += add;
    else if (o.amount > max) o.amount = max;
    else continue;
    await db().execute('UPDATE `oilstation` SET `amount` = ? WHERE `id` = ?', [o.amount, o.id]);
  }
}

/** SaveThreads.fillOil (alle 12 s): ein Fass je Laster */
export async function fillTick(): Promise<void> {
  for (const [vehId, pumpId] of [...filling]) {
    const v = vehicleById(vehId);
    const o = oilPumps.get(pumpId);
    if (!v || !v.exists() || !o || dist(v.position(), pos(o)) > PUMP_FILL_RANGE || o.amount - 1 < 0 || v.trunkWeight() + OIL_ITEM_WEIGHT > v.maxWeight) {
      filling.delete(vehId);
      continue;
    }
    v.trunk.add(OIL_ITEM, 1);
    o.amount -= 1;
    await db().execute('UPDATE `oilstation` SET `amount` = ? WHERE `id` = ?', [o.amount, o.id]);
  }
}

/** SaveThreads.fillOilInFuelstation (alle 6 s): ein Fass je Laster in den Vorrat */
export async function unloadTick(): Promise<void> {
  for (const [vehId, stationId] of [...unloading]) {
    const v = vehicleById(vehId);
    const s = stations.get(stationId);
    if (!v || !v.exists() || !s || dist(v.position(), pos(s)) > UNLOAD_RANGE || v.trunk.amount(OIL_ITEM) < 1) {
      unloading.delete(vehId);
      continue;
    }
    v.trunk.take(OIL_ITEM, 1);
    await setLiters(s, s.liters + LITERS_PER_BARREL);
  }
}

export function registerFuel(): void {
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  onPressE('oilpump', pressEOilPump);
  onPressE('fuelstationUnload', pressEUnload);
  onClient('menu_veh_fillFuel', [arg.int()] as const, withChar((p, _c, vehId) => openFuelWindow(p, vehId)));
  // Bestand: (fuel, vehID, stationID, type) – die Art kommt aus dem Fahrzeug
  onClient('fuelStation_pay', [arg.num(0, 100_000), arg.int(), arg.int(), arg.optional(arg.str(16), '')] as const, withChar((p, c, fuel, vehId, stationId) =>
    payFuel(p, c, fuel, vehId, stationId),
  ));
  onClient('oilpump_fill', [arg.int()] as const, withChar(startFilling));
  every('oil:pump', 45 * 60_000, () => pumpOil());
  every('oil:fill', 12_000, fillTick);
  every('oil:unload', 6_000, unloadTick);
}
