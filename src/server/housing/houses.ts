import { arg } from '../../shared/validation';
import { openClothChange } from '../appearance/clothes';
import { characterOf, characters, type Character } from '../character/character';
import { command } from '../chat/registry';
import { loadConfig } from '../core/config';
import type { Queryable, Row } from '../core/db';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { world } from '../core/world';
import { PersistentBag } from '../inventory/bag';
import { registerContainer } from '../inventory/containers';
import { Inv, registerInventorySlot, type MoveContext } from '../inventory/slots';
import { onPressE } from '../keypress/press-e';
import { onPressL, PressLOrder } from '../keypress/press-l';
import { openGarageWindow, relocateForeignHouseGarageVehicles, setHouseGarages, type GarageVehicle, type SpawnPoint } from '../vehicles/garage';
import { onKeyChanged, setHouseOwnerCheck } from '../vehicles/keys';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { round2, roundMoney } from '../../shared/math';
import { dbNum as n } from '../core/db-values';

const R = defineRights('Immobilien', {
  sethousegarage: { label: '/sethousegarage – Garage eines Hauses setzen', minRank: 6, roles: ['gamedesign'] },
  sethousegarageamount: { label: '/sethousegarageamount – Garagenplätze eines Hauses setzen', minRank: 6 },
  gotohouse: { label: '/gotohouse – zu einem Haus teleportieren', minRank: 1 },
  tphouse: { label: '/tphouse – in ein Haus teleportieren (Testserver)', minRank: 7 },
});

/**
 * WRL-01 Häuser, Interiors, Mieter (Handler/House/*, Load/LoadHouse.cs, Load/LoadInterior.cs, Objects/House.cs,
 * RemoteEvent/House/HouseEvent.cs, PressE „HAUS“ / „Interior Verlassen“, PressL Haus/Interior, Inventory.cs Haus-Lager
 * und Ausbau-Materiallager, InventoryEvent Platz 10/17, ChatEvent /sethousegarage, /sethousegarageamount, /gotohouse,
 * CreateHouse.cs /tphouse).
 *
 * Abweichungen mit Grund (KNOWN_ISSUES):
 * - SEC-48: Alle Haus-Events nahmen die Haus-ID vom Client ohne Nähe. Mit einer beliebigen ID konnte man sich in jedes
 *   offene Haus teleportieren, aus der Ferne kaufen, mieten oder abschließen. Jetzt nur an der Haustür (3 m).
 *   Hauslager (Platz 10) prüfte beim Verschieben nur `inHouseID`: jeder Besucher eines offenen Hauses konnte den
 *   Keller leeren, obwohl nur Besitzer und Schlüsselinhaber ihn sehen. Jetzt nur, wenn das Lager offen ist.
 * - SEC-49: house_kickrenter setzte `characters.ownHouse = 0` für jede übergebene Charakter-ID, auch für Fremde
 *   (Hausbesitz anderer Spieler ging verloren). Jetzt nur für tatsächliche Mieter dieses Hauses.
 * - SEC-50: house_setRent erlaubte negative Mieten. Beim Payday zahlt der Mieter die Miete und das Haus bekommt sie
 *   gutgeschrieben; mit negativer Miete erhielt ein (Zweit-)Mieter jeden Payday Geld. Jetzt 0 bis unter 5000.
 * - SEC-46 (Erweiterung): Hausschlüssel durften auch Mieter weitergeben. Schlüssel geben Zugriff auf Keller und
 *   Garage, die Mieter selbst nicht haben. Jetzt nur der Besitzer.
 * - BUG-60: Mieter wurden beim Laden nach laufender Nummer, beim Einmieten nach Charakter-ID gespeichert. Traf
 *   eine Charakter-ID eine vorhandene Nummer, schlug das Einmieten still fehl (kein DB-Eintrag, trotzdem ownHouse).
 * - BUG-61: Schlüsselinhaber konnten das Haus von innen auf-/abschließen, an der Haustür aber nicht – ein
 *   abgeschlossenes Haus blieb für sie zu. Jetzt an beiden Stellen.
 * - BUG-62: Garagen-Stellplätze wurden nur für Häuser mit fertiger Garage geladen. Nach dem Garagenausbau gab es
 *   bis zum Neustart keinen Stellplatz. Jetzt immer geladen.
 * - DB-13: house_expansion_inventory hat keinen eindeutigen Schlüssel – jedes Speichern legte neue Zeilen an
 *   (ON DUPLICATE KEY griff nie). Migration V007.
 * - Routing-Bucket: RAGE nutzte die Haus-ID (bzw. Firmen-ID) als Dimension; die überschneidet sich mit Login- und
 *   Konto-Dimensionen. Hier HOUSE_BUCKET_BASE + Haus-ID (eine Firma hat höchstens ein Haus).
 */
const log = createLogger('house');

export const HOUSE_BUCKET_BASE = 200_000;
const OPEN_RANGE = 1.5;
const LOCK_RANGE = 1.8;
const ACTION_RANGE = 3;
const EXPANSION_RANGE = 3;
const BASEMENT_POS: Vec3 = { x: 1094.988, y: -3101.776, z: -39.00363 };
const BASEMENT_RANGE = 10;
const BASEMENT_INTERIOR = 41;
/** Standardwerte; live über die Einstellungen (13.12.2026, Kategorie „Immobilien“) */
export const EXPANSION_MAX_WEIGHT = 100;
const S_RENT_MAX = defineSetting({ key: 'houses.rentMax', label: 'Haus: Miete höchstens ($, ausschließlich)', category: 'Immobilien', hint: 'Miete muss kleiner als dieser Wert sein', type: 'int', default: 5000, min: 1, max: 1_000_000 });
const S_BASEMENT_PRICE = defineSetting({ key: 'houses.basementUpgradePrice', label: 'Haus: Kellerausbau je Stufe ($)', category: 'Immobilien', type: 'int', default: 250_000, min: 0, max: 100_000_000, hint: 'Anzeige im Hausfenster ist fest (250.000)' });
const S_GARAGE_PRICE = defineSetting({ key: 'houses.garageUpgradePrice', label: 'Haus: Garagenausbau ($)', category: 'Immobilien', type: 'int', default: 250_000, min: 0, max: 100_000_000, hint: 'Anzeige im Hausfenster ist fest (250.000)' });
const S_EXPANSION_WEIGHT = defineSetting({ key: 'houses.expansionMaxWeight', label: 'Haus: Lager für Ausbaumaterial, Kapazität (kg)', category: 'Immobilien', type: 'int', default: EXPANSION_MAX_WEIGHT, min: 10, max: 5000 });
export const EXPANSION_ITEMS: readonly number[] = [29, 222, 224];
/** Materialbedarf je Ausbaustufe [Item 29, 222, 224] */
const MATERIALS_LEVEL2: readonly [number, number, number] = [100, 40, 30];
const MATERIALS_LEVEL3: readonly [number, number, number] = [160, 70, 50];
const MATERIALS_GARAGE = MATERIALS_LEVEL2;

