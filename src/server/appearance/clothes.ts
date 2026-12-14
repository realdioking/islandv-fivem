import { arg } from '../../shared/validation';
import { playAnimation, stopAnimation } from '../character/animation';
import { characterOf, characters, type Character } from '../character/character';
import { setAccessory, setClothes } from '../character/skin';
import type { Queryable, Row } from '../core/db';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { world } from '../core/world';
import { addBlip } from '../core/world-entities';
import { requestPayment } from '../economy/payment';
import { onPressE } from '../keypress/press-e';
import { dbNum as n } from '../core/db-values';
import { roundMoney } from '../../shared/math';

/**
 * WRL-05 Kleidung: Kleidungsläden, Umkleiden mit Outfits, Kleidungsmenü (Handler/ClothShop, Handler/ClothChange,
 * Load/LoadClothShops.cs, LoadClothChanges.cs, RemoteEvent/ClothShop, ClothChange, CharacterClothMenu,
 * CharacterHandler.loadCloth/saveOutfit/setOutfit/loadClothOutfit, InventoryEvent.inventory_open_clothMenu).
 *
 * Abweichungen mit Grund (KNOWN_ISSUES):
 * - SEC-53: Der Kleidungskauf übernahm Preis und Kleidungsstück vom Client (Kauf für 0 $, beliebige Teile). Anziehen
 *   (`clothChange_wear*`) und Vorschau setzten jede Kleidung ohne Besitzprüfung – auch Fraktionsuniformen. Jetzt
 *   kommen Preis und Teil aus dem Laden, angezogen wird nur Eigenes, Vorschau nur im geöffneten Laden bzw. aus dem
 *   eigenen Bestand.
 * - BUG-70: Das Kleidungsmenü zeigte für „Weste“ den nie geänderten Wert `gloves` an – nach dem Ausziehen stand
 *   die Weste weiter auf „an“. Die Oberfläche bekommt jetzt den Westen-Zustand.
 * - Outfit-Namen: Der Filter im Bestand griff wegen eines Fehlers im Muster nie; jetzt erlaubte Zeichen, max. 16
 *   (Spaltenbreite).
 */
const log = createLogger('clothes');

export interface Cloth {
  id: number;
  component: number;
  drawable: number;
  texture: number;
  clothName: string;
  price: number;
  accessoire: boolean;
}
/**
 * Ladenkategorien (Betreiberwunsch 12.12.2026, Migration V028): alle Läden einer Kategorie verkaufen dieselbe Ware aus
 * `clothshop_category_goods` (mit eigenem Preis je Kategorie). Läden ohne Kategorie (Bademoden, Casino, Event-Läden)
 * verkaufen wie bisher ihre eigene Ware aus `clothgoods`. Körper (Komponente 3) aus der allgemeinen Ware (-1) gibt es
 * in jedem Laden.
 */
export const CLOTH_SHOP_CATEGORIES = {
  ponsonbys: 'Ponsonbys',
  binco: 'Binco',
  suburban: 'Suburban',
  discount: 'Discount Store',
  mask: 'Maskenladen',
  hat: 'Hutladen',
  jewelry: 'Juwelier',
} as const;
export type ClothShopCategory = keyof typeof CLOTH_SHOP_CATEGORIES;
export const isClothShopCategory = (v: unknown): v is ClothShopCategory => typeof v === 'string' && Object.hasOwn(CLOTH_SHOP_CATEGORIES, v);

export interface ClothShop {
  id: number;
  x: number;
  y: number;
  z: number;
  name: string;
  distance: number;
  male: Cloth[];
  female: Cloth[];
  /** null/fehlend = eigene Ware aus clothgoods */
  category?: ClothShopCategory | null;
}
export interface ClothChange {
  id: number;
  x: number;
  y: number;
  z: number;
  name: string;
  distance: number;
  fracId: number;
}
export interface OwnedCloth {
  component: number;
  drawable: number;
  texture: number;
  clothName: string;
  accessoire: boolean;
}
type Outfit = OwnedCloth[];

