import type { Queryable } from '../core/db';
import { createLogger } from '../core/logger';

/**
 * Item-Katalog (Load/LoadItems.cs → Var.items, Handler/Item/ItemHandler.cs).
 * Einmal beim Serverstart geladen; NULL-Texte werden zu '' (der Bestand las sie mit GetString und
 * wäre an NULL gescheitert – die Spalten sind nullable).
 */
export interface ItemDef {
  itemID: number;
  name: string;
  weight: number;
  type_id: number;
  image: string;
  usable: boolean;
  value_one: string;
  value_two: string;
  value_three: string;
  description: string;
  price: number;
}

/** item_list.type_id (Objects/Items/InventoryItems.cs) */
export const ItemType = {
  Resource: 0,
  Food: 1,
  Drink: 2,
  Weapon: 3,
  Ammunition: 4,
  Consumable: 5,
  Tool: 6,
  /** WAFFEN2 19.12.2026: Waffenaufsätze (eigene Kategorie im Ausrüstungsschrank) */
  Attachment: 7,
  Custom: 99,
} as const;

const log = createLogger('items');
const catalog = new Map<number, ItemDef>();

export function itemDef(id: number): ItemDef | undefined {
  return catalog.get(id);
}
export function allItems(): IterableIterator<ItemDef> {
  return catalog.values();
}
export function itemByName(name: string): ItemDef | undefined {
  for (const i of catalog.values()) if (i.name === name) return i;
  return undefined;
}

const str = (v: unknown) => (v == null ? '' : String(v));

export async function loadItemCatalog(q: Queryable): Promise<number> {
  const rows = await q.query('SELECT * FROM `item_list`');
  catalog.clear();
  for (const r of rows) {
    const id = Number(r.itemID);
    catalog.set(id, {
      itemID: id,
      name: str(r.name),
      weight: Number(r.weight) || 0,
      type_id: Number(r.type_id) || 0,
      image: str(r.image),
      usable: r.usable === true || Number(r.usable) === 1,
      value_one: str(r.value_one),
      value_two: str(r.value_two),
      value_three: str(r.value_three),
      description: str(r.description),
      price: Number(r.price) || 0,
    });
  }
  log.info(`Items wurden geladen (${catalog.size})`);
  return catalog.size;
}

/** WAFFEN2 Etappe 4: zur Laufzeit angelegtes Item (Waffe mit Aufsätzen, weapons/variants.ts) – steht bereits in item_list */
export function addItemDef(def: ItemDef): void {
  catalog.set(def.itemID, def);
}

/** Für Tests */
export function setItemCatalog(defs: Partial<ItemDef>[]): void {
  catalog.clear();
  for (const d of defs) {
    const id = Number(d.itemID);
    catalog.set(id, { itemID: id, name: '', weight: 0, type_id: 0, image: '', usable: false, value_one: '', value_two: '', value_three: '', description: '', price: 0, ...d });
  }
}
