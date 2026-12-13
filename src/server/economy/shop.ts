import { businessBankTransaction, businessInfo } from '../business/bank';
import { characterOf, type Character } from '../character/character';
import type { Queryable, Row } from '../core/db';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { addBlip, createWorldPed, removeWorldItem } from '../core/world-entities';
import { fractionBankTransaction } from '../fraction/bank';
import { itemDef } from '../inventory/catalog';
import { onPressE } from '../keypress/press-e';
import { arg } from '../../shared/validation';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import { requestPayment } from './payment';
import { roundMoney } from '../../shared/math';
import { HUNTING_ITEMS } from '../../shared/hunting';
import { defineSetting } from '../core/server-settings';

/**
 * ECO-04 Läden (Load/LoadShop.cs, Handler/Shop/ShopHandler.cs, RemoteEvent/Shop/ShopEvent.cs shop_buy/_complete,
 * PressEEvent Shop-Zweig). Kauf über die Zahlungsauswahl (ECO-02); Einnahmen 15 % an die Schutzgeld-Fraktion,
 * 85 % an das besitzende Business (Bestand: ohne Business-Besitzer gingen die 85 % an niemanden).
 *
 * SEC-40: Der Bestand übernahm Gewicht und Menge aus dem Client-JSON und legte auch Items ins Inventar, die der
 * Laden gar nicht führt (Preis 0) – jedes Item war gratis kaufbar. Hier zählen nur Items des Ladens mit
 * Katalog-Gewicht, ganzzahliger Menge 1–1000 und Serverpreis.
 */
const log = createLogger('shop');
const SHOP_RANGE = 2;
/** Standardanteile in Prozent (live: shop.fractionSharePercent / shop.businessSharePercent) */
const FRACTION_SHARE_PERCENT = 15;
const BUSINESS_SHARE_PERCENT = 85;
const MAX_AMOUNT = 1000;
const BAG_ITEMS = new Set([23, 24, 25, 26, 238, 202]);
/** Items, die nur mit Jagdschein verkauft werden (V052) */
const HUNTING_LICENSE_ITEMS: ReadonlySet<number> = new Set([HUNTING_ITEMS.rifle, HUNTING_ITEMS.ammo]);
/** Laden 37 hat Öffnungszeiten 8–21 Uhr (BUG-46: im Bestand nie geschlossen, Bedingung mit && statt ||) */
const TIMED_SHOP = 37;

/* 13.12.2026 Einstellungen (/settings, Kategorie „Läden“) – Standard = bisherige Werte */
const CATEGORY = 'Läden';
const S_FRACTION_SHARE = defineSetting({ key: 'shop.fractionSharePercent', label: 'Laden-Einnahmen: Anteil an die Schutzgeld-Fraktion (%)', category: CATEGORY, type: 'int', default: FRACTION_SHARE_PERCENT, min: 0, max: 100 });
const S_BUSINESS_SHARE = defineSetting({ key: 'shop.businessSharePercent', label: 'Laden-Einnahmen: Anteil an das besitzende Unternehmen (%)', category: CATEGORY, type: 'int', default: BUSINESS_SHARE_PERCENT, min: 0, max: 100, hint: 'mit Schutzgeld-Fraktion nie mehr als der Rest nach deren Anteil' });
const S_FIGHT_PROTECTION = defineSetting({ key: 'shop.fightProtectionDays', label: 'Laden: Schutz vor erneutem Gebietskampf nach einem Kampf (Tage)', category: CATEGORY, type: 'int', default: 3, min: 0, max: 60, hint: '0 = sofort wieder angreifbar' });
const S_OPEN_FROM = defineSetting({ key: 'shop.timedShopOpenHour', label: 'Laden 37: öffnet um (Uhr)', category: CATEGORY, type: 'int', default: 8, min: 0, max: 23 });
const S_CLOSE_AT = defineSetting({ key: 'shop.timedShopCloseHour', label: 'Laden 37: schließt um (Uhr)', category: CATEGORY, type: 'int', default: 21, min: 1, max: 24, hint: 'Serverzeit; geöffnet von „öffnet“ bis vor dieser Stunde' });