export interface Interior {
  id: number;
  name: string;
  x: number;
  y: number;
  z: number;
  r: number;
  ipl: string;
}

export interface House {
  id: number;
  x: number;
  y: number;
  z: number;
  price: number;
  rent: number;
  renterLimit: number;
  buildingLevel: number;
  interior: number;
  ownerCharacterId: number;
  ownerBusinessId: number;
  sold: boolean;
  open: boolean;
  income: number;
  mlo: boolean;
  hasGarage: boolean;
  allowGarage: boolean;
  vehLimit: number;
  hasBasement: boolean;
  basementWeight: number;
  housePay: number;
  /** Charakter-ID → Miete beim Einmieten (BUG-60: nach Charakter-ID statt laufender Nummer) */
  renters: Map<number, number>;
  keys: Set<number>;
  spawns: SpawnPoint[];
  items: PersistentBag;
  expansion: PersistentBag;
}

const interiors = new Map<number, Interior>();
const houses = new Map<number, House>();

export const houseById = (id: number): House | undefined => houses.get(id);
export const allHouses = (): IterableIterator<House> => houses.values();
export const interiorById = (id: number): Interior | undefined => interiors.get(id);

const b = (v: unknown) => Boolean(Number(v));
const dist = (p: IvPlayer, h: { x: number; y: number; z: number }) => p.distanceTo({ x: h.x, y: h.y, z: h.z });

export function newHouse(r: Row): House {
  return {
    id: n(r.id),
    x: n(r.x),
    y: n(r.y),
    z: n(r.z),
    price: n(r.price),
    rent: n(r.rent),
    renterLimit: n(r.renterLimit),
    buildingLevel: n(r.buildingLevel),
    interior: n(r.interior),
    ownerCharacterId: n(r.ownerCharacterID),
    ownerBusinessId: n(r.ownerBusinessID),
    sold: b(r.sold),
    open: b(r.open),
    income: n(r.income),
    mlo: b(r.mlo),
    hasGarage: b(r.hasGarage),
    allowGarage: b(r.allowGarage),
    vehLimit: n(r.vehLimit),
    hasBasement: b(r.hasBasement),
    basementWeight: n(r.basementWeight),
    housePay: n(r.housePay),
    renters: new Map(),
    keys: new Set(),
    spawns: [],
    items: new PersistentBag('house', n(r.id)),
    expansion: new PersistentBag('houseExpansion', n(r.id)),
  };
}

/** Für Tests */
export function setHouses(list: House[], interiorList: Interior[] = []): void {
  houses.clear();
  for (const h of list) houses.set(h.id, h);
  interiors.clear();
  for (const i of interiorList) interiors.set(i.id, i);
}

export async function loadHouses(q: Queryable): Promise<void> {
  interiors.clear();
  for (const r of await q.query('SELECT `id`, `name`, `locX`, `locY`, `locZ`, `rotation`, `ipl` FROM `house_interior`')) {
    interiors.set(n(r.id), { id: n(r.id), name: String(r.name ?? ''), x: n(r.locX), y: n(r.locY), z: n(r.locZ), r: n(r.rotation), ipl: String(r.ipl ?? '') });
  }
  houses.clear();
  for (const r of await q.query('SELECT * FROM `house` WHERE `disabled` = 0')) houses.set(n(r.id), newHouse(r));
  // Bestand: Mieter und Schlüssel nur für verkaufte Privathäuser
  const privateSold = (id: number) => {
    const h = houses.get(id);
    return h && h.sold && h.ownerBusinessId === 0 ? h : undefined;
  };
  for (const r of await q.query('SELECT `houseID`, `characterID`, `rent` FROM `house_renter`')) privateSold(n(r.houseID))?.renters.set(n(r.characterID), n(r.rent));
  for (const r of await q.query('SELECT `houseID`, `characterID` FROM `house_key`')) privateSold(n(r.houseID))?.keys.add(n(r.characterID));
  for (const r of await q.query('SELECT `houseID`, `slot`, `x`, `y`, `z`, `r` FROM `house_garagespawnpoint` ORDER BY `houseID`, `slot`')) {
    houses.get(n(r.houseID))?.spawns.push({ x: n(r.x), y: n(r.y), z: n(r.z), r: n(r.r) });
  }
  for (const r of await q.query('SELECT `houseID`, `itemID`, `amount` FROM `house_inventory`')) houses.get(n(r.houseID))?.items.load(n(r.itemID), n(r.amount));
  for (const r of await q.query('SELECT `houseid`, `itemid`, SUM(`amount`) AS `amount` FROM `house_expansion_inventory` GROUP BY `houseid`, `itemid`')) {
    houses.get(n(r.houseid))?.expansion.load(n(r.itemid), n(r.amount));
  }
  log.info(`Häuser geladen (${houses.size}), Interiors (${interiors.size})`);
}

/* ---------- Rechte ---------- */
export const isOwner = (c: Character, h: House) => h.ownerCharacterId > 0 && h.ownerCharacterId === c.characterId;
export const isRenter = (c: Character, h: House) => h.renters.has(c.characterId);
export const hasHouseKey = (c: Character, h: House) => h.keys.has(c.characterId);

async function canManageBusiness(c: Character, businessId: number): Promise<boolean> {
  const rows = await db().query('SELECT 1 FROM `business_member` WHERE `businessID` = ? AND `memberCharacterID` = ? AND (`owner` = 1 OR `coOwner` = 1) LIMIT 1', [businessId, c.characterId]);
  return rows.length > 0;
}

/** Haus an der Tür in Reichweite (SEC-48); 13.12.2026 exportiert für den finanzierten Hauskauf (economy/loans.ts) */
export function houseAtDoor(p: IvPlayer, id: number, range = ACTION_RANGE): House | undefined {
  const h = houses.get(id);
  return h && dist(p, h) <= range ? h : undefined;
}

async function saveOpen(h: House): Promise<void> {
  await db().execute('UPDATE `house` SET `open` = ? WHERE `id` = ?', [h.open ? 1 : 0, h.id]);
}
/**
 * 13.12.2026 Kredite (economy/loans.ts): Angaben zur Finanzierung und zur laufenden Hypothek fürs Hausfenster.
 * Ein Haus in der Hypothek bleibt nutzbar (nur Verkauf/Übertragung gesperrt, housing/broker.ts).
 * Per Setter angemeldet – ein Import von loans.ts wäre eine Ringabhängigkeit (loans → houses).
 */
let loanHooks: { mortgage: (houseId: number, viewer: Character) => unknown; windowInfo: (c: Character) => unknown } = { mortgage: () => null, windowInfo: () => null };
export function setHouseLoanHooks(impl: typeof loanHooks): void {
  loanHooks = impl;
}

