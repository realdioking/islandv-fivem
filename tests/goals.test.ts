import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';
import type { GoalMetricKey, PoolEntry } from '../src/server/character/goals-core';

/** GOALS – Tages-/Wochenziele (character/goals*.ts) und Gemeinschaftsziel (events/community-goal.ts), 14.12.2026 */

Object.assign(globalThis as Record<string, unknown>, { GetConvar: (_n: string, fb: string) => fb });

const notes: { player: unknown; color: string; header: string; text: string }[] = [];
const announces: { header: string; text: string }[] = [];
const onClientHandlers = new Map<string, (p: unknown, ...a: unknown[]) => unknown>();
const commands = new Map<string, { fn: (ctx: { p: unknown; c: unknown; check: string[]; words: string[] }) => unknown; meta: unknown }>();
const onlineChars = new Map<number, FakeChar>();
const calendar = vi.hoisted(() => ({ created: [] as { title: string; effect: string; factor: number | null; startsAt: Date; endsAt: Date }[], activated: [] as number[], fail: false }));

vi.mock('../src/server/core/notify', () => ({
  notify: (player: unknown, color: string, header: string, text: string) => notes.push({ player, color, header, text }),
  announceAll: (header: string, text: string) => announces.push({ header, text }),
}));
vi.mock('../src/server/core/player', () => ({ isConnected: () => true }));
vi.mock('../src/server/core/timers', () => ({ every: () => undefined }));
vi.mock('../src/server/core/events', () => ({ onClient: (name: string, _s: unknown, fn: (p: unknown, ...a: unknown[]) => unknown) => onClientHandlers.set(name, fn) }));
vi.mock('../src/server/chat/registry', () => ({
  command: (name: string, fn: (ctx: { p: unknown; c: unknown; check: string[]; words: string[] }) => unknown, meta: unknown) => commands.set(name, { fn, meta }),
}));
vi.mock('../src/server/core/hooks', () => ({ hooks: { characterLoaded: { add: () => undefined }, playerLeaving: { add: () => undefined }, characterLevelUp: { add: () => undefined, run: async () => undefined } } }));
vi.mock('../src/server/character/character', () => ({ characters: onlineChars, characterOf: (p: { char?: FakeChar }) => p.char }));
vi.mock('../src/server/character/lookup', () => ({ rpLabel: (c: FakeChar) => c.fullName }));
vi.mock('../src/server/economy/payday', () => ({ PAYDAY_SETTINGS: { expPerLevel: { get: () => 3 } } }));
vi.mock('../src/server/admin/log', () => ({ logAdmin: () => undefined }));
vi.mock('../src/server/admin/commands/shared', () => ({ announceColor: () => '#2f8f52' }));
vi.mock('../src/server/core/rights', () => ({
  defineRights: (cat: string, list: Record<string, unknown>) => Object.fromEntries(Object.keys(list).map((k) => [k, `${cat.toLowerCase()}.${k}`])),
  can: (p: { admin?: boolean } | null) => !!p?.admin,
}));
/** Kalender: Systemtermin wird über die übergebene Verbindung geschrieben (Transaktion), Aktivierung mitgeschrieben */
vi.mock('../src/server/events/calendar', () => ({
  createSystemCalendarEntry: async (input: { title: string; effect: string; factor: number | null; startsAt: Date; endsAt: Date }, q: Queryable) => {
    if (calendar.fail) throw new Error('Kalender kaputt');
    const res = await q.execute('INSERT INTO `calendar_entries` (`title`) VALUES (?)', [input.title]);
    calendar.created.push(input);
    return { id: res.insertId, ...input };
  },
  activateSystemCalendarEntry: (e: { id: number }) => calendar.activated.push(e.id),
}));

/* ---------- Mini-Datenbank ---------- */
interface PoolRow { id: number; kind: string; metric: string; target: number; title: string; xp: number; weight: number; enabled: number }
interface GoalDbRow { character_id: number; period_key: string; slot: number; pool_id: number; metric: string; target: number; title: string; xp: number; progress: number; rerolled: number; completed_at: string | null }
interface CommunityRow { id: number; period_key: string; metric: string; target: number; title: string; effect: string; effect_factor: number | null; effect_hours: number; reached_at: string | null; calendar_entry_id: number | null; created_by: number | null }
const db = {
  pool: [] as PoolRow[],
  goals: new Map<string, GoalDbRow>(),
  community: [] as CommunityRow[],
  contrib: new Map<string, number>(),
  catches: [] as { character_id: number; kind: string; measure: number; caught_at: string }[],
  calendarRows: 0,
};
let failGoalCompletion = false;
const gk = (cid: unknown, key: unknown, slot: unknown) => `${cid}|${key}|${slot}`;
const snapshot = () => ({ community: db.community.map((r) => ({ ...r })), calendarRows: db.calendarRows });

