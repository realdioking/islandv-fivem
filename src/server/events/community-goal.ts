import { toDbDateTime, parseDbDate } from '../../shared/datetime';
import { logAdmin } from '../admin/log';
import { announceColor } from '../admin/commands/shared';
import { onAchievementProgress, trackAchievementById } from '../character/achievements';
import type { Character } from '../character/character';
import { currentGoalPeriod, goalPool, setCommunityGoalProvider } from '../character/goals';
import { entryTitle, GOAL_ICONS, GOAL_METRICS, isGoalMetric, metricOfAlias, metricOfStat, pickGoals, positiveInt, untilLabel, type GoalMetricKey, type GoalPeriod } from '../character/goals-core';
import { rpLabel } from '../character/lookup';
import { command } from '../chat/registry';
import { db, type Queryable, type SqlParam } from '../core/db';
import { createLogger } from '../core/logger';
import { announceAll, notify } from '../core/notify';
import { can, defineRights } from '../core/rights';
import { currentValue, defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { CALENDAR_EFFECTS, formatFactor } from './calendar-core';
import { activateSystemCalendarEntry, createSystemCalendarEntry } from './calendar';

/**
 * GOALS – Gemeinschaftsziel des Servers (14.12.2026, Betreiberwunsch; docs/specs/GOALS-tages-wochenziele.md).
 *
 * - Ein Ziel je Woche für alle (Zeitraum wie die Wochenziele: Montag zur Reset-Stunde, character/goals.ts). Automatisch
 *   aus dem Pool `goal_pool` (kind = community) oder vom Team per /gemeinschaftsziel setzen (Recht „ziele.community“).
 *   community_goals.period_key ist eindeutig – nach einem Neustart mitten in der Woche gilt dasselbe Ziel weiter.
 * - Zählung über die Erfolgsstellen (achievements.ts onAchievementProgress) wie die persönlichen Ziele; Beiträge je
 *   Woche, Messgröße und Charakter gebündelt alle 60 s in community_goal_contrib. „kg Fisch“ liest die Gewichte der
 *   Wettbewerbs-Wertung (competition_catches) – kein zweites Würfeln, keine zweite Zählstelle.
 * - Erreicht → in EINER Transaktion: reached_at (nur wenn noch NULL) + Systemtermin im Kalender (events/calendar.ts,
 *   Effekt Doppel-Payday oder Bonus Jobs für X Stunden, Einstellungen). Der Kalender kündigt den Effekt an, setzt ihn und
 *   stellt ihn nach einem Neustart wieder her; der Faktor wird dort auf die Kalender-Höchstwerte begrenzt.
 *   Ankündigung an alle; Erfolg „Teil des Ganzen“ für alle Beitragenden. Genau einmal je Woche.
 * - Anzeige: Profil-App (Bereich „Ziele“) mit Fortschrittsbalken, Top 10 und eigenem Beitrag; /gemeinschaftsziel.
 */
const log = createLogger('communityGoal');
const HEADER = 'Gemeinschaftsziel';
const CAT = 'Ziele';
const TICK_MS = 60_000;
const TOP_CACHE_MS = 30_000;
const COLOR = announceColor('green');

const R = defineRights('Ziele', {
  community: { label: 'Gemeinschaftsziel – Ziel der Woche festlegen und Details ansehen (/gemeinschaftsziel setzen)', minRank: 6, roles: ['eventver'] },
});
export const COMMUNITY_GOAL_RIGHTS = R;

type Effect = 'double_payday' | 'job_bonus' | 'none';
const isEffect = (v: unknown): v is Effect => v === 'double_payday' || v === 'job_bonus' || v === 'none';

export const COMMUNITY_GOAL_SETTINGS = {
  enabled: defineSetting({ key: 'communityGoal.enabled', label: 'Gemeinschaftsziel: aktiv (wöchentlich automatisch)', category: CAT, type: 'bool', default: true }),
  effect: defineSetting({
    key: 'communityGoal.effect',
    label: 'Gemeinschaftsziel: Belohnung beim Erreichen',
    category: CAT,
    type: 'choice',
    default: 'double_payday',
    choices: [
      ['double_payday', 'Doppel-Payday'],
      ['job_bonus', 'Bonus Jobs'],
      ['none', 'Nur Ankündigung'],
    ],
    hint: 'für automatisch erzeugte Ziele; per Befehl gesetzte Ziele bringen ihren eigenen Effekt mit',
  }),
  factor: defineSetting({ key: 'communityGoal.factor', label: 'Gemeinschaftsziel: Faktor der Belohnung', category: CAT, type: 'number', default: 2, min: 1, max: 5, hint: 'höchstens die Kalender-Höchstwerte (calendar.maxPaydayFactor / maxJobFactor)' }),
  hours: defineSetting({ key: 'communityGoal.hours', label: 'Gemeinschaftsziel: Dauer der Belohnung (Stunden)', category: CAT, type: 'int', default: 3, min: 1, max: 72 }),
  announce: defineSetting({ key: 'communityGoal.announce', label: 'Gemeinschaftsziel: neues Ziel und Erreichen an alle ankündigen', category: CAT, type: 'bool', default: true }),
  announceSeconds: defineSetting({ key: 'communityGoal.announceSeconds', label: 'Gemeinschaftsziel: Anzeigedauer der Ankündigung (Sekunden)', category: CAT, type: 'int', default: 20, min: 3, max: 120 }),
  topCount: defineSetting({ key: 'communityGoal.topCount', label: 'Gemeinschaftsziel: Plätze der Beitragsliste in der App', category: CAT, type: 'int', default: 10, min: 3, max: 25 }),
};
const S = COMMUNITY_GOAL_SETTINGS;

export interface CommunityGoal {
  id: number;
  period: GoalPeriod;
  metric: GoalMetricKey;
  target: number;
  title: string;
  effect: Effect;
  factor: number | null;
  hours: number;
  reachedAt: Date | null;
  calendarEntryId: number | null;
  createdBy: number | null;
}

/* ---------- Zustand ---------- */
let goal: CommunityGoal | null = null;
/** Fortschritt in der Einheit der Messgröße (kg bei fishKg) */
let progress = 0;
/** noch nicht geschriebene Beiträge: `<Zeitraum>|<Messgröße>|<Charakter>` → Menge */
const deltas = new Map<string, number>();
let reaching: Promise<void> | null = null;
let syncing: Promise<void> | null = null;
let topCache: { key: string; at: number; rows: { characterId: number; name: string; value: number }[]; participants: number } | null = null;
let clock: () => Date = () => new Date();

const competitionsOn = () => currentValue('competition.enabled') !== false;
const fmt = (n: number) => Math.trunc(n).toLocaleString('de-DE');
const announce = (text: string) => {
  if (S.announce.get()) announceAll(HEADER, text, COLOR, S.announceSeconds.get());
};
export const effectLabel = (g: Pick<CommunityGoal, 'effect' | 'factor' | 'hours'>): string =>
  g.effect === 'none' ? 'keine (nur Ankündigung)' : `${CALENDAR_EFFECTS[g.effect]} ×${formatFactor(Number(g.factor))} für ${g.hours} ${g.hours === 1 ? 'Stunde' : 'Stunden'}`;

/* ---------- Laden ---------- */
function rowToGoal(r: Record<string, unknown>, period: GoalPeriod): CommunityGoal | null {
  const metric = String(r.metric);
  const effect = String(r.effect);
  if (!isGoalMetric(metric) || !isEffect(effect)) return null;
  const factor = r.effect_factor === null || r.effect_factor === undefined ? null : Number(r.effect_factor);
  return {
    id: Number(r.id),
    period,
    metric,
    target: Math.max(1, Math.trunc(Number(r.target) || 1)),
    title: String(r.title ?? ''),
    effect,
    factor: factor !== null && Number.isFinite(factor) ? factor : null,
    hours: Math.max(0, Math.trunc(Number(r.effect_hours) || 0)),
    reachedAt: parseDbDate(r.reached_at),
    calendarEntryId: r.calendar_entry_id === null || r.calendar_entry_id === undefined ? null : Number(r.calendar_entry_id),
    createdBy: r.created_by === null || r.created_by === undefined ? null : Number(r.created_by),
  };
}

async function readGoal(period: GoalPeriod, q: Queryable): Promise<CommunityGoal | null> {
  const rows = await q.query(
    'SELECT `id`, `metric`, `target`, `title`, `effect`, `effect_factor`, `effect_hours`, `reached_at`, `calendar_entry_id`, `created_by` FROM `community_goals` WHERE `period_key` = ?',
    [period.key],
  );
  const r = rows[0];
  if (!r) return null;
  const g = rowToGoal(r, period);
  if (!g) log.warn(`Gemeinschaftsziel ${period.key} ungültig (${String(r.metric)}/${String(r.effect)}) – ignoriert`);
  return g;
}

const defaultEffect = (): { effect: Effect; factor: number | null; hours: number } => {
  const e = S.effect.get();
  const effect: Effect = isEffect(e) ? e : 'none';
  return { effect, factor: effect === 'none' ? null : S.factor.get(), hours: effect === 'none' ? 0 : S.hours.get() };
};

/**
 * Ziel der Woche sicherstellen: vorhandenes lesen, sonst aus dem Pool ziehen (INSERT IGNORE auf period_key – auch bei
 * zwei gleichzeitigen Läufen nur ein Ziel) und erneut lesen. Ankündigung nur, wenn DIESER Lauf das Ziel angelegt hat.
 */
export async function ensureCommunityGoal(period: GoalPeriod, q: Queryable = db(), announceNew = true): Promise<CommunityGoal | null> {
  const existing = await readGoal(period, q);
  if (existing || !S.enabled.get()) return existing;
  const exclude = new Set<string>(competitionsOn() ? [] : ['fishKg']);
  const [pick] = pickGoals((await goalPool(q)).filter((e) => e.kind === 'community'), 1, Math.random, exclude);
  if (!pick) return null;
  const fx = defaultEffect();
  const title = entryTitle(pick).slice(0, 64);
  const res = await q.execute(
    'INSERT IGNORE INTO `community_goals` (`period_key`, `metric`, `target`, `title`, `effect`, `effect_factor`, `effect_hours`) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [period.key, pick.metric, pick.target, title, fx.effect, fx.factor, fx.hours],
  );
  const g = await readGoal(period, q);
  if (g && res.affectedRows === 1) {
    log.info(`Gemeinschaftsziel ${period.key}: ${g.title} (${g.metric} ${g.target})`);
    if (announceNew) announce(`Neues Gemeinschaftsziel der Woche: ${g.title}. Belohnung für alle: ${effectLabel(g)}. Fortschritt in der Profil-App.`);
  }
  return g;
}

/** Fortschritt aus der DB (Beiträge bzw. Fanggewichte) plus noch nicht geschriebene Beiträge */
async function readProgress(g: CommunityGoal, q: Queryable): Promise<number> {
  if (g.metric === 'fishKg') {
    const rows = await q.query("SELECT COALESCE(SUM(`measure`), 0) AS `v` FROM `competition_catches` WHERE `kind` = 'fish' AND `caught_at` >= ? AND `caught_at` < ?", [
      toDbDateTime(g.period.start),
      toDbDateTime(g.period.end),
    ]);
    return Math.floor((Number(rows[0]?.v) || 0) / 1000);
  }
  const rows = await q.query('SELECT COALESCE(SUM(`amount`), 0) AS `v` FROM `community_goal_contrib` WHERE `period_key` = ? AND `metric` = ?', [g.period.key, g.metric]);
  let pending = 0;
  const prefix = `${g.period.key}|${g.metric}|`;
  for (const [k, v] of deltas) if (k.startsWith(prefix)) pending += v;
  return (Number(rows[0]?.v) || 0) + pending;
}

/* ---------- Zählung ---------- */
export function handleCommunityProgress(characterId: number, stat: string, amount: number): void {
  if (!S.enabled.get() || !(amount > 0)) return;
  const metric = metricOfStat(stat);
  if (!metric) return;
  const key = currentGoalPeriod('weekly', clock()).key;
  const k = `${key}|${metric}|${characterId}`;
  deltas.set(k, (deltas.get(k) ?? 0) + amount);
  if (goal && goal.period.key === key && goal.metric === metric && !goal.reachedAt) {
    progress += amount;
    if (progress >= goal.target) void reach();
  }
}

/** Beiträge gebündelt schreiben (eine Anweisung); bei Fehler bleiben sie für den nächsten Lauf im Speicher */
export async function flushContributions(q: Queryable = db()): Promise<number> {
  if (!deltas.size) return 0;
  const batch = [...deltas.entries()];
  deltas.clear();
  try {
    await q.execute(
      `INSERT INTO \`community_goal_contrib\` (\`period_key\`, \`metric\`, \`character_id\`, \`amount\`) VALUES ${batch.map(() => '(?, ?, ?, ?)').join(', ')}
       ON DUPLICATE KEY UPDATE \`amount\` = \`amount\` + VALUES(\`amount\`)`,
      batch.flatMap(([k, v]) => {
        const [period, metric, cid] = k.split('|');
        return [period!, metric!, Number(cid), v] as SqlParam[];
      }),
    );
  } catch (e) {
    for (const [k, v] of batch) deltas.set(k, (deltas.get(k) ?? 0) + v);
    throw e;
  }
  return batch.length;
}

/* ---------- Erreichen (genau einmal) ---------- */
async function contributors(g: CommunityGoal, q: Queryable): Promise<number[]> {
  const rows =
    g.metric === 'fishKg'
      ? await q.query("SELECT DISTINCT `character_id` AS `cid` FROM `competition_catches` WHERE `kind` = 'fish' AND `caught_at` >= ? AND `caught_at` < ?", [toDbDateTime(g.period.start), toDbDateTime(g.period.end)])
      : await q.query('SELECT `character_id` AS `cid` FROM `community_goal_contrib` WHERE `period_key` = ? AND `metric` = ? AND `amount` > 0', [g.period.key, g.metric]);
  return rows.map((r) => Number(r.cid)).filter((n) => Number.isInteger(n) && n > 0);
}

export function reach(q?: Queryable): Promise<void> {
  reaching ??= doReach(q ?? db()).finally(() => {
    reaching = null;
  });
  return reaching;
}

async function doReach(q: Queryable & { transaction?: <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T> }): Promise<void> {
  const g = goal;
  if (!g || g.reachedAt) return;
  try {
    await flushContributions(q).catch((e) => log.error('Beiträge vor dem Erreichen speichern', e));
    const t = clock();
    const run = async (tx: Queryable) => {
      const res = await tx.execute('UPDATE `community_goals` SET `reached_at` = ? WHERE `id` = ? AND `reached_at` IS NULL', [toDbDateTime(t), g.id]);
      if (res.affectedRows !== 1) return { won: false as const };
      if (g.effect === 'none' || !(Number(g.factor) > 1) || g.hours < 1) return { won: true as const, entry: null };
      const entry = await createSystemCalendarEntry(
        {
          title: 'Belohnung Gemeinschaftsziel',
          description: `Gemeinschaftsziel „${g.title}“ erreicht – ${effectLabel(g)}.`,
          startsAt: t,
          endsAt: new Date(t.getTime() + g.hours * 3_600_000),
          effect: g.effect,
          factor: g.factor,
        },
        tx,
      );
      await tx.execute('UPDATE `community_goals` SET `calendar_entry_id` = ? WHERE `id` = ?', [entry.id, g.id]);
      return { won: true as const, entry };
    };
    const out = q.transaction ? await q.transaction(run) : await run(q);
    if (!out.won) {
      // schon erreicht (anderer Lauf/zweite Instanz) – Stand neu lesen, nichts doppelt auslösen
      goal = (await readGoal(g.period, q)) ?? g;
      return;
    }
    g.reachedAt = t;
    if (out.entry) {
      g.calendarEntryId = out.entry.id;
      activateSystemCalendarEntry(out.entry);
    }
    log.info(`Gemeinschaftsziel ${g.period.key} „${g.title}“ erreicht (${fmt(progress)}/${fmt(g.target)})${out.entry ? `, Kalendertermin #${out.entry.id}` : ''}`);
    announce(`Geschafft! Das Gemeinschaftsziel „${g.title}“ ist erreicht. Belohnung für alle: ${effectLabel(g)}. Danke an alle, die mitgemacht haben!`);
    topCache = null;
    for (const cid of await contributors(g, q)) void trackAchievementById(cid, 'communityGoals');
  } catch (e) {
    log.error(`Gemeinschaftsziel ${g.period.key} konnte nicht abgeschlossen werden – nächster Takt versucht es erneut`, e);
  }
}

/* ---------- Takt ---------- */
/** Zeitraumwechsel, Beiträge schreiben, Fortschritt abgleichen, Erreichen prüfen (alle 60 s und beim Start) */
export function syncCommunityGoal(q: Queryable = db()): Promise<void> {
  syncing ??= doSync(q).finally(() => {
    syncing = null;
  });
  return syncing;
}

async function doSync(q: Queryable): Promise<void> {
  await flushContributions(q).catch((e) => log.error('Beiträge zum Gemeinschaftsziel nicht gespeichert', e));
  const period = currentGoalPeriod('weekly', clock());
  if (!goal || goal.period.key !== period.key) {
    goal = await ensureCommunityGoal(period, q, goal !== null);
    topCache = null;
  }
  if (!goal) {
    progress = 0;
    return;
  }
  progress = await readProgress(goal, q);
  if (!goal.reachedAt && progress >= goal.target) await reach(q);
}

/** Laden beim Start (Ladephase): Ziel der laufenden Woche und Fortschritt – nach einem Neustart ohne neue Ankündigung */
export async function loadCommunityGoal(q: Queryable = db()): Promise<string> {
  const period = currentGoalPeriod('weekly', clock());
  goal = await ensureCommunityGoal(period, q, false);
  progress = goal ? await readProgress(goal, q) : 0;
  return goal ? `${goal.title} – ${fmt(progress)}/${fmt(goal.target)}${goal.reachedAt ? ' (erreicht)' : ''}` : 'keins';
}

/* ---------- Team: festlegen ---------- */
export type Result = { ok: string } | { error: string };

export async function setCommunityGoal(c: Character, metric: GoalMetricKey, target: number, effect: Effect, factor: number | null, hours: number, q: Queryable = db()): Promise<Result> {
  if (!can(c.player, R.community)) return { error: 'Dazu fehlt dir das Recht.' };
  if (metric === 'fishKg' && !competitionsOn()) return { error: '„kg Fisch“ braucht die Wettbewerbs-Wertung (competition.enabled) – sie ist aus.' };
  if (!Number.isInteger(target) || target < 1 || target > 10_000_000) return { error: 'Die Zielmenge muss zwischen 1 und 10.000.000 liegen.' };
  if (effect !== 'none' && !(factor !== null && Number.isFinite(factor) && factor > 1 && factor <= 5)) return { error: 'Der Faktor muss größer als 1 und höchstens 5 sein.' };
  if (effect !== 'none' && !(Number.isInteger(hours) && hours >= 1 && hours <= 72)) return { error: 'Die Dauer muss zwischen 1 und 72 Stunden liegen.' };
  await flushContributions(q).catch((e) => log.error('Beiträge vor dem Festlegen speichern', e));
  const period = currentGoalPeriod('weekly', clock());
  const title = GOAL_METRICS[metric].title(target).slice(0, 64);
  const values = [metric, target, title, effect, effect === 'none' ? null : factor, effect === 'none' ? 0 : hours];
  const before = await readGoal(period, q);
  if (before?.reachedAt) return { error: 'Das Gemeinschaftsziel dieser Woche ist bereits erreicht – nächste Woche gibt es ein neues.' };
  const ins = await q.execute(
    'INSERT IGNORE INTO `community_goals` (`period_key`, `metric`, `target`, `title`, `effect`, `effect_factor`, `effect_hours`, `created_by`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [period.key, ...values, c.characterId],
  );
  if (ins.affectedRows !== 1) {
    const upd = await q.execute(
      'UPDATE `community_goals` SET `metric` = ?, `target` = ?, `title` = ?, `effect` = ?, `effect_factor` = ?, `effect_hours` = ?, `created_by` = ?, `updated_at` = NOW() WHERE `period_key` = ? AND `reached_at` IS NULL',
      [...values, c.characterId, period.key],
    );
    if (upd.affectedRows !== 1) return { error: 'Das Gemeinschaftsziel dieser Woche ist bereits erreicht.' };
  }
  goal = await readGoal(period, q);
  if (!goal) return { error: 'Das Gemeinschaftsziel konnte nicht gelesen werden.' };
  progress = await readProgress(goal, q);
  topCache = null;
  const text = `${goal.title} (${effectLabel(goal)})`;
  logAdmin(c.player, 'Gemeinschaftsziel', `${rpLabel(c)} hat das Gemeinschaftsziel ${period.key} festgelegt: ${text}`, false, before ? { before: `${before.title} (${effectLabel(before)})`, after: text } : {});
  announce(`Neues Gemeinschaftsziel der Woche: ${goal.title}. Belohnung für alle: ${effectLabel(goal)}. Fortschritt in der Profil-App.`);
  if (progress >= goal.target) await reach(q);
  return { ok: `Gemeinschaftsziel festgelegt: ${text}. Stand ${fmt(progress)}/${fmt(goal.target)}.` };
}

/* ---------- Anzeige ---------- */
async function topList(g: CommunityGoal, limit: number, q: Queryable): Promise<{ rows: { characterId: number; name: string; value: number }[]; participants: number }> {
  const key = `${g.id}|${g.metric}|${limit}`;
  if (topCache && topCache.key === key && Date.now() - topCache.at < TOP_CACHE_MS) return topCache;
  let rows: Record<string, unknown>[];
  let count: Record<string, unknown>[];
  if (g.metric === 'fishKg') {
    const range = [toDbDateTime(g.period.start), toDbDateTime(g.period.end)];
    rows = await q.query(
      "SELECT c.`character_id` AS `cid`, SUM(c.`measure`) AS `v`, ch.`firstname`, ch.`lastname` FROM `competition_catches` c LEFT JOIN `characters` ch ON ch.`id` = c.`character_id` WHERE c.`kind` = 'fish' AND c.`caught_at` >= ? AND c.`caught_at` < ? GROUP BY c.`character_id`, ch.`firstname`, ch.`lastname` ORDER BY `v` DESC LIMIT ?",
      [...range, limit],
    );
    count = await q.query("SELECT COUNT(DISTINCT `character_id`) AS `n` FROM `competition_catches` WHERE `kind` = 'fish' AND `caught_at` >= ? AND `caught_at` < ?", range);
  } else {
    rows = await q.query(
      'SELECT g.`character_id` AS `cid`, g.`amount` AS `v`, ch.`firstname`, ch.`lastname` FROM `community_goal_contrib` g LEFT JOIN `characters` ch ON ch.`id` = g.`character_id` WHERE g.`period_key` = ? AND g.`metric` = ? AND g.`amount` > 0 ORDER BY g.`amount` DESC LIMIT ?',
      [g.period.key, g.metric, limit],
    );
    count = await q.query('SELECT COUNT(*) AS `n` FROM `community_goal_contrib` WHERE `period_key` = ? AND `metric` = ? AND `amount` > 0', [g.period.key, g.metric]);
  }
  const toValue = (v: unknown) => (g.metric === 'fishKg' ? Math.round((Number(v) || 0) / 100) / 10 : Number(v) || 0);
  topCache = {
    key,
    at: Date.now(),
    rows: rows.map((r) => ({ characterId: Number(r.cid), name: r.firstname ? `${String(r.firstname)} ${String(r.lastname ?? '')}`.trim() : 'Unbekannt', value: toValue(r.v) })),
    participants: Number(count[0]?.n) || 0,
  };
  return topCache;
}

async function ownContribution(g: CommunityGoal, characterId: number, q: Queryable): Promise<number> {
  if (g.metric === 'fishKg') {
    const rows = await q.query("SELECT COALESCE(SUM(`measure`), 0) AS `v` FROM `competition_catches` WHERE `character_id` = ? AND `kind` = 'fish' AND `caught_at` >= ? AND `caught_at` < ?", [
      characterId,
      toDbDateTime(g.period.start),
      toDbDateTime(g.period.end),
    ]);
    return Math.round((Number(rows[0]?.v) || 0) / 100) / 10;
  }
  const rows = await q.query('SELECT `amount` FROM `community_goal_contrib` WHERE `period_key` = ? AND `metric` = ? AND `character_id` = ?', [g.period.key, g.metric, characterId]);
  return (Number(rows[0]?.amount) || 0) + (deltas.get(`${g.period.key}|${g.metric}|${characterId}`) ?? 0);
}

export interface CommunityView {
  title: string;
  icon: string;
  unit: string;
  progress: number;
  target: number;
  until: string;
  reached: boolean;
  reward: string;
  own: number;
  participants: number;
  top: { place: number; name: string; value: number; own: boolean }[];
}

export async function communityGoalView(c: Character, q: Queryable = db()): Promise<CommunityView | null> {
  if (!S.enabled.get() || !goal || goal.period.key !== currentGoalPeriod('weekly', clock()).key) return null;
  const g = goal;
  const top = await topList(g, S.topCount.get(), q);
  return {
    title: g.title,
    icon: GOAL_ICONS[g.metric],
    unit: GOAL_METRICS[g.metric].unit,
    progress: Math.min(progress, g.target),
    target: g.target,
    until: untilLabel(g.period.end, clock()),
    reached: !!g.reachedAt,
    reward: effectLabel(g),
    own: await ownContribution(g, c.characterId, q),
    participants: top.participants,
    top: top.rows.map((r, i) => ({ place: i + 1, name: r.name, value: r.value, own: r.characterId === c.characterId })),
  };
}

export function communityGoalStatus(team: boolean): string {
  if (!S.enabled.get()) return 'Das Gemeinschaftsziel ist gerade pausiert.';
  if (!goal) return 'Diese Woche gibt es kein Gemeinschaftsziel.';
  const g = goal;
  const unit = GOAL_METRICS[g.metric].unit;
  let text = `${g.title}: ${fmt(Math.min(progress, g.target))} / ${fmt(g.target)} ${unit} (${untilLabel(g.period.end, clock())}). Belohnung: ${effectLabel(g)}.`;
  if (g.reachedAt) text = `Erreicht! ${text}`;
  if (team) text += ` [#${g.id}, ${g.period.key}, ${g.createdBy === null ? 'automatisch' : `festgelegt von Charakter ${g.createdBy}`}${g.calendarEntryId ? `, Kalendertermin #${g.calendarEntryId}` : ''}]`;
  return text;
}

/* ---------- Anmeldung ---------- */
const EFFECT_ALIASES: Record<string, Effect> = { payday: 'double_payday', doppelpayday: 'double_payday', jobs: 'job_bonus', job: 'job_bonus', keiner: 'none', keine: 'none', none: 'none' };

export function registerCommunityGoal(): void {
  onAchievementProgress('communityGoal', handleCommunityProgress);
  setCommunityGoalProvider((c) => communityGoalView(c));
  every('communityGoal', TICK_MS, () => syncCommunityGoal());

  // /gemeinschaftsziel – Stand für alle; Team: setzen, arten
  command(
    '/gemeinschaftsziel',
    async ({ p, c, check }) => {
      const team = can(p, R.community);
      const action = check[1];
      if (team && action === 'arten') {
        const list = Object.entries(GOAL_METRICS).map(([k, m]) => `${m.alias} (${m.unit}${k === 'fishKg' && !competitionsOn() ? ', Wettbewerbe aus' : ''})`);
        return notify(p, 'yellow', HEADER, `Arten: ${list.join(', ')}. Effekte: payday, jobs, keiner.`, 25);
      }
      if (team && action === 'setzen') {
        const usage = 'Benutzung: /gemeinschaftsziel setzen <Art> <Menge> [payday|jobs|keiner] [Faktor] [Stunden] – Arten: /gemeinschaftsziel arten';
        const metric = check[2] ? metricOfAlias(check[2]) : null;
        const target = positiveInt(check[3]);
        if (!metric || target === null) return notify(p, 'red', HEADER, usage, 15);
        const fx = defaultEffect();
        const effect = check[4] ? EFFECT_ALIASES[check[4]] : fx.effect;
        if (!effect) return notify(p, 'red', HEADER, usage, 15);
        const factor = effect === 'none' ? null : check[5] ? Number(check[5].replace(',', '.')) : S.factor.get();
        const hours = effect === 'none' ? 0 : check[6] ? Number(check[6]) : S.hours.get();
        const r = await setCommunityGoal(c, metric, target, effect, factor, hours).catch((e: unknown): Result => {
          log.error('Gemeinschaftsziel festlegen', e);
          return { error: 'Das Gemeinschaftsziel ist gerade nicht erreichbar.' };
        });
        return notify(p, 'ok' in r ? 'green' : 'red', HEADER, 'ok' in r ? r.ok : r.error, 15);
      }
      notify(p, 'yellow', HEADER, communityGoalStatus(team), 25);
    },
    {
      group: 'Allgemein',
      desc: 'Stand des Gemeinschaftsziels der Woche',
      variants: [
        { usage: '/gemeinschaftsziel setzen <Art> <Menge> [payday|jobs|keiner] [Faktor] [Stunden]', desc: 'Gemeinschaftsziel der Woche festlegen', right: R.community },
        { usage: '/gemeinschaftsziel arten', desc: 'Arten und Effekte des Gemeinschaftsziels', right: R.community },
      ],
    },
  );
  // Promise-Kette, damit ein synchroner Fehler (z. B. DB noch nicht bereit) als abgefangene Ablehnung endet
  void Promise.resolve().then(() => syncCommunityGoal()).catch((e: unknown) => log.error('Gemeinschaftsziel beim Start', e));
}

/* ---------- Für Tests ---------- */
export function setCommunityClock(fn: () => Date): void {
  clock = fn;
}
export function resetCommunityGoal(): void {
  goal = null;
  progress = 0;
  deltas.clear();
  reaching = null;
  syncing = null;
  topCache = null;
  clock = () => new Date();
}
export const communityState = () => ({ goal, progress, deltas });