/**
 * 13.12.2026 DOJ-Paket (justice/search-warrants.ts): Polizei im Dienst mit gültigem Durchsuchungsbeschluss darf ein
 * abgeschlossenes Haus betreten/verlassen und das Hauslager öffnen; das Betreten wird protokolliert. Per Setter
 * angemeldet (Ringabhängigkeit wie loanHooks). Ohne Beschluss liefert `can` false – Verhalten unverändert.
 */
let warrantHooks: { can: (c: Character, houseId: number) => boolean; entered: (c: Character, houseId: number, basement: boolean) => void } = {
  can: () => false,
  entered: () => undefined,
};
export function setHouseWarrantHooks(impl: typeof warrantHooks): void {
  warrantHooks = impl;
}
/**
 * Gesamtprüfung 13.12.2026: Merker „mit Durchsuchungsbeschluss betreten“ (Haus-ID). Lief der Beschluss ab, während der
 * Beamte noch im abgeschlossenen Haus/Keller war, kam er nicht mehr heraus. WeakMap: verschwindet mit dem
 * Charakter-Objekt (Ausloggen), kein Aufräumen nötig.
 */
const enteredWithWarrant = new WeakMap<Character, number>();
function rememberWarrantEntry(c: Character, houseId: number): void {
  if (warrantHooks.can(c, houseId)) enteredWithWarrant.set(c, houseId);
  else enteredWithWarrant.delete(c);
}
/**
 * 13.12.2026 CRIME1 Hauseinbruch (crime/burglary.ts): Einbrecher nach erfolgreichem Aufbrechen sowie SAPD/FIB im Dienst
 * während eines laufenden Einbruchs dürfen das abgeschlossene Haus betreten/verlassen – NUR das Haus, nie Keller oder
 * Hauslager (openHouseStorage bleibt unverändert). Ohne laufenden Einbruch liefert `can` false – Verhalten unverändert.
 */
let burglaryHooks: { can: (c: Character, houseId: number) => boolean } = { can: () => false };
export function setHouseBurglaryHooks(impl: typeof burglaryHooks): void {
  burglaryHooks = impl;
}
/**
 * HOME2 14.12.2026 Hausbesichtigung (housing/house-viewing.ts): Wer gerade ein unverkauftes Haus besichtigt, darf es
 * aus dem Besichtigungs-Interior kaufen (Bar- und finanzierter Kauf, sonst nur an der Tür). Nach dem Kauf wird die
 * Besichtigung in einen normalen Aufenthalt im eigenen Haus umgewandelt. Per Setter angemeldet (Ringabhängigkeit wie
 * loanHooks). Ohne Besichtigungsmodul: keine Besichtigung, Verhalten unverändert.
 */
let viewingHooks: {
  houseOf: (c: Character) => number;
  purchased: (c: Character, h: House) => void;
  windowInfo: (c: Character, h: House) => { canView: boolean; viewing: boolean };
} = { houseOf: () => -1, purchased: () => undefined, windowInfo: () => ({ canView: false, viewing: false }) };
export function setHouseViewingHooks(impl: typeof viewingHooks): void {
  viewingHooks = impl;
}
/** Haus für einen Kauf: an der Tür (SEC-48) oder – HOME2 – das gerade besichtigte Haus */
export function houseForPurchase(p: IvPlayer, c: Character, id: number): House | undefined {
  return houseAtDoor(p, id) ?? (viewingHooks.houseOf(c) === id ? houses.get(id) : undefined);
}
/** Nach einem erfolgreichen Hauskauf (bar: buyHouse, finanziert: economy/loans.ts) – beendet ggf. die Besichtigung */
export function housePurchased(c: Character, h: House): void {
  viewingHooks.purchased(c, h);
}

async function toggleLock(p: IvPlayer, h: House, text: (open: boolean) => string): Promise<void> {
  h.open = !h.open;
  notify(p, 'yellow', 'Haus', text(h.open));
  await saveOpen(h);
}
const doorText = (open: boolean) => `Du hast die Tür ${open ? 'aufgeschlossen!' : 'abgeschlossen!'}`;

/** Wer darf Tür/Interior auf- und abschließen (PressL, house_changelock) */
function mayLock(c: Character, h: House): boolean {
  if (h.ownerBusinessId > 0) return c.businessId === h.ownerBusinessId;
  return c.ownHouse === h.id || isRenter(c, h) || hasHouseKey(c, h);
}

/* ---------- Fenster (PressE „HAUS“) ---------- */
async function characterNames(ids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (ids.length === 0) return out;
  const rows = await db().query(`SELECT \`id\`, \`firstname\`, \`lastname\` FROM \`characters\` WHERE \`id\` IN (${ids.map(() => '?').join(', ')})`, ids);
  for (const r of rows) out.set(n(r.id), `${r.firstname ?? ''} ${r.lastname ?? ''}`);
  return out;
}

export async function houseWindowData(c: Character, h: House): Promise<Record<string, unknown>> {
  const names = await characterNames([...h.renters.keys(), ...(h.ownerCharacterId > 0 ? [h.ownerCharacterId] : [])]);
  let owner: string;
  if (h.ownerCharacterId > 0) owner = names.get(h.ownerCharacterId) ?? '';
  else if (h.ownerBusinessId > 0) {
    const [r] = await db().query('SELECT `name` FROM `business` WHERE `id` = ? LIMIT 1', [h.ownerBusinessId]);
    owner = r ? String(r.name ?? '') : 'Unbekannte Firma';
  } else owner = 'Kein Eigentümer';
  let ownHouse = isOwner(c, h);
  if (!ownHouse && h.ownerBusinessId > 0 && c.businessId === h.ownerBusinessId) ownHouse = await canManageBusiness(c, h.ownerBusinessId);
  return {
    houseID: h.id,
    owner,
    price: h.price,
    ownHouse,
    sold: h.sold,
    open: h.open,
    rent: h.rent,
    income: h.income,
    renters: [...h.renters].map(([characterID, rent]) => ({ name: names.get(characterID) ?? '', characterID, rent })),
    mlo: h.mlo,
    hasGarage: h.hasGarage,
    allowGarage: h.allowGarage,
    hasBasement: h.hasBasement,
    renterAmount: h.renters.size,
    renterLimit: h.renterLimit,
    vehLimit: h.vehLimit,
    storageAmount: h.basementWeight,
    buildingLevel: h.buildingLevel,
    isBusiness: h.ownerBusinessId > 0,
    // 13.12.2026 Kredite: Finanzierungsangebot (nur unverkaufte Häuser) und laufende Hypothek (roter Hinweis)
    finance: h.sold ? null : loanHooks.windowInfo(c),
    mortgage: loanHooks.mortgage(h.id, c),
    // HOME2 14.12.2026: Knopf „Besichtigen“ (canView) bzw. Besichtigungsfenster (viewing: nur Kaufen/Verlassen)
    ...viewingHooks.windowInfo(c, h),
  };
}