const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    const p = params as unknown[];
    if (sql.includes('FROM `goal_pool`')) return db.pool.filter((r) => r.enabled === 1).map((r) => ({ ...r })) as unknown as T[];
    if (sql.includes('FROM `character_goals`'))
      return [...db.goals.values()].filter((r) => r.character_id === p[0] && r.period_key === p[1]).sort((a, b) => a.slot - b.slot).map((r) => ({ ...r })) as unknown as T[];
    if (sql.includes('FROM `community_goals`')) return db.community.filter((r) => r.period_key === p[0]).map((r) => ({ ...r })) as unknown as T[];
    if (sql.includes('COALESCE(SUM(`amount`)')) {
      let v = 0;
      for (const [k, a] of db.contrib) if (k.startsWith(`${p[0]}|${p[1]}|`)) v += a;
      return [{ v }] as unknown as T[];
    }
    if (sql.includes('SELECT `amount` FROM `community_goal_contrib`')) return (db.contrib.has(`${p[0]}|${p[1]}|${p[2]}`) ? [{ amount: db.contrib.get(`${p[0]}|${p[1]}|${p[2]}`) }] : []) as unknown as T[];
    if (sql.includes('SELECT `character_id` AS `cid` FROM `community_goal_contrib`'))
      return [...db.contrib].filter(([k, a]) => k.startsWith(`${p[0]}|${p[1]}|`) && a > 0).map(([k]) => ({ cid: Number(k.split('|')[2]) })) as unknown as T[];
    if (sql.includes('FROM `community_goal_contrib` g')) {
      const rows = [...db.contrib].filter(([k, a]) => k.startsWith(`${p[0]}|${p[1]}|`) && a > 0).map(([k, a]) => ({ cid: Number(k.split('|')[2]), v: a, firstname: 'Test', lastname: k.split('|')[2] }));
      return rows.sort((a, b) => b.v - a.v).slice(0, Number(p[2])) as unknown as T[];
    }
    if (sql.includes('COUNT(*) AS `n` FROM `community_goal_contrib`')) return [{ n: [...db.contrib].filter(([k, a]) => k.startsWith(`${p[0]}|${p[1]}|`) && a > 0).length }] as unknown as T[];
    if (sql.includes('FROM `competition_catches`')) {
      const withChar = sql.includes('`character_id` = ?');
      const [cid, from, to] = withChar ? [p[0], p[1], p[2]] : [null, p[0], p[1]];
      const rows = db.catches.filter((x) => x.kind === 'fish' && x.caught_at >= String(from) && x.caught_at < String(to) && (cid === null || x.character_id === cid));
      if (sql.includes('GROUP BY c.`character_id`')) {
        const sums = new Map<number, number>();
        for (const x of rows) sums.set(x.character_id, (sums.get(x.character_id) ?? 0) + x.measure);
        return [...sums].sort((a, b) => b[1] - a[1]).slice(0, Number(p[2])).map(([cid2, v]) => ({ cid: cid2, v, firstname: 'Test', lastname: String(cid2) })) as unknown as T[];
      }
      if (sql.includes('COUNT(DISTINCT')) return [{ n: new Set(rows.map((x) => x.character_id)).size }] as unknown as T[];
      if (sql.includes('SUM(`measure`)')) return [{ v: rows.reduce((s, x) => s + x.measure, 0) }] as unknown as T[];
      if (sql.includes('DISTINCT `character_id` AS `cid`')) return [...new Set(rows.map((x) => x.character_id))].map((cid2) => ({ cid: cid2 })) as unknown as T[];
      throw new Error('unerwartet: ' + sql);
    }
    throw new Error('unerwartet: ' + sql);
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    const p = params as unknown[];
    if (sql.startsWith('INSERT IGNORE INTO `character_goals`')) {
      let n = 0;
      for (let i = 0; i < p.length; i += 8) {
        const key = gk(p[i], p[i + 1], p[i + 2]);
        if (db.goals.has(key)) continue;
        db.goals.set(key, { character_id: p[i] as number, period_key: p[i + 1] as string, slot: p[i + 2] as number, pool_id: p[i + 3] as number, metric: p[i + 4] as string, target: p[i + 5] as number, title: p[i + 6] as string, xp: p[i + 7] as number, progress: 0, rerolled: 0, completed_at: null });
        n++;
      }
      return { affectedRows: n, insertId: 0 };
    }
    if (sql.startsWith('INSERT INTO `character_goals`')) {
      for (let i = 0; i < p.length; i += 9) {
        const r = db.goals.get(gk(p[i], p[i + 1], p[i + 2]));
        if (r) r.progress = Math.max(r.progress, p[i + 8] as number);
      }
      return { affectedRows: p.length / 9, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `character_goals` SET `progress` = `target`')) {
      if (failGoalCompletion) throw new Error('DB weg');
      const r = db.goals.get(gk(p[1], p[2], p[3]));
      if (!r || r.completed_at) return { affectedRows: 0, insertId: 0 };
      r.progress = r.target;
      r.completed_at = p[0] as string;
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `character_goals` SET `pool_id`')) {
      const r = db.goals.get(gk(p[5], p[6], p[7]));
      if (!r || r.completed_at || r.rerolled) return { affectedRows: 0, insertId: 0 };
      Object.assign(r, { pool_id: p[0], metric: p[1], target: p[2], title: p[3], xp: p[4], progress: 0, rerolled: 1 });
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('INSERT IGNORE INTO `community_goals`')) {
      if (db.community.some((r) => r.period_key === p[0])) return { affectedRows: 0, insertId: 0 };
      const id = db.community.length + 1;
      db.community.push({ id, period_key: p[0] as string, metric: p[1] as string, target: p[2] as number, title: p[3] as string, effect: p[4] as string, effect_factor: p[5] as number | null, effect_hours: p[6] as number, reached_at: null, calendar_entry_id: null, created_by: (p[7] as number | undefined) ?? null });
      return { affectedRows: 1, insertId: id };
    }
    if (sql.startsWith('UPDATE `community_goals` SET `metric`')) {
      const r = db.community.find((x) => x.period_key === p[7] && x.reached_at === null);
      if (!r) return { affectedRows: 0, insertId: 0 };
      Object.assign(r, { metric: p[0], target: p[1], title: p[2], effect: p[3], effect_factor: p[4], effect_hours: p[5], created_by: p[6] });
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `community_goals` SET `reached_at`')) {
      const r = db.community.find((x) => x.id === p[1] && x.reached_at === null);
      if (!r) return { affectedRows: 0, insertId: 0 };
      r.reached_at = p[0] as string;
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `community_goals` SET `calendar_entry_id`')) {
      const r = db.community.find((x) => x.id === p[1]);
      if (r) r.calendar_entry_id = p[0] as number;
      return { affectedRows: r ? 1 : 0, insertId: 0 };
    }
    if (sql.startsWith('INSERT INTO `calendar_entries`')) return { affectedRows: 1, insertId: ++db.calendarRows };
    if (sql.startsWith('INSERT INTO `community_goal_contrib`')) {
      for (let i = 0; i < p.length; i += 4) {
        const k = `${p[i]}|${p[i + 1]}|${p[i + 2]}`;
        db.contrib.set(k, (db.contrib.get(k) ?? 0) + (p[i + 3] as number));
      }
      return { affectedRows: p.length / 4, insertId: 0 };
    }
    if (sql.startsWith('INSERT INTO `server_setting`')) return { affectedRows: 1, insertId: 0 };
    throw new Error('unerwartet: ' + sql);
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    const snap = snapshot();
    try {
      return await fn(fakeDb);
    } catch (e) {
      db.community = snap.community;
      db.calendarRows = snap.calendarRows;
      throw e;
    }
  },
};
vi.mock('../src/server/core/db', () => ({ db: () => fakeDb }));

