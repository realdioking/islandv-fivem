import { arg } from '../../shared/validation';
import { logAdmin } from '../admin/log';
import { businessBankDebit, businessBankTransaction } from '../business/bank';
import { characterOf, characters, type Character } from '../character/character';
import { command } from '../chat/registry';
import type { Queryable } from '../core/db';
import { db } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { logKeypress } from '../core/gamelog';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { every } from '../core/timers';
import { addBlip } from '../core/world-entities';
import { requestPayment } from '../economy/payment';
import { debitFractionMoneyIfCovered, fractionBankTransaction } from '../fraction/bank';
import { registerItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { onPressF10, registerPressF10 } from '../keypress/press-f10';
import { despawnAndForget, vehicleByEntity, vehicleById, type IvVehicle } from './vehicle';
import { can, defineRights } from '../core/rights';
import { round2 as money } from '../../shared/math';
import { Fraction } from '../../shared/fractions';
import { defineSetting } from '../core/server-settings';
import { logService } from '../fraction/service-log';

const R = defineRights('Tuning', {
  tune: { label: '/tune – Tuning-Menü am eigenen Fahrzeug öffnen', minRank: 7 },
  freeTuning: { label: 'Tuning ohne eigene Werkstatt vorschauen und kostenlos direkt speichern', minRank: 8 },
});

/**
 * VEH-04 Tuning & Optik: Load/LoadTuning.cs, Handler/Tuning/*, RemoteEvent/Tuning/TuningEvent.cs, Neon/NeonEvent.cs,
 * ColoredHeadlights/*, Carpainting/*, Carplates/*, NativeUI/CarWash/*, PaymentEvent.cs (tuning_*, carplate_*,
 * vehUnplate_*), MenuVehicleEvent.menu_veh_unplate, PressF10 (Tuning), PressK (Neon), ItemTools 76/211/277/317,
 * ChatEvent /tune, SaveThreads.checkTuning.
 *
 * Fehlerbilder des Bestands, hier behoben (Details KNOWN_ISSUES):
 * - SEC-45: Teile, Preise und Bezahlende kamen ungeprüft vom Client; Annahme (accept) ging für jede Fahrzeug-ID und
 *   jeden Spieler – z. B. Fraktionsgeld für fremde Tunings ausgeben, Wunschkennzeichen zum Preis eines generierten,
 *   Abmelden beliebiger Fahrzeuge. Jetzt: Sitzung pro Werkstattvorgang, Teile gegen tuning_category, Annahme nur durch
 *   die angefragte Person, Kennzeichen geprüft.
 * - BUG-56: Arbeitszeit-Text hängte die Null hinten an („01:5“ + „0“ = 1 h 50 statt 1 h 05).
 * - BUG-57: Neon/Scheinwerfer: Ablehnen entfernte den falschen Auftrag, erneutes Angebot warf eine Ausnahme;
 *   Ablehnen kam ohne Fahrzeug-ID vom Fenster und lief nie. Unternehmens-Tuning schrieb die 45 % fürs Tuner-Unternehmen
 *   dem zahlenden Unternehmen gut. character_vehicles_tuning hat keinen Schlüssel – ON DUPLICATE KEY legte Dubletten an.
 */
const log = createLogger('tuning');

/* ---------- Einstellungen (13.12.2026, Betreiberwunsch: live über /settings, Kategorie „Tuning & KFZ“) ---------- */
const TUNING_CATEGORY = 'Tuning & KFZ';
const S_MAX_WORK = defineSetting({ key: 'tuning.maxWorkPrice', label: 'Tuning: höchste Arbeitskosten je Auftrag ($)', category: TUNING_CATEGORY, type: 'int', default: 50_000, min: 0, max: 10_000_000 });
const S_WORK_TIME = defineSetting({ key: 'tuning.workTimePercent', label: 'Tuning: Werkstattzeit in % der Bestandszeiten', category: TUNING_CATEGORY, type: 'int', default: 100, min: 0, max: 1000, hint: '0 = sofort fertig; Bestand je Teil 5–50 Minuten' });
const S_PART_PERCENT = defineSetting({ key: 'tuning.partPricePercent', label: 'Tuning: Preis je Teil in % des Fahrzeugpreises', category: TUNING_CATEGORY, type: 'number', default: 1, min: 0, max: 100 });
/** feste Rechnungsposten der Anmeldung (Anmeldegebühr, Arbeitskosten); der Rest ist der Kennzeichen-Anteil */
const PLATE_REGISTRATION = 1500;
const PLATE_WORK = 750;
const S_PLATE = defineSetting({ key: 'tuning.platePrice', label: 'Anmeldung mit generiertem Kennzeichen: Gesamtpreis ($)', category: TUNING_CATEGORY, type: 'int', default: 3000, min: PLATE_REGISTRATION + PLATE_WORK, max: 1_000_000, hint: '20 % an den Mitarbeiter, 60 % an Fraktion 4' });
const S_WISH_PLATE = defineSetting({ key: 'tuning.wishPlatePrice', label: 'Anmeldung mit Wunschkennzeichen: Gesamtpreis ($)', category: TUNING_CATEGORY, type: 'int', default: 10_000, min: PLATE_REGISTRATION + PLATE_WORK, max: 10_000_000, hint: '20 % an den Mitarbeiter, 60 % an Fraktion 4' });

/* ---------- Kategorien und Werkstätten ---------- */
export interface TuningCategory {
  id: number;
  name: string;
  img: string;
  text: string;
  min: number;
  max: number;
}
export interface TuningStore {
  id: number;
  name: string;
  x: number;
  y: number;
  z: number;
  distance: number;
  price: number;
  businessOwnerId: number;
  positions: Vec3[];
}
const categories = new Map<number, TuningCategory>();
const stores = new Map<number, TuningStore>();
/** Var.numberplates – vergebene Kennzeichen (Groß-/Kleinschreibung egal) */
const plates = new Set<string>();
export const plateTaken = (plate: string) => plates.has(plate.toLowerCase());

export function setTuningData(cats: TuningCategory[], list: TuningStore[]): void {
  categories.clear();
  for (const c of cats) categories.set(c.id, c);
  stores.clear();
  for (const s of list) stores.set(s.id, s);
}
export const tuningStores = () => stores.values();

export async function loadTuning(q: Queryable): Promise<void> {
  const cats = (await q.query('SELECT * FROM `tuning_category`')).map((r) => ({
    id: Number(r.id),
    name: String(r.name ?? ''),
    img: String(r.image ?? ''),
    text: String(r.text ?? ''),
    min: Number(r.min),
    max: Number(r.max),
  }));
  const rows = await q.query('SELECT `id`, `name`, `price`, `x`, `y`, `z`, `businessOwnerID`, `distance` FROM `tuning_store`');
  const locs = await q.query('SELECT `tuningStoreID`, `x`, `y`, `z` FROM `tuning_location`');
  const list: TuningStore[] = rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name ?? ''),
    x: Number(r.x),
    y: Number(r.y),
    z: Number(r.z),
    distance: Number(r.distance),
    price: Number(r.price),
    businessOwnerId: Number(r.businessOwnerID ?? 0),
    positions: locs.filter((l) => Number(l.tuningStoreID) === Number(r.id)).map((l) => ({ x: Number(l.x), y: Number(l.y), z: Number(l.z) })),
  }));
  setTuningData(cats, list);
  for (const s of list) addBlip(446, s, 1.0, 4, 'Tuning', 255, true, 'tuning');
  plates.clear();
  for (const r of await q.query("SELECT `numberPlate` FROM `character_vehicles` WHERE `numberPlate` <> ''")) plates.add(String(r.numberPlate).toLowerCase());
  log.info(`Tuning geladen: ${cats.length} Kategorien, ${list.length} Werkstätten, ${plates.size} Kennzeichen`);
}

