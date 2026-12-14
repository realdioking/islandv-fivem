import { addAchievementStateLoader, setAchievementState, type AchievementStat } from '../character/achievements';
import { characterOf, type Character } from '../character/character';
import { db, type Queryable } from '../core/db';
import { dbNum as n } from '../core/db-values';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { ROUTE_EXPERIENCE_TABLE } from '../migrations/v088-route-experience';
import { BUS_JOB, DELIVERY_JOB, TRUCKER_JOB } from './route-jobs-data';

/**
 * HOME2 (14.12.2026, docs/specs/HOME2-haus-umkleide-besichtigung-berufserfahrung.md) – Berufserfahrung der Routenjobs
 * Trucker (7), Lieferfahrer (8), Busfahrer (9), Muster wie economy/farming-skill.ts.
 *
 * - Gezählt werden nur vollständig und gültig abgeschlossene Touren (Aufruf aus economy/route-jobs.ts, das alle
 *   bestehenden Prüfungen – Depot, Fahrzeug, Radius, Mindestzeit, Positionsabtastung – unverändert anwendet):
 *   Trucker = Rundfahrt Hafen → Ziel → Hafen, Lieferfahrer = alle Pakete + Rückkehr zum Depot, Busfahrer = eine
 *   komplette Linienrunde. War ein Abschnitt der Tour ungültig (unplausibler Sprung), zählt die Tour nicht.
 * - Erfahrung je Job getrennt; Stufe 1 ab 0 Touren, Stufen 2–5 ab den Einstellungen (Standard 10/30/75/150 Touren).
 * - Lohnbonus je Stufe (Standard 0/2/4/6/8 %) auf jeden Lohn des Routenjobs, zusätzlich zum Kalender-Jobbonus.
 *   Balancing nur über /settings (Kategorie „Jobs“, ADR-022/031); die Stufe wird aus den Touren berechnet und nie
 *   gespeichert – geänderte Grenzen wirken sofort.
 * - Erfolge (character/achievements.ts, Zustandswert `routeLevel` = höchste erreichte Stufe über alle drei Jobs).
 * - Gespeichert in `character_route_experience` (V088): gesammelt alle 60 s und beim Verlassen, nie je Tour.
 */
const log = createLogger('route-experience');

export const ROUTE_EXP_JOBS: readonly number[] = [TRUCKER_JOB, DELIVERY_JOB, BUS_JOB];
/** Bezeichnung einer Tour je Job (Meldungen, Job-Menü) */
export const TOUR_NAME: Readonly<Record<number, string>> = { [TRUCKER_JOB]: 'Rundfahrt', [DELIVERY_JOB]: 'Liefertour', [BUS_JOB]: 'Linienrunde' };
const JOB_NAME: Readonly<Record<number, string>> = { [TRUCKER_JOB]: 'Trucker', [DELIVERY_JOB]: 'Lieferfahrer', [BUS_JOB]: 'Busfahrer' };

/** Standardwerte (Stufe 1 … 5) */
export const EXP_THRESHOLDS = [0, 10, 30, 75, 150] as const;
export const EXP_BONUS_PERCENT = [0, 2, 4, 6, 8] as const;
export const MAX_EXP_LEVEL = EXP_THRESHOLDS.length;
const SAVE_MS = 60_000;

const CATEGORY = 'Jobs';
const S_LEVEL = [2, 3, 4, 5].map((lvl) =>
  defineSetting({
    key: `jobs.route.expLevel${lvl}Tours`,
    label: `Routenjobs Berufserfahrung: Stufe ${lvl} ab Touren`,
    category: CATEGORY,
    type: 'int',
    default: EXP_THRESHOLDS[lvl - 1]!,
    min: 1,
    max: 100_000,
    ...(lvl > 2 ? { hint: 'kleiner als die Stufe davor → wie die Stufe davor' } : { hint: 'Trucker: Rundfahrt, Lieferfahrer: Tour mit Rückkehr, Bus: Linienrunde' }),
  }),
);
const S_BONUS = [2, 3, 4, 5].map((lvl) =>
  defineSetting({
    key: `jobs.route.expLevel${lvl}BonusPercent`,
    label: `Routenjobs Berufserfahrung: Lohnbonus Stufe ${lvl} (%)`,
    category: CATEGORY,
    type: 'int',
    default: EXP_BONUS_PERCENT[lvl - 1]!,
    min: 0,
    max: 100,
    hint: 'auf jeden Lohn des Routenjobs (ADR-031: Richtwert ≈ 3.000–4.000 $/h ohne Bonus)',
  }),
);

