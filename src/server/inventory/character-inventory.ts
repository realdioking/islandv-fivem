import type { Queryable } from '../core/db';
import type { IvPlayer } from '../core/player';
import { itemDef } from './catalog';
import { ItemBag, PersistentBag } from './bag';
import { backpackSlotLimit, pocketSlotLimit, QUICK_SLOT_INDEXES, quickSlot, slotsEnforced } from './slot-config';
import { isStackable, type SlotLayout } from './slot-layout';

/**
 * Taschen- und Rucksack-Inventar eines Charakters – Portierung der Item-Methoden aus CharacterHandler.cs
 * (canAddItem … takeFromAnyInventory). Gleiche Regeln und Grenzen wie im Bestand.
 */
export const STANDARD_MAX_INVENTORY_WEIGHT = 10.0;
/** Gewichts-Taschen: Bonus aufs Hauptinventar, nur eine gleichzeitig */
export const WEIGHT_BAGS: Readonly<Record<number, number>> = { 23: 5, 24: 10, 25: 15, 26: 20 };
/** Rucksäcke mit eigenem Inventar, schließen sich gegenseitig aus */
export const BACKPACKS: Readonly<Record<number, number>> = { 238: 25, 202: 30 };

/** Inventar-Nummern aus hasInventorySpace/getItemLimit */
export const enum InvSlot {
  Main = 1,
  Backpack = 2,
}

/** Weitere Quellen für takeFromAnyInventory/getTotalItemAmount (z. B. Labor-Inventar, folgt mit FRA). */
export interface ExtraItemSource {
  amount(itemId: number): number;
  take(itemId: number, amount: number): number;
}

/** Phase 1b Teil 2: Item-Zugänge ins Charakterinventar (Anti-Cheat Wirtschaft meldet sich hier an, ohne Import-Zyklus) */
export const itemGainListeners = new Set<(player: IvPlayer, itemId: number, amount: number) => void>();
function gained(player: IvPlayer, itemId: number, amount: number): void {
  for (const l of itemGainListeners) l(player, itemId, amount);
}

export class CharacterInventory {
  readonly items: PersistentBag;
  readonly backpackItems: PersistentBag;
  readonly extraSources: ExtraItemSource[] = [];

  constructor(
    private readonly player: IvPlayer,
    characterId: number,
  ) {
    // SLOTINV: Tasche mit Schnelltasten-Slots 0–2 (Tasten . , -), Limits je Gewichts-Tasche bzw. Rucksack
    this.items = new PersistentBag('character', characterId, 0, { limit: () => this.getPocketSlots(), reserved: QUICK_SLOT_INDEXES });
    this.backpackItems = new PersistentBag('backpack', characterId, 0, { limit: () => this.getBackpackSlots() });
  }

  /** loadCharacterItems + loadCharacterBackPackItems */
  async load(q: Queryable): Promise<void> {
    await this.items.loadFrom(q);
    await this.backpackItems.loadFrom(q);
    // SLOTINV: Erstaufbau der Tasche – Schutzweste auf „.“ (Slot 0), Verbandskasten auf „,“ (Slot 1), damit die
    // bisherigen Schnelltasten ohne Umgewöhnung weiter funktionieren
    if (!this.items.slotLayout.hadRows) arrangeQuickSlots(this.items.slotLayout);
  }

  /* ---------- Slots (SLOTINV) ---------- */

  getPocketSlots(): number {
    return pocketSlotLimit(Object.keys(WEIGHT_BAGS).map(Number).filter((id) => this.items.has(id)));
  }
  getBackpackSlots(): number {
    return backpackSlotLimit(this.items.has(238), this.items.has(202));
  }
  /** Slot-Prüfung (nur wenn durchgesetzt, slot-config.ts); Gewicht prüft der Aufrufer */
  slotsFit(bag: ItemBag, itemId: number, amount: number): boolean {
    return !slotsEnforced() || !bag.layout || bag.layout.fits(itemId, amount);
  }

  async flush(): Promise<void> {
    await Promise.all([this.items.flush(), this.backpackItems.flush()]);
  }

  /**
   * ECO2 14.12.2026: Kopie mit nicht speichernden Behältern – zum Durchspielen einer Buchung (sicherer Tausch,
   * economy/trade.ts) mit denselben Regelmethoden, ohne Schreibzugriff und ohne Item-Zugangs-Meldungen. Nur die
   * Regel-/Abfragemethoden sowie items/backpackItems.add/take an der Kopie verwenden.
   */
  simulate(): CharacterInventory {
    const copy = (b: ItemBag): ItemBag => {
      const x = new ItemBag();
      for (const [id, n] of b.list()) x.load(id, n);
      return x;
    };
    const copyItems = copy(this.items);
    const copyBackpack = copy(this.backpackItems);
    // SLOTINV: Anordnung mitkopieren (ohne Speicherung), damit die Slot-Prüfung im Tausch genauso rechnet
    copyItems.layout = this.items.layout?.copy() ?? null;
    copyBackpack.layout = this.backpackItems.layout?.copy() ?? null;
    const sim = Object.create(CharacterInventory.prototype) as CharacterInventory;
    Object.defineProperties(sim, {
      player: { value: this.player },
      items: { value: copyItems },
      backpackItems: { value: copyBackpack },
      extraSources: { value: [] },
    });
    return sim;
  }