/** Teile einer Kategorie: min … max−1 (Bestand: Schleife bis Count−1, max ist exklusiv) */
export function partsOf(cat: TuningCategory): { id: number; categoryID: number; name: string; tuningID: number }[] {
  const out = [];
  for (let v = cat.min; v < cat.max; v++) out.push({ id: v - cat.min, categoryID: cat.id, name: `${cat.name} ${v}`, tuningID: v });
  return out;
}
const COLOR_MAX = 160;
const SPECIAL_PRIMARY = 66;
const SPECIAL_SECONDARY = 67;
function validPart(category: number, value: number): boolean {
  if (category === SPECIAL_PRIMARY || category === SPECIAL_SECONDARY) return value >= 0 && value <= COLOR_MAX;
  const cat = categories.get(category);
  return !!cat && value >= cat.min && value < cat.max;
}

/** Arbeitszeit (Vehicles.getTuningTime) in Minuten */
const PART_MINUTES: Record<number, number> = {
  0: 15, 1: 15, 2: 15, 3: 15, 4: 15, 5: 30, 6: 15, 7: 15, 10: 50, 12: 20, 13: 50, 14: 5, 15: 30, 18: 40, 22: 5, 23: 15, 24: 10,
  25: 5, 26: 20, 27: 20, 28: 20, 29: 30, 30: 15, 31: 10, 32: 20, 33: 15, 34: 20, 35: 10, 36: 10, 37: 15, 38: 30, 39: 40,
  40: 10, 41: 30, 42: 30, 43: 25, 44: 20, 45: 30, 46: 20, 48: 15, 53: 5, 54: 30, 55: 15,
};
/** 13.12.2026: Faktor auf die Werkstattzeit (Einstellung tuning.workTimePercent, 100 = Bestand) */
export const tuningMinutes = (parts: { categoryID: number; tuningID: number }[]) =>
  Math.round((parts.reduce((m, p) => (p.tuningID >= 0 ? m + (PART_MINUTES[p.categoryID] ?? 25) : m), 0) * S_WORK_TIME.get()) / 100);
/** BUG-56: „HH:MM“ korrekt mit führender Null */
export const formatDuration = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/* ---------- Fahrzeug, Vorschau, Veröffentlichung ---------- */
function driverVehicle(p: IvPlayer, needDriver = true): IvVehicle | undefined {
  const ent = GetVehiclePedIsIn(p.ped, false);
  if (!ent) return undefined;
  if (needDriver && GetPedInVehicleSeat(ent, -1) !== p.ped) return undefined;
  const v = vehicleByEntity(ent);
  return v?.exists() ? v : undefined;
}
/** Vorschau-Teile je Fahrzeug (veh.vehicle.SetMod ohne Speichern) */
const preview = new Map<number, Map<number, number>>();
const previewColors = new Map<number, [number, number]>();

export function publishLook(v: IvVehicle): void {
  if (!v.exists()) return;
  const mods = new Map(v.tuning);
  for (const [t, val] of preview.get(v.id) ?? []) mods.set(t, val);
  const prim = mods.get(SPECIAL_PRIMARY) ?? v.primaryColor;
  const sec = mods.get(SPECIAL_SECONDARY) ?? v.secondaryColor;
  const [p, s] = previewColors.get(v.id) ?? [prim, sec];
  SetVehicleColours(v.entity, p, s);
  Entity(v.entity).state.set('mods', [...mods].filter(([t]) => t !== SPECIAL_PRIMARY && t !== SPECIAL_SECONDARY), true);
}
function resetPreview(v: IvVehicle): void {
  preview.delete(v.id);
  previewColors.delete(v.id);
  publishLook(v);
}
const neonState = (v: IvVehicle) => (v.hasNeon && v.hasNeonActive ? v.neon : false);
export function publishNeon(v: IvVehicle, override?: [number, number, number] | false): void {
  if (v.exists()) Entity(v.entity).state.set('neon', override ?? neonState(v), true);
}

/** character_vehicles_tuning hat keinen Schlüssel: je Typ löschen und neu schreiben (BUG-57) */
export async function saveParts(v: IvVehicle, parts: { categoryID: number; tuningID: number }[]): Promise<void> {
  await db().transaction(async (tx) => {
    for (const p of parts) {
      await tx.execute('DELETE FROM `character_vehicles_tuning` WHERE `vehicleID` = ? AND `type` = ?', [v.id, p.categoryID]);
      await tx.execute('INSERT INTO `character_vehicles_tuning` (`vehicleID`, `type`, `value`) VALUES (?, ?, ?)', [v.id, p.categoryID, p.tuningID]);
    }
  });
  for (const p of parts) v.tuning.set(p.categoryID, p.tuningID);
}

/** Übergabe an den Tuner: einparken, gesperrt bis Ablauf der Arbeitszeit (vehicle_tuningtime) */
export async function handOver(p: IvPlayer, v: IvVehicle, minutes: number, now = new Date()): Promise<void> {
  await Promise.all([v.saveSync(), v.savePosition(false), v.saveStats()]).catch((e) => log.error(`Fahrzeug ${v.id} speichern`, e));
  preview.delete(v.id);
  previewColors.delete(v.id);
  despawnAndForget(v);
  await v.flushStorage(); // Audit 12.12.2026: Behälter-Schreibvorgänge abschließen, bevor das Fahrzeug als eingeparkt gilt
  notify(p, 'red', 'Tuning', 'Das Fahrzeug wurde an den Tuner übergeben!');
  await db().execute('UPDATE `character_vehicles` SET `inGarage` = 1, `tuning` = 1 WHERE `id` = ?', [v.id]);
  await db().execute('INSERT INTO `vehicle_tuningtime` (`vehicleID`, `dateTime`) VALUES (?, ?)', [v.id, new Date(now.getTime() + minutes * 60_000)]);
}

/** SaveThreads.checkTuning (alle 5 Minuten) */
export async function releaseFinishedTuning(): Promise<number> {
  const due = await db().query('SELECT `vehicleID` FROM `vehicle_tuningtime` WHERE `dateTime` <= NOW()');
  for (const r of due) {
    await db().execute("UPDATE `character_vehicles` SET `tuning` = '0' WHERE `id` = ?", [Number(r.vehicleID)]);
    await db().execute('DELETE FROM `vehicle_tuningtime` WHERE `vehicleID` = ?', [Number(r.vehicleID)]);
  }
  return due.length;
}

