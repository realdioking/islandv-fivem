import { COMPETITION_CATEGORIES, fishOfItem, formatKg, HUNT_POINTS, SIZE_BANDS, type CompetitionCategory } from '../../shared/competitions';
import type { AnimalKind } from '../../shared/hunting';

/**
 * COMP – Wettbewerbe Angeln und Jagd, reine Logik ohne FiveM/DB (13.12.2026, docs/specs/COMP-angeln-jagd.md):
 * Wertungszeitraum (Woche Mo–So in Serverzeit, im Testserver-Schnellmodus kurze Takte), Messwerte würfeln,
 * Anzeige von Werten, Preisplan je Platz.
 */

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dm = (d: Date) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`;

/** Montag 00:00 (Serverzeit) der Woche von `d` */
export function weekStart(d: Date): Date {
  const day = (d.getDay() + 6) % 7; // Mo = 0 … So = 6
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
}

export interface Period {
  /** Schlüssel in competition_catches.period_key: Woche "YYYY-MM-DD" (Montag), Schnellmodus "YYYY-MM-DD HH:MM" */
  key: string;
  start: Date;
  /** Ende (exklusiv) */
  end: Date;
}

/**
 * Wertungszeitraum zum Zeitpunkt `now`. quickMinutes (nur Testserver-Schnellmodus): Takt in Minuten statt Woche.
 * Die Schlüssel sind lexikografisch nach Zeit sortiert (auch beim Wechsel zwischen beiden Formaten).
 */
export function periodAt(now: Date, quickMinutes: number | null = null): Period {
  if (quickMinutes && quickMinutes > 0) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const minutesOfDay = now.getHours() * 60 + now.getMinutes();
    const slot = Math.floor(minutesOfDay / quickMinutes) * quickMinutes;
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(slot / 60), slot % 60);
    const end = new Date(start.getTime() + quickMinutes * 60_000);
    return { key: `${ymd(start)} ${pad(start.getHours())}:${pad(start.getMinutes())}`, start, end };
  }
  const start = weekStart(now);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
  return { key: ymd(start), start, end };
}

/** "07.12.–13.12.2026" bzw. im Schnellmodus "13.12. 10:20–10:30" */
export function periodLabel(p: Period): string {
  if (p.key.length > 10) return `${dm(p.start)} ${pad(p.start.getHours())}:${pad(p.start.getMinutes())}–${pad(p.end.getHours())}:${pad(p.end.getMinutes())}`;
  const last = new Date(p.end.getFullYear(), p.end.getMonth(), p.end.getDate() - 1);
  return `${dm(p.start)}–${dm(last)}${last.getFullYear()}`;
}

/** Anzeige zu einem gespeicherten Zeitraumschlüssel (Abrechnung nach einem Neustart) */
export function keyLabel(key: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/.exec(key);
  if (!m) return key;
  const start = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0));
  if (m[4] !== undefined) return `${dm(start)} ${m[4]}:${m[5]} (Testtakt)`;
  return periodLabel(periodAt(start));
}

/** Ganze Zahl von–bis (beide einschließlich) */
const between = (a: number, b: number, random: () => number) => a + Math.min(b - a, Math.floor(random() * (b - a + 1)));

/** Gewicht eines Fangs in Gramm; Müll/unbekannt → null */
export function rollFish(itemId: number, random: () => number = Math.random): { species: string; name: string; grams: number } | null {
  const f = fishOfItem(itemId);
  if (!f) return null;
  const [lo, hi] = SIZE_BANDS[f.size]!;
  const frac = lo + random() * (hi - lo);
  const kg = f.species.minKg + frac * (f.species.maxKg - f.species.minKg);
  return { species: f.species.key, name: f.species.name, grams: Math.max(1, Math.round(kg * 1000)) };
}

/** Jagdpunkte für ein ausgenommenes Tier */
export function rollHuntPoints(kind: AnimalKind, random: () => number = Math.random): number {
  const range = HUNT_POINTS[kind];
  return range ? between(range[0], range[1], random) : 0;
}

/** Wert einer Kategorie für die Anzeige */
export function formatValue(category: CompetitionCategory, value: number): string {
  if (category === 'fishBiggest') return formatKg(value);
  if (category === 'fishCount') return `${value} ${value === 1 ? 'Fisch' : 'Fische'}`;
  return `${value} ${value === 1 ? 'Punkt' : COMPETITION_CATEGORIES.huntPoints.unit}`;
}

/** "12.500 $" */
export const dollars = (n: number): string => `${String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} $`;

/**
 * Preisplan: Beträge je Platz (Index 0 = Platz 1). Unter `minParticipants` Teilnehmern gibt es keine Preise;
 * Plätze ohne Teilnehmer und Beträge ≤ 0 entfallen. Liefert [Platz, Betrag] in Platz-Reihenfolge.
 */
export function prizePlan(prizes: readonly number[], participants: number, minParticipants: number): [place: number, amount: number][] {
  if (participants < Math.max(1, minParticipants)) return [];
  const out: [number, number][] = [];
  for (let i = 0; i < prizes.length && i < participants; i++) {
    const amount = Math.round(Number(prizes[i]) || 0);
    if (amount > 0) out.push([i + 1, amount]);
  }
  return out;
}

/** Platz des Charakters in einer sortierten Rangliste (1-basiert) oder null */
export function placeOf<T extends { characterId: number }>(rows: readonly T[], characterId: number): number | null {
  const i = rows.findIndex((r) => r.characterId === characterId);
  return i < 0 ? null : i + 1;
}
