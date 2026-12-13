/**
 * Jagd mit Jagdschein (Betreiberauftrag 13.12.2026) – gemeinsame Daten für Server (economy/hunting.ts),
 * Migration V052 (Items, Händler) und Client (modules/hunting.ts). Reine Daten ohne Natives.
 */

/** Item-IDs (Migration V052, item_list 377–383; 384–389 frei für spätere Jagd-Items) */
export const HUNTING_ITEMS = {
  /** Jagdgewehr (Waffe Musket, Typ 3) – nur mit Jagdschein im Waffenladen */
  rifle: 377,
  /** Jagdmunition (Musket, 10 Schuss je Packung, Typ 4) – nur mit Jagdschein im Waffenladen */
  ammo: 378,
  deerMeat: 379,
  deerHide: 380,
  boarMeat: 381,
  boarHide: 382,
  coyoteHide: 383,
} as const;

/** Waffenname (weapons/hashes.ts WEAPON_NAMES) des Jagdgewehrs – nur damit erlegte Tiere sind verwertbar */
export const HUNTING_WEAPON = 'Musket';
/** Schuss je Packung Jagdmunition (item_list.value_two) */
export const HUNTING_AMMO_PER_PACK = 10;

export type AnimalKind = 'deer' | 'boar' | 'coyote';

export interface AnimalDef {
  kind: AnimalKind;
  name: string;
  /** GTA-Ped-Modell */
  model: string;
  /** relative Häufigkeit beim Spawnen */
  weight: number;
  /** Ausbeute beim Ausnehmen: [Item, Menge] */
  loot: readonly (readonly [number, number])[];
}

export const ANIMALS: readonly AnimalDef[] = [
  { kind: 'deer', name: 'Hirsch', model: 'a_c_deer', weight: 50, loot: [[HUNTING_ITEMS.deerMeat, 2], [HUNTING_ITEMS.deerHide, 1]] },
  { kind: 'boar', name: 'Wildschwein', model: 'a_c_boar', weight: 30, loot: [[HUNTING_ITEMS.boarMeat, 2], [HUNTING_ITEMS.boarHide, 1]] },
  { kind: 'coyote', name: 'Kojote', model: 'a_c_coyote', weight: 20, loot: [[HUNTING_ITEMS.coyoteHide, 1]] },
];

export interface HuntingArea {
  id: number;
  name: string;
  x: number;
  y: number;
  /** grobe Geländehöhe; der Client setzt neue Tiere auf den Boden */
  z: number;
  /** Radius in m (2D) */
  radius: number;
}

/**
 * Jagdgebiete – Koordinaten plausibel gewählt (keine Projektdaten vorhanden), INGAME PRÜFEN:
 * - Paleto Forest: Wald südlich von Paleto Bay, westlich des Mount Chiliad; Sägewerk (≈ -560/5290) liegt außerhalb.
 * - Chiliad Mountain State Wilderness: Wildnis südwestlich des Mount Chiliad (Raton Canyon/Cassidy Creek).
 */
export const HUNTING_AREAS: readonly HuntingArea[] = [
  { id: 1, name: 'Jagdgebiet Paleto Forest', x: -560, y: 5550, z: 60, radius: 220 },
  { id: 2, name: 'Jagdgebiet Chiliad Wilderness', x: -1550, y: 4600, z: 50, radius: 260 },
];

/**
 * Wildhändler (Metzger) – Item-Händler (item_seller, Migration V052) an der Bayview Lodge am Rand des Paleto Forest.
 * Koordinaten plausibel gewählt, INGAME PRÜFEN (Ped steht ggf. leicht erhöht/versenkt).
 */
export const HUNTING_DEALER = { name: 'Wildhändler', x: -679.5, y: 5837.8, z: 17.33, r: 225, ped: 'ig_hunter' } as const;

/** Ankaufpreise am Wildhändler ($ je Stück, item_seller_items) – Rechnung siehe economy/hunting.ts */
export const HUNTING_PRICES: readonly (readonly [itemId: number, price: number, text: string])[] = [
  [HUNTING_ITEMS.deerMeat, 110, 'Hirschfleisch verkaufen'],
  [HUNTING_ITEMS.deerHide, 200, 'Hirschfell verkaufen'],
  [HUNTING_ITEMS.boarMeat, 95, 'Wildschweinfleisch verkaufen'],
  [HUNTING_ITEMS.boarHide, 140, 'Wildschweinfell verkaufen'],
  [HUNTING_ITEMS.coyoteHide, 260, 'Kojotenfell verkaufen'],
];

/** Entity-State-Bag-Schlüssel an Jagdtieren: Gebiets-ID (Client: Boden suchen, freigeben, umherwandern lassen) */
export const HUNT_STATE_KEY = 'ivHunt';
/** Reichweite zum Ausnehmen (m) – Server prüft, Client zeigt den Hinweis */
export const GUT_RANGE = 2.5;