/* ---------- Werkstatt-Sitzungen ---------- */
type SessionKind = 'tuning' | 'neon' | 'light' | 'paint' | 'plate';
interface Session {
  kind: SessionKind;
  vehId: number;
  admin?: boolean;
  /** zuletzt vom System ausgegebenes Kennzeichen */
  generated?: string;
}
const sessions = new Map<number, Session>();
function session(p: IvPlayer, c: Character, kind: SessionKind, needDriver = true): IvVehicle | undefined {
  const s = sessions.get(c.accountId);
  if (!s || s.kind !== kind) return undefined;
  const v = driverVehicle(p, needDriver);
  return v && v.id === s.vehId ? v : undefined;
}

const ownedStores = (c: Character) => [...stores.values()].filter((s) => c.businessId > 0 && s.businessOwnerId === c.businessId);
const nearPosition = (p: IvPlayer, s: TuningStore, range: number) => s.positions.some((pos) => p.distanceTo(pos) <= range);
const atAnyPosition = (p: IvPlayer) => [...stores.values()].some((s) => nearPosition(p, s, s.distance));

function findPayer(name: string): Character | undefined {
  const n = name.trim().toLowerCase();
  if (!n) return undefined;
  for (const c of characters.values()) if (`${c.firstname} ${c.lastname}`.toLowerCase() === n) return c;
  return undefined;
}
function showBill(payer: Character, title: string, accept: string, deny: string, input: string, val: number, delay: number): void {
  setTimeout(() => {
    payer.player.triggerEvent('window_show', 'Payment', JSON.stringify({ title, accept, acceptText: 'Bezahlen', deny, denyText: 'Ablehnen', input, val }));
  }, delay);
}

/* ---------- Aufträge (Var.tuningPay, tuningNeonPay, tuningLightPay, carplatePay, Abmeldung) ---------- */
interface Order {
  kind: 'tuning' | 'neon' | 'light' | 'plate' | 'unplate';
  vehId: number;
  payer: number;
  worker: number;
  price: number;
  workPrice: number;
  parts: { categoryID: number; tuningID: number }[];
  rgb?: [number, number, number];
  colorId?: number;
  plate?: string;
}
const orders = new Map<string, Order>();
const orderKey = (kind: Order['kind'], vehId: number) => `${kind}:${vehId}`;
function putOrder(o: Order): void {
  // Bestand: tuning_*_set entfernte nur tuningPay; ein zweites Angebot warf dann eine Ausnahme (BUG-57)
  orders.set(orderKey(o.kind, o.vehId), o);
}
/** Annahme nur durch die angefragte Person (SEC-45) */
function orderFor(c: Character, kind: Order['kind'], vehId: number): Order | undefined {
  const o = orders.get(orderKey(kind, vehId));
  return o && o.payer === c.accountId ? o : undefined;
}
const byAccount = (accountId: number) => [...characters.values()].find((x) => x.accountId === accountId);

function denyOrders(c: Character, kinds: Order['kind'][], header: string, own: string, other: string): void {
  for (const [k, o] of orders) {
    if (o.payer !== c.accountId || !kinds.includes(o.kind)) continue;
    orders.delete(k);
    notify(c.player, 'red', header, own);
    const w = byAccount(o.worker);
    if (w) notify(w.player, 'red', header, other);
    if (o.kind === 'tuning') {
      const v = vehicleById(o.vehId);
      if (v && v.fractionId === 0) resetPreview(v);
    }
  }
}

/* ---------- Tuning ---------- */
export function openTuningWindow(p: IvPlayer, c: Character, v: IvVehicle, isAdmin: boolean): void {
  sessions.set(c.accountId, { kind: 'tuning', vehId: v.id, admin: isAdmin });
  const tuning = [...categories.values()].map((t) => ({ id: t.id, img: t.img, name: t.name, text: t.text }));
  p.triggerEvent('window_show', 'Tuning', JSON.stringify({ tuning, price: v.price, isAdmin }));
  p.triggerEvent('mouse_set', true);
}

/** PressF10: Mechaniker (Job 3) mit eigener Werkstatt, im Fahrzeug, Motor aus */
export function pressF10Tuning(p: IvPlayer, c: Character): boolean {
  if (c.jobId !== 3 || c.businessId <= 0) return false;
  for (const s of ownedStores(c)) {
    const ent = GetVehiclePedIsIn(p.ped, false);
    if (!ent) continue;
    const v = vehicleByEntity(ent);
    if (!v) continue;
    if (v.engine) return true;
    if (!nearPosition(p, s, s.distance)) continue;
    const allowed = s.id >= 1 && s.id <= 3 ? v.vehicleType === 0 : s.id === 4 ? [1, 3, 4].includes(v.vehicleType) : s.id === 5 ? v.vehicleType === 2 : true;
    if (!allowed) {
      notify(p, 'red', 'Tuning', 'Du kannst dieses Fahrzeug nicht tunen!');
      return true;
    }
    openTuningWindow(p, c, v, false);
    return true;
  }
  return false;
}

/** Vorschau erlaubt: Admin ≥ 8 oder eigene Werkstatt, ≤ 5 m an einer Tuning-Position */
const mayPreview = (p: IvPlayer, c: Character) => can(p, R.freeTuning) || ownedStores(c).some((s) => nearPosition(p, s, 5));

export function showPart(p: IvPlayer, c: Character, category: number, part: number): void {
  const v = session(p, c, 'tuning', false);
  if (!v || !validPart(category, part) || !mayPreview(p, c)) return;
  if (category === SPECIAL_PRIMARY || category === SPECIAL_SECONDARY) {
    const cur = previewColors.get(v.id) ?? [v.tuning.get(SPECIAL_PRIMARY) ?? v.primaryColor, v.tuning.get(SPECIAL_SECONDARY) ?? v.secondaryColor];
    previewColors.set(v.id, category === SPECIAL_PRIMARY ? [part, cur[1]] : [cur[0], part]);
  } else {
    const m = preview.get(v.id) ?? new Map<number, number>();
    m.set(category, part);
    preview.set(v.id, m);
  }
  publishLook(v);
}

export function removeParts(p: IvPlayer, c: Character): void {
  const v = session(p, c, 'tuning', false);
  if (v && mayPreview(p, c)) resetPreview(v);
}

export function requestPart(p: IvPlayer, c: Character, categoryId: number): void {
  const cat = categories.get(categoryId);
  if (!session(p, c, 'tuning', false) || !cat) return;
  p.triggerEvent('tuning_setPart', JSON.stringify(partsOf(cat)));
}

