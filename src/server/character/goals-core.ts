import { weekStart } from '../economy/competitions-core';
import type { AchievementStat } from './achievements';

/**
 * GOALS – Tages-, Wochen- und Gemeinschaftsziele, reine Logik ohne FiveM/DB (14.12.2026,
 * docs/specs/GOALS-tages-wochenziele.md): Zeiträume mit einstellbarer Reset-Stunde (Serverzeit), Messgrößen,
 * gewichtete Zufallsauswahl aus dem Pool (DB-Tabelle goal_pool, ADR-022), Fortschritt.
 *
 * Messgrößen sind ausschließlich Zähler, die die bestehenden Systeme bereits an ihrer Erfolgsstelle melden
 * (trackAchievement in character/achievements.ts). Es gibt keine Messgröße ohne vorhandene Aktivität (z. B. keinen
 * Erzabbau – das System gibt es im Bestand nicht). Ausnahme nur für das Gemeinschaftsziel: `fishKg` liest die
 * Wettbewerbs-Wertungseinträge (competition_catches, Gewicht je Fang) – ebenfalls ohne zweite Zählstelle.
 */

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export type GoalKind = 'daily' | 'weekly';
export const GOAL_KINDS: readonly GoalKind[] = ['daily', 'weekly'];

export interface GoalMetric {
  /** Zähler aus character/achievements.ts; null = eigene Quelle (nur Gemeinschaftsziel) */
  stat: AchievementStat | null;
  /** Kurzname für Befehle (/gemeinschaftsziel setzen <Art> …) */
  alias: string;
  /** Anzeige-Einheit im Fortschritt */
  unit: string;
  /** Standard-Titel, falls der Pool-Eintrag keinen eigenen hat: „Fange 3-mal etwas beim Angeln“ */
  title: (n: number) => string;
  /** Für persönliche Ziele zulässig (fishKg nur gemeinschaftlich) */
  personal: boolean;
}

const de = (n: number) => n.toLocaleString('de-DE');

/** Alle Messgrößen (Schlüssel = Spalte goal_pool.metric / community_goals.metric – nie umbenennen) */
export const GOAL_METRICS = {
  fishCaught: { stat: 'fishCaught', alias: 'fische', unit: 'Fänge', personal: true, title: (n: number) => (n === 1 ? 'Fange etwas beim Angeln' : `Fange ${de(n)}-mal etwas beim Angeln`) },
  routeStops: { stat: 'routeStops', alias: 'auftraege', unit: 'Aufträge', personal: true, title: (n: number) => (n === 1 ? 'Erledige einen Routenjob-Auftrag (Trucker, Lieferung, Bus)' : `Erledige ${de(n)} Routenjob-Aufträge (Trucker, Lieferung, Bus)`) },
  harvests: { stat: 'harvests', alias: 'ernten', unit: 'Ernten', personal: true, title: (n: number) => (n === 1 ? 'Ernte einmal auf den Feldern' : `Ernte ${de(n)}-mal auf den Feldern`) },
  racesFinished: { stat: 'racesFinished', alias: 'rennen', unit: 'Rennen', personal: true, title: (n: number) => (n === 1 ? 'Fahre ein Rennen auf einer Rennstrecke zu Ende' : `Fahre ${de(n)} Rennen auf den Rennstrecken zu Ende`) },
  huntKills: { stat: 'huntKills', alias: 'jagd', unit: 'Tiere', personal: true, title: (n: number) => (n === 1 ? 'Erlege ein Tier mit Jagdschein und nimm es aus' : `Erlege ${de(n)} Tiere mit Jagdschein und nimm sie aus`) },
  paintballKills: { stat: 'paintballKills', alias: 'paintball', unit: 'Treffer', personal: true, title: (n: number) => `Erziele ${de(n)} Treffer-Kills beim Paintball` },
  socialPosts: { stat: 'socialPosts', alias: 'islapic', unit: 'Beiträge', personal: true, title: (n: number) => (n === 1 ? 'Veröffentliche einen Beitrag auf IslaPic' : `Veröffentliche ${de(n)} Beiträge auf IslaPic`) },
  fishKg: { stat: null, alias: 'fischkg', unit: 'kg', personal: false, title: (n: number) => `Fangt gemeinsam ${de(n)} kg Fisch` },
} as const satisfies Record<string, GoalMetric>;
export type GoalMetricKey = keyof typeof GOAL_METRICS;
/** Symbole wie bei den Erfolgen (Font Awesome) */
export const GOAL_ICONS: Readonly<Record<GoalMetricKey, string>> = {
  fishCaught: 'fas fa-fish',
  routeStops: 'fas fa-truck',
  harvests: 'fas fa-seedling',
  racesFinished: 'fas fa-flag-checkered',
  huntKills: 'fas fa-paw',
  paintballKills: 'fas fa-crosshairs',
  socialPosts: 'fas fa-camera',
  fishKg: 'fas fa-weight-hanging',
};
export const isGoalMetric = (v: unknown): v is GoalMetricKey => typeof v === 'string' && Object.prototype.hasOwnProperty.call(GOAL_METRICS, v);
export const metricOfAlias = (alias: string): GoalMetricKey | null => {
  const a = alias.toLowerCase();
  for (const [k, m] of Object.entries(GOAL_METRICS)) if (m.alias === a || k.toLowerCase() === a) return k as GoalMetricKey;
  return null;
};
/** Zähler → Messgröße (für den Zuhörer auf trackAchievement) */
export function metricOfStat(stat: string): GoalMetricKey | null {
  for (const [k, m] of Object.entries(GOAL_METRICS)) if (m.stat === stat) return k as GoalMetricKey;
  return null;
}

