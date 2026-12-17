import { defineSetting } from '../core/server-settings';

/**
 * SLOTINV – Slot-Anzahlen je Behälter (Betreiberentscheidung 15.12.2026, Startwerte laut Konzept Abschnitt 3.2) und
 * Schalter für das Durchsetzen der Slot-Limits.
 *
 * Phase 1: Die Anordnung wird immer gepflegt und gespeichert. Durchgesetzt werden die Limits (Meldung „Keine freien
 * Plätze mehr“) erst, wenn `inventory.slotsEnforced` an ist – das wird mit der neuen Oberfläche (Phase 3)
 * eingeschaltet. Vorher könnten Spieler die Slots nicht sehen und bekämen unerklärliche Ablehnungen.
 */
const CATEGORY = 'Inventar';
const slots = (key: string, label: string, def: number, max = 500) =>
  defineSetting({ key: `inventory.slots.${key}`, label: `Slots: ${label}`, category: CATEGORY, type: 'int', default: def, min: 1, max });

export const S_SLOTS_ENFORCED = defineSetting({
  key: 'inventory.slotsEnforced',
  label: 'Slot-Limits durchsetzen (Slot-Inventar)',
  category: CATEGORY,
  type: 'bool',
  default: false,
  hint: 'Erst mit der Slot-Oberfläche einschalten. Aus: Slots werden nur angeordnet, es zählt allein das Gewicht.',
});

export const SLOT_SETTINGS = {
  pocket: slots('pocket', 'Tasche (ohne Gewichts-Tasche)', 25, 100),
  /** +Slots je Stufe der Gewichts-Taschen 23/24/25/26 (Stufe 1–4) */
  pocketPerBagStage: slots('pocketPerBagStage', 'Tasche: zusätzlich je Stufe der Gewichts-Tasche', 5, 50),
  backpackSmall: slots('backpack238', 'Rucksack (Item 238)', 20, 100),
  backpackLarge: slots('backpack202', 'Rucksack (Item 202)', 25, 100),
  trunk: slots('trunk', 'Kofferraum', 30),
  gloveBox: slots('gloveBox', 'Handschuhfach', 6, 50),
  camper: slots('camper', 'Camper', 30),
  fraction: slots('fraction', 'Fraktionslager', 100),
  spind: slots('spind', 'Charakter-/Fraktionsspind', 20),
  house: slots('house', 'Haus', 50),
  houseExpansion: slots('houseExpansion', 'Hauserweiterung', 50),
  storage: slots('storage', 'Lager', 50),
  laboratory: slots('laboratory', 'Labor-Lager je Charakter', 30),
  farmingProcess: slots('farmingProcess', 'Verarbeiter', 10, 100),
} as const;

/** Schnelltasten-Slots der Tasche (Tasten . , -) */
export const QUICK_SLOTS = 3;
/** HOTROW 17.12.2026 (Betreiber): 4 Slots je Reihe (vorher 5) – Anzeige ui SlotGrid/inventory_slots.css */
export const SLOT_COLUMNS = 4;
/** HOTROW 17.12.2026 (Betreiber): Schnelltasten in Reihe 2 statt Reihe 1 → erster Schnelltasten-Slot = 4 (0-basiert) */
export const QUICK_SLOT_FIRST = SLOT_COLUMNS;
/** Slot der Schnelltaste i (0 = „.“, 1 = „,“, 2 = „-“) */
export const quickSlot = (i: number): number => QUICK_SLOT_FIRST + i;
/** Alle Schnelltasten-Slots (4, 5, 6) */
export const QUICK_SLOT_INDEXES: readonly number[] = Array.from({ length: QUICK_SLOTS }, (_, i) => quickSlot(i));

/** Stufe der Gewichts-Tasche (23 → 1 … 26 → 4) */
export const WEIGHT_BAG_STAGE: Readonly<Record<number, number>> = { 23: 1, 24: 2, 25: 3, 26: 4 };

export function pocketSlotLimit(bagItemIds: readonly number[]): number {
  let stage = 0;
  for (const id of bagItemIds) stage = Math.max(stage, WEIGHT_BAG_STAGE[id] ?? 0);
  return SLOT_SETTINGS.pocket.get() + stage * SLOT_SETTINGS.pocketPerBagStage.get();
}
export function backpackSlotLimit(hasSmall: boolean, hasLarge: boolean): number {
  if (hasSmall) return SLOT_SETTINGS.backpackSmall.get();
  if (hasLarge) return SLOT_SETTINGS.backpackLarge.get();
  return 0;
}

/** Standard-Limit je Behälterart (Schlüssel aus BAG_TABLES); Tasche/Rucksack setzt CharacterInventory selbst */
export function defaultSlotLimit(kind: string): () => number {
  switch (kind) {
    case 'character':
      return () => SLOT_SETTINGS.pocket.get();
    case 'backpack':
      return () => SLOT_SETTINGS.backpackLarge.get();
    case 'trunk':
      return () => SLOT_SETTINGS.trunk.get();
    case 'gloveBox':
      return () => SLOT_SETTINGS.gloveBox.get();
    case 'camper':
      return () => SLOT_SETTINGS.camper.get();
    case 'fraction':
      return () => SLOT_SETTINGS.fraction.get();
    case 'characterSpind':
    case 'fractionSpind':
      return () => SLOT_SETTINGS.spind.get();
    case 'house':
      return () => SLOT_SETTINGS.house.get();
    case 'houseExpansion':
      return () => SLOT_SETTINGS.houseExpansion.get();
    case 'storage':
      return () => SLOT_SETTINGS.storage.get();
    case 'laboratory':
      return () => SLOT_SETTINGS.laboratory.get();
    case 'farmingProcess':
      return () => SLOT_SETTINGS.farmingProcess.get();
    default:
      return () => 50;
  }
}

export const slotsEnforced = (): boolean => S_SLOTS_ENFORCED.get();
