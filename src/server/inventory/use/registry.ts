import type { Character } from '../../character/character';
import type { IvPlayer } from '../../core/player';
import { itemDef, type ItemDef } from '../catalog';

/**
 * Item-Benutzung (Objects/Items/InventoryItems.useItem und ItemXxx.use).
 * Der Bestand verteilt nach `type_id` (0 Ressourcen … 6 Werkzeug, 99 Custom = nichts) und innerhalb des Typs
 * per if-Kette nach Item-ID. Hier meldet jeder Typ bzw. jedes Item sein Verhalten an; Systeme, die ein Item
 * brauchen (z. B. Schweißbrenner 66 am Labor), hängen sich davor (Abfangen) statt in den Inventarcode.
 */
export type UseHandler = (p: IvPlayer, c: Character, item: ItemDef) => void | Promise<void>;
/** true = erledigt, normale Benutzung entfällt */
export type UseInterceptor = (p: IvPlayer, c: Character, item: ItemDef) => boolean | Promise<boolean>;

const byType = new Map<number, UseHandler>();
const byItem = new Map<number, UseHandler>();
const interceptors = new Map<number, UseInterceptor[]>();

export function registerItemType(typeId: number, handler: UseHandler): void {
  if (byType.has(typeId)) throw new Error(`Item-Typ ${typeId} ist bereits registriert`);
  byType.set(typeId, handler);
}
/** Eigenes Verhalten eines Items innerhalb seines Typs (if-Zweig im Bestand). */
export function registerItemUse(itemId: number, handler: UseHandler): void {
  if (byItem.has(itemId)) throw new Error(`Item ${itemId} ist bereits registriert`);
  byItem.set(itemId, handler);
}
/**
 * first (13.12.2026 CRIME1): vor allen bisher angemeldeten Abfängern prüfen – z. B. Hauseinbruch an der Haustür vor dem
 * Fahrzeugdiebstahl (der sonst jedes Fahrzeug in 3,5 m nimmt). Der Abfänger muss für alles andere false liefern.
 */
export function interceptItemUse(itemId: number, fn: UseInterceptor, first = false): void {
  const list = interceptors.get(itemId) ?? [];
  interceptors.set(itemId, first ? [fn, ...list] : [...list, fn]);
}

/** Ob für ein Item schon Verhalten portiert ist (Doku/Tests). */
export function hasUseHandler(itemId: number): boolean {
  const d = itemDef(itemId);
  return byItem.has(itemId) || (d !== undefined && byType.has(d.type_id));
}

/** InventoryItems.useItem: Abfangen → Item-Verhalten → Typ-Verhalten. */
export async function dispatchItemUse(p: IvPlayer, c: Character, itemId: number): Promise<void> {
  const item = itemDef(itemId);
  if (!item || !c.inv.hasItem(itemId)) return;
  for (const fn of interceptors.get(itemId) ?? []) if (await fn(p, c, item)) return;
  const handler = byItem.get(itemId) ?? byType.get(item.type_id);
  if (handler) await handler(p, c, item);
}

/** Für Tests */
export function clearItemUses(): void {
  byType.clear();
  byItem.clear();
  interceptors.clear();
}
