import { arg } from '../../shared/validation';
import { characterOf, type Character } from '../character/character';
import { expectCallback, onClient } from '../core/events';
import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { createWorldPed } from '../core/world-entities';
import { itemDef } from '../inventory/catalog';
import { onPressE } from '../keypress/press-e';
import { distance3 as dist, round2, roundMoney } from '../../shared/math';
import { defineSetting } from '../core/server-settings';

/**
 * ECO-04/ECO-06 Item-Händler (Load/LoadItemseller.cs, Handler/ItemSeller/*, PressE „Item Seller“,
 * NativeUIItemSellFishEvent.cs, NativeUIItemSellMaterialsEvent.cs, NativeUIGeneralEvent.item_seller_sell_item).
 *
 * - Tabellen item_seller (Ped) und item_seller_items. E in 3 m öffnet das Menü „Verkäufer“ (Händler 5 nur Fraktion ≥ 31).
 *   Zeilen: `text`, „Itemname - Preis$“, Funktion aus der Tabelle (leer: item_seller_sell_item|Händler|Item|Preis).
 * - Fisch (nativeUI_sell_<art>): sofort, alle Größen einer Art aus Tasche und Rucksack; klein × 0,8, groß × 1,2.
 * - Rohstoffe/Token (nativeUI_sell_stahl …) und item_seller_sell_item: 2 s je Stück mit Balken, Abbruch mit E.
 *
 * Abweichungen:
 * - BUG-119: Delfin suchte Item 282 (Händler 6 führt 281) und zählte Forellenbarsch 285 – nie verkaufbar, bei
 *   Korrektur nur des Schlüssels Geld-Dupe. Schildkröte nutzte Thunfisch-IDs. Port: eigene IDs (281–283 bzw. 312–314).
 * - SEC-77: Verkauf mit Balken zahlte die beim Start gezählte Menge, entfernte am Ende aber nur, was noch da war
 *   (Items während des Verkaufs weggeben = Geld ohne Ware). Port: bezahlt wird, was am Ende entfernt wird.
 * - SEC-78: Verkaufs-Events liefen ohne Menü; Port: nur nach dem Menü des Händlers (10 min).
 */
const log = createLogger('itemseller');

export interface SellerItem {
  itemId: number;
  price: number;
  text: string;
  description: string;
  fn: string;
}
export interface ItemSeller {
  id: number;
  name: string;
  pos: Vec3;
  r: number;
  ped: string;
  fractionId: number;
  items: Map<number, SellerItem>;
}

const RANGE = 3;
const MENU_TTL = 10 * 60_000;
const SELL_MS_PER_ITEM = 2000;
/* 13.12.2026 Einstellungen (/settings, Kategorie „Händler“) – Standard = bisherige Werte */
const S_SELL_SECONDS = defineSetting({ key: 'itemseller.sellSecondsPerItem', label: 'Händler: Verkaufsdauer je Stück (Sekunden)', category: 'Händler', type: 'int', default: SELL_MS_PER_ITEM / 1000, min: 0, max: 60, hint: 'Fortschrittsbalken beim Verkauf von Rohstoffen; 0 = sofort' });
const S_FISH_SMALL = defineSetting({ key: 'itemseller.smallFishPercent', label: 'Fischhändler: Preis kleiner Fische (% des Normalpreises)', category: 'Händler', type: 'int', default: 80, min: 0, max: 1000 });
const S_FISH_LARGE = defineSetting({ key: 'itemseller.largeFishPercent', label: 'Fischhändler: Preis großer Fische (% des Normalpreises)', category: 'Händler', type: 'int', default: 120, min: 0, max: 1000 });
const sellers = new Map<number, ItemSeller>();

/** Fischarten: Schlüssel-Item (Preis am Händler), normal / klein / groß */
export const FISH_SALES: [event: string, key: number, normal: number, small: number | null, large: number | null][] = [
  ['nativeUI_sell_aal', 108, 108, 130, 136],
  ['nativeUI_sell_algen', 109, 109, null, null],
  ['nativeUI_sell_schuh', 110, 110, null, null],
  ['nativeUI_sell_lachs', 111, 111, 131, 137],
  ['nativeUI_sell_kugelfisch', 112, 112, 132, 138],
  ['nativeUI_sell_karpfen', 113, 113, 133, 139],
  ['nativeUI_sell_brassen', 114, 114, 134, 140],
  ['nativeUI_sell_hecht', 115, 115, 135, 141],
  ['nativeUI_sell_blob', 279, 279, 278, 280],
  ['nativeUI_sell_dolphin', 281, 282, 281, 283],
  ['nativeUI_sell_forellenbarsch', 285, 285, 284, 286],
  ['nativeUI_sell_lantern', 288, 288, 287, 289],
  ['nativeUI_sell_tilapia', 291, 291, 290, 292],
  ['nativeUI_sell_oktopus', 294, 294, 293, 295],
  ['nativeUI_sell_rochen', 297, 297, 296, 298],
  ['nativeUI_sell_seeteufel', 300, 300, 299, 301],
  ['nativeUI_sell_seahorse', 303, 303, 302, 304],
  ['nativeUI_sell_shark', 306, 306, 305, 307],
  ['nativeUI_sell_thunfisch', 310, 310, 309, 311],
  ['nativeUI_sell_turtle', 313, 313, 312, 314],
];
export const MATERIAL_SALES: [event: string, itemId: number][] = [
  ['nativeUI_sell_stahl', 28],
  ['nativeUI_sell_eisen', 29],
  ['nativeUI_sell_plastik', 30],
  ['nativeUI_sell_glas', 31],
  ['nativeUI_sell_schwarzpulver', 40],
  ['nativeUI_sell_token', 121],
];

