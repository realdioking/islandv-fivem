import { arg } from '../../shared/validation';
import { toDbDateTime, parseDbDate } from '../../shared/datetime';
import { command } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { quickOverride, quickTest } from '../core/tuning';
import { PAYDAY_SETTINGS } from '../economy/payday';
import { checkStateAchievements, onAchievementProgress, trackAchievement, trackAchievementById } from './achievements';
import { characterOf, characters, type Character } from './character';
import {
  advance,
  entryTitle,
  GOAL_ICONS,
  GOAL_KINDS,
  GOAL_METRICS,
  goalPeriod,
  isGoalMetric,
  metricOfStat,
  pickGoals,
  untilLabel,
  type GoalKind,
  type GoalMetricKey,
  type GoalPeriod,
  type PoolEntry,
} from './goals-core';

/**
 * GOALS – Tages- und Wochenziele je Charakter (14.12.2026, Betreiberwunsch; docs/specs/GOALS-tages-wochenziele.md).
 *
 * - Je Charakter täglich und wöchentlich (Einstellung, Standard je 3) zufällige Ziele aus dem Pool `goal_pool`
 *   (DB, ADR-022), je Zeitraum verschiedene Aktivitäten. Zuteilung beim Einloggen bzw. beim Zeitraumwechsel (Reset-Stunde
 *   in Serverzeit, Einstellung) per INSERT IGNORE auf den Primärschlüssel (Charakter, Zeitraum, Platz) und anschließendem
 *   Lesen – wiederholbar, nach einem Neustart oder Doppel-Laden gilt immer, was in der DB steht (idempotenter Reset).
 * - Zählung ausschließlich über die Erfolgsstellen der Systeme (achievements.ts onAchievementProgress) – kein zweiter
 *   Aufruf in Angeln, Routenjobs usw., also keine Doppelzählung und dieselben Bedingungen wie bei den Erfolgen.
 * - Fortschritt im Speicher, gebündelt alle 60 s und beim Verlassen gespeichert (GREATEST – nie ein Rückschritt).
 *   Abschluss sofort und genau einmal: UPDATE … WHERE completed_at IS NULL; nur bei affectedRows = 1 gibt es Meldung,
 *   Erfahrung und den Erfolgszähler. Schlägt das Schreiben fehl, versucht es der 60-s-Lauf erneut.
 * - Belohnung: Erfahrung für die Sozialstufe (Spalte xp im Pool, wie die Payday-Erfahrung inkl. Stufenaufstieg) und die
 *   Erfolge „Zielstrebig“/„Wochenplaner“ usw. KEIN Geld, keine Items (Linie der Erfolge, ACH). Erfahrung abschaltbar.
 * - Ein Ziel je Zeitraum darf getauscht werden (Einstellung), etwa wenn der Jagdschein fehlt.
 * - Anzeige: Profil-App des Handys (Bereich „Ziele“, Event goals_request → smartphone_setGoals) und /ziele.
 */
const log = createLogger('goals');
const CAT = 'Ziele';
const SAVE_MS = 60_000;
const POOL_TTL_MS = 5 * 60_000;
const MAX_PENDING = 500;
const QUICK_DAILY_MIN = 10;
const QUICK_WEEKLY_MIN = 30;
const HEADER: Record<GoalKind, string> = { daily: 'Tagesziel', weekly: 'Wochenziel' };
const LABEL: Record<GoalKind, string> = { daily: 'Tagesziele', weekly: 'Wochenziele' };