async function pressEHouse(p: IvPlayer, c: Character): Promise<boolean> {
  for (const h of houses.values()) {
    if (dist(p, h) > OPEN_RANGE) continue;
    if (world.eventName === 'halloween') return true;
    p.triggerEvent('window_show', 'House', JSON.stringify(await houseWindowData(c, h)));
    p.triggerEvent('mouse_set', true);
    return true;
  }
  return false;
}

/* ---------- Betreten / Verlassen ---------- */
function teleportInto(p: IvPlayer, c: Character, h: House, interior: Interior, basement: boolean): void {
  c.inInterior = true;
  c.inHouseId = h.id;
  if (basement) c.inBasement = true;
  p.dimension = HOUSE_BUCKET_BASE + h.id;
  p.position = { x: interior.x, y: interior.y, z: interior.z };
  p.heading = interior.r;
  p.triggerEvent('house_setIPL', interior.ipl);
  c.exitHouseAndJumppoint();
}

/** Firmensitz-Interior nach Preis (HouseEvent.house_enter) */
export const businessInterior = (price: number) => (price > 1_500_000 ? 43 : price >= 750_000 ? 10 : 44);

export function enterHouse(p: IvPlayer, c: Character, id: number): void {
  const h = houseAtDoor(p, id);
  if (!h) return;
  if (!h.open && !warrantHooks.can(c, h.id) && !burglaryHooks.can(c, h.id)) return notify(p, 'red', 'Haus', 'Das Haus ist Abgeschlossen!');
  const business = h.ownerBusinessId > 0;
  const interior = interiors.get(business ? businessInterior(h.price) : h.interior);
  if (!interior) return;
  rememberWarrantEntry(c, h.id); // Gesamtprüfung 13.12.2026
  teleportInto(p, c, h, interior, false);
  warrantHooks.entered(c, h.id, false);
  if (business) c.shortFreeze();
}

export function enterBasement(p: IvPlayer, c: Character, id: number): void {
  const h = houseAtDoor(p, id);
  if (!h) return;
  if (!h.open && !warrantHooks.can(c, h.id)) return notify(p, 'red', 'Haus', 'Das Haus ist Abgeschlossen!');
  const interior = interiors.get(BASEMENT_INTERIOR);
  if (!interior) return;
  rememberWarrantEntry(c, h.id); // Gesamtprüfung 13.12.2026
  teleportInto(p, c, h, interior, true);
  warrantHooks.entered(c, h.id, true);
  c.shortFreeze();
}

function nearInterior(p: IvPlayer): boolean {
  for (const i of interiors.values()) if (dist(p, i) <= OPEN_RANGE) return true;
  return false;
}

/** PressE „Interior Verlassen“ – Hausanteil; Lager und Fraktionsbasen hängen sich mit ihren Systemen ein. */
function pressEExit(p: IvPlayer, c: Character): boolean {
  if (!c.inInterior || c.inHouseId <= -1 || !nearInterior(p)) return false;
  const h = houses.get(c.inHouseId);
  if (!h) return false;
  // Gesamtprüfung 13.12.2026: wer mit Beschluss hineinkam, kommt auch nach dessen Ablauf wieder heraus
  if (!h.open && !warrantHooks.can(c, h.id) && !burglaryHooks.can(c, h.id) && enteredWithWarrant.get(c) !== h.id) {
    notify(p, 'red', 'Tür', 'Die Tür ist abgeschlossen!');
    return true;
  }
  leaveHouse(c);
  p.position = { x: h.x, y: h.y, z: h.z };
  c.exitHouseAndJumppoint();
  p.dimension = 0;
  return true;
}

function leaveHouse(c: Character): void {
  enteredWithWarrant.delete(c); // Gesamtprüfung 13.12.2026
  c.inHouseId = -1;
  c.inStorageId = -1;
  c.inInterior = false;
  c.inBasement = false;
}

/* ---------- PressL ---------- */
async function pressLHouse(p: IvPlayer, c: Character): Promise<boolean> {
  // Interior (innen)
  if (c.inInterior && c.inHouseId > -1 && nearInterior(p)) {
    const h = houses.get(c.inHouseId);
    if (h && mayLock(c, h)) {
      await toggleLock(p, h, doorText);
      return true;
    }
  }
  // Haustür (außen) – BUG-61: auch mit Schlüssel
  for (const h of houses.values()) {
    if (dist(p, h) > LOCK_RANGE) continue;
    if (mayLock(c, h)) {
      await toggleLock(p, h, doorText);
      return true;
    }
  }
  return false;
}

/* ---------- Kaufen, Mieten ---------- */
export async function changeLock(p: IvPlayer, c: Character, id: number): Promise<void> {
  const h = houseAtDoor(p, id);
  if (!h) return;
  const allowed = h.ownerBusinessId > 0 ? c.businessId === h.ownerBusinessId : isOwner(c, h) || isRenter(c, h);
  if (!allowed) return;
  await toggleLock(p, h, (open) => `Das Haus wurde ${open ? 'Aufgeschlossen' : 'Abgeschlossen'}!`);
}

export async function buyHouse(p: IvPlayer, c: Character, id: number): Promise<void> {
  const h = houseForPurchase(p, c, id); // HOME2 14.12.2026: auch aus der Besichtigung
  if (!h) return;
  if (h.sold) return notify(p, 'red', 'Haus', 'Das Haus ist schon Verkauft!');
  if (c.ownHouse > 0) return notify(p, 'red', 'Haus', 'Du hast bereits ein Haus!');
  if (c.moneyHand - h.price < 0) return notify(p, 'red', 'Haus', 'Du hast nicht genügend Geld für das Haus!');
  h.sold = true;
  h.ownerCharacterId = c.characterId;
  c.ownHouse = h.id;
  c.handTransaction(`Haus + ${h.id} gekauft`, -h.price);
  notify(p, 'green', 'Haus', 'Du hast das Haus gekauft!');
  housePurchased(c, h); // HOME2 14.12.2026: Besichtigung → Aufenthalt im eigenen Haus
  await saveOwner(h);
  await db().execute('UPDATE `characters` SET `ownHouse` = ? WHERE `id` = ?', [h.id, c.characterId]);
}

async function saveOwner(h: House): Promise<void> {
  await db().execute('UPDATE `house` SET `ownerCharacterID` = ?, `ownerBusinessID` = ?, `sold` = ? WHERE `id` = ?', [h.ownerCharacterId || null, h.ownerBusinessId || null, h.sold ? 1 : 0, h.id]);
}