/** aktuelle Stufengrenzen (live, aufsteigend erzwungen) */
export function expThresholds(): number[] {
  const out = [0];
  for (const s of S_LEVEL) out.push(Math.max(out.at(-1)!, s.get()));
  return out;
}
/** Lohnbonus der Stufe als Anteil (0,04 = 4 %) */
export const expBonus = (level: number): number => (level <= 1 ? 0 : S_BONUS[Math.min(level, MAX_EXP_LEVEL) - 2]!.get() / 100);

export function expLevel(tours: number): number {
  const t = expThresholds();
  let level = 1;
  for (let i = 0; i < t.length; i++) if (tours >= t[i]!) level = i + 1;
  return level;
}

const exp = new Map<number, Map<number, number>>(); // Charakter-ID → Job-ID → Touren
const dirty = new Map<number, Set<number>>(); // Charakter-ID → geänderte Jobs

export const toursOf = (c: Character, jobId: number): number => exp.get(c.characterId)?.get(jobId) ?? 0;
export const expLevelOf = (c: Character, jobId: number): number => expLevel(toursOf(c, jobId));
/** Lohnfaktor des Charakters für den Job (1 = kein Bonus) */
export const routePayFactor = (c: Character, jobId: number): number => 1 + expBonus(expLevelOf(c, jobId));

/** höchste Stufe über alle Routenjobs (Erfolge) */
const highestLevel = (jobs: Map<number, number> | undefined): number => {
  let level = 1;
  for (const tours of jobs?.values() ?? []) level = Math.max(level, expLevel(tours));
  return level;
};

/** Text für das Job-Menü (Stufe, Fortschritt, Bonus) */
export function expMenuInfo(c: Character, jobId: number): { title: string; description: string } {
  const tours = toursOf(c, jobId);
  const level = expLevel(tours);
  const next = expThresholds()[level];
  const pct = Math.round(expBonus(level) * 100);
  const name = TOUR_NAME[jobId] ?? 'Tour';
  const progress = next !== undefined ? `${tours} / ${next} Touren bis Stufe ${level + 1}` : `${tours} Touren – Höchststufe`;
  return { title: `Berufserfahrung: Stufe ${level}/${MAX_EXP_LEVEL}`, description: `${progress} · Lohnbonus +${pct} % · gezählt wird jede vollständige ${name}` };
}

/**
 * Eine vollständig und gültig abgeschlossene Tour verbuchen (nur aus route-jobs.ts nach den bestehenden Prüfungen).
 * Meldet Fortschritt bzw. Stufenaufstieg und aktualisiert die Erfolge. Liefert die neue Stufe.
 */
export function recordRouteTour(c: Character, jobId: number): number {
  if (!ROUTE_EXP_JOBS.includes(jobId)) return 1;
  let jobs = exp.get(c.characterId);
  if (!jobs) exp.set(c.characterId, (jobs = new Map()));
  const before = expLevel(jobs.get(jobId) ?? 0);
  const tours = (jobs.get(jobId) ?? 0) + 1;
  jobs.set(jobId, tours);
  let d = dirty.get(c.characterId);
  if (!d) dirty.set(c.characterId, (d = new Set()));
  d.add(jobId);
  const level = expLevel(tours);
  const jobName = JOB_NAME[jobId] ?? 'Routenjob';
  if (level > before) {
    notify(c.player, 'green', 'Berufserfahrung', `${jobName}: Stufe ${level} erreicht! Ab jetzt +${Math.round(expBonus(level) * 100)} % Lohn.`, 10);
    c.player.triggerEvent('sound_play', 'notification', 20, false);
    log.info(`${c.fullName} (#${c.characterId}) ${jobName}: Berufserfahrung Stufe ${level} (${tours} Touren)`);
  } else {
    const next = expThresholds()[level];
    notify(c.player, 'yellow', 'Berufserfahrung', `${TOUR_NAME[jobId] ?? 'Tour'} abgeschlossen (${tours}${next !== undefined ? ` / ${next} bis Stufe ${level + 1}` : ', Höchststufe'}).`);
  }
  setAchievementState(c, 'routeLevel', highestLevel(jobs));
  return level;
}