/* ---------- Einstellungen (/settings, Kategorie „Ziele“) ---------- */
export const GOAL_SETTINGS = {
  enabled: defineSetting({ key: 'goals.enabled', label: 'Ziele: Tages- und Wochenziele aktiv', category: CAT, type: 'bool', default: true }),
  resetHour: defineSetting({ key: 'goals.resetHour', label: 'Ziele: neue Ziele ab (Uhrzeit, Serverzeit)', category: CAT, type: 'int', default: 4, min: 0, max: 23, hint: 'Wochenziele wechseln montags zu dieser Stunde; gilt ab dem nächsten Wechsel' }),
  dailyCount: defineSetting({ key: 'goals.dailyCount', label: 'Ziele: Anzahl Tagesziele', category: CAT, type: 'int', default: 3, min: 0, max: 5, hint: 'gilt ab dem nächsten Tag' }),
  weeklyCount: defineSetting({ key: 'goals.weeklyCount', label: 'Ziele: Anzahl Wochenziele', category: CAT, type: 'int', default: 3, min: 0, max: 5, hint: 'gilt ab der nächsten Woche' }),
  xpReward: defineSetting({ key: 'goals.xpReward', label: 'Ziele: Erfahrung (Sozialstufe) laut Pool vergeben', category: CAT, type: 'bool', default: true, hint: 'aus = nur Meldung und Erfolge' }),
  rerolls: defineSetting({ key: 'goals.rerolls', label: 'Ziele: tauschbare Ziele je Tag bzw. Woche', category: CAT, type: 'int', default: 1, min: 0, max: 5 }),
};
const S = GOAL_SETTINGS;
quickOverride('Ziele: Tageszeitraum (Minuten)', '1 Tag', QUICK_DAILY_MIN);
quickOverride('Ziele: Wochenzeitraum (Minuten)', '1 Woche', QUICK_WEEKLY_MIN);

let clock: () => Date = () => new Date();
let random: () => number = Math.random;

/** Aktueller Zeitraum (Schnellmodus: kurze Takte) – auch für das Gemeinschaftsziel (Woche) */
export function currentGoalPeriod(kind: GoalKind, t: Date = clock()): GoalPeriod {
  return goalPeriod(kind, t, S.resetHour.get(), quickTest() ? (kind === 'daily' ? QUICK_DAILY_MIN : QUICK_WEEKLY_MIN) : null);
}
const countOf = (kind: GoalKind) => (kind === 'daily' ? S.dailyCount.get() : S.weeklyCount.get());

/* ---------- Pool (goal_pool, gecacht) ---------- */
let poolCache: { at: number; rows: PoolEntry[] } | null = null;

export async function loadGoalPool(q: Queryable = db()): Promise<PoolEntry[]> {
  const rows = await q.query('SELECT `id`, `kind`, `metric`, `target`, `title`, `xp`, `weight` FROM `goal_pool` WHERE `enabled` = 1');
  const out: PoolEntry[] = [];
  for (const r of rows) {
    const kind = String(r.kind);
    const metric = String(r.metric);
    const target = Number(r.target);
    if ((kind !== 'daily' && kind !== 'weekly' && kind !== 'community') || !isGoalMetric(metric) || !Number.isInteger(target) || target < 1) {
      log.warn(`Pool-Eintrag #${String(r.id)} ungültig (${kind}/${metric}/${String(r.target)}) – übersprungen`);
      continue;
    }
    if (kind !== 'community' && !GOAL_METRICS[metric].personal) {
      log.warn(`Pool-Eintrag #${String(r.id)}: ${metric} gibt es nur als Gemeinschaftsziel – übersprungen`);
      continue;
    }
    out.push({ id: Number(r.id), kind, metric, target, title: String(r.title ?? ''), xp: Math.max(0, Math.trunc(Number(r.xp) || 0)), weight: Math.max(0, Math.trunc(Number(r.weight) || 0)) });
  }
  poolCache = { at: Date.now(), rows: out };
  return out;
}
/** Pool mit 5-min-Zwischenspeicher (Änderungen in goal_pool wirken ohne Neustart) */
export async function goalPool(q: Queryable = db()): Promise<PoolEntry[]> {
  if (poolCache && Date.now() - poolCache.at < POOL_TTL_MS) return poolCache.rows;
  return loadGoalPool(q);
}