export async function buyBase(p: IvPlayer, c: Character, id: number): Promise<void> {
  const h = houseAtDoor(p, id);
  if (!h) return;
  if (h.sold) return notify(p, 'red', 'Haus', 'Das Haus ist schon Verkauft!');
  if (c.businessId <= 0) return;
  if (c.moneyHand - h.price < 0) return notify(p, 'red', 'Haus', 'Du hast nicht genügend Geld für das Haus!');
  // Audit 12.12.2026: Firmensitz atomar belegen – zwei gleichzeitige Käufe ergaben zwei Firmensitze
  const businessId = c.businessId;
  const claim = await db().execute('UPDATE `business` SET `ownHouse` = 1 WHERE `id` = ? AND `ownHouse` = 0', [businessId]);
  if (claim.affectedRows !== 1) return notify(p, 'red', 'Firma', 'Du hast bereits einen Firmensitz!');
  if (h.sold || c.businessId !== businessId || c.moneyHand - h.price < 0) {
    // während der Abfrage verkauft / Firma verlassen / Geld ausgegeben → Belegung zurücknehmen
    await db().execute('UPDATE `business` SET `ownHouse` = 0 WHERE `id` = ?', [businessId]);
    return;
  }
  h.sold = true;
  h.ownerBusinessId = businessId;
  c.handTransaction(`Haus ${h.id} für Business gekauft`, -h.price);
  notify(p, 'green', 'Haus', 'Du hast das Haus gekauft!');
  await saveOwner(h);
}

export async function rentHouse(p: IvPlayer, c: Character, id: number): Promise<void> {
  if (c.ownHouse > 0) return notify(p, 'red', 'Haus', 'Du wohnst bereits in einem Haus!');
  const h = houseAtDoor(p, id);
  if (!h) return;
  if (h.ownerBusinessId !== 0) return notify(p, 'red', 'Haus', 'Du kannst dich hier nicht einmieten!');
  if (!h.sold) return notify(p, 'red', 'Haus', 'Das Haus hat keinen Besitzer!');
  if (isOwner(c, h)) return notify(p, 'red', 'Haus', 'Du bist bereits der Besitzer des Hauses!');
  if (isRenter(c, h)) return notify(p, 'red', 'Haus', 'Du bist bereits eingemietet!');
  if (h.renterLimit <= h.renters.size) return notify(p, 'red', 'Haus', 'Es ist kein Mietplatz mehr frei!');
  h.renters.set(c.characterId, h.rent);
  c.ownHouse = h.id;
  notify(p, 'green', 'Haus', `Du hast dich bei der Hausnummer ${h.id} eingemietet!`);
  await db().execute('INSERT INTO `house_renter` (`houseID`, `characterID`, `rent`) VALUES (?, ?, ?)', [h.id, c.characterId, h.rent]);
}

export async function unrentHouse(p: IvPlayer, c: Character, id: number): Promise<void> {
  const h = houseAtDoor(p, id);
  if (!h) return;
  if (isOwner(c, h)) return notify(p, 'red', 'Haus', 'Du bist bereits der Besitzer des Hauses!');
  if (!isRenter(c, h)) return;
  h.renters.delete(c.characterId);
  c.ownHouse = 0;
  notify(p, 'green', 'Haus', `Du hast dich bei der Hausnummer ${h.id} ausgemietet!`);
  await db().execute('DELETE FROM `house_renter` WHERE `houseID` = ? AND `characterID` = ?', [h.id, c.characterId]);
}

export async function setRent(p: IvPlayer, c: Character, id: number, rent: number): Promise<void> {
  const h = houseAtDoor(p, id);
  if (!h) return;
  if (!isOwner(c, h)) return notify(p, 'red', 'Haus', 'Du bist nicht der Besitzer des Hauses!');
  if (rent >= S_RENT_MAX.get()) return notify(p, 'red', 'Haus', 'Die Miete ist zu hoch!');
  if (rent < 0) return notify(p, 'red', 'Haus', 'Die Miete darf nicht negativ sein!'); // SEC-50
  h.rent = roundMoney(rent);
  notify(p, 'green', 'Haus', 'Die Miete wurde angepasst!');
  await db().execute('UPDATE `house` SET `rent` = ? WHERE `id` = ?', [h.rent, h.id]);
}

export async function takeRent(p: IvPlayer, c: Character, id: number): Promise<void> {
  const h = houseAtDoor(p, id);
  if (!h) return;
  if (!isOwner(c, h)) return notify(p, 'red', 'Haus', 'Du bist nicht der Besitzer des Hauses!');
  const amount = h.income;
  h.income = 0;
  c.handTransaction('Miete abgehoben!', amount);
  notify(p, 'green', 'Haus', `Du hast dir ${amount}$ ausgezahlt!`);
  await db().execute('UPDATE `house` SET `income` = 0 WHERE `id` = ?', [h.id]);
}

/**
 * Audit 12.12.2026: Eigentümerwechsel eines Hauses aufräumen. Schlüssel gehen nie an den neuen Eigentümer mit;
 * angesparte Mieteinnahmen gehören dem bisherigen Eigentümer (`payIncomeTo`). Mit `evictRenters` (Verkauf an den
 * Staat) verlieren auch alle Mieter ihre Wohnung – vorher blieben sie im Haus ohne Eigentümer hängen und konnten
 * nach einem Neustart weder ausziehen noch neu mieten.
 * Gesamtprüfung 13.12.2026: `newOwnerCharacterId` (0 = Staat) – Fahrzeuge aller anderen in der Hausgarage werden in die
 * nächste öffentliche Autogarage umgesetzt (vehicles/garage.ts relocateForeignHouseGarageVehicles), Eigentümer online
 * erhalten eine Meldung. Vorher konnte der neue Besitzer die Autos des Vorbesitzers ausparken.
 */
export async function resetHouseOccupancy(h: House, payIncomeTo: Character | undefined, evictRenters: boolean, newOwnerCharacterId: number): Promise<void> {
  if (payIncomeTo && h.income > 0) payIncomeTo.handTransaction(`Mieteinnahmen Haus ${h.id}`, h.income);
  h.income = 0;
  h.keys.clear();
  const renters = evictRenters ? [...h.renters.keys()] : [];
  if (evictRenters) {
    h.renters.clear();
    for (const other of characters.values()) if (renters.includes(other.characterId) && other.ownHouse === h.id) other.ownHouse = 0;
  }
  await db().execute('UPDATE `house` SET `income` = 0 WHERE `id` = ?', [h.id]);
  await db().execute('DELETE FROM `house_key` WHERE `houseID` = ?', [h.id]);
  if (evictRenters) {
    await db().execute('DELETE FROM `house_renter` WHERE `houseID` = ?', [h.id]);
    for (const id of renters) await db().execute('UPDATE `characters` SET `ownHouse` = 0 WHERE `id` = ? AND `ownHouse` = ?', [id, h.id]);
  }
  // Gesamtprüfung 13.12.2026: fremde Fahrzeuge aus der Hausgarage in eine öffentliche Garage umsetzen
  const moved = await relocateForeignHouseGarageVehicles(h.id, newOwnerCharacterId, { x: h.x, y: h.y, z: h.z });
  if (moved) {
    for (const other of characters.values()) {
      if (!other.loaded || !moved.owners.includes(other.characterId)) continue;
      notify(other.player, 'yellow', 'Garage', `Deine Fahrzeuge aus der Hausgarage von Haus ${h.id} stehen jetzt in der Garage „${moved.garage.name}“.`, 15);
    }
  }
}