  /* ---------- Größen ---------- */

  getMaxInventoryWeight(): number {
    for (const [id, bonus] of Object.entries(WEIGHT_BAGS)) if (this.hasItem(Number(id))) return STANDARD_MAX_INVENTORY_WEIGHT + bonus;
    return STANDARD_MAX_INVENTORY_WEIGHT;
  }
  getBackPackSize(): number {
    if (this.hasItem(238)) return BACKPACKS[238]!;
    if (this.hasItem(202)) return BACKPACKS[202]!;
    return 0;
  }
  hasBackpack(): boolean {
    return this.hasItem(238) || this.hasItem(202);
  }
  getInventoryWeight(): number {
    return this.items.weight();
  }
  getBackpackWeight(): number {
    return this.backpackItems.weight();
  }

  /* ---------- Regeln ---------- */

  /** 238 und 202 schließen sich aus; von 23–26 darf insgesamt nur eine Tasche im Hauptinventar sein. */
  canPossessItemInMain(itemId: number, amount = 1): boolean {
    if (itemId === 238) return !this.hasItem(202);
    if (itemId === 202) return !this.hasItem(238);
    if (itemId in WEIGHT_BAGS) {
      let current = 0;
      for (const id of Object.keys(WEIGHT_BAGS)) current += this.getItemAmount(Number(id));
      current -= this.getItemAmount(itemId);
      return current + amount <= 1;
    }
    return true;
  }
  /** Passt ins Hauptinventar oder (falls vorhanden) in den Rucksack. Entspricht auch hasInventoryWeightSelfCheck. */
  canAddItem(itemId: number, amount: number): boolean {
    const item = itemDef(itemId);
    if (!item || !this.canPossessItemInMain(itemId, amount)) return false;
    if (this.getInventoryWeight() + item.weight * amount <= this.getMaxInventoryWeight() && this.slotsFit(this.items, itemId, amount)) return true;
    return this.hasBackpack() && this.getBackpackWeight() + item.weight * amount <= this.getBackPackSize() && this.slotsFit(this.backpackItems, itemId, amount);
  }
  hasInventoryWeightSelfCheck(itemId: number, amount = 1): boolean {
    return this.canAddItem(itemId, amount);
  }
  hasInventorySpace(inventory: InvSlot, itemId: number, amount: number): boolean {
    const add = (itemDef(itemId)?.weight ?? 0) * amount;
    if (inventory === InvSlot.Main) return this.getInventoryWeight() + add <= this.getMaxInventoryWeight() && this.slotsFit(this.items, itemId, amount);
    if (inventory === InvSlot.Backpack) return this.getBackpackWeight() + add <= this.getBackPackSize() && this.slotsFit(this.backpackItems, itemId, amount);
    return false;
  }
  /**
   * Wie viele Stück noch passen. Gewicht 0: der Bestand teilte durch 0 (int-Überlauf, je nach .NET 0 oder
   * int.MaxValue) – hier bewusst unbegrenzt (2^31-1).
   */
  getItemLimit(inventory: InvSlot, itemId: number): number {
    const item = itemDef(itemId);
    if (!item) return 0;
    const [weight, max] =
      inventory === InvSlot.Main ? [this.getInventoryWeight(), this.getMaxInventoryWeight()] : inventory === InvSlot.Backpack ? [this.getBackpackWeight(), this.getBackPackSize()] : [0, 0];
    if (inventory === InvSlot.Backpack && max < 0.01) return 0;
    if (weight >= max) return 0;
    const byWeight = item.weight <= 0 ? 2147483647 : Math.max(0, Math.floor((max - weight) / item.weight));
    // SLOTINV: Slot-Grenze (nicht stapelbar: je Stück ein Slot)
    const bag = inventory === InvSlot.Main ? this.items : this.backpackItems;
    if (!slotsEnforced() || !bag.layout) return byWeight;
    if (!bag.layout.fits(itemId, 1)) return 0;
    return isStackable(itemId) ? byWeight : Math.min(byWeight, bag.layout.freeCount());
  }
  /** Rucksack darf nicht abgelegt werden, solange etwas darin ist. */
  isContainerBlockedForDrop(itemId: number): boolean {
    if (itemId !== 238 && itemId !== 202) return false;
    return this.getBackpackWeight() >= 0.01;
  }
  /** Gewichts-Tasche nur ablegbar, wenn das Inventar danach höchstens 10 kg wiegt. */
  isWeightBagBlockedForDrop(itemId: number, amount: number, itemWeight: number): boolean {
    if (!(itemId in WEIGHT_BAGS)) return false;
    return this.getInventoryWeight() - itemWeight * amount > STANDARD_MAX_INVENTORY_WEIGHT;
  }