const shops = new Map<number, ClothShop>();
let changes: ClothChange[] = [];
/** Kleidungsbestand je Charakter (loadCloth) */
const owned = new Map<number, OwnedCloth[]>();
/** Outfits 1–8 und Namen je Charakter */
const outfits = new Map<number, { items: Map<number, Outfit>; names: Map<number, string> }>();
/** Kleidungsmenü (an/aus je Teil) und Wechselsperre */
const menuState = new WeakMap<Character, { hat: boolean; glasses: boolean; top: boolean; legs: boolean; boots: boolean; vest: boolean; busy: boolean }>();

const OPEN_SHOP = 'clothShopOpen';
const b = (v: unknown) => Boolean(n(v));
const pos = (s: { x: number; y: number; z: number }): Vec3 => ({ x: s.x, y: s.y, z: s.z });

/** ClothShopHandler.addCategory */
const COMPONENT_NAMES: Record<number, string> = { 1: 'Masken', 3: 'Körper', 4: 'Hosen', 6: 'Schuhe', 7: 'Accessoires', 8: 'Unterbekleidungen', 9: 'Weste', 10: 'Patches', 11: 'Oberbekleidungen' };
const PROP_NAMES: Record<number, string> = { 0: 'Hüte', 1: 'Brillen', 2: 'Ohrringe', 6: 'Uhren', 7: 'Armbänder' };
export function categories(list: Cloth[]): { name: string; component: number; accessoire: boolean }[] {
  const out: { name: string; component: number; accessoire: boolean }[] = [];
  for (const c of list) {
    if (out.some((x) => x.component === c.component && x.accessoire === c.accessoire)) continue;
    const name = c.accessoire ? PROP_NAMES[c.component] : COMPONENT_NAMES[c.component];
    // Bestand: unbekannte Kategorien wurden als null in die Liste geschrieben
    out.push(name === undefined ? (null as unknown as { name: string; component: number; accessoire: boolean }) : { name, component: c.component, accessoire: c.accessoire });
  }
  return out;
}

export const clothShopById = (id: number) => shops.get(id);
export function setClothShops(list: ClothShop[], ch: ClothChange[] = []): void {
  shops.clear();
  for (const s of list) shops.set(s.id, s);
  changes = ch;
}

const toCloth = (r: Row): Cloth => ({
  id: n(r.id),
  component: n(r.component),
  drawable: n(r.drawable),
  texture: n(r.texture),
  clothName: String(r.clothName ?? ''),
  price: n(r.price),
  accessoire: b(r.accessoire),
});