export async function addParts(p: IvPlayer, c: Character, data: string, payPerson: string, addPrice: number): Promise<void> {
  const s = sessions.get(c.accountId);
  const v = session(p, c, 'tuning', false);
  if (!v || !s) return;
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return;
  }
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 80) return;
  const parts = raw
    .map((x) => ({ categoryID: Number((x as { categoryID?: unknown }).categoryID), tuningID: Number((x as { tuningID?: unknown }).tuningID) }))
    .filter((x) => Number.isInteger(x.categoryID) && Number.isInteger(x.tuningID) && (x.tuningID === -1 || validPart(x.categoryID, x.tuningID)));
  if (parts.length === 0) return;

  if (can(p, R.freeTuning)) {
    await saveParts(v, parts);
    resetPreview(v);
    setTimeout(() => {
      p.triggerEvent('tuning_close');
      p.triggerEvent('mouse_set', false);
    }, 100);
    sessions.delete(c.accountId);
    notify(p, 'green', 'Admin', 'Tuning wurde direkt gespeichert!');
    logAdmin(p, 'Tuning', `${c.firstname} ${c.lastname}(${p.accountName ?? ''}) hat ein Fahrzeug (ID: ${v.id}) im Admin-Modus getunt!`, true);
    return;
  }
  const payer = findPayer(payPerson);
  if (!Number.isFinite(addPrice) || addPrice > S_MAX_WORK.get() || addPrice < 0) {
    notify(p, 'red', 'Bezahlung', 'Der Preis kann nicht bezahlt werden!');
    return;
  }
  if (!payer) {
    notify(p, 'red', 'Bezahlung', 'Die Person kann keinen Vertrag unterschreiben!');
    return;
  }
  if (p.distanceTo(payer.player.position) > 10) {
    notify(p, 'red', 'Tuning', 'Die Person ist nicht in der Nähe!');
    return;
  }
  const unit = v.price * (S_PART_PERCENT.get() / 100);
  let price = 0;
  let lines = '';
  for (const part of parts) {
    const name = categories.get(part.categoryID)?.name ?? (part.categoryID === SPECIAL_PRIMARY ? 'Spezial Primärlack' : 'Spezial Sekundärlack');
    if (part.tuningID !== -1) price += unit;
    lines += `${name}: <b> ${part.tuningID !== -1 ? money(unit) : 0}$ </b></br>`;
  }
  let text = '<h3>Kosten fürs Tuning</h3></p><br>Für das Tuning von dem Fahrzeug ist folgender Kostenvoranschlag erstellt.</br> Die Kosten für das Tuning belaufen sich auf:</p><div>';
  text += lines;
  text += `Arbeitskosten: <b> ${money(addPrice)}$ </b></br>Gesamtpreis: <b> ${money(price + addPrice)} $ </b></br></p>`;
  if (v.fractionId === 0) text += `Arbeitsaufwand: <b> ${formatDuration(tuningMinutes(parts))} Stunden</b></br>`;
  text += '</div>';
  p.triggerEvent('tuning_close');
  showBill(payer, 'Tuningkosten', 'tuning_accept', 'tuning_deny', text, v.id, 750);
  putOrder({ kind: 'tuning', vehId: v.id, payer: payer.accountId, worker: c.accountId, price, workPrice: addPrice, parts });
  sessions.delete(c.accountId);
}

export async function acceptTuning(p: IvPlayer, c: Character, vehId: number): Promise<void> {
  const o = orderFor(c, 'tuning', vehId);
  const v = vehicleById(vehId);
  const worker = o && byAccount(o.worker);
  if (!o || !v || !worker) return;
  const total = o.workPrice + o.price;
  const minutes = tuningMinutes(o.parts);
  if (v.businessId !== 0) {
    const [m] = await db().query('SELECT 1 FROM `business_member` WHERE `businessID` = ? AND `memberCharacterID` = ? AND (`owner` = 1 OR `coOwner` = 1)', [v.businessId, c.characterId]);
    if (!m) {
      notify(p, 'red', 'Tuning', 'Du hast keine Berechtigung, dieses Business-Fahrzeug zu tunen!');
      return;
    }
    const [b] = await db().query('SELECT `money` FROM `business` WHERE `id` = ?', [v.businessId]);
    if (!b || Number(b.money) < total) {
      notify(p, 'red', 'Tuning', 'Das Business hat nicht genügend Geld für das Tuning!');
      return;
    }
    // Audit 12.12.2026: Auftrag zuerst entnehmen (kein Doppelbezahlen), dann nur bei Deckung abbuchen
    orders.delete(orderKey('tuning', vehId));
    if (!(await businessBankDebit(v.businessId, 'Tuningkosten', total, c.characterId))) {
      orders.set(orderKey('tuning', vehId), o);
      notify(p, 'red', 'Tuning', 'Das Business hat nicht genügend Geld für das Tuning!');
      return;
    }
    worker.bankTransaction('Tuningzuschlag', total * 0.1);
    if (worker.businessId > 0) await businessBankTransaction(worker.businessId, 'Tuningkosten', total * 0.45, worker.characterId);
    await fractionBankTransaction(6, total * 0.45);
    notify(p, 'green', 'Tuning', 'Deine Zahlung für das Tuning war erfolgreich!');
    await saveParts(v, o.parts);
    await handOver(p, v, minutes);
    return;
  }
  if (v.fractionId === 0) {
    requestPayment(c, 'Tuning', 'Fahrzeugtuning', total, async (cc) => {
      if (orders.get(orderKey('tuning', vehId)) !== o) throw new Error('Auftrag nicht mehr offen');
      if (!v.exists()) throw new Error('Fahrzeug nicht mehr da');
      orders.delete(orderKey('tuning', vehId));
      await saveParts(v, o.parts);
      await handOver(cc.player, v, minutes);
      const w = byAccount(o.worker);
      if (w) {
        w.bankTransaction('Tuningzuschlag', o.workPrice * 0.25);
        if (w.businessId > 0) await businessBankTransaction(w.businessId, 'Tuningkosten', o.price * 0.095 + o.workPrice * 0.1, w.characterId);
      }
    });
    return;
  }
  // Fraktionsfahrzeug: zahlt die Fraktion; nur Mitglieder dieser Fraktion dürfen annehmen (SEC-45)
  if (c.fractionId !== v.fractionId) return;
  const [f] = await db().query('SELECT `money` FROM `fraction` WHERE `id` = ?', [v.fractionId]);
  if (!f || Number(f.money) < total) {
    notify(p, 'red', 'Tuning', 'Die Fraktion hat nicht genügend Geld für das Tuning!');
    return;
  }
  orders.delete(orderKey('tuning', vehId));
  if (!(await debitFractionMoneyIfCovered(v.fractionId, total))) {
    orders.set(orderKey('tuning', vehId), o);
    notify(p, 'red', 'Tuning', 'Die Fraktion hat nicht genügend Geld für das Tuning!');
    return;
  }
  await saveParts(v, o.parts);
  resetPreview(v);
  notify(p, 'green', 'Tuning', 'Das Tuning für das Fraktionsfahrzeug wurde erfolgreich abgeschlossen!');
}

/* ---------- Neon & farbige Scheinwerfer ---------- */
const NEON_KIT = 277;
const HEADLIGHTS = 317;
const MATERIAL = 25000;
export function neonWorkPrice(vehPrice: number): number {
  const add = vehPrice < 25000 ? 5000 : vehPrice < 500000 ? 20000 : vehPrice < 1000000 ? 30000 : 60000;
  return add + vehPrice * 0.01023;
}
export function lightWorkPrice(vehPrice: number): number {
  const add = vehPrice < 25000 ? 5000 : vehPrice < 500000 ? 10000 : vehPrice < 1000000 ? 20000 : 30000;
  return add + vehPrice * 0.01023;
}