const Core = await import('../src/server/character/goals-core');
const A = await import('../src/server/character/achievements');
const G = await import('../src/server/character/goals');
const CG = await import('../src/server/events/community-goal');
const SS = await import('../src/server/core/server-settings');
const { setQuickTest } = await import('../src/server/core/tuning');
const { GOAL_POOL_SEED, GOALS_MIGRATIONS } = await import('../src/server/migrations/v089-goals');

interface FakeChar {
  characterId: number;
  accountId: number;
  fullName: string;
  loaded: boolean;
  online: boolean;
  exp: number;
  level: number;
  player: { id: number; admin?: boolean; char?: FakeChar; triggerEvent: (name: string, ...args: unknown[]) => void };
}
const events: { name: string; args: unknown[] }[] = [];
function makeChar(id: number): FakeChar {
  const c: FakeChar = { characterId: id, accountId: 100 + id, fullName: `Test ${id}`, loaded: true, online: true, exp: 0, level: 1, player: { id, triggerEvent: (name, ...args) => events.push({ name, args }) } };
  c.player.char = c;
  onlineChars.set(c.accountId, c);
  return c;
}
type Ch = Parameters<typeof A.trackAchievement>[0];
const asChar = (c: FakeChar) => c as unknown as NonNullable<Ch>;

/** Montag 14.12.2026 10:00 Serverzeit */
let now = new Date(2026, 11, 14, 10, 0);
const seedPool = () => {
  db.pool = GOAL_POOL_SEED.map(([kind, metric, target, title, xp, weight], i) => ({ id: i + 1, kind, metric, target, title, xp, weight, enabled: 1 }));
};
const flush = async (characterId?: number) => {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 0));
    if (characterId) await G.goalsIdle(characterId);
  }
};
const rowsOf = (cid: number, prefix: string) => [...db.goals.values()].filter((r) => r.character_id === cid && r.period_key.startsWith(prefix)).sort((a, b) => a.slot - b.slot);
/** Pool so einschränken, dass die Zuteilung feststeht */
const onlyPool = (rows: [string, string, number, number][]) => {
  db.pool = rows.map(([kind, metric, target, xp], i) => ({ id: i + 1, kind, metric, target, title: '', xp, weight: 10, enabled: 1 }));
};

beforeEach(async () => {
  setQuickTest(false);
  A.resetAchievementsForTests();
  G.resetGoals();
  CG.resetCommunityGoal();
  SS.resetSettingValues();
  notes.length = 0;
  announces.length = 0;
  events.length = 0;
  onlineChars.clear();
  db.goals.clear();
  db.community = [];
  db.contrib.clear();
  db.catches = [];
  db.calendarRows = 0;
  calendar.created.length = 0;
  calendar.activated.length = 0;
  calendar.fail = false;
  failGoalCompletion = false;
  seedPool();
  now = new Date(2026, 11, 14, 10, 0);
  G.setGoalsClock(() => now);
  CG.setCommunityClock(() => now);
  // Zuhörer wie registerGoals/registerCommunityGoal (ohne Timer/Befehle)
  A.onAchievementProgress('goals', G.handleGoalProgress);
  A.onAchievementProgress('communityGoal', CG.handleCommunityProgress);
});