export async function loadClothes(q: Queryable, spawn = true): Promise<void> {
  shops.clear();
  const goods = await q.query(
    'SELECT g.`clothShopID`, i.`id`, i.`clothName`, i.`component`, i.`drawable`, i.`texture`, i.`price`, i.`gender`, i.`accessoire` FROM `clothgoods` g INNER JOIN `clothitem` i ON g.`clothItemID` = i.`id`',
  );
  const byShop = new Map<number, Row[]>();
  // Gesamtprüfung 13.12.2026 (Performance-Fund 11): push statt Array-Spread je Zeile (vorher O(n²) über ~12 900 Teile)
  for (const r of goods) {
    const key = n(r.clothShopID);
    const list = byShop.get(key);
    if (list) list.push(r);
    else byShop.set(key, [r]);
  }
  // V028: Ware je Kategorie, Preis aus der Kategorie
  const byCategory = new Map<ClothShopCategory, Row[]>();
  let categoryGoods = 0;
  for (const r of await q.query(
    'SELECT c.`category`, i.`id`, i.`clothName`, i.`component`, i.`drawable`, i.`texture`, c.`price`, i.`gender`, i.`accessoire` FROM `clothshop_category_goods` c INNER JOIN `clothitem` i ON c.`clothItemID` = i.`id` ORDER BY i.`component`, i.`drawable`, i.`texture`, i.`id`',
  )) {
    if (!isClothShopCategory(r.category)) continue;
    const list = byCategory.get(r.category) ?? [];
    list.push(r);
    byCategory.set(r.category, list);
    categoryGoods++;
  }
  const bodies = (byShop.get(-1) ?? []).filter((g) => n(g.component) === 3 && !b(g.accessoire));
  for (const r of await q.query('SELECT * FROM `clothshop`')) {
    const id = n(r.id);
    const category = isClothShopCategory(r.category) ? r.category : null;
    const blipName = category ? CLOTH_SHOP_CATEGORIES[category] : String(r.name ?? '');
    if (spawn && !b(r.invisible)) addBlip(73, { x: n(r.x), y: n(r.y), z: n(r.z) }, 1.0, 4, blipName, 255, true, 'style');
    if (b(r.disabled)) continue;
    const shop: ClothShop = { id, x: n(r.x), y: n(r.y), z: n(r.z), name: String(r.name ?? ''), distance: n(r.distance), male: [], female: [], category };
    // Bestand: Reihenfolge der Abfrage „clothShopID = id OR = -1“ – hier eigene Teile vor den allgemeinen.
    // Mit Kategorie: Ware der Kategorie, dazu alle Körper aus der allgemeinen Ware.
    // Gesamtprüfung 13.12.2026: Teillisten nacheinander durchlaufen statt je Laden zu einer neuen Liste zu kopieren
    const parts = category ? [byCategory.get(category) ?? [], bodies] : [byShop.get(id) ?? [], byShop.get(-1) ?? []];
    for (const part of parts) {
      for (const g of part) {
        const gender = n(g.gender);
        if (gender === 0 || gender === 2) shop.male.push(toCloth(g));
        if (gender === 1 || gender === 2) shop.female.push(toCloth(g));
      }
    }
    shops.set(id, shop);
  }
  await reloadClothChanges(q);
  log.info(`Kleidungsläden (${shops.size}), Kleidungsstücke (${goods.length}), Kategorieware (${categoryGoods}), Umkleiden (${changes.length}) geladen`);
}

/** Umkleiden (cloth_change) laden – beim Start und nach /createcc, /buildmove, /buildremove (13.12.2026, ohne Neustart) */
export async function reloadClothChanges(q: Queryable): Promise<void> {
  changes = (await q.query('SELECT * FROM `cloth_change`')).map((r) => ({ id: n(r.id), x: n(r.x), y: n(r.y), z: n(r.z), name: String(r.Name ?? r.name ?? ''), distance: n(r.distance), fracId: n(r.fracID) }));
}

const listFor = (s: ClothShop, c: Character) => (c.gender ? s.male : s.female);

/* ---------- Kleidungsbestand (CharacterHandler.loadCloth) ---------- */
export function baseCloth(male: boolean): OwnedCloth[] {
  const o = (component: number, drawable: number, accessoire: boolean, clothName = 'Nichts'): OwnedCloth => ({ component, clothName, drawable, texture: 0, accessoire });
  const list = [o(1, 0, false), o(5, 0, false), o(7, 0, false), o(9, 0, false), o(10, 0, false), o(0, -1, true), o(1, -1, true), o(2, -1, true), o(6, -1, true), o(7, -1, true)];
  if (male) list.push(o(6, 34, false), o(8, 15, false), o(11, 15, false));
  else list.push(o(6, 35, false), o(8, 14, false), o(11, 260, false), o(11, 15, false, 'Nichts mit BH'));
  return list;
}