function offerKit(p: IvPlayer, c: Character, kind: 'neon' | 'light', payPerson: string, extra: Partial<Order>): void {
  const v = session(p, c, kind);
  if (!v) return;
  const payer = findPayer(payPerson);
  if (!payer) {
    notify(p, 'red', 'Bezahlung', 'Die Person kann keinen Vertrag unterschreiben!');
    return;
  }
  if (p.distanceTo(payer.player.position) > 10) {
    notify(p, 'red', 'Tuning', 'Die Person ist nicht in der Nähe!');
    return;
  }
  const work = kind === 'neon' ? neonWorkPrice(v.price) : lightWorkPrice(v.price);
  const total = work + MATERIAL;
  // Bestand zeigte bei Scheinwerfern 15.000 $ Material an, berechnete aber 25.000 $ (OPEN-V3) – angezeigt wird der berechnete Betrag
  const title = kind === 'neon' ? 'Kosten für den Anbau eines Neon Kits' : 'Kosten für den Umbau der Scheinwerfer';
  const text =
    `<h3>${title}</h3></p><br>Für das Tuning von dem Fahrzeug ist folgender Kostenvoranschlag erstellt.</br> Die Kosten für das Tuning belaufen sich auf:</p><div>` +
    `Materialkosten: <b> 25.000$ </b></br>Arbeitskosten: <b> ${money(work)}$ </b></br>Gesamtpreis: <b> ${money(total)} $ </b></br></p>` +
    'Arbeitsaufwand: <b> 30 Minuten</b></br></div>';
  showBill(payer, 'Tuningkosten', kind === 'neon' ? 'tuning_neon_accept' : 'tuning_light_accept', kind === 'neon' ? 'tuning_neon_deny' : 'tuning_light_deny', text, v.id, 750);
  putOrder({ kind, vehId: v.id, payer: payer.accountId, worker: c.accountId, price: total, workPrice: work, parts: [], ...extra });
  sessions.delete(c.accountId);
}

async function acceptKit(p: IvPlayer, c: Character, kind: 'neon' | 'light', vehId: number): Promise<void> {
  const o = orderFor(c, kind, vehId);
  const v = vehicleById(vehId);
  const worker = o && byAccount(o.worker);
  if (!o || !v || !worker) return;
  const item = kind === 'neon' ? NEON_KIT : HEADLIGHTS;
  const missing = () => {
    notify(p, 'red', 'Tuning', kind === 'neon' ? 'Der Mechaniker hat kein Neon Kit mehr!' : 'Der Mechaniker hat keine farbigen Scheinwerfer mehr!');
    notify(worker.player, 'red', 'Tuning', kind === 'neon' ? 'Du hast kein Neon Kit mehr!' : 'Du hast keine farbigen Scheinwerfer mehr!');
  };
  if (!worker.inv.hasItem(item)) return missing();
  requestPayment(c, 'Tuning', kind === 'neon' ? 'Neon-Tuning' : 'Scheinwerfer-Tuning', o.price, async (cc) => {
    if (orders.get(orderKey(kind, vehId)) !== o || !v.exists()) throw new Error('Auftrag nicht mehr offen');
    const w = byAccount(o.worker);
    if (!w || !w.inv.hasItem(item)) {
      missing();
      throw new Error('Material fehlt');
    }
    orders.delete(orderKey(kind, vehId));
    w.inv.takeItem(item, 1);
    if (kind === 'neon') {
      const [r, g, b] = o.rgb!;
      v.hasNeon = true;
      v.hasNeonActive = false;
      v.neon = [r, g, b];
      await db().execute('UPDATE `character_vehicles` SET `hasNeon` = 1, `neonRed` = ?, `neonGreen` = ?, `neonBlue` = ? WHERE `id` = ?', [r, g, b, v.id]);
    } else {
      v.colorHeadlights = o.colorId!;
      await db().execute('UPDATE `character_vehicles` SET `colorHeadlights` = ? WHERE `id` = ?', [v.colorHeadlights, v.id]);
    }
    await handOver(cc.player, v, 30);
    w.bankTransaction('Tuningzuschlag', (o.price - MATERIAL) * 0.1 + MATERIAL);
    if (w.businessId > 0) await businessBankTransaction(w.businessId, 'Tuningkosten', (o.price - MATERIAL) * 0.1, w.characterId);
  });
}

/** K: Neon an/aus (Fahrer, Fahrzeug mit Neon) */
export function toggleNeon(p: IvPlayer, c: Character): void {
  logKeypress(c.characterId, 'K');
  const v = driverVehicle(p);
  if (!v || !v.hasNeon) return;
  v.hasNeonActive = !v.hasNeonActive;
  publishNeon(v);
}

/* ---------- Lackierung (Sprühdosen 76) ---------- */
export async function setPaint(v: IvVehicle, primary: number, secondary: number): Promise<void> {
  v.primaryColor = primary;
  v.secondaryColor = secondary;
  previewColors.delete(v.id);
  publishLook(v);
  await db().execute('UPDATE `character_vehicles` SET `primaryColor` = ?, `secondaryColor` = ? WHERE `id` = ?', [primary, secondary, v.id]);
}

/* ---------- Kennzeichen (Fraktion 4, Item 211) ---------- */
const PLATE_RE = /^[A-Z0-9 ]{1,8}$/;
const PLATE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
export function generatePlate(rand = Math.random): string | undefined {
  for (let tries = 0; tries < 1000; tries++) {
    const len = 4 + Math.floor(rand() * 5);
    let plate = '';
    for (let i = 0; i < len; i++) plate += PLATE_CHARS[Math.floor(rand() * PLATE_CHARS.length)];
    if (!plateTaken(plate)) return plate;
  }
  return undefined;
}
/** Wer zahlt: Business-Inhaber, Besitzer oder Fraktionsmitglied ab Rang 11 */
async function ownerOnline(v: IvVehicle): Promise<Character | undefined> {
  if (v.businessId > 0) {
    const owners = await db().query('SELECT `memberCharacterID` FROM `business_member` WHERE `businessID` = ? AND `owner` = 1', [v.businessId]);
    const ids = new Set(owners.map((r) => Number(r.memberCharacterID)));
    return [...characters.values()].find((x) => ids.has(x.characterId));
  }
  return [...characters.values()].find(
    (x) => (v.ownerCharacterId > 0 && x.characterId === v.ownerCharacterId) || (v.fractionId > 0 && x.fractionId === v.fractionId && x.fracRank >= 11),
  );
}
async function updatePlate(v: IvVehicle, plate: string): Promise<void> {
  if (v.plate) plates.delete(v.plate.toLowerCase());
  v.plate = plate;
  if (plate) plates.add(plate.toLowerCase());
  if (v.exists()) SetVehicleNumberPlateText(v.entity, plate);
  await db().execute('UPDATE `character_vehicles` SET `numberPlate` = ? WHERE `id` = ?', [plate, v.id]);
}