/* ======================================================================== */
describe('goals-core: Zeiträume, Auswahl, Messgrößen', () => {
  it('Tag: Reset-Stunde in Serverzeit – vor 04:00 zählt noch der Vortag', () => {
    expect(Core.goalPeriod('daily', new Date(2026, 11, 14, 10, 0), 4).key).toBe('D2026-12-14');
    expect(Core.goalPeriod('daily', new Date(2026, 11, 14, 3, 59), 4).key).toBe('D2026-12-13');
    const p = Core.goalPeriod('daily', new Date(2026, 11, 14, 4, 0), 4);
    expect(p.key).toBe('D2026-12-14');
    expect(p.start).toEqual(new Date(2026, 11, 14, 4, 0));
    expect(p.end).toEqual(new Date(2026, 11, 15, 4, 0));
  });
  it('Woche: ab Montag zur Reset-Stunde; Montag 03:00 gehört noch zur Vorwoche', () => {
    expect(Core.goalPeriod('weekly', new Date(2026, 11, 20, 23, 0), 4).key).toBe('W2026-12-14'); // Sonntag
    expect(Core.goalPeriod('weekly', new Date(2026, 11, 21, 3, 0), 4).key).toBe('W2026-12-14'); // Montag vor 4 Uhr
    const p = Core.goalPeriod('weekly', new Date(2026, 11, 21, 4, 0), 4);
    expect(p.key).toBe('W2026-12-21');
    expect(p.end).toEqual(new Date(2026, 11, 28, 4, 0));
  });
  it('gleiche Eingabe → gleicher Schlüssel (idempotent); Schnellmodus mit Uhrzeit, ≤ 20 Zeichen (Spalte)', () => {
    const t = new Date(2026, 11, 14, 10, 27);
    expect(Core.goalPeriod('daily', t, 4).key).toBe(Core.goalPeriod('daily', new Date(t), 4).key);
    const q = Core.goalPeriod('daily', t, 4, 10);
    expect(q.key).toBe('D2026-12-14 10:20');
    expect(q.key.length).toBeLessThanOrEqual(20);
    expect(Core.goalPeriod('weekly', t, 4, 30).key).toBe('W2026-12-14 10:00');
  });
  it('pickGoals: gewichtet, je Messgröße höchstens einmal, Ausschluss und Gewicht 0 beachtet', () => {
    const pool: PoolEntry[] = [
      { id: 1, kind: 'daily', metric: 'fishCaught', target: 3, title: '', xp: 1, weight: 10 },
      { id: 2, kind: 'daily', metric: 'fishCaught', target: 5, title: '', xp: 1, weight: 10 },
      { id: 3, kind: 'daily', metric: 'harvests', target: 20, title: '', xp: 1, weight: 10 },
      { id: 4, kind: 'daily', metric: 'routeStops', target: 5, title: '', xp: 1, weight: 0 },
    ];
    for (let i = 0; i < 20; i++) {
      const out = Core.pickGoals(pool, 3, Math.random);
      expect(out.length).toBe(2);
      expect(new Set(out.map((e) => e.metric)).size).toBe(2);
      expect(out.some((e) => e.metric === 'routeStops')).toBe(false);
    }
    expect(Core.pickGoals(pool, 3, Math.random, new Set(['fishCaught'])).map((e) => e.metric)).toEqual(['harvests']);
  });
  it('Messgrößen nur für vorhandene Aktivitäten, Zuordnung Zähler → Messgröße, kein Erzabbau', () => {
    expect(Core.metricOfStat('fishCaught')).toBe('fishCaught');
    expect(Core.metricOfStat('paydays')).toBeNull();
    expect(Core.metricOfStat('dailyGoals')).toBeNull(); // Abschluss eines Ziels zählt nie als Zielfortschritt
    expect(Object.keys(Core.GOAL_METRICS).some((k) => /erz|ore|mining/i.test(k))).toBe(false);
    for (const [k, m] of Object.entries(Core.GOAL_METRICS)) {
      if (m.stat) expect(A.ACHIEVEMENTS.some((a) => a.stat === m.stat)).toBe(true); // nur Zähler mit Erfolgsstelle
      else expect(k).toBe('fishKg');
    }
    expect(Core.metricOfAlias('touren')).toBeNull();
    expect(Core.metricOfAlias('auftraege')).toBe('routeStops');
    expect(Core.entryTitle({ metric: 'fishCaught', target: 3, title: '' })).toBe('Fange 3-mal etwas beim Angeln');
  });
  it('V089: Pool-Seed nur mit bekannten Messgrößen, fishKg nur gemeinschaftlich, keine Geldspalte; Migration additiv', async () => {
    for (const [kind, metric, target, , xp] of GOAL_POOL_SEED) {
      expect(Core.isGoalMetric(metric)).toBe(true);
      if (kind !== 'community') expect(Core.GOAL_METRICS[metric as GoalMetricKey].personal).toBe(true);
      expect(target).toBeGreaterThan(0);
      expect(xp).toBeLessThanOrEqual(5);
    }
    expect(GOALS_MIGRATIONS[0]!.version).toBe(89);
    const sql: string[] = [];
    await GOALS_MIGRATIONS[0]!.up({ db: { query: async () => [], execute: async (s: string) => (sql.push(s), { affectedRows: 0, insertId: 0 }) } } as never);
    expect(sql.every((s) => /^(CREATE TABLE IF NOT EXISTS|INSERT IGNORE)/.test(s.trim()))).toBe(true);
    expect(sql.join('\n')).not.toMatch(/money|amount_\$|DROP|DELETE/i);
  });
});