/* ---------- Zustand je Charakter ---------- */
export interface GoalRow {
  slot: number;
  poolId: number;
  metric: GoalMetricKey;
  target: number;
  title: string;
  xp: number;
  progress: number;
  rerolled: boolean;
  completedAt: Date | null;
  dirty: boolean;
  claiming: boolean;
}
interface PeriodState {
  period: GoalPeriod;
  rows: GoalRow[];
}
interface State {
  characterId: number;
  periods: Partial<Record<GoalKind, PeriodState>>;
  /** Ereignisse während Laden/Zeitraumwechsel – danach angewendet */
  pending: [GoalMetricKey, number][];
  refreshing: Promise<void> | null;
}
const states = new Map<number, State>();

/** Arbeit je Charakter nacheinander (Laden, Abschluss, Speichern, Verlassen) */
const chains = new Map<number, Promise<void>>();
function inChain(characterId: number, label: string, fn: () => Promise<void>): Promise<void> {
  const prev = chains.get(characterId) ?? Promise.resolve();
  const next = prev.then(fn).catch((err: unknown) => log.error(label, err));
  chains.set(characterId, next);
  void next.then(() => {
    if (chains.get(characterId) === next) chains.delete(characterId);
  });
  return next;
}

const onlineById = (characterId: number): Character | undefined => {
  for (const c of characters.values()) if (c.characterId === characterId && c.loaded) return c;
  return undefined;
};

async function readRows(characterId: number, key: string, q: Queryable): Promise<GoalRow[]> {
  const rows = await q.query(
    'SELECT `slot`, `pool_id`, `metric`, `target`, `title`, `xp`, `progress`, `rerolled`, `completed_at` FROM `character_goals` WHERE `character_id` = ? AND `period_key` = ? ORDER BY `slot`',
    [characterId, key],
  );
  const out: GoalRow[] = [];
  for (const r of rows) {
    const metric = String(r.metric);
    if (!isGoalMetric(metric)) continue; // Messgröße entfernt: Zeile bleibt unangetastet in der DB
    const target = Math.max(1, Math.trunc(Number(r.target) || 1));
    const completedAt = parseDbDate(r.completed_at);
    out.push({
      slot: Number(r.slot),
      poolId: Number(r.pool_id),
      metric,
      target,
      title: String(r.title ?? ''),
      xp: Math.max(0, Math.trunc(Number(r.xp) || 0)),
      progress: completedAt ? target : Math.max(0, Math.min(target, Math.trunc(Number(r.progress) || 0))),
      rerolled: Number(r.rerolled) === 1,
      completedAt,
      dirty: false,
      claiming: false,
    });
  }
  return out;
}

/**
 * Ziele eines Zeitraums sicherstellen: vorhandene lesen, sonst ziehen und per INSERT IGNORE eintragen, danach erneut lesen
 * (bei gleichzeitigem Zuteilen gewinnt die zuerst geschriebene Zuteilung – nie doppelt, nie gemischt).
 */
export async function ensurePeriod(characterId: number, period: GoalPeriod, q: Queryable = db()): Promise<GoalRow[]> {
  let rows = await readRows(characterId, period.key, q);
  if (rows.length > 0) return rows;
  const count = countOf(period.kind);
  if (count <= 0) return [];
  const picks = pickGoals((await goalPool(q)).filter((e) => e.kind === period.kind), count, random);
  if (!picks.length) return [];
  await q.execute(
    `INSERT IGNORE INTO \`character_goals\` (\`character_id\`, \`period_key\`, \`slot\`, \`pool_id\`, \`metric\`, \`target\`, \`title\`, \`xp\`) VALUES ${picks.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
    picks.flatMap((e, i) => [characterId, period.key, i, e.id, e.metric, e.target, entryTitle(e).slice(0, 64), Math.min(255, e.xp)]),
  );
  rows = await readRows(characterId, period.key, q);
  return rows;
}

/** Dauerhafte Fortschritte eines Charakters schreiben (eine Anweisung) */
async function saveRows(st: State, q: Queryable): Promise<number> {
  const changed: [string, GoalRow][] = [];
  for (const ps of Object.values(st.periods)) for (const r of ps.rows) if (r.dirty) changed.push([ps.period.key, r]);
  if (!changed.length) return 0;
  for (const [, r] of changed) r.dirty = false;
  try {
    await q.execute(
      `INSERT INTO \`character_goals\` (\`character_id\`, \`period_key\`, \`slot\`, \`pool_id\`, \`metric\`, \`target\`, \`title\`, \`xp\`, \`progress\`) VALUES ${changed.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}
       ON DUPLICATE KEY UPDATE \`progress\` = GREATEST(\`progress\`, VALUES(\`progress\`))`,
      changed.flatMap(([key, r]) => [st.characterId, key, r.slot, r.poolId, r.metric, r.target, r.title, r.xp, r.progress]),
    );
  } catch (err) {
    for (const [, r] of changed) r.dirty = true;
    throw err;
  }
  return changed.length;
}