export async function loadOwnedCloth(c: Character): Promise<OwnedCloth[]> {
  const list = baseCloth(c.gender);
  const row = (r: Row): OwnedCloth => ({ component: n(r.component), drawable: n(r.drawable), texture: n(r.texture), clothName: String(r.clothName ?? ''), accessoire: b(r.accessoire) });
  for (const r of await db().query(
    'SELECT i.`component`, i.`drawable`, i.`texture`, i.`clothName`, i.`accessoire` FROM `character_owngoods` o INNER JOIN `clothitem` i ON i.`id` = o.`cloth_itemid` WHERE o.`character_id` = ?',
    [c.characterId],
  )) list.push(row(r));
  if (c.fractionId >= 1) {
    for (const r of await db().query(
      'SELECT i.`component`, i.`drawable`, i.`texture`, i.`clothName`, i.`accessoire` FROM `fraction_clothgoods` f INNER JOIN `clothitem` i ON i.`id` = f.`clothID` ' +
        'WHERE f.`fractionID` = ? AND (i.`gender` = ? OR i.`gender` = 2) AND ((f.`isgtf` = 1 AND ? = 1) OR (f.`isfmedic` = 1 AND ? = 1) OR (f.`isgtf` = 0 AND f.`isfmedic` = 0))',
      [c.fractionId, c.gender ? 0 : 1, c.gtf ? 1 : 0, c.fmedic ? 1 : 0],
    )) list.push(row(r));
  }
  owned.set(c.characterId, list);
  return list;
}
export const ownedCloth = (c: Character) => owned.get(c.characterId) ?? [];
const owns = (c: Character, component: number, drawable: number, texture: number, accessoire: boolean) =>
  ownedCloth(c).some((o) => o.component === component && o.drawable === drawable && o.texture === texture && o.accessoire === accessoire);

/* ---------- Kleidungsladen ---------- */
function openShop(p: IvPlayer, c: Character): ClothShop | undefined {
  const s = shops.get(Number(p.data.get(OPEN_SHOP) ?? -1));
  return s && p.distanceTo(pos(s)) <= s.distance + 2 && characterOf(p) === c ? s : undefined;
}

function pressEShop(p: IvPlayer): boolean {
  for (const s of shops.values()) {
    if (p.distanceTo(pos(s)) > s.distance) continue;
    if (world.eventName === 'halloween') return true;
    p.data.set(OPEN_SHOP, s.id);
    p.triggerEvent('window_showExtra', 'ClothShop', s.id);
    p.triggerEvent('mouse_set', true);
    return true;
  }
  return false;
}

export function shopItems(p: IvPlayer, c: Character, shopId: number, component: number, accessoire: boolean): Cloth[] | undefined {
  const s = openShop(p, c);
  if (!s || s.id !== shopId) return undefined;
  return listFor(s, c).filter((x) => x.accessoire === accessoire && x.component === component);
}

export async function buyClothes(p: IvPlayer, c: Character, ids: number[]): Promise<void> {
  const s = openShop(p, c);
  if (!s) return;
  const have = new Set((await db().query('SELECT `cloth_itemid` FROM `character_owngoods` WHERE `character_id` = ?', [c.characterId])).map((r) => n(r.cloth_itemid)));
  const list = listFor(s, c);
  const buy: Cloth[] = [];
  for (const id of new Set(ids)) {
    const item = list.find((x) => x.id === id);
    if (item && !have.has(id)) buy.push(item);
  }
  if (buy.length === 0) return notify(p, 'red', 'Kleidungsladen', 'Du hast bereits alle ausgesuchten Kleidungsstücke!');
  const total = roundMoney(buy.reduce((sum, x) => sum + x.price, 0));
  requestPayment(c, 'Kleidungsladen', `Kleidungskauf (${buy.length} Kleidungsstücke)`, total, async (pc) => {
    for (const item of buy) await db().execute('INSERT IGNORE INTO `character_owngoods` (`character_id`, `cloth_itemid`) VALUES (?, ?)', [pc.characterId, item.id]);
    await loadOwnedCloth(pc);
  });
}

/* ---------- Umkleide ---------- */
async function pressEChange(p: IvPlayer, c: Character): Promise<boolean> {
  if (c.inPrison) return false;
  for (const ch of changes) {
    if (p.distanceTo(pos(ch)) > ch.distance) continue;
    if (world.eventName === 'halloween') return true;
    if (ch.fracId !== 0 && c.fractionId !== ch.fracId) continue;
    await openClothChange(p, c);
    return true;
  }
  return false;
}

/**
 * Umkleide-Fenster (Kleidung aus dem eigenen Bestand, Outfits 1–8) öffnen. Ort und Berechtigung prüft der Aufrufer:
 * Umkleide-Punkte (pressEChange) bzw. HOME2 14.12.2026 der Kleiderschrank im eigenen Haus (housing/houses.ts /umkleide).
 */