export async function kickRenter(p: IvPlayer, c: Character, id: number, charId: number): Promise<void> {
  const h = houseAtDoor(p, id);
  if (!h) return;
  if (!isOwner(c, h)) return notify(p, 'red', 'Haus', 'Du bist nicht der Besitzer des Hauses!');
  if (!h.renters.has(charId)) return; // SEC-49
  h.renters.delete(charId);
  for (const other of characters.values()) if (other.characterId === charId) other.ownHouse = 0;
  notify(p, 'green', 'Haus', 'Der Mieter wurde rausgeworfen!');
  await db().execute('DELETE FROM `house_renter` WHERE `characterID` = ? AND `houseID` = ?', [charId, h.id]);
  await db().execute('UPDATE `characters` SET `ownHouse` = 0 WHERE `id` = ? AND `ownHouse` = ?', [charId, h.id]);
}

/* ---------- Ausbau ---------- */
export function hasExpansionMaterials(h: House, c: Character, need: readonly [number, number, number]): boolean {
  return EXPANSION_ITEMS.every((item, i) => c.inv.getItemAmount(item) + h.expansion.amount(item) >= need[i]!);
}
/** Zuerst aus dem Materiallager am Haus, Rest aus dem Inventar (HouseHandler.TakeExpansionMaterials) */
export function takeExpansionMaterials(h: House, c: Character, need: readonly [number, number, number]): boolean {
  if (!hasExpansionMaterials(h, c, need)) return false;
  EXPANSION_ITEMS.forEach((item, i) => {
    const fromHouse = h.expansion.take(item, Math.min(need[i]!, h.expansion.amount(item)));
    const rest = need[i]! - fromHouse;
    if (rest > 0) c.inv.takeItem(item, rest);
  });
  return true;
}
const materialsText = (m: readonly [number, number, number]) =>
  `Du hast nicht genügend Materialien! Benötigt: ${m[0]}x Item 29, ${m[1]}x Item 222, ${m[2]}x Item 224 (Inventar oder Ausbau-Materiallager am Haus)`;

/** Besitzer oder (Firmensitz) Inhaber/Mitinhaber der Firma */
async function mayUpgrade(c: Character, h: House): Promise<boolean> {
  if (h.ownerBusinessId > 0) return canManageBusiness(c, h.ownerBusinessId);
  return isOwner(c, h);
}
/** Audit 12.12.2026: laufende Ausbauten je Haus – ein Doppelklick während des awaits baute sonst zweimal aus */
const upgrading = new Set<number>();
async function withUpgradeLock(h: House, fn: () => Promise<void>): Promise<void> {
  if (upgrading.has(h.id)) return;
  upgrading.add(h.id);
  try {
    await fn();
  } finally {
    upgrading.delete(h.id);
  }
}

export async function upgradeBasement(p: IvPlayer, c: Character, id: number): Promise<void> {
  const h = houseAtDoor(p, id);
  if (!h) return;
  await withUpgradeLock(h, () => upgradeBasementLocked(p, c, h));
}
async function upgradeBasementLocked(p: IvPlayer, c: Character, h: House): Promise<void> {
  if (!(await mayUpgrade(c, h))) return notify(p, 'red', 'Haus', 'Du bist nicht der Besitzer des Hauses!');
  if (h.buildingLevel === 3) return notify(p, 'red', 'Haus', 'Dein Keller ist komplett ausgebaut!');
  const upgradePrice = S_BASEMENT_PRICE.get();
  if (c.moneyHand < upgradePrice) return notify(p, 'red', 'Haus', 'Du hast nicht genug Geld mit!');
  if (h.buildingLevel === 0) {
    c.handTransaction(`Haus Ausbau. Haus ID: ${h.id}`, -upgradePrice);
    h.buildingLevel = 1;
    h.hasBasement = true;
    notify(p, 'green', 'Haus', 'Der Keller wird ausgebaut!');
    await db().execute('UPDATE `house` SET `hasBasement` = 1, `buildingLevel` = 1 WHERE `id` = ?', [h.id]);
    return;
  }
  const need = h.buildingLevel === 1 ? MATERIALS_LEVEL2 : h.buildingLevel === 2 ? MATERIALS_LEVEL3 : undefined;
  if (!need) return;
  if (!takeExpansionMaterials(h, c, need)) return notify(p, 'red', 'Haus', materialsText(need));
  h.basementWeight = round2(h.basementWeight + 100);
  h.buildingLevel += 1;
  h.hasBasement = true;
  c.handTransaction(`Haus Ausbau. Haus ID: ${h.id}`, -upgradePrice);
  notify(p, 'green', 'Haus', 'Der Keller wird ausgebaut!');
  await db().execute('UPDATE `house` SET `hasBasement` = 1, `buildingLevel` = ?, `basementWeight` = ? WHERE `id` = ?', [h.buildingLevel, h.basementWeight, h.id]);
}

export async function upgradeGarage(p: IvPlayer, c: Character, id: number): Promise<void> {
  const h = houseAtDoor(p, id);
  if (!h) return;
  await withUpgradeLock(h, () => upgradeGarageLocked(p, c, h));
}
async function upgradeGarageLocked(p: IvPlayer, c: Character, h: House): Promise<void> {
  if (!(await mayUpgrade(c, h))) return notify(p, 'red', 'Haus', 'Du bist nicht der Besitzer des Hauses!');
  const upgradePrice = S_GARAGE_PRICE.get();
  if (c.moneyHand < upgradePrice) return notify(p, 'red', 'Haus', 'Du hast nicht genug Geld mit!');
  if (!h.allowGarage) return notify(p, 'red', 'Haus', 'Du kannst keine Garage ausbauen!');
  // Audit 12.12.2026: zweiter Klick kostete erneut 250.000 $ ohne Gegenleistung (auch im Bestand)
  if (h.hasGarage) return notify(p, 'red', 'Haus', 'Das Haus hat bereits eine Garage!');
  if (!takeExpansionMaterials(h, c, MATERIALS_GARAGE)) return notify(p, 'red', 'Haus', materialsText(MATERIALS_GARAGE));
  c.handTransaction(`Garage Ausbau. Haus ID: ${h.id}`, -upgradePrice);
  h.hasGarage = true;
  notify(p, 'green', 'Haus', 'Die Garage wird ausgebaut!');
  await db().execute('UPDATE `house` SET `hasGarage` = 1 WHERE `id` = ?', [h.id]);
}

/* ---------- Garage ---------- */
/** house_showGarage: Besitzer oder Schlüsselinhaber */
export const mayOpenGarage = (c: Character, h: House) => isOwner(c, h) || hasHouseKey(c, h);

export async function showGarage(p: IvPlayer, c: Character, id: number): Promise<void> {
  const h = houseAtDoor(p, id);
  if (!h || !h.hasGarage || !mayOpenGarage(c, h)) return;
  await openGarageWindow(p, c, h.id + 1000);
}

