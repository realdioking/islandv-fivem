import type { Queryable } from '../core/db';
import { GODMODE_RULES, HEADSHOT_RULES } from './combat';
import { ECONOMY_RULES } from './economy';
import { MOVE_RULES } from './movement';
import { DETECTOR_LABEL } from './strikes';
import { RETENTION } from '../core/log-retention';

/**
 * Anti-Cheat-Auswertung (/acstats, 12.12.2026): Grundlage, um die Schwellen nach den ersten Live-Tagen nachzujustieren.
 *
 * Quelle ist `ac_detection` (jede Erkennung mit Prüfung, Stufe, Text, bestätigt). Je Prüfung: Treffer, betroffene
 * Accounts, Anteil an allen aktiven Accounts (eindeutige Logins in `log_login` im Zeitraum), Stufen, bestätigte Treffer
 * und – wo der Messwert im Text steht – wie weit der Messwert über der AKTUELLEN Schwelle lag (1,0 = genau auf der
 * Schwelle). Daraus entstehen Vorschläge; geändert wird nichts (das bleibt /acset vorbehalten).
 */

/** Messwert relativ zur aktuellen Schwelle (≥ 1 = ausgelöst) oder null, wenn der Text keinen Messwert enthält */
export function measureRatio(detector: string, details: string): number | null {
  const num = (s: string | undefined) => Number(String(s ?? '').replace(',', '.'));
  let m: RegExpExecArray | null;
  switch (detector) {
    case 'teleport':
      if ((m = /^(\d+) m in ([\d.,]+) s zu Fuß/.exec(details))) return num(m[1]) / (MOVE_RULES.footSpeed * num(m[2]) + MOVE_RULES.footSlack);
      if ((m = /^(\d+) m in ([\d.,]+) s im Fahrzeug \((\w+)\)/.exec(details))) {
        const air = m[3] === 'plane' || m[3] === 'heli';
        return num(m[1]) / ((air ? MOVE_RULES.aircraftSpeed : MOVE_RULES.vehicleSpeed) * num(m[2]) + MOVE_RULES.vehicleSlack);
      }
      return null;
    case 'speedhack':
      return (m = /^([\d.,]+) m\/s zu Fuß/.exec(details)) ? num(m[1]) / MOVE_RULES.speedhack : null;
    case 'noclip':
      return (m = /^steigt zu Fuß ([\d.,]+) m\/s/.exec(details)) ? num(m[1]) / MOVE_RULES.noclipClimb : null;
    case 'headshot_ratio':
      return (m = /^(\d+) % Kopftreffer/.exec(details)) ? num(m[1]) / (HEADSHOT_RULES.softRatio * 100) : null;
    case 'godmode_damage':
      return (m = /^(\d+)× Treffer ohne Lebensverlust/.exec(details)) ? num(m[1]) / GODMODE_RULES.misses : null;
    case 'economy_money':
      return (m = /^\$(\d+) in /.exec(details)) ? num(m[1]) / ECONOMY_RULES.moneyNotice : null;
    case 'economy_items':
      return (m = /^(\d+) Items in /.exec(details)) ? num(m[1]) / ECONOMY_RULES.itemNotice : null;
    case 'cpp_speed': {
      // „3.9 s statt mindestens 5.0 s …“ – je kürzer, desto deutlicher
      m = /^([\d.,]+) s statt mindestens ([\d.,]+) s/.exec(details);
      return m && num(m[1]) > 0 ? num(m[2]) / num(m[1]) : null;
    }
    default:
      return null;
  }
}

/** Welche /acset-Schlüssel eine Prüfung steuern (für die Vorschläge) */
export const DETECTOR_SETTINGS: Readonly<Record<string, string>> = {
  teleport: 'move_foot_speed / move_foot_slack / move_vehicle_speed / move_air_speed / move_vehicle_slack',
  speedhack: 'move_speedhack / move_speedhack_streak',
  noclip: 'move_noclip_climb / move_noclip_streak',
  health: 'move_health_streak',
  godmode: 'move_godmode_streak',
  aimbot: 'aimbot_victims / aimbot_distance',
  godmode_damage: 'godmode_misses / godmode_min_damage',
  headshot_ratio: 'headshot_min_hits / headshot_soft / headshot_strong',
  economy_money: 'economy_money',
  economy_items: 'economy_items',
};

export interface DetectionRow {
  account_id: number;
  detector: string;
  severity: string;
  details: string;
  confirmed: number;
}

export interface DetectorStats {
  detector: string;
  label: string;
  hits: number;
  accounts: number;
  /** Anteil der aktiven Accounts (0–1) oder null, wenn unbekannt */
  share: number | null;
  confirmed: number;
  bySeverity: Record<string, number>;
  /** Anteil der Treffer des auffälligsten Accounts */
  topAccountShare: number;
  measured: number;
  median: number | null;
  p90: number | null;
  suggestions: string[];
}

export interface AcStatsReport {
  days: number;
  /** Hinweis zur Datengrundlage */
  note?: string;
  activeAccounts: number;
  totalHits: number;
  detectors: DetectorStats[];
}

const pct = (x: number) => `${Math.round(x * 100)} %`;
const fx = (x: number) => x.toFixed(2).replace('.', ',');

function quantile(sorted: readonly number[], q: number): number | null {
  if (sorted.length === 0) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[i]!;
}