export async function openClothChange(p: IvPlayer, c: Character): Promise<void> {
  await loadOwnedCloth(c);
  p.triggerEvent('window_show', 'ClothChange');
  p.triggerEvent('mouse_set', true);
}

async function saveCloth(c: Character, slot: number, drawable: number, texture: number): Promise<void> {
  c.skin.cloth[slot] = { drawable, texture };
  setClothes(c.player, slot, drawable, texture);
  await db().execute(
    'INSERT INTO `character_cloth` (`character_id`, `cloth_slot`, `cloth_drawable`, `cloth_texture`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `cloth_drawable` = VALUES(`cloth_drawable`), `cloth_texture` = VALUES(`cloth_texture`)',
    [c.characterId, slot, drawable, texture],
  );
}
async function saveProp(c: Character, slot: number, drawable: number, texture: number): Promise<void> {
  c.skin.prop[slot] = { drawable, texture };
  setAccessory(c.player, slot, drawable, texture);
  await db().execute(
    'INSERT INTO `character_properties` (`character_id`, `prop_slot`, `prop_drawable`, `prop_texture`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `prop_drawable` = VALUES(`prop_drawable`), `prop_texture` = VALUES(`prop_texture`)',
    [c.characterId, slot, drawable, texture],
  );
}

export async function wearCloth(c: Character, component: number, drawable: number, texture: number, accessoire: boolean): Promise<boolean> {
  if (!owns(c, component, drawable, texture, accessoire)) return false;
  if (accessoire) await saveProp(c, component, drawable, texture);
  else await saveCloth(c, component, drawable, texture);
  return true;
}

/* ---------- Outfits ---------- */
async function loadOutfits(characterId: number): Promise<void> {
  const items = new Map<number, Outfit>();
  const names = new Map<number, string>();
  for (let i = 1; i <= 8; i++) {
    items.set(i, []);
    names.set(i, '');
  }
  for (const r of await db().query('SELECT `outfitID`, `component`, `drawable`, `texture`, `accessoire` FROM `character_clothoutfits` WHERE `characterID` = ?', [characterId])) {
    items.get(n(r.outfitID))?.push({ component: n(r.component), drawable: n(r.drawable), texture: n(r.texture), clothName: '', accessoire: b(r.accessoire) });
  }
  for (const r of await db().query('SELECT `outfitID`, `name` FROM `character_clothoutfit_names` WHERE `characterID` = ?', [characterId])) {
    if (names.has(n(r.outfitID))) names.set(n(r.outfitID), String(r.name ?? ''));
  }
  outfits.set(characterId, { items, names });
}
const outfitsOf = (c: Character) => outfits.get(c.characterId);

export function outfitWindowData(c: Character): Record<string, { name: string; set: boolean }> {
  const o = outfitsOf(c);
  const data: Record<string, { name: string; set: boolean }> = {};
  for (let i = 1; i <= 8; i++) {
    const name = o?.names.get(i) ?? '';
    data[`outfit${i}`] = { name, set: name !== '' };
  }
  return data;
}

export const cleanOutfitName = (name: string) => name.replace(/[^0-9a-zA-Z:,. üöäÜÄÖß?!-]/g, '').slice(0, 16);

export async function saveOutfit(c: Character, outfitId: number, rawName: string): Promise<void> {
  const o = outfitsOf(c);
  if (!o || outfitId < 1 || outfitId > 8) return;
  const name = cleanOutfitName(rawName);
  notify(c.player, 'green', 'Outfit', 'Du hast dein Outfit gespeichert!');
  const outfit: Outfit = [];
  for (let i = 1; i < 12; i++) {
    const v = c.skin.cloth[i];
    if (!v) continue;
    outfit.push({ component: i, drawable: v.drawable, texture: v.texture, clothName: '', accessoire: false });
  }
  for (const [slot, v] of Object.entries(c.skin.prop)) outfit.push({ component: Number(slot), drawable: v.drawable, texture: v.texture, clothName: '', accessoire: true });
  o.items.set(outfitId, outfit);
  o.names.set(outfitId, name);
  for (const x of outfit) {
    await db().execute(
      'INSERT INTO `character_clothoutfits` (`characterID`, `outfitID`, `component`, `drawable`, `texture`, `accessoire`) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE `drawable` = VALUES(`drawable`), `texture` = VALUES(`texture`)',
      [c.characterId, outfitId, x.component, x.drawable, x.texture, x.accessoire ? 1 : 0],
    );
  }
  await db().execute('INSERT INTO `character_clothoutfit_names` (`characterID`, `outfitID`, `name`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `name` = VALUES(`name`)', [c.characterId, outfitId, name]);
}