async function parkedInHouse(h: House): Promise<GarageVehicle[]> {
  const rows = await db().query(
    "SELECT cv.`id`, cv.`numberPlate`, cv.`note`, COALESCE(v.`displayName`, 'Unbekannt') AS `displayName` FROM `character_vehicles` cv LEFT JOIN `vehicles` v ON cv.`vehicleID` = v.`id` WHERE cv.`garageID` = ? AND cv.`inGarage` = 1 AND cv.`towed` = 0 AND cv.`tuning` = 0",
    [h.id + 1000],
  );
  return rows.map((r) => ({ id: n(r.id), plate: String(r.numberPlate ?? ''), displayName: String(r.displayName ?? ''), note: String(r.note ?? '') }));
}

/* ---------- Lager ---------- */
const inVehicle = (p: IvPlayer) => GetVehiclePedIsIn(p.ped, false) !== 0;
/** Hauslager (Keller): im Haus am Kellerlager, Besitzer oder Schlüsselinhaber */
export function openHouseStorage(p: IvPlayer, c: Character): House | undefined {
  if (inVehicle(p) || c.inCamper) return undefined;
  if (p.distanceTo(BASEMENT_POS) > BASEMENT_RANGE) return undefined;
  const h = houses.get(c.inHouseId);
  // 13.12.2026: auch Polizei mit gültigem Durchsuchungsbeschluss (justice/search-warrants.ts)
  return h && (isOwner(c, h) || hasHouseKey(c, h) || warrantHooks.can(c, h.id)) ? h : undefined;
}
/** Ausbau-Materiallager an der Haustür: nur Besitzer eines verkauften Hauses */
export function openExpansionStorage(p: IvPlayer, c: Character): House | undefined {
  if (inVehicle(p) || c.inCamper) return undefined;
  for (const h of houses.values()) if (dist(p, h) <= EXPANSION_RANGE && h.sold && isOwner(c, h)) return h;
  return undefined;
}

const BLOCKING = ['frac', 'humanLab', 'stateBank', 'storage', 'trunk', 'working'] as const;

function registerHouseStorage(): void {
  registerContainer({
    key: 'house',
    source: 'Inventory.cs: Haus-Lager',
    find(p, c, found) {
      if (BLOCKING.some((k) => found.has(k))) return null;
      const h = openHouseStorage(p, c);
      return h ? { items: h.items.list(), maxWeight: h.basementWeight, type: h.id, bag: h.items } : null;
    },
  });
  registerContainer({
    key: 'houseExpansion',
    source: 'Inventory.cs: Ausbau-Materiallager',
    find(p, c, found) {
      if (BLOCKING.some((k) => found.has(k)) || found.has('house')) return null;
      const h = openExpansionStorage(p, c);
      return h ? { items: h.expansion.list(), maxWeight: S_EXPANSION_WEIGHT.get(), type: h.id, bag: h.expansion } : null;
    },
  });

  // SEC-48: nur das Lager, das der Spieler gerade offen hat
  const storageFor = (ctx: MoveContext) => openHouseStorage(ctx.p, ctx.c);
  registerInventorySlot({
    code: Inv.House,
    name: 'Haus',
    accept(ctx) {
      const h = storageFor(ctx);
      if (!h) return false;
      if (h.items.weight() + ctx.weight > h.basementWeight) {
        notify(ctx.p, 'red', 'Inventar', 'So viel platz hast du nicht mehr!');
        return false;
      }
      return true;
    },
    release(ctx) {
      const h = storageFor(ctx);
      if (!h) return 'abort';
      const have = h.items.amount(ctx.itemId);
      if (have <= 0 || have - ctx.amount < 0) return 'fail';
      h.items.take(ctx.itemId, ctx.amount);
      return 'ok';
    },
    put(ctx) {
      storageFor(ctx)?.items.add(ctx.itemId, ctx.amount);
    },
  });

  const expansionFor = (ctx: MoveContext) => {
    const h = openExpansionStorage(ctx.p, ctx.c);
    return h && h.id === ctx.typeId ? h : undefined;
  };
  registerInventorySlot({
    code: Inv.HouseExpansion,
    name: 'Ausbau-Materiallager',
    accept(ctx) {
      const h = expansionFor(ctx);
      if (!h) {
        notify(ctx.p, 'red', 'Inventar', 'Du bist nicht in der Nähe deines Hauses oder hast keinen Zugriff!');
        return false;
      }
      if (!EXPANSION_ITEMS.includes(ctx.itemId)) {
        notify(ctx.p, 'red', 'Inventar', 'Nur Ausbau-Materialien (Item 29, 222, 224) dürfen ins Materiallager!');
        return false;
      }
      if (h.expansion.weight() + ctx.weight > S_EXPANSION_WEIGHT.get()) {
        notify(ctx.p, 'red', 'Inventar', 'So viel platz hast du nicht mehr! (Max. 100 kg)');
        return false;
      }
      return true;
    },
    release(ctx) {
      const h = expansionFor(ctx);
      if (!h) return 'abort';
      const have = h.expansion.amount(ctx.itemId);
      if (have <= 0 || have - ctx.amount < 0) return 'fail';
      h.expansion.take(ctx.itemId, ctx.amount);
      return 'ok';
    },
    put(ctx) {
      expansionFor(ctx)?.expansion.add(ctx.itemId, ctx.amount);
    },
  });
}

/* ---------- Umkleide im eigenen Haus (HOME2 14.12.2026) ---------- */
/**
 * Kleiderschrank (Outfits 1–8, eigene Kleidung) im eigenen Haus oder Keller. Serverseitig geprüft:
 * - Ort: der Charakter ist im Haus (inInterior, inHouseId) UND sein Routing-Bucket ist der Bucket genau dieses Hauses
 *   (Haus und Keller nutzen denselben). Besichtigende sind nie „im Haus“ (inHouseId bleibt -1, eigener Bucket).
 * - Berechtigung wie Bestandsregeln eines Privathauses: Besitzer, Mieter oder Schlüsselinhaber. Firmensitze haben weder
 *   Mieter noch Schlüssel (loadHouses) – dort keine Umkleide (Betreiberentscheidung offen, siehe Spec).
 * - Nicht im Fahrzeug, gefesselt, tot oder in Haft.
 */
export function wardrobeHouse(p: IvPlayer, c: Character): House | undefined {
  if (!c.inInterior || c.inHouseId <= -1) return undefined;
  const h = houses.get(c.inHouseId);
  if (!h || h.ownerBusinessId > 0) return undefined;
  if (p.dimension !== HOUSE_BUCKET_BASE + h.id) return undefined;
  return isOwner(c, h) || isRenter(c, h) || hasHouseKey(c, h) ? h : undefined;
}

