/**
 * Netzwerkformat für weltweite Blips und Marker (Ersatz für NAPI.Blip.CreateBlip / NAPI.Marker.CreateMarker,
 * die in RAGE serverseitig für alle Spieler existierten). Der Server führt die Liste, die Clients zeichnen.
 */
/** Blip-Kategorien (Handy → Einstellungen → Blips, Betreiberwunsch 12.12.2026) */
export const BLIP_CATEGORIES = {
  farming: 'Farming & Jobs',
  shops: 'Läden',
  fuel: 'Tankstellen',
  garages: 'Garagen',
  dealers: 'Autohäuser',
  tuning: 'Tuning',
  style: 'Kleidung, Friseur & Tattoo',
  // Betreiberwunsch 13.12.2026 (nächster Geldautomat): clientseitiger Einzel-Blip (client/modules/economy.ts)
  atm: 'Nächster Geldautomat',
  other: 'Sonstiges',
} as const;
export type BlipCategory = keyof typeof BLIP_CATEGORIES;

export interface WorldBlip {
  id: number;
  kind: 'blip';
  sprite: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  color: number;
  name: string;
  alpha: number;
  shortRange: boolean;
  /** Kategorie für die Blip-Einstellungen im Handy (Spieler blendet Kategorien aus) */
  category: BlipCategory;
}

export interface WorldMarker {
  id: number;
  kind: 'marker';
  type: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  r: number;
  g: number;
  b: number;
  a: number;
  /** Zeichenabstand in Metern */
  drawDistance: number;
}

export type WorldItem = WorldBlip | WorldMarker;