export async function changePlate(p: IvPlayer, c: Character, raw: string): Promise<void> {
  const s = sessions.get(c.accountId);
  const v = session(p, c, 'plate', false);
  if (!v || !s || c.fractionId !== Fraction.DMV) return;
  const plate = raw.trim().toUpperCase();
  if (!PLATE_RE.test(plate)) {
    notify(p, 'red', 'KFZ System', 'Das Kennzeichen muss zwischen 1 und 8 Zeichen lang sein.');
    return;
  }
  const payer = await ownerOnline(v);
  if (!payer || p.distanceTo(payer.player.position) > 10) {
    notify(p, 'red', 'KFZ System', 'Der Besitzer ist nicht vor Ort!');
    return;
  }
  if (plateTaken(plate)) {
    notify(p, 'red', 'KFZ System', 'Das Kennzeichen ist bereits vergeben!');
    return;
  }
  // SEC-45: „generiert“ nur, wenn das System genau dieses Kennzeichen ausgegeben hat
  const generated = s.generated === plate;
  const price = generated ? S_PLATE.get() : S_WISH_PLATE.get();
  const text =
    `<h3>Fahrzeuganmeldung</h3><p>Die Kosten für die Anmeldung vom Fahrzeug sind hier hinterlegt:</p><p>Neues Kennzeichen: ${plate}</p><div>` +
    `Anmeldegebühren: <b>${PLATE_REGISTRATION}$</b><br>${generated ? 'Kennzeichen' : 'Wunschkennzeichen'}: <b>${price - PLATE_REGISTRATION - PLATE_WORK}$</b><br>Arbeitskosten: <b>${PLATE_WORK}$</b><br>` +
    `Gesamtpreis: <b>${price} $</b><br></div>`;
  showBill(payer, 'Rechnung', 'carplate_accept', 'carplate_deny', text, v.id, 650);
  putOrder({ kind: 'plate', vehId: v.id, payer: payer.accountId, worker: c.accountId, price, workPrice: 0, parts: [], plate: plate.toLowerCase() });
}

async function acceptPlate(_p: IvPlayer, c: Character, vehId: number): Promise<void> {
  const o = orderFor(c, 'plate', vehId);
  const v = vehicleById(vehId);
  if (!o || !v || !byAccount(o.worker)) return;
  requestPayment(c, 'KFZ Anmeldung', `Fahrzeupanmeldung (Kennzeichen: ${o.plate})`, o.price, async (cc) => {
    if (orders.get(orderKey('plate', vehId)) !== o) throw new Error('Auftrag nicht mehr offen');
    if (plateTaken(o.plate!)) {
      notify(cc.player, 'red', 'KFZ System', 'Das Kennzeichen ist bereits vergeben!');
      throw new Error('Kennzeichen vergeben');
    }
    orders.delete(orderKey('plate', vehId));
    const w = byAccount(o.worker);
    notify(cc.player, 'green', 'KFZ Anmeldung', 'Der Wagen wurde angemeldet!');
    if (w) {
      notify(w.player, 'green', 'KFZ Anmeldung', 'Der Wagen wurde angemeldet!');
      w.bankTransaction('Fahrzeuganmeldung', money(o.price * 0.2));
    }
    const oldPlate = v.plate;
    await updatePlate(v, o.plate!);
    logService(w, 'plate_change', `${oldPlate || 'ohne'} → ${o.plate!.toUpperCase()}`, `Fahrzeug #${vehId}`); // LAPSTAFF 14.12.2026 (Mitarbeiter, nur online)
    await fractionBankTransaction(4, o.price * 0.6);
  });
}

/* ---------- Abmelden (X-Menü, Fraktion 4) ---------- */
/** 13.12.2026: Gesamtpreis live über /settings; Rechnungsposten außer den Arbeitskosten bleiben fest (350 + 200 $) */
const S_UNPLATE = defineSetting({ key: 'tuning.unplatePrice', label: 'Fahrzeug abmelden: Gesamtpreis ($)', category: TUNING_CATEGORY, type: 'int', default: 1000, min: 550, max: 1_000_000, hint: '60 % an Fraktion 4; Rechnung: Arbeitskosten = Preis − 550 $' });
export async function requestUnplate(p: IvPlayer, c: Character, vehId: number): Promise<void> {
  if (c.fractionId !== Fraction.DMV || vehId < 1) return;
  const v = vehicleById(vehId);
  if (!v || !v.exists() || p.distanceTo(v.position()) > 15 || v.plate === '') return;
  const payer = await ownerOnline(v);
  if (!payer) {
    notify(p, 'red', 'KFZ System', 'Der Besitzer ist nicht vor Ort!');
    return;
  }
  notify(p, 'green', 'KFZ System', 'Die Papiere wurden übergeben für die Abmeldung!');
  const unplatePrice = S_UNPLATE.get();
  const text =
    '<h3>Fahrzeug Abmeldung</h3></p><br>Für die Abmeldung vom Fahrzeug kommen folgende Kosten auf sie zu:</p><div>' +
    `Arbeitskosten: <b> ${unplatePrice - 550}$ </b></br>Änderungen im KFZ System: <b> 350$ </b></br>Synchonisierung mit dem Police Department: <b> 200$ </b></br>` +
    `Gesamtpreis: <b> ${unplatePrice.toFixed(2)}$ </b></br></p></div>`;
  showBill(payer, 'Fahrzeug Abmeldung', 'vehUnplate_accept', 'vehUnplate_deny', text, v.id, 450);
  putOrder({ kind: 'unplate', vehId: v.id, payer: payer.accountId, worker: c.accountId, price: unplatePrice, workPrice: 0, parts: [] });
}
async function acceptUnplate(_p: IvPlayer, c: Character, vehId: number): Promise<void> {
  const o = orderFor(c, 'unplate', vehId);
  const v = vehicleById(vehId);
  if (!o || !v) return;
  requestPayment(c, 'KFZ Anmeldung', 'Fahrzeugabmeldung', o.price, async (cc) => {
    if (orders.get(orderKey('unplate', vehId)) !== o) throw new Error('Auftrag nicht mehr offen');
    orders.delete(orderKey('unplate', vehId));
    notify(cc.player, 'green', 'KFZ Anmeldung', 'Der Wagen wurde abgemeldet!');
    const oldPlate = v.plate;
    await updatePlate(v, '');
    logService(byAccount(o.worker), 'plate_remove', oldPlate, `Fahrzeug #${vehId}`); // LAPSTAFF 14.12.2026 (Mitarbeiter, nur online)
    await fractionBankTransaction(4, o.price * 0.6);
  });
}

/* ---------- Waschstraße (NativeUI „C“) ---------- */
/**
 * OPEN-V4: Var.carWash wurde im Bestand nie befüllt – die Waschstraße war nicht erreichbar. Ablauf vollständig
 * portiert; Standorte trägt der Betreiber hier ein (oder liefert eine Tabelle), dann ist sie aktiv.
 */