const n = (v: unknown) => Number(v ?? 0);

export async function loadItemSellers(q: Queryable = db()): Promise<void> {
  const items = await q.query('SELECT * FROM `item_seller_items`');
  for (const r of await q.query('SELECT * FROM `item_seller`')) {
    const id = n(r.id);
    const s: ItemSeller = { id, name: String(r.name ?? ''), pos: { x: n(r.x), y: n(r.y), z: n(r.z) }, r: n(r.r), ped: String(r.ped ?? ''), fractionId: n(r.fractionID), items: new Map() };
    // 13.12.2026: Spalte heißt `item_seller_id` (Dump/Live-DB, Bestand ItemSellerHandler.cs) – vorher wurde
    // `itemSellerID` gelesen (immer undefined → 0), sodass kein Händler Items führte
    for (const it of items.filter((i) => n(i.item_seller_id ?? i.itemSellerID) === id)) {
      s.items.set(n(it.itemID), { itemId: n(it.itemID), price: n(it.price), text: String(it.text ?? ''), description: String(it.description ?? ''), fn: String(it.function ?? '') });
    }
    sellers.set(id, s);
    if (s.ped && typeof CreatePed === 'function') createWorldPed(GetHashKey(s.ped), s.pos, s.r, 'Ankäufer');
  }
  log.info(`${sellers.size} Item-Händler geladen`);
}

const itemName = (id: number) => itemDef(id)?.name ?? '';
const fnOf = (s: ItemSeller, it: SellerItem) => it.fn || `item_seller_sell_item|${s.id}|${it.itemId}|${it.price}`;

