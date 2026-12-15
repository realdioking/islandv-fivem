import type { Character } from '../character/character';
import { logItemDelete } from '../core/gamelog';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { removeAmmoEvidence } from './ammo-evidence';
import { BACKPACKS, WEIGHT_BAGS } from './character-inventory';
import { itemDef } from './catalog';
import { ITEM_RADIO, itemLeftPocket, radioOff, radioOffIfLast } from './item-effects';
import { ITEM_AMMO_EVIDENCE } from './view';

/**
 * Inventar-Plätze für Verschieben und Ablegen (ADR-017). Jede Nummer aus inventory_moveItem/inventory_dropItems
 * ist ein Platz mit bis zu drei Schritten – statt der ausgeschriebenen Quell-/Ziel-Kombinationen im Bestand:
 *   accept  – Ziel prüfen (Platz, Sonderregeln). Bestand: erster Block „if (newInv == …)“.
 *   release – aus der Quelle nehmen. Bestand: Block „if (oldInv == …)“.
 *   put     – ins Ziel legen. Bestand: Block „if (possible) … if (newInv == …)“.
 *   drop    – wegwerfen (inventory_dropItems).
 * Tasche (0) und Rucksack (1) stehen hier; die übrigen Plätze bringen ihre Systeme mit.
 * Wichtig: Plätze anderer Systeme dürfen nur Lager annehmen, die der Spieler gerade offen hat (findContainers) –
 * der Bestand prüfte beim Ablegen in Kofferraum/Fraktionslager weder Nähe noch Zugriff (SEC-27).
 */
export const enum Inv {
  Pocket = 0,
  Backpack = 1,
  Trunk = 2,
  FractionStorage = 3,
  FractionLab = 4,
  HumanLabs = 5,
  StateBank = 6,
  Camper = 7,
  Storage = 8,
  FarmingProcess = 9,
  House = 10,
  Laboratory = 11, // als Quelle im Bestand auch Flecca (doppelt belegt)
  GloveBox = 12,
  CharacterLocker = 14,
  FractionLocker = 15,
  LabLoot = 16,
  HouseExpansion = 17,
}

export interface MoveContext {
  p: IvPlayer;
  c: Character;
  oldInv: number;
  newInv: number;
  itemId: number;
  amount: number;
  typeId: number;
  /** Menge × Gewicht (maxWeight im Bestand) */
  weight: number;
}

export type ReleaseResult = 'ok' | 'fail' | 'abort';

export interface InventorySlot {
  code: number;
  name: string;
  accept?(ctx: MoveContext): boolean;
  release?(ctx: MoveContext): ReleaseResult;
  put?(ctx: MoveContext): void;
  drop?(p: IvPlayer, c: Character, itemId: number, amount: number, typeId: number): boolean;
}

const slots = new Map<number, InventorySlot>();

export function registerInventorySlot(slot: InventorySlot): void {
  if (slots.has(slot.code)) throw new Error(`Inventar-Platz ${slot.code} ist bereits registriert`);
  slots.set(slot.code, slot);
}
export function inventorySlot(code: number): InventorySlot | undefined {
  return slots.get(code);
}

/** SLOTINV: Meldung bei vollen Slots (nur wenn die Slot-Limits durchgesetzt werden) */
export const NO_SLOTS_TEXT = 'Keine freien Plätze mehr!';

const isBag = (id: number) => id in WEIGHT_BAGS || id in BACKPACKS;

/** Sperren beim Weglegen von Taschen aus der Tasche (Ablegen, Verschieben; 13.12.2026: auch Übergeben in index.ts). */
export function bagLeaveBlocked(c: Character, itemId: number, amount: number, verb: 'ablegen' | 'weglegen'): string | null {
  if ((itemId === 238 || itemId === 202) && c.inv.isContainerBlockedForDrop(itemId)) {
    return `Du kannst die Tasche nicht ${verb}, solange sich noch Gegenstände darin befinden!`;
  }
  if (itemId in WEIGHT_BAGS) {
    const def = itemDef(itemId);
    if (def && c.inv.isWeightBagBlockedForDrop(itemId, amount, def.weight)) return `Du kannst die Tasche nicht ${verb}, solange dein Inventar über dem Standardgewicht liegt!`;
  }
  return null;
}