/** setOutfit: nur Teile, die der Charakter besitzt; Haare (Komponente 2) bleiben */
export async function setOutfit(c: Character, outfitId: number): Promise<void> {
  const outfit = outfitsOf(c)?.items.get(outfitId);
  if (!outfit) return;
  for (const x of outfit) {
    if (!x.accessoire && x.component === 2) continue;
    await wearCloth(c, x.component, x.drawable, x.texture, x.accessoire);
  }
}

/* ---------- Kleidungsmenü (an/ausziehen) ---------- */
const stateOf = (c: Character) => {
  let s = menuState.get(c);
  if (!s) {
    s = { hat: true, glasses: true, top: true, legs: true, boots: true, vest: true, busy: false };
    menuState.set(c, s);
  }
  return s;
};

export function openClothMenu(p: IvPlayer, c: Character): void {
  if (c.inPrison) return;
  const s = stateOf(c);
  p.triggerEvent('window_close', 'Inventory');
  p.triggerEvent('window_show', 'CharacterClothMenu', JSON.stringify({ hat: s.hat, glasses: s.glasses, top: s.top, legs: s.legs, boots: s.boots, gloves: s.vest }));
  p.triggerEvent('mouse_set', true);
}

export function toggleBodyPart(p: IvPlayer, c: Character, part: number): void {
  const s = stateOf(c);
  if (s.busy || part < 0 || part > 5) return;
  s.busy = true;
  playAnimation(c, 'clothingtie', 'try_tie_negative_a', { flag: 49, duration: -1, freeze: false });
  setTimeout(() => {
    stopAnimation(c);
    const cl = (slot: number) => c.skin.cloth[slot] ?? { drawable: 0, texture: 0 };
    const pr = (slot: number) => c.skin.prop[slot] ?? { drawable: -1, texture: -1 };
    const set = (slot: number, d: number, t = 0) => setClothes(p, slot, d, t);
    const male = c.gender;
    const report = (on: boolean) => p.triggerEvent('CharacterClothMenuEvent_set', part, on);
    if (part === 0) {
      if (s.hat) setAccessory(p, 0, -1, 0);
      else setAccessory(p, 0, pr(0).drawable, pr(0).texture);
      s.hat = !s.hat;
      report(s.hat);
    } else if (part === 1) {
      if (s.glasses) setAccessory(p, 1, 0, -1);
      else setAccessory(p, 1, pr(1).drawable, pr(1).texture);
      s.glasses = !s.glasses;
      report(s.glasses);
    } else if (part === 2) {
      if (s.top) {
        set(3, 15);
        set(7, male ? 15 : 14);
        set(8, male ? 15 : 14);
        set(9, 0);
        set(11, 15);
      } else for (const slot of [3, 7, 8, 9, 11]) set(slot, cl(slot).drawable, cl(slot).texture);
      s.top = !s.top;
      report(s.top);
    } else if (part === 3) {
      if (s.legs) set(4, male ? 61 : 15);
      else set(4, cl(4).drawable, cl(4).texture);
      s.legs = !s.legs;
      report(s.legs);
    } else if (part === 4) {
      if (s.boots) set(6, male ? 34 : 35);
      else set(6, cl(6).drawable, cl(6).texture);
      s.boots = !s.boots;
      report(s.boots);
    } else {
      if (s.vest) set(9, 0);
      else set(9, cl(9).drawable, cl(9).texture);
      s.vest = !s.vest;
      report(s.vest);
    }
    s.busy = false;
  }, 2000);
}