  /* ---------- Abfragen ---------- */

  hasItem(item: number | string): boolean {
    if (typeof item === 'number') return this.items.has(item);
    for (const [id] of this.items.list()) if (itemDef(id)?.name === item) return true;
    return false;
  }
  getItemAmount(itemId: number): number {
    return this.items.amount(itemId);
  }
  hasBackpackItem(itemId: number): boolean {
    return this.backpackItems.has(itemId);
  }
  getBackpackItemAmount(itemId: number): number {
    return this.backpackItems.amount(itemId);
  }
  /** Taschen + Rucksack + weitere Quellen (Labor) */
  getTotalItemAmount(itemId: number): number {
    return this.getItemAmount(itemId) + this.getBackpackItemAmount(itemId) + this.extraSources.reduce((s, x) => s + x.amount(itemId), 0);
  }

  /* ---------- Änderungen (jede wird sofort gespeichert) ---------- */

  addItem(itemId: number, amount = 1): void {
    if (!this.canPossessItemInMain(itemId, amount)) return;
    this.items.add(itemId, amount);
    gained(this.player, itemId, amount);
  }
  addBackpackItem(itemId: number, amount: number): void {
    this.backpackItems.add(itemId, amount);
    gained(this.player, itemId, amount);
  }
  /** Ins Hauptinventar, sonst in den Rucksack – nur wenn es passt. Liefert, wo es gelandet ist. */
  addItemSelfSelect(itemId: number, amount: number): 'main' | 'backpack' | null {
    const item = itemDef(itemId);
    if (!item || !this.canPossessItemInMain(itemId, amount)) return null;
    if (this.getInventoryWeight() + item.weight * amount <= this.getMaxInventoryWeight() && this.slotsFit(this.items, itemId, amount)) {
      this.items.add(itemId, amount);
      gained(this.player, itemId, amount);
      return 'main';
    }
    if (this.hasBackpack() && this.getBackpackWeight() + item.weight * amount <= this.getBackPackSize() && this.slotsFit(this.backpackItems, itemId, amount)) {
      this.backpackItems.add(itemId, amount);
      gained(this.player, itemId, amount);
      return 'backpack';
    }
    return null;
  }
  takeItem(itemId: number, amount = 1): void {
    this.items.take(itemId, amount);
  }
  takeBackpackItem(itemId: number, amount = 1): void {
    this.backpackItems.take(itemId, amount);
  }
  removeItem(itemId: number): void {
    this.items.remove(itemId);
  }
  removeBackpackItem(itemId: number): void {
    this.backpackItems.remove(itemId);
  }
  removeItems(): void {
    this.items.clear();
  }
  removeBackpackItems(): void {
    this.backpackItems.clear();
  }
  /** Zuerst Taschen, dann Rucksack, dann weitere Quellen (Loot-Entnahme). */
  takeFromAnyInventory(itemId: number, amount: number): void {
    let left = amount;
    if (left <= 0) return;
    left -= this.items.take(itemId, left);
    if (left > 0) left -= this.backpackItems.take(itemId, left);
    for (const src of this.extraSources) if (left > 0) left -= src.take(itemId, left);
  }
  /** CharacterHandler.useItem: ein Stück verbrauchen und dem Client die Benutzung melden. */
  consumeOne(itemId: number): boolean {
    if (!this.items.has(itemId)) return false;
    this.player.triggerEvent('player_itemUse', false);
    this.items.take(itemId, 1);
    return true;
  }
}


/** Schutzweste (Zivil 10, Dienst 201) und Verbandskasten (1, 365) wie die bisherigen Schnelltasten (keypress/special.ts) */
export const QUICK_SLOT_START: readonly (readonly number[])[] = [
  [10, 201],
  [1, 365],
];
/** SLOTINV Erstaufbau: Startbelegung der Schnelltasten-Slots (nur wenn der Ziel-Slot frei ist oder getauscht werden kann) */
export function arrangeQuickSlots(layout: SlotLayout): void {
  QUICK_SLOT_START.forEach((ids, index) => {
    const target = quickSlot(index); // HOTROW 17.12.2026: Schnelltasten in Reihe 2
    for (const id of ids) {
      const from = layout.stacks().find(([slot, st]) => st.itemId === id && slot !== target)?.[0];
      if (from === undefined) continue;
      if (layout.at(target)?.itemId === id) return;
      layout.move(from, target, layout.at(from)!.amount);
      return;
    }
  });
}