/* ======================================================================== */
describe('Tages-/Wochenziele: Zuteilung und Reset', () => {
  it('Einloggen teilt je 3 Tages- und Wochenziele zu (verschiedene Aktivitäten), erneutes Laden teilt nichts neu zu', async () => {
    const c = makeChar(1);
    await G.loadGoalsOnLogin(1);
    const daily = rowsOf(1, 'D2026-12-14');
    const weekly = rowsOf(1, 'W2026-12-14');
    expect(daily.length).toBe(3);
    expect(weekly.length).toBe(3);
    expect(new Set(daily.map((r) => r.metric)).size).toBe(3);
    const before = JSON.stringify([...db.goals.values()]);
    G.resetGoals(); // Neustart
    G.setGoalsClock(() => now);
    await G.loadGoalsOnLogin(1);
    expect(JSON.stringify([...db.goals.values()])).toBe(before);
    expect(G.goalPeriodView(asChar(c) as never, 'daily')!.goals.map((g) => g.title)).toEqual(daily.map((r) => r.title));
  });

  it('Reset: nach der Reset-Stunde neue Tagesziele, alte bleiben in der DB; Wochenziele erst montags', async () => {
    onlyPool([
      ['daily', 'fishCaught', 3, 1],
      ['weekly', 'fishCaught', 25, 2],
    ]);
    makeChar(1);
    await G.loadGoalsOnLogin(1);
    now = new Date(2026, 11, 15, 3, 59); // vor dem Reset
    A.trackAchievement(asChar(onlineChars.get(101)!), 'fishCaught');
    await flush(1);
    expect(rowsOf(1, 'D').length).toBe(1);
    now = new Date(2026, 11, 15, 4, 1); // nach dem Reset
    await G.saveAllGoals();
    await flush(1);
    expect(rowsOf(1, 'D2026-12-15').length).toBe(1);
    expect(rowsOf(1, 'D2026-12-14')[0]!.progress).toBe(1); // alter Stand gespeichert, nicht gelöscht
    expect(rowsOf(1, 'W').length).toBe(1); // dieselbe Woche
    expect(notes.some((n) => n.text.includes('Neue Tagesziele'))).toBe(true);
  });

  it('Ereignis genau beim Zeitraumwechsel zählt für den NEUEN Zeitraum (wartet auf die Zuteilung)', async () => {
    onlyPool([['daily', 'fishCaught', 3, 1]]);
    const c = makeChar(1);
    await G.loadGoalsOnLogin(1);
    now = new Date(2026, 11, 15, 5, 0);
    A.trackAchievement(asChar(c), 'fishCaught', 2);
    await flush(1);
    expect(rowsOf(1, 'D2026-12-14')[0]!.progress).toBe(0);
    expect(G.goalState(1)!.periods.daily!.rows[0]!.progress).toBe(2);
    expect(G.goalState(1)!.periods.daily!.period.key).toBe('D2026-12-15');
  });

  it('Einstellung Anzahl 0 → keine Ziele; ausgeschaltet → keine Zählung', async () => {
    await SS.setSetting(fakeDb, 'goals.weeklyCount', 0, 1);
    const c = makeChar(1);
    await G.loadGoalsOnLogin(1);
    expect(rowsOf(1, 'W').length).toBe(0);
    await SS.setSetting(fakeDb, 'goals.enabled', false, 1);
    const fish = G.goalState(1)!.periods.daily!.rows.find((r) => r.metric === 'fishCaught');
    A.trackAchievement(asChar(c), 'fishCaught');
    if (fish) expect(fish.progress).toBe(0);
    expect((await G.goalData(asChar(c) as never)).enabled).toBe(false);
  });
});