/* ---------- Registrierung ---------- */
export function registerClothes(): void {
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  const slot = arg.int(0, 11);
  const drawable = arg.int(-1, 1000);
  const texture = arg.int(-1, 100);

  onPressE('clothShop', pressEShop);
  onPressE('clothChange', pressEChange);

  // clothShop_requestData/clothShop_responseData entfernt 12.12.2026 (tot): kein Client/UI fragte an
  onClient('clothShop_requestClothItem', [arg.int(0, 100_000), slot, arg.bool()] as const, withChar((p, c, id, component, accessoire) => {
    const items = shopItems(p, c, id, component, accessoire);
    if (items) p.triggerEvent('clothShop_setClothItem', JSON.stringify(items));
  }));
  const shopPreview = (accessoire: boolean) =>
    withChar((p, c, component: number, d: number, t: number) => {
      const s = openShop(p, c);
      if (!s || !listFor(s, c).some((x) => x.accessoire === accessoire && x.component === component && x.drawable === d && x.texture === t)) return;
      if (accessoire) setAccessory(p, component, d, t);
      else setClothes(p, component, d, t);
    });
  onClient('clothShop_showCloth', [slot, drawable, texture] as const, shopPreview(false));
  onClient('clothShop_showAccessoire', [slot, drawable, texture] as const, shopPreview(true));
  onClient('clothShop_buy', [arg.json<unknown[]>(200_000)] as const, withChar((p, c, data) => {
    const ids = Array.isArray(data) ? data.map((x) => n((x as { id?: unknown })?.id, -1)).filter((x) => x >= 0) : [];
    return buyClothes(p, c, ids);
  }));

  onClient('clothChange_requestData', [slot, arg.bool()] as const, withChar(async (p, c, component, accessoire) => {
    if (!owned.has(c.characterId)) await loadOwnedCloth(c);
    p.triggerEvent('clothChange_responseData', JSON.stringify(ownedCloth(c).filter((x) => x.component === component && x.accessoire === accessoire)));
  }));
  const changePreview = (accessoire: boolean) =>
    withChar((p, c, component: number, d: number, t: number) => {
      if (!owns(c, component, d, t, accessoire)) return;
      if (accessoire) setAccessory(p, component, d, t);
      else setClothes(p, component, d, t);
    });
  onClient('clothChange_showCloth', [slot, drawable, texture] as const, changePreview(false));
  onClient('clothChange_showClothAccessiore', [slot, drawable, texture] as const, changePreview(true));
  onClient('clothChange_wearCloth', [slot, drawable, texture] as const, withChar((_p, c, s, d, t) => wearCloth(c, s, d, t, false)));
  onClient('clothChange_wearClothAccessiore', [slot, drawable, texture] as const, withChar((_p, c, s, d, t) => wearCloth(c, s, d, t, true)));
  onClient('clothShop_requestOutfits', [], withChar((p, c) => p.triggerEvent('clothChange_setOutfits', JSON.stringify(outfitWindowData(c)))));
  onClient('clothChange_saveOutfit', [arg.int(1, 8), arg.str(64)] as const, withChar((_p, c, id, name) => saveOutfit(c, id, name)));
  onClient('clothChange_setOutfit', [arg.int(1, 8)] as const, withChar((_p, c, id) => setOutfit(c, id)));

  onClient('inventory_open_clothMenu', [], withChar(openClothMenu));
  onClient('CharacterClothMenuEvent_Change', [arg.int(0, 5)] as const, withChar(toggleBodyPart));

  hooks.characterLoaded.add('clothes', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    await loadOutfits(c.characterId);
    // Audit 12.12.2026: während des Ladens verlassen → Eintrag nicht liegen lassen
    if (characters.get(c.accountId) !== c) outfits.delete(c.characterId);
  });
  hooks.playerLeaving.add('clothes', (p) => {
    const c = characterOf(p);
    if (!c) return;
    owned.delete(c.characterId);
    outfits.delete(c.characterId);
  });
}

/** Für Tests */
export const loadOutfitsFor = loadOutfits;
export function setOwnedCloth(c: Character, list: OwnedCloth[]): void {
  owned.set(c.characterId, list);
}