export interface ShopItem {
  itemId: number;
  amount: number;
  storage: number;
  customPrice: number;
}
export interface Shop extends Vec3 {
  id: number;
  name: string;
  description: string;
  r: number;
  fill: Vec3;
  owningFrac: number;
  ownerBusinessId: number;
  isGunstore: boolean;
  shoprobAllowed: boolean;
  sellable: boolean;
  price: number;
  items: Map<number, ShopItem>;
  /** FRA-02d Schutzgeld: letzter Kampf (shop.lastFight) */
  lastFight?: Date | null;
  /** Blip (Bestand ShopHandler.blip/blipID); -1 = unsichtbar */
  blipId?: number;
  blipSprite?: number;
  /** shop.blipColor (Gunstore und Läden ohne Fraktion) */
  blipColor?: number;
}

/** ShopHandler.fracFightAllowed: 3 Tage nach dem letzten Kampf, nie bei Waffenläden (Bestand: nur beim Laden berechnet) */
export function fracFightAllowed(s: Shop, now = new Date()): boolean {
  if (s.isGunstore) return false;
  return !s.lastFight || now.getTime() >= s.lastFight.getTime() + S_FIGHT_PROTECTION.get() * 86_400_000;
}

/** ShopHandler.setBlip / setBlipColor: Blip mit neuer Farbe neu erstellen */
export function setShopBlipColor(s: Shop, color: number): void {
  if (s.blipId === undefined || s.blipId < 0) return;
  removeWorldItem(s.blipId);
  s.blipId = addBlip(s.blipSprite ?? 52, s, 1.0, color, s.name, 255, true, 'shops');
}

/** ShopHandler.setBlipColor-Teil: lastFight = heute */
export async function saveShopLastFight(s: Shop, now = new Date()): Promise<void> {
  s.lastFight = now;
  await db().execute('UPDATE `shop` SET `lastFight` = ? WHERE `id` = ?', [toDbDateTime(now).slice(0, 10), s.id]);
}

/** ShopHandler.save: Schutzgeld-Fraktion (0 → NULL) */
export async function saveShopOwner(s: Shop): Promise<void> {
  await db().execute('UPDATE `shop` SET `owningFrac` = ? WHERE `id` = ?', [s.owningFrac > 0 ? s.owningFrac : null, s.id]);
}
const shops = new Map<number, Shop>();
export const shopById = (id: number) => shops.get(id);
export const allShops = () => shops.values();
export function setShops(list: Shop[]): void {
  shops.clear();
  for (const s of list) shops.set(s.id, s);
}

function shopFromRow(r: Row, items: readonly Row[]): Shop {
  const id = Number(r.id);
  const isGunstore = Boolean(Number(r.isGunstore));
  const shopItems = new Map<number, ShopItem>();
  for (const i of items) {
    const sid = Number(i.shop_id);
    if (sid === id || (isGunstore && sid === -1)) {
      const itemId = Number(i.item_id);
      if (!shopItems.has(itemId)) shopItems.set(itemId, { itemId, amount: Number(i.amount), storage: Number(i.storage), customPrice: Number(i.customPrice) });
    }
  }
  return {
    id,
    name: String(r.name ?? ''),
    description: String(r.description ?? ''),
    x: Number(r.x),
    y: Number(r.y),
    z: Number(r.z),
    r: Number(r.r),
    fill: { x: Number(r.fillX), y: Number(r.fillY), z: Number(r.fillZ) },
    owningFrac: Number(r.owningFrac ?? 0) || 0,
    ownerBusinessId: Number(r.ownerBusinessID ?? 0) || 0,
    isGunstore,
    shoprobAllowed: Boolean(Number(r.shoprobAllowed)),
    sellable: Boolean(Number(r.sellable)),
    price: Number(r.price),
    items: shopItems,
    lastFight: parseDbDate(r.lastFight),
    blipId: -1,
    blipSprite: Number(r.blip),
    blipColor: Number(r.blipColor),
  };
}