async function load(c: Character, q: Queryable = db()): Promise<void> {
  const jobs = new Map<number, number>();
  for (const r of await q.query(`SELECT \`job_id\`, \`tours\` FROM \`${ROUTE_EXPERIENCE_TABLE}\` WHERE \`character_id\` = ?`, [c.characterId])) {
    const job = n(r.job_id);
    if (ROUTE_EXP_JOBS.includes(job)) jobs.set(job, Math.max(0, n(r.tours)));
  }
  // Touren, die vor dem Laden schon gezählt wurden (sehr früher Jobstart), nicht verlieren
  for (const [job, tours] of exp.get(c.characterId) ?? []) jobs.set(job, Math.max(jobs.get(job) ?? 0, tours));
  exp.set(c.characterId, jobs);
}

async function save(characterId: number, q: Queryable = db()): Promise<void> {
  const d = dirty.get(characterId);
  const jobs = exp.get(characterId);
  if (!d || !jobs || d.size === 0) return;
  dirty.delete(characterId);
  const rows = [...d].map((job) => [characterId, job, jobs.get(job) ?? 0] as const);
  try {
    // GREATEST: ein paralleler/älterer Speicherlauf setzt den Stand nie zurück
    await q.execute(
      `INSERT INTO \`${ROUTE_EXPERIENCE_TABLE}\` (\`character_id\`, \`job_id\`, \`tours\`) VALUES ${rows.map(() => '(?, ?, ?)').join(', ')} ` +
        'ON DUPLICATE KEY UPDATE `tours` = GREATEST(`tours`, VALUES(`tours`))',
      rows.flat(),
    );
  } catch (e) {
    // beim nächsten Lauf erneut versuchen
    const again = dirty.get(characterId) ?? new Set<number>();
    for (const job of d) again.add(job);
    dirty.set(characterId, again);
    throw e;
  }
}

export async function saveAllRouteExperience(q: Queryable = db()): Promise<void> {
  for (const id of [...dirty.keys()]) await save(id, q).catch((e) => log.error(`Berufserfahrung ${id} speichern`, e));
}

/** Erfolge: höchste Stufe beim Einloggen aus der DB nachziehen (unabhängig von der Ladereihenfolge der Hooks) */
export async function routeAchievementStats(characterId: number, q: Queryable = db()): Promise<[AchievementStat, number][]> {
  const rows = await q.query(`SELECT MAX(\`tours\`) AS \`tours\` FROM \`${ROUTE_EXPERIENCE_TABLE}\` WHERE \`character_id\` = ? AND \`job_id\` IN (?, ?, ?)`, [characterId, ...ROUTE_EXP_JOBS]);
  return [['routeLevel', expLevel(n(rows[0]?.tours))]];
}

let registered = false;
/** Aufruf aus registerRouteJobs (economy/route-jobs.ts) – kein eigener Modul-Eintrag nötig */
export function registerRouteExperience(): void {
  if (registered) return;
  registered = true;
  hooks.characterLoaded.add('routeExperience', async (p) => {
    const c = characterOf(p);
    if (c) await load(c);
  });
  hooks.playerLeaving.add('routeExperience', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    await save(c.characterId).catch((e) => log.error('Berufserfahrung speichern', e));
    exp.delete(c.characterId);
    dirty.delete(c.characterId);
  });
  every('routeExperienceSave', SAVE_MS, () => void saveAllRouteExperience());
  addAchievementStateLoader('routeExperience', (characterId) => routeAchievementStats(characterId));
}

/** Für Tests */
export function setRouteExperience(characterId: number, jobId: number, tours: number): void {
  let jobs = exp.get(characterId);
  if (!jobs) exp.set(characterId, (jobs = new Map()));
  jobs.set(jobId, tours);
}
export function resetRouteExperience(): void {
  exp.clear();
  dirty.clear();
}
export const loadRouteExperienceForTests = load;
export const saveRouteExperienceForTests = save;