/** Größte zulässige Zielmenge (Schutz gegen Tippfehler im Pool/Befehl) */
export const MAX_GOAL_TARGET = 10_000_000;
export const TITLE_MAX = 64;

export interface GoalPeriod {
  kind: GoalKind;
  /** Schlüssel in character_goals.period_key / community_goals.period_key: "D2026-12-14", "W2026-12-14" (Montag), Schnellmodus "D2026-12-14 10:20" */
  key: string;
  start: Date;
  /** Ende (exklusiv) */
  end: Date;
}

/**
 * Zeitraum zum Zeitpunkt `now` (Serverzeit). Tag: von `resetHour` Uhr bis `resetHour` Uhr am Folgetag. Woche: ab Montag
 * `resetHour` Uhr (der Tageszeitraum, in dem `now` liegt, bestimmt die Woche). quickMinutes (nur Testserver-
 * Schnellmodus): kurzer Takt ab Mitternacht statt Tag/Woche. Gleiche Eingabe → gleicher Schlüssel (idempotenter Reset).
 */
export function goalPeriod(kind: GoalKind, now: Date, resetHour: number, quickMinutes: number | null = null): GoalPeriod {
  const prefix = kind === 'daily' ? 'D' : 'W';
  if (quickMinutes && quickMinutes > 0) {
    const minutesOfDay = now.getHours() * 60 + now.getMinutes();
    const slot = Math.floor(minutesOfDay / quickMinutes) * quickMinutes;
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Math.floor(slot / 60), slot % 60);
    return { kind, key: `${prefix}${ymd(start)} ${pad(start.getHours())}:${pad(start.getMinutes())}`, start, end: new Date(start.getTime() + quickMinutes * 60_000) };
  }
  const h = Math.max(0, Math.min(23, Math.trunc(resetHour) || 0));
  let day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (now < new Date(day.getFullYear(), day.getMonth(), day.getDate(), h)) day = new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1);
  if (kind === 'daily') {
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h);
    return { kind, key: `D${ymd(day)}`, start, end: new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1, h) };
  }
  const monday = weekStart(day);
  const start = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate(), h);
  return { kind, key: `W${ymd(monday)}`, start, end: new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7, h) };
}

/** Anzeige "bis Di 04:00" bzw. "bis 21.12. 04:00" */
export function untilLabel(end: Date, now: Date): string {
  const hm = `${pad(end.getHours())}:${pad(end.getMinutes())}`;
  const diff = end.getTime() - now.getTime();
  if (diff <= 26 * 3_600_000) return `bis ${['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][end.getDay()]} ${hm} Uhr`;
  return `bis ${pad(end.getDate())}.${pad(end.getMonth() + 1)}. ${hm} Uhr`;
}

/** Pool-Eintrag (goal_pool) */
export interface PoolEntry {
  id: number;
  kind: GoalKind | 'community';
  metric: GoalMetricKey;
  target: number;
  title: string;
  xp: number;
  weight: number;
}

/** Titel eines Pool-Eintrags (eigener Text oder Standard der Messgröße) */
export const entryTitle = (e: { metric: GoalMetricKey; target: number; title: string }): string => (e.title.trim() ? e.title.trim() : GOAL_METRICS[e.metric].title(e.target));

/**
 * `count` Einträge gewichtet zufällig ziehen, je Messgröße höchstens einer (drei verschiedene Aktivitäten).
 * Einträge mit Gewicht ≤ 0 und ausgeschlossene Messgrößen entfallen. Weniger passende Einträge → weniger Ziele.
 */
export function pickGoals(pool: readonly PoolEntry[], count: number, random: () => number = Math.random, exclude: ReadonlySet<string> = new Set()): PoolEntry[] {
  let left = pool.filter((e) => e.weight > 0 && !exclude.has(e.metric));
  const out: PoolEntry[] = [];
  while (out.length < count && left.length) {
    const total = left.reduce((s, e) => s + e.weight, 0);
    let r = random() * total;
    let pick = left[left.length - 1]!;
    for (const e of left) {
      r -= e.weight;
      if (r < 0) {
        pick = e;
        break;
      }
    }
    out.push(pick);
    left = left.filter((e) => e.metric !== pick.metric);
  }
  return out;
}

/** Fortschritt nach einem Zähler-Ereignis (begrenzt auf das Ziel) */
export const advance = (progress: number, target: number, amount: number): number => Math.min(target, Math.max(0, progress) + Math.max(0, amount));

/** Ganze positive Zahl aus Befehls-/DB-Eingabe oder null */
export function positiveInt(v: unknown, max = MAX_GOAL_TARGET): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v.replace(/\./g, '')) : v;
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= max ? n : null;
}