/** Shop-ID → Ped (13.12.2026: Bau-Befehle ohne Neustart) */
const shopPeds = new Map<number, number>();
function spawnShopWorld(s: Shop, r: Row, fracColor: ReadonlyMap<number, number>): void {
  if (!Number(r.invisible)) {
    const color = !s.isGunstore && fracColor.has(s.owningFrac) ? fracColor.get(s.owningFrac)! : Number(r.blipColor);
    s.blipId = addBlip(Number(r.blip), s, 1.0, color, s.name, 255, true, 'shops');
  }
  const ped = String(r.ped ?? '').trim();
  if (ped !== '') shopPeds.set(s.id, createWorldPed(GetHashKey(ped), s, s.r, 'Shops'));
}
const fractionColors = async (q: Queryable) => new Map((await q.query('SELECT `id`, `blipColor` FROM `fraction`')).map((f) => [Number(f.id), Number(f.blipColor)]));

/** LoadShop: aktive Läden, Waffenläden zusätzlich mit den Items von shop_id = -1; Blip (Fraktionsfarbe) und Ped */
export async function loadShops(q: Queryable): Promise<void> {
  const [rows, items, fracColor] = await Promise.all([
    q.query('SELECT * FROM `shop` WHERE `disabled` = 0'),
    q.query('SELECT `shop_id`, `item_id`, `amount`, `storage`, `customPrice` FROM `shop_item`'),
    fractionColors(q),
  ]);
  const list: Shop[] = [];
  for (const r of rows) {
    const s = shopFromRow(r, items);
    list.push(s);
    spawnShopWorld(s, r, fracColor);
  }
  setShops(list);
  log.info(`Läden geladen (${list.length})`);
}

/**
 * 13.12.2026 (Bau-Befehle ohne Neustart): einen Laden nach /createshop, /buildmove oder /buildremove neu aus der
 * Datenbank laden. Ein geladener Laden behält seinen Laufzeitzustand (Lager, Schutzgeld, letzter Kampf); übernommen
 * werden Position und Blickrichtung, Blip und Ped werden ersetzt. Fehlt die Zeile (oder ist sie deaktiviert), ist er entfernt.
 */
export async function reloadShop(q: Queryable, id: number): Promise<void> {
  const old = shops.get(id);
  if (old && old.blipId !== undefined && old.blipId >= 0) removeWorldItem(old.blipId);
  const ped = shopPeds.get(id);
  shopPeds.delete(id);
  if (ped && DoesEntityExist(ped)) DeleteEntity(ped);
  const [r] = await q.query('SELECT * FROM `shop` WHERE `id` = ? AND `disabled` = 0', [id]);
  if (!r) {
    shops.delete(id);
    return;
  }
  const items = await q.query('SELECT `shop_id`, `item_id`, `amount`, `storage`, `customPrice` FROM `shop_item` WHERE `shop_id` = ? OR `shop_id` = -1', [id]);
  const fresh = shopFromRow(r, items);
  const s = old ? Object.assign(old, { x: fresh.x, y: fresh.y, z: fresh.z, r: fresh.r, blipId: -1 }) : fresh;
  shops.set(id, s);
  spawnShopWorld(s, r, await fractionColors(q));
}

const unitPrice = (si: ShopItem) => (si.customPrice !== -1 ? si.customPrice : (itemDef(si.itemId)?.price ?? 0));

function nearShop(p: IvPlayer, max = SHOP_RANGE): Shop | undefined {
  for (const s of shops.values()) if (p.distanceTo(s) <= max) return s;
  return undefined;
}

/** PressEEvent Shop-Zweig: Fenster mit allen Items (amount > 0) */
export function openShop(p: IvPlayer): boolean | Promise<boolean> {
  const s = nearShop(p);
  if (!s) return false;
  const shopItems: { id: number; amount: number; image: string; name: string; price: number; weight: number }[] = [];
  for (const si of s.items.values()) {
    const def = itemDef(si.itemId);
    if (si.amount > 0 && def) shopItems.push({ id: def.itemID, amount: 0, image: def.image, name: def.name, price: unitPrice(si), weight: def.weight });
  }
  // Bestand: Business-Name, wenn der Laden einem Business gehört; sonst die Beschreibung (BUG-144: fehlte im Port)
  const show = (owner: string) => {
    p.triggerEvent('window_show', 'Shop', JSON.stringify({ shopID: s.id, shopItems, shopName: `${s.name} - ${owner}` }));
    p.triggerEvent('mouse_set', true);
    return true;
  };
  if (s.ownerBusinessId <= 0) return show(s.description);
  return businessInfo(s.ownerBusinessId).then((b) => show(b?.name ?? s.description));
}