/* ======================================================================== */
describe('Tages-/Wochenziele: Zählung, Abschluss genau einmal, Belohnung', () => {
  beforeEach(() =>
    onlyPool([
      ['daily', 'fishCaught', 3, 1],
      ['daily', 'harvests', 20, 1],
      ['weekly', 'fishCaught', 25, 2],
    ]),
  );

  it('Zählung über die Erfolgsstelle: ein Fang zählt einmal je passendem Ziel, fremde Zähler nicht', async () => {
    const c = makeChar(1);
    await G.loadGoalsOnLogin(1);
    A.trackAchievement(asChar(c), 'fishCaught');
    A.trackAchievement(asChar(c), 'paydays');
    A.trackAchievement(asChar(c), 'fishCaught', 0); // ungültig
    const st = G.goalState(1)!;
    expect(st.periods.daily!.rows.find((r) => r.metric === 'fishCaught')!.progress).toBe(1);
    expect(st.periods.daily!.rows.find((r) => r.metric === 'harvests')!.progress).toBe(0);
    expect(st.periods.weekly!.rows[0]!.progress).toBe(1);
    await G.saveAllGoals();
    expect(rowsOf(1, 'D').find((r) => r.metric === 'fishCaught')!.progress).toBe(1);
  });

  it('Abschluss genau einmal: Meldung, Erfahrung, Erfolgszähler – weitere Fänge ändern nichts', async () => {
    const c = makeChar(1);
    await G.loadGoalsOnLogin(1);
    for (let i = 0; i < 6; i++) A.trackAchievement(asChar(c), 'fishCaught');
    await flush(1);
    const row = rowsOf(1, 'D').find((r) => r.metric === 'fishCaught')!;
    expect(row.completed_at).not.toBeNull();
    expect(row.progress).toBe(3);
    expect(notes.filter((n) => n.header === 'Tagesziel geschafft').length).toBe(1);
    expect(c.exp).toBe(1);
    expect(G.goalPeriodView(asChar(c) as never, 'daily')!.goals.find((g) => g.title.includes('Angeln'))!.done).toBe(true);
    // keine Geld-Belohnung
    expect(notes.some((n) => /\$/.test(n.text))).toBe(false);
  });

  it('bereits in der DB abgeschlossen (zweite Instanz/alter Stand) → keine zweite Belohnung', async () => {
    const c = makeChar(1);
    await G.loadGoalsOnLogin(1);
    const fish = rowsOf(1, 'D').find((r) => r.metric === 'fishCaught')!;
    fish.completed_at = '2026-12-14 09:00:00'; // fremder Abschluss nach dem Laden
    for (let i = 0; i < 3; i++) A.trackAchievement(asChar(c), 'fishCaught');
    await flush(1);
    expect(notes.some((n) => n.header === 'Tagesziel geschafft')).toBe(false);
    expect(c.exp).toBe(0);
  });

  it('Schreibfehler beim Abschluss: kein Verlust, der Speicherlauf holt den Abschluss genau einmal nach', async () => {
    const c = makeChar(1);
    await G.loadGoalsOnLogin(1);
    failGoalCompletion = true;
    for (let i = 0; i < 3; i++) A.trackAchievement(asChar(c), 'fishCaught');
    await flush(1);
    expect(c.exp).toBe(0);
    failGoalCompletion = false;
    await G.saveAllGoals();
    await flush(1);
    await G.saveAllGoals();
    await flush(1);
    expect(c.exp).toBe(1);
    expect(notes.filter((n) => n.header === 'Tagesziel geschafft').length).toBe(1);
  });

  it('Erfahrung wie beim Payday: Aufstieg bei 3 × Stufe, Erfahrung abschaltbar', async () => {
    const c = makeChar(1);
    c.exp = 2;
    await G.loadGoalsOnLogin(1);
    for (let i = 0; i < 3; i++) A.trackAchievement(asChar(c), 'fishCaught');
    await flush(1);
    expect(c.level).toBe(2);
    expect(c.exp).toBe(0);
    expect(notes.some((n) => n.text.includes('Erhöhung der Sozialstufe'))).toBe(true);
    await SS.setSetting(fakeDb, 'goals.xpReward', false, 1);
    for (let i = 0; i < 20; i++) A.trackAchievement(asChar(c), 'harvests');
    await flush(1);
    expect(c.exp).toBe(0);
    expect(notes.filter((n) => n.header === 'Tagesziel geschafft').length).toBe(2);
    expect(notes.some((n) => n.text.includes('Alle Tagesziele erledigt'))).toBe(true);
  });

  it('Neustart mitten im Tag: Fortschritt bleibt, erledigte Ziele bleiben erledigt (keine zweite Belohnung)', async () => {
    const c = makeChar(1);
    await G.loadGoalsOnLogin(1);
    for (let i = 0; i < 3; i++) A.trackAchievement(asChar(c), 'fishCaught');
    for (let i = 0; i < 7; i++) A.trackAchievement(asChar(c), 'harvests');
    await flush(1);
    await G.unloadGoals(1); // Verlassen speichert
    G.resetGoals();
    G.setGoalsClock(() => now);
    const c2 = makeChar(1);
    c2.exp = 0;
    await G.loadGoalsOnLogin(1);
    const view = G.goalPeriodView(asChar(c2) as never, 'daily')!;
    expect(view.goals.find((g) => g.title.includes('Angeln'))!.done).toBe(true);
    expect(view.goals.find((g) => g.title.includes('Ernte'))!.progress).toBe(7);
    A.trackAchievement(asChar(c2), 'fishCaught');
    await flush(1);
    expect(c2.exp).toBe(0);
  });

  it('Verlassen wartet auf laufende Abschlüsse und speichert', async () => {
    const c = makeChar(1);
    await G.loadGoalsOnLogin(1);
    for (let i = 0; i < 3; i++) A.trackAchievement(asChar(c), 'fishCaught');
    A.trackAchievement(asChar(c), 'harvests', 4);
    await G.unloadGoals(1);
    expect(c.exp).toBe(1); // vor dem Speichern des Charakters angekommen
    expect(rowsOf(1, 'D').find((r) => r.metric === 'harvests')!.progress).toBe(4);
    expect(G.goalState(1)).toBeUndefined();
  });

  it('Tauschen: einmal je Zeitraum, nur offene Ziele, nie eine Aktivität doppelt', async () => {
    onlyPool([
      ['daily', 'fishCaught', 3, 1],
      ['daily', 'harvests', 20, 1],
      ['daily', 'routeStops', 5, 1],
      ['daily', 'racesFinished', 1, 1],
    ]);
    await SS.setSetting(fakeDb, 'goals.dailyCount', 2, 1);
    const c = makeChar(1);
    await G.loadGoalsOnLogin(1);
    const before = G.goalState(1)!.periods.daily!.rows.map((r) => r.metric);
    const r1 = await G.rerollGoal(asChar(c) as never, 'daily', 0);
    expect('ok' in r1).toBe(true);
    const after = G.goalState(1)!.periods.daily!.rows.map((r) => r.metric);
    expect(new Set(after).size).toBe(2);
    expect(after[0]).not.toBe(before[0]);
    expect(before).not.toContain(after[0]);
    expect(rowsOf(1, 'D')[0]!.rerolled).toBe(1);
    const r2 = await G.rerollGoal(asChar(c) as never, 'daily', 1);
    expect('error' in r2 && r2.error).toMatch(/keine weiteren/);
  });
});