/* ---------- Tasche (0) ---------- */
registerInventorySlot({
  code: Inv.Pocket,
  name: 'Inventar',
  accept({ p, c, itemId, amount, weight }) {
    if (c.inv.getInventoryWeight() + weight > c.inv.getMaxInventoryWeight()) {
      notify(p, 'red', 'Inventar', 'So viel platz hast du nicht mehr!');
      return false;
    }
    if (isBag(itemId) && !c.inv.canPossessItemInMain(itemId, amount)) {
      notify(p, 'red', 'Inventar', 'Du kannst diese Tasche nicht zusammen mit der anderen führen!');
      return false;
    }
    if (!c.inv.slotsFit(c.inv.items, itemId, amount)) {
      notify(p, 'red', 'Inventar', NO_SLOTS_TEXT); // SLOTINV
      return false;
    }
    return true;
  },
  release({ p, c, newInv, itemId, amount }) {
    const have = c.inv.getItemAmount(itemId);
    if (have <= 0) return 'fail';
    if (newInv === Inv.Pocket) return 'fail'; // Bestand: nur bei newInvID > 0
    const blocked = bagLeaveBlocked(c, itemId, amount, 'weglegen');
    if (blocked) {
      notify(p, 'red', 'Inventar', blocked);
      return 'abort';
    }
    if (itemId === ITEM_RADIO) radioOffIfLast(c);
    if (isBag(itemId)) {
      // Bestand: eine Tasche/ein Rucksack nur weglegen, wenn insgesamt mehr als eine vorhanden ist
      let bags = 0;
      for (const id of [23, 24, 25, 26, 202, 238]) bags += c.inv.getItemAmount(id);
      if (bags - 1 <= 0) return 'abort';
    }
    if (have - amount < 0) return 'fail';
    c.inv.takeItem(itemId, amount);
    return 'ok';
  },
  put({ c, itemId, amount }) {
    c.inv.items.add(itemId, amount);
  },
  drop(p, c, itemId, amount) {
    if (!c.inv.hasItem(itemId)) return false;
    const have = c.inv.getItemAmount(itemId);
    const blocked = bagLeaveBlocked(c, itemId, Math.min(amount, have), 'ablegen');
    if (blocked) {
      notify(p, 'red', 'Inventar', blocked);
      return false;
    }
    const n = Math.min(amount, have);
    logItemDelete(c.characterId, itemId, n, c.characterId, true);
    c.inv.takeItem(itemId, n);
    if (amount >= have) notify(p, 'yellow', 'Inventar', 'Du hast den Gegenstand weggeworfen!');
    if (itemId === ITEM_AMMO_EVIDENCE) void removeAmmoEvidence(c.characterId, n);
    if ((itemId === 238 || itemId === 202) && !c.inv.hasItem(238) && !c.inv.hasItem(202)) c.inv.removeBackpackItems();
    if (itemId === ITEM_RADIO) radioOff(c);
    itemLeftPocket(c, itemId);
    return true;
  },
});

/* ---------- Rucksack (1) ---------- */
registerInventorySlot({
  code: Inv.Backpack,
  name: 'Rucksack',
  accept({ p, c, itemId, amount, weight }) {
    if (itemId === 67) return false;
    // Gesamtprüfung 13.12.2026: kein Rucksack in den Rucksack – der Rucksack lag dann in sich selbst, das Rucksack-Inventar
    // verschwand (Größe 0) und Rucksack samt Inhalt waren verloren
    if (itemId in BACKPACKS) {
      notify(p, 'red', 'Inventar', 'Ein Rucksack passt nicht in einen Rucksack!');
      return false;
    }
    if (c.inv.getBackPackSize() < 0.01) {
      notify(p, 'red', 'Inventar', 'Du hast kein Rucksack-Inventar!');
      return false;
    }
    if (c.inv.getBackpackWeight() + weight > c.inv.getBackPackSize()) {
      notify(p, 'red', 'Inventar', 'So viel platz hast du nicht mehr!');
      return false;
    }
    if (!c.inv.slotsFit(c.inv.backpackItems, itemId, amount)) {
      notify(p, 'red', 'Inventar', NO_SLOTS_TEXT); // SLOTINV
      return false;
    }
    return true;
  },
  release({ c, itemId, amount }) {
    const have = c.inv.getBackpackItemAmount(itemId);
    if (have <= 0 || have - amount < 0) return 'fail';
    c.inv.takeBackpackItem(itemId, amount);
    return 'ok';
  },
  put({ c, itemId, amount }) {
    c.inv.backpackItems.add(itemId, amount);
  },
  drop(p, c, itemId, amount) {
    const have = c.inv.getBackpackItemAmount(itemId);
    if (have <= 0) return false;
    const n = Math.min(amount, have);
    logItemDelete(c.characterId, itemId, n, c.characterId, true);
    c.inv.takeBackpackItem(itemId, n);
    if (amount >= have) notify(p, 'yellow', 'Inventar', 'Du hast den Gegenstand weggeworfen!');
    return true;
  },
});