/** Grenzen der Vorschläge */
export const STATS_LIMITS = {
  /** ab diesem Anteil aktiver Accounts: vermutlich zu scharf */
  tooSharpShare: 0.2,
  /** ab diesem Anteil: beobachten */
  watchShare: 0.05,
  /** Mindestzahl betroffener Accounts für Anteils-Aussagen */
  minAccounts: 3,
  /** Median höchstens so weit über der Schwelle → viele knappe Treffer */
  closeMedian: 1.25,
  minMeasured: 5,
  /** ein Account stellt mindestens diesen Anteil der Treffer */
  singleAccountShare: 0.8,
  minHitsSingle: 5,
};

/** Reine Auswertung (getestet) */
export function analyze(rows: readonly DetectionRow[], activeAccounts: number, days: number): AcStatsReport {
  const groups = new Map<string, DetectionRow[]>();
  for (const r of rows) groups.set(r.detector, [...(groups.get(r.detector) ?? []), r]);
  const L = STATS_LIMITS;
  const detectors: DetectorStats[] = [];
  for (const [detector, list] of groups) {
    const perAccount = new Map<number, number>();
    const bySeverity: Record<string, number> = {};
    let confirmed = 0;
    const ratios: number[] = [];
    for (const r of list) {
      perAccount.set(Number(r.account_id), (perAccount.get(Number(r.account_id)) ?? 0) + 1);
      bySeverity[r.severity] = (bySeverity[r.severity] ?? 0) + 1;
      if (Number(r.confirmed) === 1) confirmed++;
      const ratio = measureRatio(detector, String(r.details));
      if (ratio !== null && Number.isFinite(ratio)) ratios.push(ratio);
    }
    ratios.sort((a, b) => a - b);
    const accounts = perAccount.size;
    const share = activeAccounts > 0 ? Math.min(1, accounts / activeAccounts) : null;
    const topAccountShare = Math.max(...perAccount.values()) / list.length;
    const median = quantile(ratios, 0.5);
    const p90 = quantile(ratios, 0.9);
    const keys = DETECTOR_SETTINGS[detector];
    const setting = keys ? ` (/acset ${keys})` : '';
    const suggestions: string[] = [];
    if (share !== null && accounts >= L.minAccounts && share >= L.tooSharpShare) {
      suggestions.push(`löst bei ${pct(share)} aller aktiven Spieler aus → vermutlich zu scharf${setting}`);
    } else if (share !== null && accounts >= L.minAccounts && share >= L.watchShare) {
      suggestions.push(`löst bei ${pct(share)} der aktiven Spieler aus → beobachten${setting}`);
    }
    if (median !== null && ratios.length >= L.minMeasured && median < L.closeMedian) {
      suggestions.push(`Messwerte im Median nur ${fx(median)}× der Schwelle → viele knappe Treffer, Fehlalarme wahrscheinlich; Schwelle leicht anheben prüfen${setting}`);
    }
    if (list.length >= L.minHitsSingle && accounts > 0 && topAccountShare >= L.singleAccountShare) {
      suggestions.push(`${pct(topAccountShare)} der Treffer von einem Account → eher Einzelfall (/acinfo) als Schwelle`);
    }
    detectors.push({
      detector,
      label: DETECTOR_LABEL[detector] ?? detector,
      hits: list.length,
      accounts,
      share,
      confirmed,
      bySeverity,
      topAccountShare,
      measured: ratios.length,
      median,
      p90,
      suggestions,
    });
  }
  detectors.sort((a, b) => b.accounts - a.accounts || b.hits - a.hits);
  return { days, activeAccounts, totalHits: rows.length, detectors };
}

/** Daten laden und auswerten */
export async function loadAcStats(q: Queryable, days: number): Promise<AcStatsReport> {
  const rows = await q.query<DetectionRow & Record<string, unknown>>(
    'SELECT `account_id`, `detector`, `severity`, `details`, `confirmed` FROM `ac_detection` WHERE `created_at` >= (NOW() - INTERVAL ? DAY)',
    [days],
  );
  const active = await q.query<{ n: number }>('SELECT COUNT(DISTINCT `name`) AS `n` FROM `log_login` WHERE `loggedIn` = 1 AND `time` >= (NOW() - INTERVAL ? DAY)', [days]);
  const report = analyze(rows, Number(active[0]?.n ?? 0), days);
  const kept = RETENTION.support.get();
  if (days > kept) report.note = `Aktive Accounts nur aus den letzten ${kept} Tagen (Aufbewahrung log_login) – Anteile wirken dadurch höher.`;
  return report;
}

/** Textzeilen für Chat und Konsole */
export function formatAcStats(r: AcStatsReport): string[] {
  const head = `Anti-Cheat letzte ${r.days} Tage: ${r.totalHits} Erkennungen, ${r.activeAccounts > 0 ? `${r.activeAccounts} aktive Accounts` : 'aktive Accounts unbekannt (log_login leer)'}.`;
  const lines = r.note ? [head, r.note] : [head];
  if (r.detectors.length === 0) return [...lines, 'Keine Erkennungen im Zeitraum.'];
  for (const d of r.detectors) {
    const sev = Object.entries(d.bySeverity)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ');
    const share = d.share === null ? '' : ` (${pct(d.share)})`;
    const meas = d.median === null ? 'kein Messwert im Text' : `Messwert/Schwelle Median ${fx(d.median)}, 90 % ≤ ${fx(d.p90!)} (n=${d.measured})`;
    lines.push(`${d.label}: ${d.hits} Treffer, ${d.accounts} Spieler${share}, bestätigt ${d.confirmed}; ${sev}; ${meas}.`);
    for (const s of d.suggestions) lines.push(`  → ${s}`);
  }
  return lines;
}