export const CAR_WASH_POSITIONS: Vec3[] = [];
const S_WASH = defineSetting({ key: 'tuning.washPrice', label: 'Waschstraße: Preis ($)', category: TUNING_CATEGORY, type: 'int', default: 500, min: 0, max: 100_000 });
export function openCarWash(p: IvPlayer): boolean {
  const ent = GetVehiclePedIsIn(p.ped, false);
  if (!ent || GetPedInVehicleSeat(ent, -1) !== p.ped) return false;
  if (!CAR_WASH_POSITIONS.some((pos) => p.distanceTo(pos) <= 5)) return false;
  expectCallback(p, 'nativeUI_washVehicle', 10 * 60_000);
  p.triggerEvent('window_show', 'NativeUI', JSON.stringify({
    windowTitle: 'Waschstraße',
    options: [
      { id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' },
      { id: 1, title: 'Fahrzeug waschen', description: `Säubere dein Fahrzeug für $${S_WASH.get()}!`, function: 'nativeUI_washVehicle' },
    ],
  }));
  return true;
}
export function washVehicle(p: IvPlayer, c: Character): void {
  const v = driverVehicle(p);
  if (!v || !CAR_WASH_POSITIONS.some((pos) => p.distanceTo(pos) <= 5)) return;
  const washPrice = S_WASH.get();
  if (c.moneyHand - washPrice < 0) {
    notify(p, 'red', 'Rechnung', 'Du hast nicht genug Geld mit!');
    p.triggerEvent('window_force', 'NativeUI');
    return;
  }
  notify(p, 'green', 'Rechnung', 'Du lässt dein Fahrzeug waschen!');
  c.handTransaction('Waschstraße', -washPrice);
  p.triggerEvent('progress_visible', true);
  p.triggerEvent('progress_value', 30);
  p.triggerEvent('player_jobfreeze', true);
  p.triggerEvent('sound_play', 'carWash', 15, false);
  const pos = p.position;
  p.triggerEvent('carshop_setCam', 26.292048, -1356.3828, 72.853065, pos.x, pos.y, pos.z);
  setTimeout(() => {
    p.triggerEvent('player_jobfreeze', false);
    p.triggerEvent('progress_visible', false);
    p.triggerEvent('carshop_removeCam');
    if (v.exists()) {
      SetVehicleDirtLevel(v.entity, 0);
      v.carWashed = true;
    }
  }, 30_000);
  p.triggerEvent('window_force', 'NativeUI');
}

/* ---------- Registrierung ---------- */
export function registerTuning(): void {
  const withChar = <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) => async (p: IvPlayer, ...a: A) => {
    const c = characterOf(p);
    if (c) await fn(p, c, ...a);
  };
  registerPressF10();
  onPressF10('tuning', pressF10Tuning);
  onPressE('carWash', (p) => openCarWash(p));
  onClient('press_k', [], withChar(toggleNeon));

  command('/tune', ({ p, c }) => {
    if (!can(p, R.tune)) return;
    const v = driverVehicle(p, false);
    if (!v) return;
    openTuningWindow(p, c, v, true);
    notify(p, 'green', 'Admin', 'Tuning-Menü geöffnet (Admin-Modus: Keine Kosten, direktes Speichern)');
  });

  onClient('tuning_showPart', [arg.int(), arg.int(-1, 999)] as const, withChar(showPart));
  onClient('tuning_removeParts', [], withChar(removeParts));
  onClient('tuning_requestPart', [arg.int()] as const, withChar(requestPart));
  onClient('tuning_addParts', [arg.str(8000), arg.optional(arg.str(64), ''), arg.optional(arg.num(), 0)] as const, withChar(addParts));
  onClient('tuning_accept', [arg.int()] as const, withChar(acceptTuning));
  onClient('tuning_deny', [], withChar((_p, c) => denyOrders(c, ['tuning'], 'Tuning', 'Du hast das Tuning Angebot abgelehnt!', 'Das Tuning Angebot wurde abgelehnt!')));

  /* Neon (Item 277) */
  registerItemUse(NEON_KIT, (p, c) => {
    if (!c.inv.hasItem(NEON_KIT)) return notify(p, 'red', 'Tuning', 'Du hast kein Neon Kit!');
    if (c.fractionId > 0) return;
    if (c.jobId !== 3) return notify(p, 'red', 'Tuning', 'Nur Mechaniker können ein Neon Kit einbauen!');
    const ent = GetVehiclePedIsIn(p.ped, false);
    if (!ent) return notify(p, 'red', 'Tuning', 'Du musst im Fahrzeug sitzen!');
    if (GetPedInVehicleSeat(ent, -1) !== p.ped) return notify(p, 'red', 'Tuning', 'Du musst am Steuer sitzen!');
    const v = vehicleByEntity(ent);
    if (!v) return notify(p, 'red', 'Tuning', 'Fahrzeug wurde nicht gefunden!');
    if (!v.engine) return notify(p, 'red', 'Tuning', 'Der Motor muss an sein!');
    if (!atAnyPosition(p)) return notify(p, 'red', 'Tuning', 'Du musst an einer Tuning-Position sein!');
    sessions.set(c.accountId, { kind: 'neon', vehId: v.id });
    p.triggerEvent('window_show', 'NeonWindow');
    p.triggerEvent('mouse_set', true);
  });
  const rgb = [arg.int(0, 255), arg.int(0, 255), arg.int(0, 255)] as const;
  onClient('neon_show', rgb, withChar((p, c, r: number, g: number, b: number) => {
    const v = c.jobId === 3 ? session(p, c, 'neon') : undefined;
    if (v) publishNeon(v, [r, g, b]);
  }));
  onClient('neon_reset', [], withChar((p, c) => {
    const v = c.jobId === 3 ? session(p, c, 'neon') : undefined;
    if (v) publishNeon(v);
    if (v) sessions.delete(c.accountId);
  }));
  onClient('neon_set', [...rgb, arg.optional(arg.str(64), '')] as const, withChar((p, c, r: number, g: number, b: number, payPerson: string) => {
    const v = c.jobId === 3 ? session(p, c, 'neon') : undefined;
    if (!v) return;
    publishNeon(v);
    offerKit(p, c, 'neon', payPerson, { rgb: [r, g, b] });
  }));
  onClient('tuning_neon_accept', [arg.int()] as const, withChar((p, c, vehId: number) => acceptKit(p, c, 'neon', vehId)));
  onClient('tuning_neon_deny', [], withChar((_p, c) => denyOrders(c, ['neon'], 'Tuning', 'Du hast das Tuning Angebot abgelehnt!', 'Das Tuning Angebot wurde abgelehnt!')));

  /* Farbige Scheinwerfer (Item 317) */
  registerItemUse(HEADLIGHTS, (p, c) => {
    if (!c.inv.hasItem(HEADLIGHTS) || c.fractionId > 0 || c.jobId !== 3) return;
    const v = driverVehicle(p);
    if (!v || c.businessId <= 0) return;
    for (const s of ownedStores(c)) {
      if (!v.engine) return notify(p, 'red', 'Tuning', 'Der Motor muss an sein!');
      if (!nearPosition(p, s, s.distance)) continue;
      sessions.set(c.accountId, { kind: 'light', vehId: v.id });
      p.triggerEvent('window_show', 'ColoredHeadlights');
      p.triggerEvent('mouse_set', true);
      return;
    }
  });
  onClient('coloredHeadlights_show', [arg.int(0, 255)] as const, withChar((p, c, colorId: number) => {
    const v = c.jobId === 3 ? session(p, c, 'light') : undefined;
    if (v) Entity(v.entity).state.set('colorHeadlights', colorId, true);
  }));
  onClient('coloredHeadlights_reset', [], withChar((p, c) => {
    const v = c.jobId === 3 ? session(p, c, 'light') : undefined;
    if (!v) return;
    Entity(v.entity).state.set('colorHeadlights', v.colorHeadlights, true);
    sessions.delete(c.accountId);
  }));
  onClient('coloredHeadlights_set', [arg.int(0, 255), arg.optional(arg.str(64), '')] as const, withChar((p, c, colorId: number, payPerson: string) => {
    const v = c.jobId === 3 ? session(p, c, 'light') : undefined;
    if (!v) return;
    Entity(v.entity).state.set('colorHeadlights', v.colorHeadlights, true);
    offerKit(p, c, 'light', payPerson, { colorId });
  }));
  onClient('tuning_light_accept', [arg.int()] as const, withChar((p, c, vehId: number) => acceptKit(p, c, 'light', vehId)));
  onClient('tuning_light_deny', [], withChar((_p, c) => denyOrders(c, ['light'], 'Tuning', 'Du hast das Tuning Angebot abgelehnt!', 'Das Tuning Angebot wurde abgelehnt!')));

  /* Lackierung (Sprühdosen 76): 4 Dosen öffnen das Fenster, Speichern ohne weitere Kosten */
  registerItemUse(76, (p, c) => {
    const ent = GetVehiclePedIsIn(p.ped, false);
    if (!ent) return;
    if (c.jobId !== 3) return notify(p, 'red', 'Mechaniker', 'Du kannst das Fahrzeug nicht färben!');
    const vpos = GetEntityCoords(ent);
    const near = [...stores.values()].some((s) => Math.hypot(vpos[0] - s.x, vpos[1] - s.y, vpos[2] - s.z) <= 10);
    if (!near) return notify(p, 'red', 'Mechaniker', 'Du bist nicht an einer Tuning-Position!');
    const v = vehicleByEntity(ent);
    if (!v || v.engine || GetPedInVehicleSeat(ent, -1) !== p.ped) return;
    if (c.inv.getItemAmount(76) < 4) return notify(p, 'red', 'Mechaniker', 'Du hast nicht genug Sprühdosen!');
    c.inv.takeItem(76, 4);
    sessions.set(c.accountId, { kind: 'paint', vehId: v.id });
    p.triggerEvent('window_show', 'Carpainting');
    p.triggerEvent('mouse_set', true);
  });
  const colors = [arg.int(0, COLOR_MAX), arg.int(0, COLOR_MAX)] as const;
  onClient('paintVeh_setColor', colors, withChar((p, c, primary: number, secondary: number) => {
    const v = c.jobId === 3 ? session(p, c, 'paint', false) : undefined;
    if (!v) return;
    previewColors.set(v.id, [primary, secondary]);
    publishLook(v);
  }));
  onClient('paintVeh_close', [], withChar((p, c) => {
    const v = c.jobId === 3 ? session(p, c, 'paint', false) : undefined;
    if (!v) return;
    previewColors.delete(v.id);
    publishLook(v);
    sessions.delete(c.accountId);
  }));
  onClient('paintVeh_setPaint', colors, withChar(async (p, c, primary: number, secondary: number) => {
    const v = c.jobId === 3 ? session(p, c, 'paint', false) : undefined;
    if (!v) return;
    sessions.delete(c.accountId);
    await setPaint(v, primary, secondary);
  }));

  /* Kennzeichen (Item 211, Fraktion 4) */
  registerItemUse(211, (p, c) => {
    if (c.fractionId !== Fraction.DMV) return;
    const ent = GetVehiclePedIsIn(p.ped, false);
    const v = ent ? vehicleByEntity(ent) : undefined;
    if (!v || v.engine || !c.inv.hasItem(211)) return;
    sessions.set(c.accountId, { kind: 'plate', vehId: v.id });
    p.triggerEvent('window_show', 'Carplates');
    p.triggerEvent('mouse_set', true);
  });
  onClient('carplates_checkPlate', [arg.str(16)] as const, withChar((p, c, plate: string) => {
    if (c.fractionId !== Fraction.DMV || !sessions.has(c.accountId)) return;
    if (!plateTaken(plate.trim())) {
      p.triggerEvent('carplates_setPlateChecked');
      notify(p, 'green', 'KFZ System', 'Das Kennzeichen ist nicht vergeben!');
    } else notify(p, 'red', 'KFZ System', 'Das Kennzeichen ist bereits vergeben!');
  }));
  onClient('carplates_sendPlateRequest', [], withChar((p, c) => {
    const s = sessions.get(c.accountId);
    if (c.fractionId !== Fraction.DMV || s?.kind !== 'plate') return;
    const plate = generatePlate();
    if (!plate) return notify(p, 'red', 'KFZ System', 'Das System konnte kein Kennzeichen ausgeben!');
    s.generated = plate;
    p.triggerEvent('carplates_setPlate', plate);
  }));
  onClient('carplates_changePlate', [arg.str(16), arg.optional(arg.bool(), false)] as const, withChar((p, c, plate: string) => changePlate(p, c, plate)));
  onClient('carplate_accept', [arg.int()] as const, withChar(acceptPlate));
  onClient('carplate_deny', [], withChar((_p, c) => denyOrders(c, ['plate'], 'KFZ Anmeldung', 'Du hast die Anmeldung des Fahrzeugs abgelehnt!', 'Die Anmeldung des Fahrzeugs wurde abgelehnt!')));

  /* Abmelden */
  onClient('menu_veh_unplate', [arg.int()] as const, withChar(requestUnplate));
  onClient('vehUnplate_accept', [arg.int()] as const, withChar(acceptUnplate));
  // Bestand: vehUnplate_deny hatte keinen Server-Empfänger – der Auftrag blieb offen
  onClient('vehUnplate_deny', [], withChar((_p, c) => denyOrders(c, ['unplate'], 'KFZ System', 'Du hast die Abmeldung abgelehnt!', 'Die Abmeldung wurde abgelehnt!')));

  /* Waschstraße */
  onClient('nativeUI_washVehicle', [], withChar(washVehicle), { requireExpectation: true });

  every('tuningTime', 5 * 60_000, async () => {
    const n = await releaseFinishedTuning();
    if (n > 0) log.info(`Tuning fertig: ${n} Fahrzeug(e) freigegeben`);
  });
  hooks.playerLeaving.add('tuning', (p) => {
    const c = characterOf(p);
    if (!c) return;
    const s = sessions.get(c.accountId);
    sessions.delete(c.accountId);
    const v = s && vehicleById(s.vehId);
    if (v) {
      resetPreview(v);
      publishNeon(v);
      if (v.exists()) Entity(v.entity).state.set('colorHeadlights', v.colorHeadlights, true);
    }
    for (const [k, o] of orders) if (o.payer === c.accountId || o.worker === c.accountId) orders.delete(k);
  });
}

/** Für Tests */
export function clearTuningState(): void {
  sessions.clear();
  orders.clear();
  preview.clear();
  previewColors.clear();
}