/* ======================================================================== */
describe('Gemeinschaftsziel', () => {
  const week = () => Core.goalPeriod('weekly', now, 4);

  it('Ziel der Woche wird genau einmal angelegt und angekündigt (INSERT IGNORE), Neustart liest dasselbe', async () => {
    onlyPool([['community', 'routeStops', 10, 0]]);
    await CG.syncCommunityGoal();
    await CG.syncCommunityGoal();
    expect(db.community.length).toBe(1);
    expect(db.community[0]!.period_key).toBe(week().key);
    expect(db.community[0]!.effect).toBe('double_payday');
    CG.resetCommunityGoal();
    CG.setCommunityClock(() => now);
    expect(await CG.loadCommunityGoal()).toContain('Routenjob');
    expect(db.community.length).toBe(1);
  });

  it('Zählung je Spieler (auch offline per trackAchievementById), Beiträge gebündelt gespeichert, Top-Liste mit eigenem Beitrag', async () => {
    onlyPool([['community', 'routeStops', 100, 0]]);
    await CG.syncCommunityGoal();
    const c1 = makeChar(1);
    makeChar(2);
    for (let i = 0; i < 5; i++) A.trackAchievement(asChar(c1), 'routeStops');
    A.trackAchievement(asChar(onlineChars.get(102)!), 'routeStops', 3);
    await A.trackAchievementById(3, 'routeStops', 2);
    A.trackAchievement(asChar(c1), 'fishCaught'); // andere Messgröße: mitgezählt, aber nicht für dieses Ziel
    expect(CG.communityState().progress).toBe(10);
    await CG.flushContributions();
    expect(db.contrib.get(`${week().key}|routeStops|1`)).toBe(5);
    expect(db.contrib.get(`${week().key}|fishCaught|1`)).toBe(1);
    const view = (await CG.communityGoalView(asChar(c1) as never))!;
    expect(view.progress).toBe(10);
    expect(view.own).toBe(5);
    expect(view.participants).toBe(3);
    expect(view.top.map((t) => t.value)).toEqual([5, 3, 2]);
    expect(view.top[0]!.own).toBe(true);
  });

  it('Erreichen löst den Kalender-Effekt genau einmal aus (auch bei weiteren Beiträgen und parallelen Prüfungen)', async () => {
    onlyPool([['community', 'routeStops', 5, 0]]);
    await CG.syncCommunityGoal();
    const c = makeChar(1);
    for (let i = 0; i < 4; i++) A.trackAchievement(asChar(c), 'routeStops');
    expect(calendar.created.length).toBe(0);
    A.trackAchievement(asChar(c), 'routeStops');
    A.trackAchievement(asChar(c), 'routeStops');
    await Promise.all([CG.reach(), CG.syncCommunityGoal(), CG.syncCommunityGoal()]);
    await flush();
    expect(calendar.created.length).toBe(1);
    expect(calendar.activated.length).toBe(1);
    expect(calendar.created[0]!.effect).toBe('double_payday');
    expect(calendar.created[0]!.factor).toBe(2);
    expect(calendar.created[0]!.endsAt.getTime() - calendar.created[0]!.startsAt.getTime()).toBe(3 * 3_600_000);
    expect(db.community[0]!.reached_at).not.toBeNull();
    expect(db.community[0]!.calendar_entry_id).toBe(1);
    expect(announces.filter((a) => a.text.startsWith('Geschafft!')).length).toBe(1);
    for (let i = 0; i < 10; i++) A.trackAchievement(asChar(c), 'routeStops');
    await CG.syncCommunityGoal();
    await flush();
    expect(calendar.created.length).toBe(1);
  });

  it('Neustart mitten in der Woche: erreichtes Ziel löst nicht erneut aus; offenes Ziel setzt beim DB-Stand fort', async () => {
    onlyPool([['community', 'routeStops', 5, 0]]);
    await CG.syncCommunityGoal();
    const c = makeChar(1);
    for (let i = 0; i < 5; i++) A.trackAchievement(asChar(c), 'routeStops');
    await flush();
    expect(calendar.created.length).toBe(1);
    CG.resetCommunityGoal(); // Neustart
    CG.setCommunityClock(() => now);
    expect(await CG.loadCommunityGoal()).toContain('erreicht');
    await CG.syncCommunityGoal();
    expect(calendar.created.length).toBe(1);

    // nächste Woche, offenes Ziel mit Beiträgen in der DB, dann Neustart
    now = new Date(2026, 11, 22, 12, 0);
    await CG.syncCommunityGoal();
    expect(db.community.length).toBe(2);
    for (let i = 0; i < 3; i++) A.trackAchievement(asChar(c), 'routeStops');
    await CG.flushContributions();
    CG.resetCommunityGoal();
    CG.setCommunityClock(() => now);
    await CG.loadCommunityGoal();
    expect(CG.communityState().progress).toBe(3);
    A.trackAchievement(asChar(c), 'routeStops', 2);
    await flush();
    expect(calendar.created.length).toBe(2);
  });

  it('Kalenderfehler: Transaktion rollt „erreicht“ zurück, der nächste Takt löst genau einmal aus', async () => {
    onlyPool([['community', 'routeStops', 2, 0]]);
    await CG.syncCommunityGoal();
    calendar.fail = true;
    const c = makeChar(1);
    A.trackAchievement(asChar(c), 'routeStops', 2);
    await flush();
    expect(db.community[0]!.reached_at).toBeNull();
    calendar.fail = false;
    await CG.syncCommunityGoal();
    await flush();
    expect(db.community[0]!.reached_at).not.toBeNull();
    expect(calendar.created.length).toBe(1);
  });

  it('Effekt „Nur Ankündigung“: erreicht ohne Kalendertermin; Beitragende bekommen den Erfolgszähler', async () => {
    await SS.setSetting(fakeDb, 'communityGoal.effect', 'none', 1);
    onlyPool([['community', 'routeStops', 1, 0]]);
    await CG.syncCommunityGoal();
    const c = makeChar(1);
    A.trackAchievement(asChar(c), 'routeStops');
    await flush();
    expect(db.community[0]!.reached_at).not.toBeNull();
    expect(calendar.created.length).toBe(0);
    expect(announces.some((a) => a.text.includes('nur Ankündigung'))).toBe(true);
  });

  it('kg Fisch aus der Wettbewerbs-Wertung (competition_catches) – keine zweite Zählstelle', async () => {
    onlyPool([['community', 'fishKg', 5, 0]]);
    await CG.syncCommunityGoal();
    const c = makeChar(1);
    db.catches.push({ character_id: 1, kind: 'fish', measure: 3200, caught_at: '2026-12-14 09:00:00' });
    db.catches.push({ character_id: 2, kind: 'fish', measure: 1000, caught_at: '2026-12-14 09:30:00' });
    db.catches.push({ character_id: 2, kind: 'fish', measure: 9000, caught_at: '2026-12-13 09:30:00' }); // Vorwoche
    await CG.syncCommunityGoal();
    expect(CG.communityState().progress).toBe(4);
    const view = (await CG.communityGoalView(asChar(c) as never))!;
    expect(view.own).toBe(3.2);
    expect(view.unit).toBe('kg');
    db.catches.push({ character_id: 1, kind: 'fish', measure: 900, caught_at: '2026-12-14 10:00:00' });
    await CG.syncCommunityGoal();
    expect(calendar.created.length).toBe(1);
  });

  it('Team: /gemeinschaftsziel setzen nur mit Recht, nicht nach dem Erreichen; Beiträge anderer Messgrößen gehen nicht verloren', async () => {
    onlyPool([['community', 'routeStops', 1000, 0]]);
    await CG.syncCommunityGoal();
    const player = makeChar(1);
    const admin = makeChar(2);
    admin.player.admin = true;
    for (let i = 0; i < 4; i++) A.trackAchievement(asChar(player), 'harvests');
    expect('error' in (await CG.setCommunityGoal(asChar(player) as never, 'harvests', 10, 'job_bonus', 1.5, 2))).toBe(true);
    const r = await CG.setCommunityGoal(asChar(admin) as never, 'harvests', 10, 'job_bonus', 1.5, 2);
    expect('ok' in r).toBe(true);
    expect(db.community.length).toBe(1);
    expect(db.community[0]!.metric).toBe('harvests');
    expect(db.community[0]!.created_by).toBe(2);
    expect(CG.communityState().progress).toBe(4);
    expect('error' in (await CG.setCommunityGoal(asChar(admin) as never, 'harvests', 10, 'job_bonus', 9, 2))).toBe(true); // Faktor > 5
    const r2 = await CG.setCommunityGoal(asChar(admin) as never, 'harvests', 3, 'job_bonus', 1.5, 2); // sofort erreicht
    expect('ok' in r2).toBe(true);
    expect(calendar.created.length).toBe(1);
    expect(calendar.created[0]!.effect).toBe('job_bonus');
    expect('error' in (await CG.setCommunityGoal(asChar(admin) as never, 'routeStops', 10, 'none', null, 0))).toBe(true);
    expect(CG.communityGoalStatus(true)).toMatch(/Erreicht!.*Kalendertermin #1/);
  });
});

/* ======================================================================== */
describe('Anbindung', () => {
  const src = (f: string) => readFileSync(join(__dirname, '..', 'src', f), 'utf8');
  it('Zählung hängt an trackAchievement/trackAchievementById (ein Ereignis → ein emitProgress)', () => {
    const s = src('server/character/achievements.ts');
    expect(s.match(/emitProgress\(/g)!.length).toBe(3); // Definition + 2 Aufrufe
  });
  it('Client leitet goals_request/goals_reroll weiter, Profil-App zeigt Ziele', () => {
    expect(src('client/modules/phone.ts')).toContain("forward('goals_request', 'goals_reroll')");
    expect(src('client/modules/phone.ts')).toContain("toComponent('smartphone_setGoals', 'profil', 'setGoals', true)");
    const vue = readFileSync(join(__dirname, '..', 'ui', 'src', 'components', 'window', 'smartphoneApps', 'profil.vue'), 'utf8');
    expect(vue).toContain("mp.trigger('goals_reroll', kind, slot)");
    expect(vue).toContain('setGoals(data)');
  });
  it('Gemeinschaftsziel nutzt den Kalender (kein eigener Payday-/Job-Faktor)', () => {
    const s = src('server/events/community-goal.ts');
    expect(s).toContain('createSystemCalendarEntry');
    expect(s).not.toContain('applyCalendarEffects');
  });
});