/** Zeiträume laden bzw. nach einem Wechsel neu zuteilen; danach aufgelaufene Ereignisse anwenden */
function refresh(st: State, q: Queryable = db()): Promise<void> {
  if (st.refreshing) return st.refreshing;
  const run = inChain(st.characterId, `Ziele von Charakter ${st.characterId} nicht geladen`, async () => {
    const t = clock();
    for (const kind of GOAL_KINDS) {
      const period = currentGoalPeriod(kind, t);
      const old = st.periods[kind];
      if (old && old.period.key === period.key) continue;
      if (old) await saveRows(st, q).catch((e) => log.error('Ziele vor dem Wechsel speichern', e));
      const rows = await ensurePeriod(st.characterId, period, q);
      st.periods[kind] = { period, rows };
      // Wechsel während des Spielens: kurzer Hinweis (nicht beim Einloggen)
      const c = onlineById(st.characterId);
      if (old && rows.length && c && isConnected(c.player)) notify(c.player, 'yellow', LABEL[kind], `Neue ${LABEL[kind]} sind da – schau in die Profil-App deines Handys.`, 10);
    }
  });
  st.refreshing = run.finally(() => {
    st.refreshing = null;
    if (states.get(st.characterId) !== st) return;
    const pending = st.pending.splice(0);
    for (const [metric, amount] of pending) apply(st, metric, amount);
  });
  return st.refreshing;
}

const isCurrent = (st: State, t: Date): boolean => GOAL_KINDS.every((k) => st.periods[k]?.period.key === currentGoalPeriod(k, t).key);

/** Zähler-Ereignis (über achievements.ts) – nur für geladene Charaktere */
export function handleGoalProgress(characterId: number, stat: string, amount: number): void {
  if (!S.enabled.get()) return;
  const metric = metricOfStat(stat);
  if (!metric || !GOAL_METRICS[metric].personal || !(amount > 0)) return;
  const st = states.get(characterId);
  if (!st) return; // offline: persönliche Ziele zählen nur beim Spielen
  if (st.refreshing || !isCurrent(st, clock())) {
    // bei dauerhaftem DB-Ausfall nicht unbegrenzt sammeln (Zuteilung schlägt fehl, Ereignisse laufen weiter)
    if (st.pending.length < MAX_PENDING) st.pending.push([metric, amount]);
    void refresh(st);
    return;
  }
  apply(st, metric, amount);
}

function apply(st: State, metric: GoalMetricKey, amount: number): void {
  for (const kind of GOAL_KINDS) {
    const ps = st.periods[kind];
    if (!ps) continue;
    for (const r of ps.rows) {
      if (r.metric !== metric || r.completedAt) continue;
      const next = advance(r.progress, r.target, amount);
      if (next !== r.progress) {
        r.progress = next;
        r.dirty = true;
      }
      if (r.progress >= r.target) claim(st, ps, r);
    }
  }
}