export function sellerMenu(s: ItemSeller) {
  const options = [{ id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' }];
  let i = 1;
  for (const it of s.items.values()) options.push({ id: i++, title: it.text, description: `${itemName(it.itemId)} - ${it.price}$`, function: fnOf(s, it) });
  return { windowTitle: 'Verkäufer', options };
}

/** Händler 5 kauft nur von Fraktionen ab 31 (Bestand; Audit 12.12.2026: auch beim Verkauf selbst geprüft) */
const sellerAllowed = (s: ItemSeller, c: Character | undefined) => s.id !== 5 || (c !== undefined && c.fractionId >= 31);

export function pressESeller(p: IvPlayer, c: Character): boolean {
  for (const s of sellers.values()) {
    if (!sellerAllowed(s, c)) continue;
    if (dist(p.position, s.pos) > RANGE) continue;
    for (const it of s.items.values()) expectCallback(p, it.fn ? it.fn : 'item_seller_sell_item', MENU_TTL);
    p.triggerEvent('window_show', 'NativeUI', JSON.stringify(sellerMenu(s)));
    return true;
  }
  return false;
}

/** Händler in Reichweite, der das Item ankauft */
function sellerWith(p: IvPlayer, itemId: number): { s: ItemSeller; it: SellerItem } | null {
  const c = characterOf(p);
  for (const s of sellers.values()) {
    if (!sellerAllowed(s, c)) continue;
    if (dist(p.position, s.pos) > RANGE) continue;
    const it = s.items.get(itemId);
    if (it) return { s, it };
  }
  return null;
}

/* ---------- Fisch (sofort) ---------- */

export function sellFish(c: Character, key: number, normal: number, small: number | null, large: number | null): void {
  const p = c.player;
  const found = sellerWith(p, key);
  if (!found) {
    notify(p, 'red', 'Händler', 'Komm etwas Näher!');
    return;
  }
  const price = found.it.price;
  let total = 0;
  for (const [id, factor] of [[normal, 1], [small, S_FISH_SMALL.get() / 100], [large, S_FISH_LARGE.get() / 100]] as [number | null, number][]) {
    if (id === null) continue;
    const amount = c.inv.getItemAmount(id) + c.inv.getBackpackItemAmount(id);
    if (amount <= 0) continue;
    c.inv.removeItem(id);
    c.inv.removeBackpackItem(id);
    total += round2(price * factor * amount);
  }
  total = roundMoney(total);
  if (total === 0) {
    notify(p, 'red', 'Händler', 'Du hast nichts für mich!');
    return;
  }
  c.handTransaction(found.it.text, total);
  notify(p, 'green', 'Händler', `Du hast $${total} bekommen!`);
}

/* ---------- mit Fortschrittsbalken ---------- */

export function sellWithProgress(c: Character, itemId: number, found: { s?: ItemSeller; it: SellerItem } | null): void {
  const p = c.player;
  if (!found) {
    notify(p, 'red', 'Händler', 'Komm etwas Näher!');
    return;
  }
  const amount = c.inv.getItemAmount(itemId) + c.inv.getBackpackItemAmount(itemId);
  if (amount <= 0) {
    notify(p, 'red', 'Händler', 'Du hast nichts für mich!');
    return;
  }
  if (c.itemUse) {
    notify(p, 'red', 'Händler', 'Du bist noch beschäftigt!');
    return;
  }
  c.itemUse = true;
  c.task += 1;
  const task = c.task;
  p.triggerEvent('player_actionLock', true); // ACTIONLOCK 15.12.2026: nicht durch Fensterschließen aufhebbar
  p.triggerEvent('player_itemUse', true);
  p.triggerEvent('progress_visible', true);
  const perItem = S_SELL_SECONDS.get();
  p.triggerEvent('progress_value', amount * perItem);
  setTimeout(() => {
    if (!isConnected(p)) return;
    p.triggerEvent('progress_visible', false);
    p.triggerEvent('player_actionLock', false);
    p.triggerEvent('player_itemUse', false);
    if (c.task !== task) {
      notify(p, 'red', 'Händler', 'Verkauf abgebrochen.');
      return;
    }
    c.itemUse = false;
    // Audit 12.12.2026: Einfrieren macht nur der Client – am Ende erneut beim Händler sein
    if (found.s && dist(p.position, found.s.pos) > RANGE) {
      notify(p, 'red', 'Händler', 'Komm etwas Näher!');
      return;
    }
    const sold = Math.min(amount, c.inv.getItemAmount(itemId) + c.inv.getBackpackItemAmount(itemId));
    if (sold <= 0) {
      notify(p, 'red', 'Händler', 'Du hast nichts für mich!');
      return;
    }
    const fromMain = Math.min(sold, c.inv.getItemAmount(itemId));
    if (fromMain > 0) c.inv.takeItem(itemId, fromMain);
    if (sold - fromMain > 0) c.inv.takeBackpackItem(itemId, sold - fromMain);
    const total = roundMoney(found.it.price * sold);
    c.handTransaction(found.it.text, total);
    notify(p, 'green', 'Händler', `Du hast $${total.toFixed(2)} bekommen!`);
  }, amount * perItem * 1000);
}

/** item_seller_sell_item("Händler|Item|Preis") – Preis muss zum Händler passen */
export function sellGeneric(c: Character, data: string): void {
  const p = c.player;
  const parts = data.split('|');
  if (parts.length !== 3) return;
  const s = sellers.get(Number.parseInt(parts[0]!, 10));
  const itemId = Number.parseInt(parts[1]!, 10);
  const price = Number(parts[2]);
  if (!s || !sellerAllowed(s, c)) return;
  if (dist(p.position, s.pos) > RANGE) {
    notify(p, 'red', 'Händler', 'Komm etwas Näher!');
    return;
  }
  const it = s.items.get(itemId);
  if (!it) return;
  if (!Number.isFinite(price) || Math.abs(it.price - price) > 0.01) {
    notify(p, 'red', 'Händler', 'Ungültiger Preis!');
    return;
  }
  if (!c.inv.hasItem(itemId) && !c.inv.hasBackpackItem(itemId)) {
    notify(p, 'red', 'Händler', 'Du hast nichts für mich!');
    return;
  }
  sellWithProgress(c, itemId, { s, it });
}

export function registerItemSellers(): void {
  onPressE('itemSeller', pressESeller);
  const withChar = (fn: (c: Character) => void) => (p: IvPlayer) => {
    const c = characterOf(p);
    if (c) fn(c);
  };
  const opts = { requireExpectation: true };
  for (const [event, key, normal, small, large] of FISH_SALES) {
    onClient(event, [], withChar((c) => sellFish(c, key, normal, small, large)), opts);
  }
  for (const [event, itemId] of MATERIAL_SALES) {
    onClient(event, [], withChar((c) => sellWithProgress(c, itemId, sellerWith(c.player, itemId))), opts);
  }
  onClient('item_seller_sell_item', [arg.str(64)] as const, (p, data) => {
    const c = characterOf(p);
    if (c) sellGeneric(c, data);
  }, opts);
}

/** Für Tests */
export function setItemSellers(list: ItemSeller[]): void {
  sellers.clear();
  for (const s of list) sellers.set(s.id, s);
}
