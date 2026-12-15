import { arg } from '../../shared/validation';
import { characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import { notify } from '../core/notify';
import { pingTooHigh } from '../core/ping';
import type { IvPlayer } from '../core/player';
import type { ItemBag } from './bag';
import { findContainers, type ContainerKey } from './containers';
import { dropItem, moveItem } from './index';
import { RESERVED_TEXT, reservationBlocks } from './reservations';
import { MAX_SLOT_INDEX, type SlotLayout } from './slot-layout';
import { Inv } from './slots';
import { useItemFromPocket } from './use';
import { refreshInventory } from './view';

/**
 * SLOTINV Phase 2 (docs/specs/SLOTINV-slot-inventar.md §5) – Slot-Events, serverseitig geprüft:
 *   inventory_moveSlot(fromInv, fromSlot, toInv, toSlot, amount, typeId) – verschieben, teilen, zusammenführen,
 *     tauschen (Tausch nur im selben Behälter)
 *   inventory_dropSlot(inv, slot, amount, typeId) – wegwerfen aus genau diesem Slot
 *   inventory_useSlot(inv, slot) – benutzen (nur Tasche, wie inventory_useItem)
 *
 * Grundsatz: Item und Menge kommen aus der Anordnung des Servers, nie vom Client. Zwischen zwei Behältern laufen die
 * bestehenden Wege (moveItem/dropItem/useItemFromPocket) mit allen Prüfungen (Platzregeln accept/release/put, offene
 * Lager über findContainers, Ping, Fesseln, Gefängnis, Reservierungen, Taschen-Sperren); die Anordnung bekommt nur
 * Slot-Hinweise (SlotLayout.setHints), aus welchem Slot genommen und in welchen gelegt wird. Innerhalb eines Behälters
 * ändern sich die Mengen nicht – dort wirkt SlotLayout.move direkt.
 *
 * inventory_moveItem/dropItems/useItem bleiben unverändert (Durchsuchen, Geben, ältere Aufrufer).
 */

/** Inventar-Nummer → Lager (ContainerKey) mit Behälter; spind unterscheidet Lagerhalle/Spinde (view.ts spindInv) */
const CONTAINER_OF_INV: Readonly<Record<number, { key: ContainerKey; spind?: number }>> = {
  [Inv.Trunk]: { key: 'trunk' },
  [Inv.FractionStorage]: { key: 'frac' },
  [Inv.Camper]: { key: 'camper' },
  [Inv.Storage]: { key: 'storage', spind: 0 },
  [Inv.CharacterLocker]: { key: 'storage', spind: 14 },
  [Inv.FractionLocker]: { key: 'storage', spind: 15 },
  [Inv.FarmingProcess]: { key: 'working' },
  [Inv.House]: { key: 'house' },
  [Inv.HouseExpansion]: { key: 'houseExpansion' },
  [Inv.Laboratory]: { key: 'labWorking' },
  [Inv.GloveBox]: { key: 'gloveBox' },
};

/** Behälter mit Anordnung für diese Inventar-Nummer – nur Tasche, Rucksack und gerade offene Lager */
export function slotBag(p: IvPlayer, c: Character, inv: number): ItemBag | null {
  if (inv === Inv.Pocket) return c.inv.items;
  if (inv === Inv.Backpack) return c.inv.getBackPackSize() >= 0.01 ? c.inv.backpackItems : null;
  const target = Object.hasOwn(CONTAINER_OF_INV, inv) ? CONTAINER_OF_INV[inv]! : null;
  if (!target) return null;
  const view = findContainers(p, c).get(target.key);
  if (!view?.bag?.layout) return null;
  if (target.spind !== undefined && (view.spind ?? 0) !== target.spind) return null;
  return view.bag;
}

const validSlot = (slot: number) => Number.isInteger(slot) && slot >= 0 && slot <= MAX_SLOT_INDEX;

const MOVE_TEXT: Readonly<Record<string, string>> = {
  occupied: 'Der Platz ist belegt – nur ganze Stapel lassen sich tauschen.',
  notStackable: 'Dieser Gegenstand lässt sich nicht stapeln.',
  invalid: 'Ungültiger Platz.',
};

/** Hinweise setzen, Vorgang ausführen, Hinweise immer löschen */
function withHints<T>(src: SlotLayout | null, take: number | null, dst: SlotLayout | null, put: number | null, fn: () => T): T {
  src?.setHints(take, null);
  if (dst && dst !== src) dst.setHints(null, put);
  else src?.setHints(take, put);
  try {
    return fn();
  } finally {
    src?.clearHints();
    dst?.clearHints();
  }
}

/** inventory_moveSlot – true, wenn etwas verschoben wurde */
export function moveSlot(p: IvPlayer, c: Character, fromInv: number, fromSlot: number, toInv: number, toSlot: number, amount: number, typeId: number): boolean {
  if (c.itemUse || c.cuffed || c.policeCuffed || c.adminJail || c.cpjail) return false;
  if (!validSlot(fromSlot) || !validSlot(toSlot) || !Number.isInteger(amount) || amount <= 0) return false;
  const src = slotBag(p, c, fromInv);
  const srcLayout = src?.layout ?? null;
  const stack = srcLayout?.at(fromSlot);
  if (!src || !srcLayout || !stack || amount > stack.amount) {
    void refreshInventory(p);
    return false;
  }
  if (fromInv === toInv) {
    // Nur die Anordnung ändert sich; Taschen-Reservierungen bleiben gültig (Menge gleich)
    const result = srcLayout.move(fromSlot, toSlot, amount);
    if (result !== 'ok' && Object.hasOwn(MOVE_TEXT, result)) notify(p, 'red', 'Inventar', MOVE_TEXT[result]!);
    void refreshInventory(p);
    return result === 'ok';
  }
  const dst = slotBag(p, c, toInv);
  const dstLayout = dst?.layout ?? null;
  if (!dst || !dstLayout) {
    void refreshInventory(p);
    return false;
  }
  // Ziel-Slot: leer oder gleiches stapelbares Item im Limit; Tausch über Behältergrenzen gibt es nicht
  const there = dstLayout.at(toSlot);
  if (toSlot >= dstLayout.limit || (there && there.itemId !== stack.itemId)) {
    notify(p, 'red', 'Inventar', there ? 'Der Platz ist belegt!' : MOVE_TEXT.invalid!);
    void refreshInventory(p);
    return false;
  }
  return withHints(srcLayout, fromSlot, dstLayout, toSlot, () => moveItem(p, c, fromInv, toInv, stack.itemId, amount, typeId));
}

/** inventory_dropSlot – wegwerfen aus genau diesem Slot (Regeln von inventory_dropItems) */
export function dropSlot(p: IvPlayer, c: Character, inv: number, slot: number, amount: number, typeId: number): void {
  if (!validSlot(slot) || !Number.isInteger(amount) || amount <= 0) return;
  const bag = slotBag(p, c, inv);
  const layout = bag?.layout ?? null;
  const stack = layout?.at(slot);
  if (!layout || !stack) {
    void refreshInventory(p);
    return;
  }
  withHints(layout, slot, null, null, () => dropItem(p, c, stack.itemId, Math.min(amount, stack.amount), inv, typeId));
}

/** inventory_useSlot – benutzen aus der Tasche (andere Lager: wie bisher nicht direkt benutzbar) */
export async function useSlot(p: IvPlayer, c: Character, inv: number, slot: number): Promise<boolean> {
  if (inv !== Inv.Pocket || !validSlot(slot)) return false;
  const layout = c.inv.items.layout;
  const stack = layout?.at(slot);
  if (!layout || !stack) {
    void refreshInventory(p);
    return false;
  }
  if (reservationBlocks(c, stack.itemId, 1)) {
    notify(p, 'red', 'Inventar', RESERVED_TEXT);
    return false;
  }
  // Der Hinweis wirkt für Benutzungen, die das Item sofort nehmen; Benutzungen mit Fortschrittsbalken nehmen es später
  // (dann vom höchsten Stapel – gleiches Item, Menge stimmt)
  layout.setHints(slot, null);
  try {
    return await useItemFromPocket(p, c, stack.itemId);
  } finally {
    layout.clearHints();
  }
}

export function registerSlotEvents(): void {
  const PING_LIMIT = 120;
  const PING_LIMIT_MOVE = 399;
  const inv = arg.int(0, 99);
  const slot = arg.int(0, MAX_SLOT_INDEX);
  onClient('inventory_moveSlot', [inv, slot, inv, slot, arg.int(1), arg.int()] as const, (p, fromInv, fromSlot, toInv, toSlot, amount, typeId) => {
    if (pingTooHigh(p, PING_LIMIT_MOVE)) return;
    const c = characterOf(p);
    if (c) moveSlot(p, c, fromInv, fromSlot, toInv, toSlot, amount, typeId);
  });
  onClient('inventory_dropSlot', [inv, slot, arg.int(1), arg.int()] as const, (p, i, s, amount, typeId) => {
    if (pingTooHigh(p, PING_LIMIT)) return;
    const c = characterOf(p);
    if (c) dropSlot(p, c, i, s, amount, typeId);
  });
  onClient('inventory_useSlot', [inv, slot] as const, async (p, i, s) => {
    if (pingTooHigh(p, PING_LIMIT)) return;
    const c = characterOf(p);
    if (c) await useSlot(p, c, i, s);
  });
}