export interface CartLine {
  itemId: number;
  amount: number;
}
/** Warenkorb aus dem Client-JSON: nur Items des Ladens, Menge ganzzahlig 1–1000, doppelte Zeilen zusammengefasst */
export function parseCart(s: Shop, data: string): CartLine[] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return null;
  }
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 100) return null;
  const merged = new Map<number, number>();
  for (const e of raw) {
    const id = Number((e as { id?: unknown })?.id);
    const amount = Number((e as { amount?: unknown })?.amount);
    if (!Number.isInteger(amount) || amount === 0) continue; // Bestand schickt den ganzen Laden mit, Menge 0 = nicht gekauft
    if (amount < 0 || amount > MAX_AMOUNT) return null;
    const si = s.items.get(id);
    if (!si || si.amount <= 0 || !itemDef(id)) return null;
    merged.set(id, (merged.get(id) ?? 0) + amount);
  }
  if (merged.size === 0) return null;
  return [...merged].map(([itemId, amount]) => ({ itemId, amount }));
}

export function cartTotal(s: Shop, cart: CartLine[]): number {
  return roundMoney(cart.reduce((sum, l) => sum + unitPrice(s.items.get(l.itemId)!) * l.amount, 0));
}
const cartWeight = (cart: CartLine[]) => cart.reduce((w, l) => w + (itemDef(l.itemId)?.weight ?? 0) * l.amount, 0);

/** Prüfungen vor der Zahlung (und noch einmal vor der Übergabe) – Fehlermeldung oder null */
function checkCart(c: Character, s: Shop, cart: CartLine[]): string | null {
  for (const l of cart) {
    if (s.ownerBusinessId > 0 && (s.items.get(l.itemId)?.storage ?? 0) - l.amount < 0) return `Nicht genug auf Lager. Fehlender Bestand: ${itemDef(l.itemId)?.name ?? l.itemId}`;
  }
  // 13.12.2026 Jagd (economy/hunting.ts): Jagdgewehr und Jagdmunition nur mit Jagdschein
  if (!c.hunting && cart.some((l) => HUNTING_LICENSE_ITEMS.has(l.itemId))) return 'Jagdgewehr und Jagdmunition gibt es nur mit gültigem Jagdschein!';
  const bagMsg = 'Du kannst diese Tasche/Rucksack nicht besitzen – du hast bereits eine andere davon oder 238/202 schließen sich gegenseitig aus!';
  for (const l of cart) {
    if (BAG_ITEMS.has(l.itemId) && !c.inv.canPossessItemInMain(l.itemId, l.amount)) return bagMsg;
  }
  // BUG-47: der Bestand prüfte jede Zeile einzeln – zwei verschiedene Taschen (23–26) oder 238 + 202 in einem Einkauf gingen durch
  const inCart = (ids: number[]) => cart.filter((l) => ids.includes(l.itemId));
  if (inCart([23, 24, 25, 26]).reduce((n, l) => n + l.amount, 0) > 1 || inCart([238, 202]).length > 1) return bagMsg;
  if (cartWeight(cart) + c.inv.getInventoryWeight() > c.inv.getMaxInventoryWeight()) return 'Das ist zu viel zum tragen!';
  return null;
}

export function isClosed(shopId: number, hour = new Date().getHours()): boolean {
  return shopId === TIMED_SHOP && (hour < S_OPEN_FROM.get() || hour >= S_CLOSE_AT.get());
}

