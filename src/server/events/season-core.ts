import { CATEGORY_KEYS } from '../../shared/competitions';
import { parseDbDate } from '../../shared/datetime';
import type { SeasonInfo } from './calendar-core';

/**
 * SEASON – Saison-Wertung für Rennen und Wettbewerbe, reine Logik ohne FiveM/DB (14.12.2026, Betreiberwunsch;
 * Spezifikation docs/specs/SEASON-wertung.md).
 *
 * Einheitliche Saison-Quelle ist der Kalender (events/calendar.ts `currentSeason()`): Name, erster und letzter Tag
 * (einschließlich, Serverzeit). Hier wird daraus das Wertungsfenster [from, to) gebildet und die Renn-Gesamtwertung
 * (Punkte je Platz und Strecke) berechnet.
 */

const pad = (n: number) => String(n).padStart(2, '0');
const dmy = (d: Date) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;

/** Wertungsfenster einer Saison */
export interface SeasonWindow {
  id: number;
  name: string;
  /** erster Tag 00:00 (Serverzeit) */
  from: Date;
  /** Tag nach dem letzten Tag 00:00 (exklusiv) */
  to: Date;
  /** „01.12.2026 – 31.12.2026“ */
  label: string;
}

/** Fenster aus erstem und letztem Tag (beide 00:00); ungültig (Ende vor Beginn) → null */
export function windowOf(id: number, name: string, first: Date, last: Date): SeasonWindow | null {
  const from = new Date(first.getFullYear(), first.getMonth(), first.getDate());
  const lastDay = new Date(last.getFullYear(), last.getMonth(), last.getDate());
  if (lastDay < from) return null;
  const to = new Date(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate() + 1);
  return { id, name, from, to, label: `${dmy(from)} – ${dmy(lastDay)}` };
}

/** Fenster der laufenden Kalender-Saison (`currentSeason()` liefert "YYYY-MM-DD") */
export function windowOfInfo(s: SeasonInfo | null): SeasonWindow | null {
  if (!s) return null;
  const first = parseDbDate(s.start);
  const last = parseDbDate(s.end);
  return first && last ? windowOf(s.id, s.name, first, last) : null;
}

/** Liegt `t` im Fenster? */
export const inWindow = (w: SeasonWindow, t: Date): boolean => t >= w.from && t < w.to;

/* ---------- Rennen ---------- */
/** Beste gültige Zeit eines Fahrers auf einer Strecke in der Saison (eine Zeile je Strecke und Charakter) */
export interface TrackTimeRow {
  trackId: number;
  trackName: string;
  characterId: number;
  name: string;
  /** beste Zeit in ms */
  best: number;
}
export interface TrackBoard {
  trackId: number;
  trackName: string;
  /** alle Fahrer, schnellste zuerst (Gleichstand: kleinere Charakter-ID – wie die Bestzeitenlisten in races.ts) */
  rows: { characterId: number; name: string; ms: number }[];
}

/** Ranglisten je Strecke aus den Bestzeiten (nach Streckenname sortiert) */
export function trackBoards(rows: readonly TrackTimeRow[]): TrackBoard[] {
  const by = new Map<number, TrackBoard>();
  for (const r of rows) {
    if (!(r.best > 0) || !Number.isFinite(r.best)) continue;
    let b = by.get(r.trackId);
    if (!b) by.set(r.trackId, (b = { trackId: r.trackId, trackName: r.trackName, rows: [] }));
    const prev = b.rows.find((x) => x.characterId === r.characterId);
    if (prev) prev.ms = Math.min(prev.ms, r.best);
    else b.rows.push({ characterId: r.characterId, name: r.name, ms: r.best });
  }
  for (const b of by.values()) b.rows.sort((a, c) => a.ms - c.ms || a.characterId - c.characterId);
  return [...by.values()].sort((a, b) => a.trackName.localeCompare(b.trackName, 'de') || a.trackId - b.trackId);
}

export interface Standing {
  characterId: number;
  name: string;
  points: number;
  /** Streckensiege (Platz 1) */
  wins: number;
  /** Plätze 1–3 */
  podiums: number;
  /** Strecken mit gewerteter Zeit */
  tracks: number;
}

/** Punkte je Platz bereinigen: ganze Zahlen ≥ 0 */
export const cleanPoints = (points: readonly number[]): number[] => points.map((p) => Math.max(0, Math.round(Number(p) || 0)));

/**
 * Gesamtwertung: je Strecke erhält Platz i die Punkte points[i - 1] (Plätze ohne Punkte zählen nicht). Sortierung:
 * Punkte, dann Siege, dann Podestplätze, dann kleinere Charakter-ID. Fahrer ohne Punkte erscheinen nicht.
 */
export function raceStandings(boards: readonly TrackBoard[], points: readonly number[]): Standing[] {
  const pts = cleanPoints(points);
  const by = new Map<number, Standing>();
  for (const b of boards) {
    b.rows.forEach((r, i) => {
      const p = pts[i] ?? 0;
      if (p <= 0) return;
      let s = by.get(r.characterId);
      if (!s) by.set(r.characterId, (s = { characterId: r.characterId, name: r.name, points: 0, wins: 0, podiums: 0, tracks: 0 }));
      s.points += p;
      s.tracks++;
      if (i === 0) s.wins++;
      if (i < 3) s.podiums++;
    });
  }
  return [...by.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums || a.characterId - b.characterId);
}

/** „25 · 18 · 15 …“ (nur Plätze mit Punkten) */
export function pointsText(points: readonly number[]): string {
  const pts = cleanPoints(points);
  let last = pts.length;
  while (last > 0 && pts[last - 1]! <= 0) last--;
  return pts.slice(0, last).join(' · ');
}

/** Anzeige Punkte */
export const pointsLabel = (p: number): string => `${p} ${p === 1 ? 'Punkt' : 'Punkte'}`;

/* ---------- Gespeicherte Ergebnisse ---------- */
/** Ergebnistafeln: Renn-Gesamtwertung, je Strecke, je Wettbewerbskategorie */
export const RACE_TOTAL_BOARD = 'race';
export const trackBoardKey = (trackId: number): string => `track:${trackId}`;
export const compBoardKey = (category: string): string => `comp:${category}`;
export const boardKind = (key: string): 'race' | 'comp' | null => (key === RACE_TOTAL_BOARD || key.startsWith('track:') ? 'race' : key.startsWith('comp:') ? 'comp' : null);

/** Reihenfolge der Tafeln in der Anzeige: Gesamtwertung, Strecken (nach Name), Wettbewerbe (Reihenfolge der Kategorien) */
export function boardOrder(a: { key: string; label: string }, b: { key: string; label: string }): number {
  const rank = (k: string) => (k === RACE_TOTAL_BOARD ? 0 : k.startsWith('track:') ? 1 : 2);
  const comp = (k: string) => {
    const i = (CATEGORY_KEYS as readonly string[]).indexOf(k.slice(5));
    return i < 0 ? CATEGORY_KEYS.length : i;
  };
  const r = rank(a.key) - rank(b.key);
  if (r !== 0) return r;
  if (rank(a.key) === 2) return comp(a.key) - comp(b.key) || a.key.localeCompare(b.key);
  return a.label.localeCompare(b.label, 'de') || a.key.localeCompare(b.key);
}
