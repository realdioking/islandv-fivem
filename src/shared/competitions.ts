/**
 * COMP – Wettbewerbe Angeln und Jagd (13.12.2026, docs/specs/COMP-angeln-jagd.md) – gemeinsame Daten für Server
 * (economy/competitions*.ts) und Tests. Reine Daten ohne Natives.
 *
 * Der Messwert dient NUR der Wertung (Ranglisten, Preise). Verkaufspreise, Item-IDs und Item-Logik von Angeln
 * (economy/fishing.ts) und Jagd (economy/hunting.ts) bleiben unverändert; Items haben keine Metadaten, der Messwert
 * steht deshalb nur im Wertungseintrag (competition_catches).
 */
import type { AnimalKind } from './hunting';

/** Wertungskategorien */
export const COMPETITION_CATEGORIES = {
  fishBiggest: { label: 'Größter Fisch', short: 'Größter Fisch', kind: 'fish', unit: 'kg' },
  fishCount: { label: 'Meiste Fische', short: 'Meiste Fische', kind: 'fish', unit: 'Fische' },
  huntPoints: { label: 'Beste Jagd', short: 'Jagdpunkte', kind: 'hunt', unit: 'Punkte' },
} as const;
export type CompetitionCategory = keyof typeof COMPETITION_CATEGORIES;
export type CatchKind = 'fish' | 'hunt';
export const CATEGORY_KEYS = Object.keys(COMPETITION_CATEGORIES) as CompetitionCategory[];
export const isCompetitionCategory = (v: unknown): v is CompetitionCategory => typeof v === 'string' && Object.prototype.hasOwnProperty.call(COMPETITION_CATEGORIES, v);

export interface FishSpecies {
  key: string;
  name: string;
  /** Item-IDs [klein, normal, groß] – identisch mit den Fangtabellen in economy/fishing.ts (Test prüft das) */
  items: readonly [number, number, number];
  /** Gewichtsspanne der Art in kg */
  minKg: number;
  maxKg: number;
}

/**
 * Fischarten mit Gewichtsspanne (kg). Werte plausibel gewählt (Festlegung, Betreiber bestätigt): Die Größenklasse
 * des Items (klein/normal/groß) bestimmt den Teilbereich, darin wird zufällig gewürfelt.
 */
export const FISH_SPECIES: readonly FishSpecies[] = [
  { key: 'aal', name: 'Aal', items: [130, 108, 136], minKg: 0.3, maxKg: 3 },
  { key: 'lachs', name: 'Lachs', items: [131, 111, 137], minKg: 1.5, maxKg: 12 },
  { key: 'kugelfisch', name: 'Kugelfisch', items: [132, 112, 138], minKg: 0.2, maxKg: 1.5 },
  { key: 'karpfen', name: 'Karpfen', items: [133, 113, 139], minKg: 1, maxKg: 15 },
  { key: 'brassen', name: 'Brassen', items: [134, 114, 140], minKg: 0.3, maxKg: 4 },
  { key: 'hecht', name: 'Hecht', items: [135, 115, 141], minKg: 1, maxKg: 18 },
  { key: 'blobfisch', name: 'Blobfisch', items: [278, 279, 280], minKg: 0.5, maxKg: 2.5 },
  { key: 'delfin', name: 'Delfin', items: [281, 282, 283], minKg: 60, maxKg: 180 },
  { key: 'forellenbarsch', name: 'Forellenbarsch', items: [284, 285, 286], minKg: 0.5, maxKg: 5 },
  { key: 'laternenfisch', name: 'Laternenfisch', items: [287, 288, 289], minKg: 0.02, maxKg: 0.2 },
  { key: 'tilapia', name: 'Tilapia', items: [290, 291, 292], minKg: 0.3, maxKg: 3 },
  { key: 'oktopus', name: 'Oktopus', items: [293, 294, 295], minKg: 1, maxKg: 15 },
  { key: 'rochen', name: 'Rochen', items: [296, 297, 298], minKg: 5, maxKg: 60 },
  { key: 'seeteufel', name: 'Seeteufel', items: [299, 300, 301], minKg: 2, maxKg: 30 },
  { key: 'seepferd', name: 'Seepferd', items: [302, 303, 304], minKg: 0.01, maxKg: 0.05 },
  { key: 'hai', name: 'Hai', items: [305, 306, 307], minKg: 30, maxKg: 250 },
  { key: 'thunfisch', name: 'Thunfisch', items: [309, 310, 311], minKg: 20, maxKg: 250 },
  { key: 'schildkroete', name: 'Schildkröte', items: [312, 313, 314], minKg: 20, maxKg: 150 },
];

/** Teilbereich der Gewichtsspanne je Größenklasse (Anteil 0–1, Klassen überlappen leicht) */
export const SIZE_BANDS: readonly (readonly [number, number])[] = [
  [0, 0.35], // klein
  [0.3, 0.75], // normal
  [0.7, 1], // groß
];

const fishByItem = new Map<number, { species: FishSpecies; size: 0 | 1 | 2 }>();
for (const s of FISH_SPECIES) s.items.forEach((id, i) => fishByItem.set(id, { species: s, size: i as 0 | 1 | 2 }));
/** Art und Größenklasse zu einem Fang-Item; Müll (Algen, Schuh, Schrott) → undefined */
export const fishOfItem = (itemId: number) => fishByItem.get(itemId);

/** Jagdpunkte je Tierart (ganze Zahl von–bis, beide einschließlich). Seltenere Tiere geben mehr Punkte. */
export const HUNT_POINTS: Readonly<Record<AnimalKind, readonly [number, number]>> = {
  deer: [8, 16],
  boar: [10, 18],
  coyote: [12, 20],
};

/** Gramm → "4,32 kg" */
export function formatKg(grams: number): string {
  const kg = Math.max(0, grams) / 1000;
  const digits = kg < 1 ? 3 : 2;
  return `${kg.toFixed(digits).replace('.', ',')} kg`;
}
