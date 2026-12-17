/**
 * FRAKVERW 17.12.2026 (Betreiber: „die Farbe muss passen“): Fraktionsfarben für /settings, ACP und Discord.
 * Jede Farbe = GTA-Blip-Farbe (Karte, Läden mit Schutzgeld) + Discord-Rollenfarbe (RGB, an die Blip-Farbe angenähert).
 */
export interface FractionColor {
  key: string;
  label: string;
  blip: number;
  rgb: number;
}

export const FRACTION_COLORS: readonly FractionColor[] = [
  { key: 'rot', label: 'Rot', blip: 1, rgb: 0xe03232 },
  { key: 'gruen', label: 'Grün', blip: 2, rgb: 0x72cc72 },
  { key: 'blau', label: 'Hellblau', blip: 3, rgb: 0x5db6e5 },
  { key: 'weiss', label: 'Weiß', blip: 4, rgb: 0xf0f0f0 },
  { key: 'gelb', label: 'Gelb', blip: 5, rgb: 0xeec64e },
  { key: 'pink', label: 'Pink', blip: 8, rgb: 0xe68fc8 },
  { key: 'orange', label: 'Orange', blip: 17, rgb: 0xf0913c },
  { key: 'dunkelgruen', label: 'Dunkelgrün', blip: 25, rgb: 0x4a7a3d },
  { key: 'lila', label: 'Lila', blip: 27, rgb: 0x9a62c0 },
  { key: 'dunkelblau', label: 'Dunkelblau', blip: 38, rgb: 0x2c6db8 },
  { key: 'grau', label: 'Grau', blip: 40, rgb: 0x6a6a6a },
  { key: 'gold', label: 'Gold', blip: 46, rgb: 0xd8b04a },
];

export const colorByKey = (key: string): FractionColor | undefined => FRACTION_COLORS.find((c) => c.key === key);
/** Discord-Farbe einer Blip-Farbe; unbekannte Blip-Farbe → 0 (Discord-Standard, nichts überschreiben) */
export const rgbOfBlip = (blip: number): number => FRACTION_COLORS.find((c) => c.blip === blip)?.rgb ?? 0;