/** Abschluss genau einmal (Bedingung in der DB); Belohnung nur bei affectedRows = 1 */
function claim(st: State, ps: PeriodState, r: GoalRow, q: Queryable = db()): Promise<void> {
  if (r.claiming || r.completedAt) return Promise.resolve();
  r.claiming = true;
  return inChain(st.characterId, `Ziel ${ps.period.key}/${r.slot} von Charakter ${st.characterId} nicht abgeschlossen`, async () => {
    try {
      if (r.completedAt) return;
      const t = clock();
      const res = await q.execute(
        'UPDATE `character_goals` SET `progress` = `target`, `completed_at` = ? WHERE `character_id` = ? AND `period_key` = ? AND `slot` = ? AND `completed_at` IS NULL',
        [toDbDateTime(t), st.characterId, ps.period.key, r.slot],
      );
      r.completedAt = t;
      r.dirty = false;
      if (res.affectedRows === 1) reward(st.characterId, ps, r);
      else log.warn(`Ziel ${ps.period.key}/${r.slot} von Charakter ${st.characterId} war bereits abgeschlossen – keine zweite Belohnung`);
    } finally {
      r.claiming = false;
    }
  });
}

/** Erfahrung wie beim Payday (economy/payday.ts gainExp): Aufstieg bei Erfahrung ≥ Wert × Stufe, danach 0 */
export function grantGoalExp(c: Character, xp: number): boolean {
  if (!(xp > 0)) return false;
  c.exp += xp;
  if (PAYDAY_SETTINGS.expPerLevel.get() * c.level <= c.exp) {
    c.exp = 0;
    c.level += 1;
    notify(c.player, 'green', 'Sozialstufe', 'Du hast eine Erhöhung der Sozialstufe bekommen!');
    checkStateAchievements(c);
    void hooks.characterLevelUp.run(c.player);
    return true;
  }
  return false;
}

function reward(characterId: number, ps: PeriodState, r: GoalRow): void {
  const kind = ps.period.kind;
  const stat = kind === 'daily' ? 'dailyGoals' : 'weeklyGoals';
  const c = onlineById(characterId);
  const xp = S.xpReward.get() ? r.xp : 0;
  log.info(`Charakter ${characterId}: ${HEADER[kind]} „${r.title}“ (${ps.period.key}) erledigt${xp ? `, +${xp} Erfahrung` : ''}`);
  if (!c) {
    // Verlassen wartet auf die Kette – hierher nur bei einem Ladefehler; Erfolg trotzdem zählen, Erfahrung entfällt
    void trackAchievementById(characterId, stat);
    return;
  }
  if (xp) grantGoalExp(c, xp);
  if (isConnected(c.player)) {
    notify(c.player, 'green', `${HEADER[kind]} geschafft`, `${r.title}${xp ? ` – +${xp} Erfahrung für die Sozialstufe` : ''}.`, 10);
    if (ps.rows.every((x) => x.completedAt)) notify(c.player, 'green', LABEL[kind], kind === 'daily' ? 'Alle Tagesziele erledigt – morgen gibt es neue!' : 'Alle Wochenziele erledigt – stark!', 10);
    c.player.triggerEvent('sound_play', 'notification', 20, false);
  }
  trackAchievement(c, stat);
}

/** Speicherlauf: geänderte Fortschritte schreiben, liegengebliebene Abschlüsse erneut versuchen, Zeitraumwechsel */
export async function saveAllGoals(q: Queryable = db()): Promise<void> {
  const t = clock();
  for (const st of [...states.values()]) {
    await inChain(st.characterId, `Ziele von Charakter ${st.characterId} nicht gespeichert`, () => saveRows(st, q).then(() => undefined));
    for (const ps of Object.values(st.periods)) for (const r of ps.rows) if (!r.completedAt && r.progress >= r.target) void claim(st, ps, r, q);
    if (!st.refreshing && !isCurrent(st, t)) void refresh(st, q);
  }
}

/* ---------- Laden / Verlassen ---------- */
export function loadGoalsOnLogin(characterId: number, q: Queryable = db()): Promise<void> {
  const old = states.get(characterId);
  const st: State = { characterId, periods: {}, pending: old ? old.pending.splice(0) : [], refreshing: null };
  states.set(characterId, st);
  if (old) void inChain(characterId, 'Ziele vor dem Neuladen speichern', () => saveRows(old, q).then(() => undefined));
  return refresh(st, q);
}