export async function openHouseWardrobe(p: IvPlayer, c: Character): Promise<void> {
  if (c.dead || c.cuffed || c.policeCuffed || c.inPrison || inVehicle(p)) return notify(p, 'red', 'Umkleide', 'Das geht gerade nicht!');
  if (!wardrobeHouse(p, c)) return notify(p, 'red', 'Umkleide', 'Deinen Kleiderschrank gibt es nur in deinem Haus (Besitzer, Mieter oder mit Schlüssel)!');
  await openClothChange(p, c);
}

/* ---------- Payday (folgt mit ECO): Miete und Haussteuer ---------- */
/** Häuser, in denen der Charakter Mieter ist, mit seiner Miete (Objects/House.getRentPayment/addHouseRent) */
export function rentedHouses(characterId: number): { house: House; rent: number }[] {
  const out: { house: House; rent: number }[] = [];
  for (const h of houses.values()) {
    const rent = h.renters.get(characterId);
    if (rent !== undefined) out.push({ house: h, rent });
  }
  return out;
}
/** Mieteinnahme gutschreiben (HouseHandler.addRent) */
export async function addRentIncome(h: House, amount: number): Promise<void> {
  h.income = roundMoney(h.income + amount);
  await db().execute('UPDATE `house` SET `income` = ? WHERE `id` = ?', [h.income, h.id]);
}

/* ---------- Admin ---------- */
async function setHouseGarage(p: IvPlayer, id: number): Promise<void> {
  const h = houses.get(id);
  if (!h) return notify(p, 'green', 'Teleport', 'Das Haus wurde nicht gefunden!');
  const pos = p.position;
  const spot = { x: Math.round(pos.x * 1e5) / 1e5, y: Math.round(pos.y * 1e5) / 1e5, z: Math.round(pos.z * 1e5) / 1e5, r: Math.round(p.heading * 1e5) / 1e5 };
  const slot = h.spawns.length;
  h.allowGarage = true;
  h.spawns.push(spot);
  notify(p, 'green', 'Teleport', `Du hast dem Haus ${id} eine Garage gesetzt!`);
  await db().execute('INSERT INTO `house_garagespawnpoint` (`houseID`, `slot`, `x`, `y`, `z`, `r`) VALUES (?, ?, ?, ?, ?, ?)', [id, slot, spot.x, spot.y, spot.z, spot.r]);
  await db().execute('UPDATE `house` SET `allowGarage` = 1 WHERE `id` = ?', [id]);
}

function registerCommands(): void {
  const houseArg = (raw: string | undefined) => (raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : -1);
  command('/sethousegarage', async ({ p, words }) => {
    if (words.length < 2 || !can(p, R.sethousegarage)) return;
    await setHouseGarage(p, houseArg(words[1]));
  });
  command('/sethousegarageamount', async ({ p, words }) => {
    if (words.length < 3 || !can(p, R.sethousegarageamount)) return;
    const h = houses.get(houseArg(words[1]));
    const limit = houseArg(words[2]);
    if (!h || limit < 0) return notify(p, 'green', 'Teleport', 'Das Haus wurde nicht gefunden!');
    h.vehLimit = limit;
    // Bestand meldete hier die Haus-ID statt des Limits
    notify(p, 'green', 'Teleport', `Du hast dem Haus ein Fahrzeuglimit von ${limit} gesetzt!`);
    await db().execute('UPDATE `house` SET `vehLimit` = ? WHERE `id` = ?', [limit, h.id]);
  });
  const tp = (p: IvPlayer, raw: string | undefined) => {
    const id = houseArg(raw);
    const h = houses.get(id);
    if (!h) return notify(p, 'green', 'Teleport', 'Das Haus wurde nicht gefunden!');
    p.position = { x: h.x, y: h.y, z: h.z };
    notify(p, 'green', 'Teleport', `Du hast dich zu dem Haus ${id} teleportiert!`);
  };
  command('/gotohouse', ({ p, words }) => {
    if (words.length < 2 || !can(p, R.gotohouse)) return;
    tp(p, words[1]);
  });
  command('/tphouse', ({ p, words }) => {
    if (!loadConfig().testServer || !can(p, R.tphouse)) return;
    tp(p, words[1]);
  });
  // HOME2 14.12.2026: Kleiderschrank im eigenen Haus (Ort und Berechtigung prüft openHouseWardrobe)
  command('/umkleide', ({ p, c }) => openHouseWardrobe(p, c), {
    group: 'Allgemein',
    desc: 'Kleiderschrank im eigenen Haus oder Keller öffnen (Kleidung, Outfits 1–8)',
  });
}

/* ---------- Registrierung ---------- */
export function registerHouses(): void {
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  const id = [arg.int(0, 1_000_000)] as const;
  onClient('house_changelock', id, withChar(changeLock));
  onClient('house_enter', id, withChar(enterHouse));
  onClient('basement_enter', id, withChar(enterBasement));
  onClient('house_buyHouse', id, withChar(buyHouse));
  onClient('house_buyBase', id, withChar(buyBase));
  onClient('house_rent', id, withChar(rentHouse));
  onClient('house_unrent', id, withChar(unrentHouse));
  onClient('house_setRent', [arg.int(0, 1_000_000), arg.num()] as const, withChar(setRent));
  onClient('house_showGarage', id, withChar(showGarage));
  onClient('house_takeRent', id, withChar(takeRent));
  onClient('house_kickrenter', [arg.int(0, 1_000_000), arg.int()] as const, withChar(kickRenter));
  onClient('house_updateBasement', id, withChar(upgradeBasement));
  onClient('house_updateGarage', id, withChar(upgradeGarage));

  onPressE('house', pressEHouse);
  onPressE('interiorExit', pressEExit);
  onPressL('house', pressLHouse, PressLOrder.House);
  registerHouseStorage();
  registerCommands();

  setHouseGarages(function* () {
    for (const h of houses.values()) {
      if (!h.hasGarage) continue;
      yield {
        houseId: h.id,
        position: { x: h.x, y: h.y, z: h.z },
        spawns: h.spawns,
        vehLimit: h.vehLimit,
        parkedVehicles: () => parkedInHouse(h),
        canOpen: (c: Character) => mayOpenGarage(c, h),
        isResident: (characterId: number) => (h.ownerCharacterId > 0 && h.ownerCharacterId === characterId) || h.keys.has(characterId),
      };
    }
  });
  setHouseOwnerCheck((c, houseId) => {
    const h = houses.get(houseId);
    return !!h && isOwner(c, h);
  });
  onKeyChanged((window, houseId, characterId, has) => {
    if (window !== 2) return;
    const h = houses.get(houseId);
    if (!h) return;
    if (has) h.keys.add(characterId);
    else h.keys.delete(characterId);
  });
  // Nach dem Krankenhaus-Respawn ist man nicht mehr im Haus (Bestand ließ inHouseID stehen: Position wurde
  // danach nicht mehr gespeichert, bis man ein Interior wieder verließ)
  hooks.characterRespawned.add('houses', (p) => {
    const c = characterOf(p);
    if (c && c.inHouseId > -1) leaveHouse(c);
  });
}