/** shop_buy */
export function buy(c: Character, shopId: number, data: string): void {
  const p = c.player;
  const s = shops.get(shopId);
  if (!s || p.distanceTo(s) > SHOP_RANGE + 1) return; // SEC-40: nur am Laden
  if (isClosed(shopId)) {
    notify(p, 'red', 'Laden', 'Der Laden hat geschlosssen!');
    return;
  }
  const cart = parseCart(s, data);
  if (!cart) return;
  const err = checkCart(c, s, cart);
  if (err) {
    notify(p, 'red', err.startsWith('Nicht genug') ? 'Laden' : 'Shop', err);
    return;
  }
  const total = cartTotal(s, cart);
  requestPayment(c, 'Shop-Einkauf', `Einkauf im Shop ${s.id}`, total, (buyer) => deliver(buyer, s, cart, total));
}

/** shop_buy_complete – nach erfolgreicher Zahlung (serverseitig, SEC-39) */
export async function deliver(c: Character, s: Shop, cart: CartLine[], total: number): Promise<void> {
  // Gesamtprüfung 13.12.2026: Die Zahlungsauswahl bleibt bis zu 10 min offen – Standort und Öffnungszeit wie in buy()
  // erneut prüfen; sonst kaufte man nach dem Weggehen bzw. nach Ladenschluss ein. Wurf → Zahlung wird erstattet.
  if (c.player.distanceTo(s) > SHOP_RANGE + 1) {
    notify(c.player, 'red', 'Laden', 'Du bist nicht mehr am Laden!');
    throw new Error('nicht mehr am Laden');
  }
  if (isClosed(s.id)) {
    notify(c.player, 'red', 'Laden', 'Der Laden hat geschlosssen!');
    throw new Error('Laden geschlossen');
  }
  const err = checkCart(c, s, cart); // zwischen Auswahl und Zahlung kann sich Inventar/Lager geändert haben
  if (err) throw new Error(err); // → Zahlung wird erstattet
  for (const l of cart) {
    if (BAG_ITEMS.has(l.itemId)) for (let i = 0; i < l.amount; i++) c.inv.addItem(l.itemId, 1);
    else c.inv.addItem(l.itemId, l.amount);
  }
  // Audit 12.12.2026: Lagerbestand sofort (vor den awaits) senken – parallele Käufe bekamen sonst beide die Ware
  const stock: [number, number][] = [];
  if (s.ownerBusinessId > 0) {
    for (const l of cart) {
      const si = s.items.get(l.itemId);
      if (!si) continue;
      si.storage -= l.amount;
      stock.push([l.itemId, si.storage]);
    }
  }
  // Audit 12.12.2026: Anteile so runden, dass zusammen nie mehr als der Kaufpreis verbucht wird
  const businessRaw = roundMoney((total * S_BUSINESS_SHARE.get()) / 100);
  const fracShare = roundMoney((total * S_FRACTION_SHARE.get()) / 100);
  const businessShare = s.owningFrac > 0 ? Math.min(businessRaw, total - fracShare) : businessRaw;
  if (s.owningFrac > 0) await fractionBankTransaction(s.owningFrac, fracShare).catch((e) => log.error('Schutzgeld-Anteil nicht gebucht', e));
  if (s.ownerBusinessId > 0) {
    await businessBankTransaction(s.ownerBusinessId, 'Shopeinnahmen', businessShare, c.characterId).catch((e) => log.error('Business-Anteil nicht gebucht', e));
    for (const [itemId] of stock) {
      const si = s.items.get(itemId);
      // Gesamtprüfung 13.12.2026: Ware ist übergeben und bezahlt – ein DB-Fehler hier darf keine Erstattung auslösen
      // (payment.ts erstattet bei jedem Wurf, die Items blieben im Inventar). Bestand im Speicher stimmt, nur protokollieren.
      if (si) await db().execute('UPDATE `shop_item` SET `storage` = ? WHERE `shop_id` = ? AND `item_id` = ?', [si.storage, s.id, itemId]).catch((e) => log.error(`Shop ${s.id}: Lagerbestand von Item ${itemId} nicht gespeichert (Speicher: ${si.storage})`, e));
    }
  }
}

export function registerShop(): void {
  onClient('shop_buy', [arg.str(20_000), arg.int()] as const, (p, data, shopId) => {
    const c = characterOf(p);
    if (c && !c.dead && !c.cuffed && !c.policeCuffed) buy(c, shopId, data);
  }, { cost: 2 });
  onPressE('shop', (p) => openShop(p));
}