export function unloadGoals(characterId: number, q: Queryable = db()): Promise<void> {
  const st = states.get(characterId);
  if (!st) return Promise.resolve();
  return inChain(characterId, `Ziele von Charakter ${characterId} beim Verlassen nicht gespeichert`, async () => {
    await saveRows(st, q);
    if (states.get(characterId) === st) states.delete(characterId);
  });
}

/* ---------- Tauschen ---------- */
export type Result = { ok: string } | { error: string };

export async function rerollGoal(c: Character, kind: GoalKind, slot: number, q: Queryable = db()): Promise<Result> {
  if (!S.enabled.get()) return { error: 'Ziele sind gerade pausiert.' };
  const st = states.get(c.characterId);
  if (!st) return { error: 'Deine Ziele werden noch geladen.' };
  if (st.refreshing) await st.refreshing;
  const ps = st.periods[kind];
  if (!ps || ps.period.key !== currentGoalPeriod(kind).key) return { error: 'Die Ziele wechseln gerade – versuche es gleich noch einmal.' };
  const r = ps.rows.find((x) => x.slot === slot);
  if (!r) return { error: 'Dieses Ziel gibt es nicht.' };
  if (r.completedAt || r.claiming) return { error: 'Erledigte Ziele lassen sich nicht tauschen.' };
  if (r.rerolled) return { error: 'Dieses Ziel wurde schon getauscht.' };
  const used = ps.rows.filter((x) => x.rerolled).length;
  if (used >= S.rerolls.get()) return { error: `Du kannst keine weiteren ${LABEL[kind]} mehr tauschen.` };
  const exclude = new Set<string>(ps.rows.map((x) => x.metric));
  const [pick] = pickGoals((await goalPool(q)).filter((e) => e.kind === kind), 1, random, exclude);
  if (!pick) return { error: 'Es gibt gerade kein anderes Ziel zum Tauschen.' };
  const title = entryTitle(pick).slice(0, 64);
  const xp = Math.min(255, pick.xp);
  const res = await q.execute(
    'UPDATE `character_goals` SET `pool_id` = ?, `metric` = ?, `target` = ?, `title` = ?, `xp` = ?, `progress` = 0, `rerolled` = 1 WHERE `character_id` = ? AND `period_key` = ? AND `slot` = ? AND `completed_at` IS NULL AND `rerolled` = 0',
    [pick.id, pick.metric, pick.target, title, xp, c.characterId, ps.period.key, r.slot],
  );
  if (res.affectedRows !== 1) return { error: 'Das Ziel hat sich inzwischen geändert.' };
  Object.assign(r, { poolId: pick.id, metric: pick.metric, target: pick.target, title, xp, progress: 0, rerolled: true, dirty: false });
  log.info(`Charakter ${c.characterId}: ${HEADER[kind]} ${ps.period.key}/${slot} getauscht → ${pick.metric} ${pick.target}`);
  return { ok: `Neues ${HEADER[kind]}: ${title}.` };
}

/* ---------- Anzeige ---------- */
export interface GoalView {
  slot: number;
  title: string;
  icon: string;
  progress: number;
  target: number;
  unit: string;
  xp: number;
  done: boolean;
  canReroll: boolean;
}
export interface GoalPeriodView {
  until: string;
  rerollsLeft: number;
  goals: GoalView[];
}

export function goalPeriodView(c: Character, kind: GoalKind, t: Date = clock()): GoalPeriodView | null {
  const ps = states.get(c.characterId)?.periods[kind];
  if (!ps) return null;
  const left = Math.max(0, S.rerolls.get() - ps.rows.filter((x) => x.rerolled).length);
  const xpOn = S.xpReward.get();
  return {
    until: untilLabel(ps.period.end, t),
    rerollsLeft: left,
    goals: ps.rows.map((r) => ({
      slot: r.slot,
      title: r.title,
      icon: GOAL_ICONS[r.metric],
      progress: r.progress,
      target: r.target,
      unit: GOAL_METRICS[r.metric].unit,
      xp: xpOn ? r.xp : 0,
      done: !!r.completedAt,
      canReroll: left > 0 && !r.completedAt && !r.rerolled,
    })),
  };
}

/** Gemeinschaftsziel für die App (events/community-goal.ts meldet sich an – keine Importabhängigkeit hierher) */
let communityProvider: ((c: Character) => Promise<unknown>) | null = null;
export function setCommunityGoalProvider(fn: ((c: Character) => Promise<unknown>) | null): void {
  communityProvider = fn;
}

export async function goalData(c: Character): Promise<{ enabled: boolean; daily: GoalPeriodView | null; weekly: GoalPeriodView | null; community: unknown }> {
  const st = states.get(c.characterId);
  if (st?.refreshing) await st.refreshing.catch(() => undefined);
  if (st && S.enabled.get() && !isCurrent(st, clock())) await refresh(st).catch(() => undefined);
  const community = communityProvider
    ? await communityProvider(c).catch((e: unknown) => {
        log.error('Gemeinschaftsziel für die App', e);
        return null;
      })
    : null;
  return { enabled: S.enabled.get(), daily: goalPeriodView(c, 'daily'), weekly: goalPeriodView(c, 'weekly'), community };
}

const de = (n: number) => n.toLocaleString('de-DE');
export function goalSummary(c: Character): string {
  if (!S.enabled.get()) return 'Tages- und Wochenziele sind gerade pausiert.';
  const parts: string[] = [];
  for (const kind of GOAL_KINDS) {
    const v = goalPeriodView(c, kind);
    if (!v || !v.goals.length) continue;
    parts.push(`${LABEL[kind]} (${v.until}): ${v.goals.map((g) => `${g.done ? '✔ ' : ''}${g.title} ${de(g.progress)}/${de(g.target)}`).join(' · ')}`);
  }
  return (parts.length ? parts.join(' | ') : 'Du hast gerade keine Ziele.') + ' Details in der Profil-App deines Handys.';
}

/* ---------- Anmeldung ---------- */
export function registerGoals(): void {
  onAchievementProgress('goals', handleGoalProgress);
  hooks.characterLoaded.add('goals', async (p) => {
    const c = characterOf(p);
    if (c) await loadGoalsOnLogin(c.characterId);
  });
  // Verlassen wartet auf laufende Abschlüsse (Erfahrung landet vor dem Speichern des Charakters)
  hooks.playerLeaving.add('goals', async (p) => {
    const c = characterOf(p);
    if (c) await unloadGoals(c.characterId);
  });
  every('goalsSave', SAVE_MS, () => saveAllGoals());

  onClient('goals_request', [], async (p) => {
    const c = characterOf(p);
    if (c?.loaded) p.triggerEvent('smartphone_setGoals', JSON.stringify(await goalData(c)));
  });
  onClient(
    'goals_reroll',
    [arg.int(0, 1), arg.int(0, 9)] as const,
    async (p, kindIndex, slot) => {
      const c = characterOf(p);
      if (!c?.loaded) return;
      const kind = GOAL_KINDS[kindIndex]!;
      const r = await rerollGoal(c, kind, slot).catch((e: unknown): Result => {
        log.error('Ziel tauschen', e);
        return { error: 'Die Ziele sind gerade nicht erreichbar.' };
      });
      notify(p, 'ok' in r ? 'green' : 'red', HEADER[kind], 'ok' in r ? r.ok : r.error);
      p.triggerEvent('smartphone_setGoals', JSON.stringify(await goalData(c)));
    },
    { cost: 3 },
  );
  command('/ziele', ({ p, c }) => notify(p, 'yellow', 'Ziele', goalSummary(c), 25), { group: 'Allgemein', desc: 'Deine Tages- und Wochenziele' });
}

/* ---------- Für Tests ---------- */
export function setGoalsClock(fn: () => Date): void {
  clock = fn;
}
export function setGoalsRandom(fn: () => number): void {
  random = fn;
}
export function resetGoals(): void {
  states.clear();
  chains.clear();
  poolCache = null;
  communityProvider = null;
  clock = () => new Date();
  random = Math.random;
}
export const goalState = (characterId: number) => states.get(characterId);
export const goalsIdle = (characterId: number): Promise<void> => chains.get(characterId) ?? Promise.resolve();
