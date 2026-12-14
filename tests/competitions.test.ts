import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';
import { FISH_SPECIES, fishOfItem, formatKg, HUNT_POINTS } from '../src/shared/competitions';
import { formatValue, keyLabel, periodAt, periodLabel, placeOf, prizePlan, rollFish, rollHuntPoints, weekStart } from '../src/server/economy/competitions-core';

/** COMP – Wettbewerbe Angeln und Jagd (economy/competitions*.ts), 13.12.2026 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  SetEntityCoords: (e: number, x: number, y: number, z: number) => coords.set(e, [x, y, z]),
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  GetVehiclePedIsIn: () => 0,
  GetAllVehicles: () => [],
  GetHashKey: () => 1,
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined, stop: () => undefined }));
/** Kalender nur lesend: laufende Saison steuerbar (wie main.ts: registerCompetitions(currentSeason)) */
const season = vi.hoisted(() => ({ value: null as null | { id: number; name: string; start: string; end: string; daysLeft: number } }));
// (Saison wird registerCompetitions übergeben – kein Import von events/calendar)

/* Erfolge (ACH): Aufrufe mitschreiben, echtes Modul sonst unverändert */
const ach = vi.hoisted(() => ({ calls: [] as [number, string][] }));
vi.mock('../src/server/character/achievements', async (orig) => ({
  ...(await orig<typeof import('../src/server/character/achievements')>()),
  trackAchievementById: async (id: number, stat: string) => void ach.calls.push([id, stat]),
}));
const achOf = (stat: string) => ach.calls.filter((x) => x[1] === stat).map((x) => x[0]);

/* ---------- Mini-Datenbank ---------- */
interface CatchRow {
  id: number;
  character_id: number;
  kind: string;
  species: string;
  item_id: number | null;
  measure: number;
  period_key: string;
  tournament_id: number | null;
  caught_at: string;
}
interface TourRow {
  id: number;
  title: string;
  category: string;
  starts_at: string;
  ends_at: string;
  status: string;
  created_by: number;
  ended_by: number | null;
}
interface PrizeRow {
  id: number;
  period_key: string;
  category: string;
  place: number;
  character_id: number;
  amount: number;
  measure: number;
  notified: number;
}
const t = {
  catches: [] as CatchRow[],
  tours: [] as TourRow[],
  settlements: new Set<string>(),
  prizes: [] as PrizeRow[],
  bank: new Map<number, number>(),
  names: new Map<number, [string, string]>(),
  moneyLog: [] as SqlParam[][],
  seq: { c: 1, t: 1, p: 1 },
};
let failCatchInsert = false;
const n = (v: SqlParam | undefined) => Number(v);

function rankRows(sql: string, params: readonly SqlParam[]): Row[] {
  const kind = String(params[0]);
  let rows = t.catches.filter((c) => c.kind === kind);
  let i = 1;
  if (sql.includes('c.`period_key` = ?')) {
    const key = String(params[i++]);
    rows = rows.filter((c) => c.period_key === key);
  } else if (sql.includes('c.`tournament_id` = ?')) {
    const id = n(params[i++]);
    rows = rows.filter((c) => c.tournament_id === id);
  } else if (sql.includes('c.`caught_at` >= ?')) {
    const from = String(params[i++]);
    const to = String(params[i++]);
    rows = rows.filter((c) => c.caught_at >= from && c.caught_at < to);
  }
  const limit = n(params[i]);
  const by = new Map<number, CatchRow[]>();
  for (const r of rows) by.set(r.character_id, [...(by.get(r.character_id) ?? []), r]);
  const agg = (list: CatchRow[]) =>
    sql.includes('MAX(c.`measure`)') ? Math.max(...list.map((x) => x.measure)) : sql.includes('COUNT(*)') ? list.length : list.reduce((s, x) => s + x.measure, 0);
  return [...by.entries()]
    .map(([cid, list]) => ({ cid, v: agg(list), first_id: Math.min(...list.map((x) => x.id)), firstname: t.names.get(cid)?.[0] ?? null, lastname: t.names.get(cid)?.[1] ?? null }))
    .sort((a, b) => b.v - a.v || a.first_id - b.first_id)
    .slice(0, limit);
}

const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    const rows = (r: unknown[]) => r as T[];
    if (sql.includes('FROM `competition_catches` c LEFT JOIN')) return rows(rankRows(sql, params));
    if (sql.startsWith('SELECT DISTINCT `period_key` FROM `competition_catches`'))
      return rows(
        [...new Set(t.catches.map((c) => c.period_key))]
          .filter((k) => k < String(params[0]) && !t.settlements.has(k))
          .sort()
          .slice(0, 5)
          .map((k) => ({ period_key: k })),
      );
    if (sql.includes("FROM `competition_tournaments` WHERE `status` = 'running'"))
      return rows(t.tours.filter((x) => x.status === 'running').sort((a, b) => b.id - a.id).slice(0, 1));
    if (sql.startsWith('SELECT `moneyBank` FROM `characters`')) return rows(t.bank.has(n(params[0])) ? [{ moneyBank: t.bank.get(n(params[0])) }] : []);
    if (sql.includes('FROM `competition_prizes` WHERE `character_id` = ? AND `notified` = 0'))
      return rows(t.prizes.filter((p) => p.character_id === n(params[0]) && p.notified === 0).sort((a, b) => a.id - b.id));
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    const ok = (affectedRows = 1, insertId = 0) => ({ affectedRows, insertId });
    if (sql.startsWith('INSERT INTO `competition_catches`')) {
      if (failCatchInsert) throw new Error('DB weg');
      const id = t.seq.c++;
      t.catches.push({
        id,
        character_id: n(params[0]),
        kind: String(params[1]),
        species: String(params[2]),
        item_id: params[3] === null ? null : n(params[3]),
        measure: n(params[4]),
        period_key: String(params[5]),
        tournament_id: params[6] === null ? null : n(params[6]),
        caught_at: String(params[7]),
      });
      return ok(1, id);
    }
    if (sql.startsWith('INSERT IGNORE INTO `competition_settlements`')) {
      if (t.settlements.has(String(params[0]))) return ok(0);
      t.settlements.add(String(params[0]));
      return ok();
    }
    if (sql.startsWith('UPDATE `characters` SET `moneyBank` = `moneyBank` + ?')) {
      const id = n(params[1]);
      if (!t.bank.has(id)) return ok(0);
      t.bank.set(id, t.bank.get(id)! + n(params[0]));
      return ok();
    }
    if (sql.startsWith('INSERT INTO `competition_prizes`')) {
      if (t.prizes.some((p) => p.period_key === params[0] && p.category === params[1] && p.place === n(params[2]))) throw new Error('Duplicate entry');
      const id = t.seq.p++;
      t.prizes.push({ id, period_key: String(params[0]), category: String(params[1]), place: n(params[2]), character_id: n(params[3]), amount: n(params[4]), measure: n(params[5]), notified: 0 });
      return ok(1, id);
    }
    if (sql.startsWith('UPDATE `competition_prizes` SET `notified` = 1')) {
      for (const id of params) {
        const p = t.prizes.find((x) => x.id === n(id));
        if (p) p.notified = 1;
      }
      return ok(params.length);
    }
    if (sql.startsWith('INSERT INTO `competition_tournaments`')) {
      const id = t.seq.t++;
      t.tours.push({ id, title: String(params[0]), category: String(params[1]), starts_at: String(params[2]), ends_at: String(params[3]), status: 'running', created_by: n(params[4]), ended_by: null });
      return ok(1, id);
    }
    if (sql.startsWith("UPDATE `competition_tournaments` SET `status` = 'finished'")) {
      const x = t.tours.find((r) => r.id === n(params[0]) && r.status === 'running');
      if (!x) return ok(0);
      x.status = 'finished';
      return ok();
    }
    if (sql.startsWith('UPDATE `competition_tournaments` SET `ends_at` = ?')) {
      const x = t.tours.find((r) => r.id === n(params[2]) && r.status === 'running');
      if (!x) return ok(0);
      x.ends_at = String(params[0]);
      x.ended_by = n(params[1]);
      return ok();
    }
    if (sql.startsWith("UPDATE `competition_tournaments` SET `status` = 'cancelled'")) {
      const x = t.tours.find((r) => r.id === n(params[1]) && r.status === 'running');
      if (!x) return ok(0);
      x.status = 'cancelled';
      x.ended_by = n(params[0]);
      return ok();
    }
    if (sql.includes('INSERT INTO `log_money`')) t.moneyLog.push([...params]);
    return ok();
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    const snap = JSON.stringify({ settlements: [...t.settlements], prizes: t.prizes, bank: [...t.bank], tours: t.tours });
    try {
      return await fn(fakeDb);
    } catch (e) {
      const s = JSON.parse(snap) as { settlements: string[]; prizes: PrizeRow[]; bank: [number, number][]; tours: TourRow[] };
      t.settlements = new Set(s.settlements);
      t.prizes = s.prizes;
      t.bank = new Map(s.bank);
      t.tours = s.tours;
      throw e;
    }
  },
};

type Ch = import('../src/server/character/character').Character;
let C: typeof import('../src/server/economy/competitions');
let F: typeof import('../src/server/economy/fishing');
let SS: typeof import('../src/server/core/server-settings');
let perms: typeof import('../src/server/core/permissions');
let hooks: typeof import('../src/server/core/hooks').hooks;
let chars: typeof import('../src/server/character/character');
let a: Ch;
let b: Ch;
let o: Ch;
let clock = new Date(2026, 11, 9, 12, 0);
const flush = () => new Promise((r) => setTimeout(r, 0));
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const announcements = () => emitted.filter((e) => e.target === 1 && e.name === 'announce_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
/** Fang direkt eintragen (kontrollierter Messwert) */
const fish = async (c: Ch, item: number, frac: number) => {
  C.setCompetitionRandom(() => frac);
  const r = C.recordFishCatch(c, item);
  await flush();
  return r;
};
const hunt = async (c: Ch, kind: 'deer' | 'boar' | 'coyote', frac: number) => {
  C.setCompetitionRandom(() => frac);
  const r = C.recordHuntKill(c, kind, kind);
  await flush();
  return r;
};

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([
    { itemID: 4, name: 'Handy', weight: 0.2, usable: true },
    { itemID: 106, name: 'Angel', weight: 1, usable: false },
    { itemID: 107, name: 'Köder', weight: 0.1, usable: false },
    { itemID: 113, name: 'Karpfen', weight: 1, usable: false },
  ]);
  SS = await import('../src/server/core/server-settings');
  perms = await import('../src/server/core/permissions');
  ({ hooks } = await import('../src/server/core/hooks'));
  C = await import('../src/server/economy/competitions');
  F = await import('../src/server/economy/fishing');
  C.registerCompetitions(() => season.value);
  chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { firstname: first, lastname: 'Muster', loaded: true, online: true });
    chars.characters.set(p.accountId, c);
    t.names.set(src * 100, [first, 'Muster']);
    return c;
  };
  a = mk(1, 'Anna');
  b = mk(2, 'Ben');
  o = mk(3, 'Otto');
  perms.setAdminLevel(a.player, 6);
});

beforeEach(() => {
  ach.calls.length = 0;
  emitted.length = 0;
  failCatchInsert = false;
  t.catches = [];
  t.tours = [];
  t.settlements = new Set();
  t.prizes = [];
  t.moneyLog = [];
  t.seq = { c: 1, t: 1, p: 1 };
  t.bank = new Map([
    [100, 1000],
    [200, 1000],
    [300, 1000],
  ]);
  season.value = null;
  SS.resetSettingValues();
  C.resetCompetitions();
  C.setCompetitionRandom(null);
  clock = new Date(2026, 11, 9, 12, 0); // Mittwoch
  C.setCompetitionClock(() => clock);
  for (const c of [a, b, o]) {
    c.moneyBank = 1000;
    chars.characters.set(c.accountId, c);
    c.inv.removeItem(4);
  }
});

/* ---------- Reine Logik ---------- */
describe('Wertungszeitraum und Messwerte', () => {
  it('Woche Mo 00:00 bis So 24:00 (Serverzeit), Schlüssel = Montag', () => {
    expect(periodAt(new Date(2026, 11, 13, 23, 59)).key).toBe('2026-12-07'); // Sonntag
    expect(periodAt(new Date(2026, 11, 14, 0, 0)).key).toBe('2026-12-14'); // Montag
    expect(periodAt(new Date(2027, 0, 1, 10, 0)).key).toBe('2026-12-28'); // Jahreswechsel
    expect(weekStart(new Date(2026, 11, 7, 0, 0)).getDate()).toBe(7);
    expect(periodLabel(periodAt(new Date(2026, 11, 9)))).toBe('07.12.–13.12.2026');
    expect(keyLabel('2026-12-07')).toBe('07.12.–13.12.2026');
  });
  it('Schnellmodus: 10-Minuten-Takte, Schlüssel bleiben zeitlich sortiert', () => {
    const p = periodAt(new Date(2026, 11, 13, 10, 27), 10);
    expect(p.key).toBe('2026-12-13 10:20');
    expect(p.end.getMinutes()).toBe(30);
    expect('2026-12-07' < p.key).toBe(true);
    expect(keyLabel(p.key)).toBe('13.12. 10:20 (Testtakt)');
  });
  it('Fischgewicht je Art und Größenklasse, Müll zählt nicht', () => {
    expect(rollFish(109)).toBeNull(); // Algen
    expect(rollFish(110)).toBeNull(); // Schuh
    expect(rollFish(308)).toBeNull(); // Schrott
    // Karpfen 1–15 kg: klein (133) 1–5,9 kg, groß (139) 10,8–15 kg
    expect(rollFish(133, () => 0)!.grams).toBe(1000);
    expect(rollFish(139, () => 0.999999)!.grams).toBe(15000);
    expect(rollFish(139, () => 0)!.grams).toBe(10800);
    const s = rollFish(113, () => 0.5)!;
    expect(s).toMatchObject({ species: 'karpfen', name: 'Karpfen' });
    expect(s.grams).toBeGreaterThan(5000);
    expect(s.grams).toBeLessThan(11000);
  });
  it('jede Fangart aus economy/fishing.ts hat eine Gewichtsspanne (gleiche Größenklasse)', () => {
    for (const row of [...F.LEGAL, ...F.ILLEGAL_EXTRA]) {
      for (const [i, item] of [row[1], row[2], row[3]].entries()) expect(fishOfItem(item), `Item ${item}`).toMatchObject({ size: i });
    }
    expect(FISH_SPECIES).toHaveLength(F.LEGAL.length + F.ILLEGAL_EXTRA.length);
  });
  it('Jagdpunkte je Art im Bereich', () => {
    for (const kind of ['deer', 'boar', 'coyote'] as const) {
      expect(rollHuntPoints(kind, () => 0)).toBe(HUNT_POINTS[kind][0]);
      expect(rollHuntPoints(kind, () => 0.99999)).toBe(HUNT_POINTS[kind][1]);
    }
  });
  it('Anzeige, Preisplan und Platz', () => {
    expect(formatKg(4321)).toBe('4,32 kg');
    expect(formatKg(35)).toBe('0,035 kg');
    expect(formatValue('fishCount', 1)).toBe('1 Fisch');
    expect(formatValue('huntPoints', 12)).toBe('12 Punkte');
    expect(prizePlan([500, 250, 100], 5, 2)).toEqual([[1, 500], [2, 250], [3, 100]]);
    expect(prizePlan([500, 250, 100], 2, 2)).toEqual([[1, 500], [2, 250]]);
    expect(prizePlan([500, 250, 100], 1, 2)).toEqual([]); // zu wenige Teilnehmer
    expect(prizePlan([500, 0, 100], 3, 1)).toEqual([[1, 500], [3, 100]]); // 0 = aus
    expect(placeOf([{ characterId: 5 }, { characterId: 7 }], 7)).toBe(2);
    expect(placeOf([{ characterId: 5 }], 9)).toBeNull();
  });
});

/* ---------- Wertungseinträge ---------- */
describe('Fänge werten', () => {
  it('Angeln: Fang am gültigen Platz bekommt einen Wertungseintrag, Item und Köder wie bisher', async () => {
    coords.set(1, [10, 20, 1]);
    F.setFishingSpots([{ x: 10, y: 20, z: 1 }]);
    F.resetFishing();
    a.inv.addItem(106, 1);
    a.inv.addItem(107, 1);
    const seq = [0, 0, 0.5, 0.5]; // Start: Wartezeit; Einholen: kein Müll, Wurf 40 (Karpfen), Größe normal
    const random = () => seq.shift() ?? 0;
    expect(F.fishKey(a.player, a, false, random)).toBe(true);
    F.fishingStateOf(a)!.found = true;
    C.setCompetitionRandom(() => 0.5);
    expect(F.fishKey(a.player, a, false, random)).toBe(true);
    await flush();
    expect(a.inv.getItemAmount(113)).toBe(1);
    expect(a.inv.getItemAmount(107)).toBe(0);
    expect(t.catches).toHaveLength(1);
    expect(t.catches[0]).toMatchObject({ character_id: 100, kind: 'fish', species: 'karpfen', item_id: 113, period_key: '2026-12-07', tournament_id: null });
    expect(notes(1).some((x) => x.startsWith('Karpfen: ') && x.includes('kg'))).toBe(true);
    a.inv.removeItem(113);
    a.inv.removeItem(106);
  });
  it('Angeln ohne gültigen Platz: kein Fang, kein Eintrag (keine neue Lücke)', async () => {
    coords.set(1, [500, 500, 1]);
    F.setFishingSpots([{ x: 10, y: 20, z: 1 }]);
    expect(F.fishKey(a.player, a, false, () => 0)).toBe(false);
    await flush();
    expect(t.catches).toHaveLength(0);
  });
  it('Jagd: Punkte nach dem Ausnehmen; Aufruf in hunting.ts nach der Ausbeute', async () => {
    expect(await hunt(a, 'boar', 0)).toBe(10);
    expect(t.catches[0]).toMatchObject({ kind: 'hunt', species: 'boar', measure: 10, item_id: null });
    const src = readFileSync(join(__dirname, '..', 'src', 'server', 'economy', 'hunting.ts'), 'utf8');
    const loot = src.indexOf('addItemSelfSelect(itemId, n)');
    const record = src.indexOf('recordHuntKill(c, a.def.kind, a.def.name)');
    expect(loot).toBeGreaterThan(0);
    expect(record).toBeGreaterThan(loot);
  });
  it('Müll und abgeschaltete Wertung erzeugen keinen Eintrag; DB-Fehler stört das Spiel nicht', async () => {
    expect(await fish(a, 109, 0.5)).toBeNull();
    await SS.setSetting(fakeDb, 'competition.enabled', false, 1);
    expect(await fish(a, 113, 0.5)).toBeNull();
    expect(await hunt(a, 'deer', 0.5)).toBe(0);
    expect(t.catches).toHaveLength(0);
    await SS.setSetting(fakeDb, 'competition.enabled', true, 1);
    failCatchInsert = true;
    expect(await fish(a, 113, 0.5)).not.toBeNull();
    expect(t.catches).toHaveLength(0);
    expect(notes(1).some((x) => x.startsWith('Karpfen'))).toBe(false);
  });
});

/* ---------- Ranglisten und App ---------- */
describe('Ranglisten', () => {
  it('Woche: größter Fisch, meiste Fische, Jagdpunkte mit eigenem Platz', async () => {
    await fish(a, 133, 0); // 1,0 kg
    await fish(a, 133, 0);
    await fish(b, 139, 0); // 10,8 kg
    await hunt(b, 'deer', 0); // 8
    await hunt(a, 'coyote', 0); // 12
    await hunt(a, 'deer', 0); // 8 → 20
    expect((await C.ranking('fishBiggest', { type: 'period', key: '2026-12-07' }, 10)).map((r) => [r.name, r.value])).toEqual([
      ['Ben Muster', 10800],
      ['Anna Muster', 1000],
    ]);
    expect((await C.ranking('fishCount', { type: 'period', key: '2026-12-07' }, 10)).map((r) => r.characterId)).toEqual([100, 200]);
    expect((await C.ranking('huntPoints', { type: 'all' }, 10)).map((r) => r.value)).toEqual([20, 8]);
    a.inv.addItem(4, 1);
    await call('competition_request', 1);
    const data = JSON.parse(String(to(1, 'smartphone_setCompetitionData').at(-1)!.args[0])) as {
      week: { label: string; boards: { category: string; own: { place: number; value: string } | null; top: { name: string; own: boolean }[] }[] };
      season: unknown;
      tournament: unknown;
      prizes: number[];
    };
    expect(data.week.label).toBe('07.12.–13.12.2026');
    const biggest = data.week.boards.find((x) => x.category === 'fishBiggest')!;
    expect(biggest.own).toEqual({ place: 2, value: '1,00 kg' });
    expect(biggest.top[1]).toMatchObject({ name: 'Anna Muster', own: true });
    expect(data.season).toBeNull();
    expect(data.tournament).toBeNull();
    expect(data.prizes).toEqual([5000, 2500, 1000]);
  });
  it('Gesamtprüfung 13.12.2026 (Perf.): gleichzeitige App-Aufrufe teilen laufende Ranglisten-Abfragen (Single-Flight)', async () => {
    await fish(a, 133, 0);
    const orig = fakeDb.query;
    let rankQueries = 0;
    fakeDb.query = (async (sql: string, params: readonly SqlParam[] = []) => {
      if (sql.includes('FROM `competition_catches` c LEFT JOIN')) {
        rankQueries++;
        await new Promise((r) => setTimeout(r, 5));
      }
      return orig.call(fakeDb, sql, params);
    }) as typeof fakeDb.query;
    try {
      C.resetCompetitions();
      await C.competitionData(a);
      const single = rankQueries;
      expect(single).toBeGreaterThan(0);
      C.resetCompetitions(); // Zwischenspeicher leer – wie nach Ablauf
      rankQueries = 0;
      const [x, y, z] = await Promise.all([C.competitionData(a), C.competitionData(b), C.competitionData(a)]);
      expect(rankQueries).toBe(single); // vorher dreimal so viele
      expect(JSON.stringify(x)).toBe(JSON.stringify(z));
      expect(y).toBeTruthy();
    } finally {
      fakeDb.query = orig;
    }
  });
  it('App nur mit Handy (ohne Handy keine Antwort)', async () => {
    await call('competition_request', 2);
    expect(to(2, 'smartphone_setCompetitionData')).toHaveLength(0);
  });
  it('Saison aus dem Kalender (nur lesend): Zeitraum der laufenden Saison', async () => {
    clock = new Date(2026, 10, 20, 12, 0);
    await fish(a, 133, 0); // vor der Saison
    clock = new Date(2026, 11, 5, 12, 0);
    await fish(b, 133, 0); // in der Saison
    season.value = { id: 1, name: 'Winter', start: '2026-12-01', end: '2026-12-31', daysLeft: 20 };
    clock = new Date(2026, 11, 9, 12, 0);
    a.inv.addItem(4, 1);
    await call('competition_request', 1);
    const data = JSON.parse(String(to(1, 'smartphone_setCompetitionData').at(-1)!.args[0])) as { season: { name: string; label: string; boards: { category: string; participants: number; own: unknown }[] } };
    expect(data.season.name).toBe('Winter');
    expect(data.season.label).toBe('01.12.2026 – 31.12.2026');
    const count = data.season.boards.find((x) => x.category === 'fishCount')!;
    expect(count.participants).toBe(1);
    expect(count.own).toBeNull();
  });
  it('SEASON: einheitliche Saison-Quelle (season-scoring), Saisonpreise Standard 0, ohne Auswertung keine „Letzte Saison“', async () => {
    const Z = await import('../src/server/events/season-scoring');
    season.value = { id: 1, name: 'Winter', start: '2026-12-01', end: '2026-12-31', daysLeft: 20 };
    expect(Z.activeSeasonWindow()).toMatchObject({ id: 1, name: 'Winter', label: '01.12.2026 – 31.12.2026' });
    a.inv.addItem(4, 1);
    await call('competition_request', 1);
    const data = JSON.parse(String(to(1, 'smartphone_setCompetitionData').at(-1)!.args[0])) as { seasonPrizes: number[]; seasonMinParticipants: number; lastSeason: unknown };
    expect(data.seasonPrizes).toEqual([0, 0, 0]);
    expect(data.seasonMinParticipants).toBe(2);
    expect(data.lastSeason).toBeNull();
    season.value = null;
    expect(Z.activeSeasonWindow()).toBeNull();
  });
});

/* ---------- Wochenpreise ---------- */
describe('Wochenwertung und Auszahlung', () => {
  const setupWeek = async () => {
    await fish(a, 139, 0.5); // größter Fisch: Anna
    await fish(b, 133, 0);
    await fish(b, 133, 0);
    await fish(o, 133, 0); // Otto: 1 Fisch
    await hunt(o, 'coyote', 0.999); // 20 Punkte
    await hunt(b, 'deer', 0); // 8 Punkte
  };
  it('zahlt nach Wochenende einmalig – online ins geladene Konto, offline per DB (keine Überschreibung)', async () => {
    await setupWeek();
    chars.characters.delete(o.accountId); // Otto ist offline
    clock = new Date(2026, 11, 14, 0, 1);
    expect(await C.checkWeekly(clock)).toEqual([]); // Karenzzeit 2 min
    clock = new Date(2026, 11, 14, 0, 3);
    const [s] = await C.checkWeekly(clock);
    expect(s!.key).toBe('2026-12-07');
    // Größter Fisch: Anna 1., Ben 2., Otto 3.; Meiste Fische: Ben 1., Anna 2., Otto 3.; Jagd: Otto 1., Ben 2.
    expect(s!.paid.map((p) => [p.category, p.place, p.characterId, p.amount])).toEqual([
      ['fishBiggest', 1, 100, 5000],
      ['fishBiggest', 2, 200, 2500],
      ['fishBiggest', 3, 300, 1000],
      ['fishCount', 1, 200, 5000],
      ['fishCount', 2, 100, 2500],
      ['fishCount', 3, 300, 1000],
      ['huntPoints', 1, 300, 5000],
      ['huntPoints', 2, 200, 2500],
    ]);
    // DB-Kontostände (auch offline)
    expect(t.bank.get(100)).toBe(1000 + 7500);
    expect(t.bank.get(200)).toBe(1000 + 10000);
    expect(t.bank.get(300)).toBe(1000 + 7000);
    // geladene Konten nachgezogen (das Speichern schreibt absolut)
    expect(a.moneyBank).toBe(8500);
    expect(b.moneyBank).toBe(11000);
    expect(o.moneyBank).toBe(1000); // offline: nicht im Speicher
    // Geldverlauf: auch für den Offline-Gewinner mit neuem Kontostand
    expect(t.moneyLog.filter((m) => m[0] === 300).map((m) => m[1])).toEqual([2000, 3000, 8000]);
    // Benachrichtigung: online sofort, offline offen
    expect(t.prizes.filter((p) => p.character_id === 300).every((p) => p.notified === 0)).toBe(true);
    expect(t.prizes.filter((p) => p.character_id !== 300).every((p) => p.notified === 1)).toBe(true);
    expect(notes(1).some((x) => x.includes('Platz 1 in „Größter Fisch“'))).toBe(true);
    expect(announcements().at(-1)).toContain('Größter Fisch: Anna Muster');
    expect(announcements().at(-1)).toContain('Beste Jagd: Otto Muster (20 Punkte)');
    // Erfolge (ACH): Plätze 1–3 je Kategorie, auch für den Offline-Gewinner (trackAchievementById)
    expect(achOf('compWeeklyWins').sort()).toEqual([100, 200, 300]);
    expect(achOf('compPodiums').sort()).toEqual([100, 100, 200, 200, 200, 300, 300, 300]);
    expect(achOf('compTournamentWins')).toEqual([]);
    // keine Doppelauszahlung (auch nach „Neustart“)
    C.resetCompetitions();
    expect(await C.checkWeekly(new Date(2026, 11, 14, 0, 10))).toEqual([]);
    expect(t.bank.get(100)).toBe(8500);
    expect(ach.calls).toHaveLength(11); // keine zweite Zählung
    // Otto loggt sich ein → Meldung, danach vermerkt
    chars.characters.set(o.accountId, o);
    emitted.length = 0;
    await hooks.characterLoaded.run(o.player);
    expect(notes(3).filter((x) => x.startsWith('Glückwunsch'))).toHaveLength(3);
    expect(notes(3)[0]).toContain('Woche 07.12.–13.12.2026');
    expect(t.prizes.every((p) => p.notified === 1)).toBe(true);
  });
  it('Preis 0 = aus, Mindestteilnehmer, gelöschter Charakter bekommt nichts', async () => {
    await SS.setSetting(fakeDb, 'competition.weeklyPrize2', 0, 1);
    await SS.setSetting(fakeDb, 'competition.minParticipants', 3, 1);
    await fish(a, 139, 0.5);
    await fish(b, 133, 0);
    await fish(o, 133, 0);
    await hunt(a, 'deer', 0); // nur 1 Jäger → keine Jagdpreise
    t.bank.delete(300); // Otto gelöscht
    const [s] = await C.checkWeekly(new Date(2026, 11, 14, 0, 5));
    expect(s!.paid.map((p) => [p.category, p.place, p.characterId])).toEqual([
      ['fishBiggest', 1, 100],
      ['fishCount', 1, 100],
    ]);
    expect(s!.leaders.find((l) => l.category === 'huntPoints')?.name).toBe('Anna Muster'); // Sieger wird trotzdem genannt
    // Erfolge (ACH): Jagd mit nur 1 Teilnehmer (< 3) zählt nicht; Preis 0 ändert an der Platzierung nichts
    expect(achOf('compWeeklyWins')).toEqual([100, 100]);
    expect(achOf('compPodiums')).toHaveLength(6);
  });
  it('Fehler in der Abrechnung: nichts gebucht, neuer Versuch im nächsten Takt', async () => {
    await fish(a, 139, 0.5);
    await fish(b, 133, 0);
    const exec = fakeDb.execute;
    fakeDb.execute = async (sql, params) => {
      if (String(sql).startsWith('INSERT INTO `competition_prizes`') && String(params?.[1]) === 'fishCount') throw new Error('DB weg');
      return exec(sql, params);
    };
    try {
      expect(await C.checkWeekly(new Date(2026, 11, 14, 0, 5))).toEqual([]);
    } finally {
      fakeDb.execute = exec;
    }
    expect(t.bank.get(100)).toBe(1000);
    expect(t.settlements.size).toBe(0);
    expect(ach.calls).toEqual([]); // Erfolge (ACH): erst nach dem Commit
    expect(a.moneyBank).toBe(1000);
    const [s] = await C.checkWeekly(new Date(2026, 11, 14, 0, 6));
    expect(s!.paid.length).toBeGreaterThan(0);
    expect(t.bank.get(100)).toBe(1000 + 5000 + 5000); // größter Fisch und meiste Fische (früherer erster Fang)
  });
});

/* ---------- Turnier ---------- */
describe('Turnier', () => {
  it('nur mit Recht; Dauergrenzen; nur ein Turnier gleichzeitig', async () => {
    expect(await C.startTournament(b.player, b, 'fishBiggest', 30, '')).toEqual({ error: 'Dazu fehlt dir das Recht.' });
    expect(await C.startTournament(a.player, a, 'fishBiggest', 2, '')).toEqual({ error: 'Dauer: 10–240 Minuten.' });
    expect(await C.startTournament(a.player, a, 'fishBiggest', 30, 'Großes Angeln')).toMatchObject({ ok: expect.stringContaining('Turnier #1 gestartet') });
    expect(announcements().at(-1)).toContain('Angelturnier „Großes Angeln“ hat begonnen');
    expect(await C.startTournament(a.player, a, 'huntPoints', 30, '')).toEqual({ error: 'Es läuft bereits ein Turnier.' });
    expect(C.categoryFromWord('jagd')).toBe('huntPoints');
    expect(C.categoryFromWord('anzahl')).toBe('fishCount');
    expect(C.categoryFromWord('quatsch')).toBeNull();
  });
  it('Fänge passender Art zählen; Ende im Takt mit Wertung, Preisen und Siegerankündigung', async () => {
    await C.startTournament(a.player, a, 'fishBiggest', 30, '');
    await fish(a, 133, 0); // 1 kg
    await fish(b, 139, 0); // 10,8 kg
    await hunt(a, 'deer', 0); // andere Art → kein Turnierfang
    expect(t.catches.map((c) => c.tournament_id)).toEqual([1, 1, null]);
    clock = new Date(clock.getTime() + 29 * 60_000);
    await C.competitionTick(clock);
    expect(C.competitionState().tournament).not.toBeNull();
    clock = new Date(clock.getTime() + 2 * 60_000);
    await fish(a, 139, 0.9); // nach dem Ende → zählt nicht fürs Turnier
    expect(t.catches.at(-1)!.tournament_id).toBeNull();
    await C.competitionTick(clock);
    expect(C.competitionState().tournament).toBeNull();
    expect(t.tours[0]!.status).toBe('finished');
    expect(t.prizes.map((p) => [p.period_key, p.place, p.character_id, p.amount])).toEqual([
      ['t:1', 1, 200, 3000],
      ['t:1', 2, 100, 1500],
    ]);
    expect(b.moneyBank).toBe(4000);
    expect(announcements().at(-1)).toContain('Sieger: Ben Muster (10,80 kg)');
    expect(ach.calls).toEqual([[200, 'compTournamentWins']]); // Erfolge (ACH): nur der Turniersieger
  });
  it('vorzeitig werten (/turnier ende) und abbrechen ohne Preise', async () => {
    await C.startTournament(a.player, a, 'fishCount', 60, '');
    await fish(b, 133, 0);
    await fish(a, 133, 0);
    const s = await C.finishTournament({ p: a.player, c: a });
    expect(s!.paid.map((p) => p.characterId)).toEqual([200, 100]);
    expect(t.tours[0]!.ended_by).toBe(100);
    await C.startTournament(a.player, a, 'huntPoints', 60, '');
    await hunt(b, 'deer', 0);
    await hunt(a, 'deer', 0);
    expect(await C.cancelTournament(b.player, b)).toEqual({ error: 'Dazu fehlt dir das Recht.' });
    expect(await C.cancelTournament(a.player, a)).toEqual({ ok: 'Turnier #2 abgebrochen.' });
    expect(t.tours[1]!.status).toBe('cancelled');
    expect(ach.calls).toEqual([[200, 'compTournamentWins']]); // Erfolge (ACH): abgebrochenes Turnier zählt nicht
    expect(t.prizes.filter((p) => p.period_key === 't:2')).toHaveLength(0);
    await C.competitionTick(new Date(clock.getTime() + 2 * 3_600_000));
    expect(t.prizes.filter((p) => p.period_key === 't:2')).toHaveLength(0);
  });
  it('Gesamtprüfung 13.12.2026: /turnier ende während der Wochenabrechnung wartet und wertet danach', async () => {
    await C.startTournament(a.player, a, 'fishCount', 60, '');
    await fish(b, 133, 0);
    await fish(a, 133, 0);
    let release = () => undefined as void;
    const gate = new Promise<void>((r) => (release = r));
    const query = fakeDb.query;
    fakeDb.query = (async (sql: string, params?: readonly SqlParam[]) => {
      if (sql.startsWith('SELECT DISTINCT `period_key`')) await gate;
      return query(sql, params);
    }) as typeof query;
    try {
      const weekly = C.checkWeekly(clock);
      expect(C.competitionState().settling).toBe(true);
      const fin = C.finishTournament({ p: a.player, c: a });
      await Promise.resolve();
      expect(t.tours[0]!.status).toBe('running'); // wartet auf die Wochenabrechnung
      release();
      const s = await fin;
      await weekly;
      expect(s).not.toBeNull();
      expect(s!.paid.map((p) => p.characterId)).toEqual([200, 100]);
      expect(t.tours[0]!.status).toBe('finished');
      expect(C.competitionState().settling).toBe(false);
    } finally {
      fakeDb.query = query;
    }
  });
  it('Neustart: laufendes Turnier wird geladen und ein überfälliges gewertet', async () => {
    await C.startTournament(a.player, a, 'fishBiggest', 30, '');
    await fish(b, 133, 0);
    await fish(a, 139, 0);
    C.resetCompetitions();
    await C.loadCompetitions(fakeDb);
    expect(C.competitionState().tournament).toMatchObject({ id: 1, category: 'fishBiggest' });
    await C.competitionTick(new Date(clock.getTime() + 40 * 60_000));
    expect(t.tours[0]!.status).toBe('finished');
    expect(t.prizes).toHaveLength(2);
  });
});

describe('Erfolge (ACH): Saison-Ziele', () => {
  it('zählt gewertete Einträge des Charakters in der laufenden Saison; ohne Saison null', async () => {
    const q = {
      query: async (sql: string, p: readonly SqlParam[]) => {
        expect(sql).toContain('FROM `competition_catches` WHERE `character_id` = ? AND `caught_at` >= ? AND `caught_at` < ?');
        return [{ n: t.catches.filter((c) => c.character_id === p[0] && c.caught_at >= String(p[1]) && c.caught_at < String(p[2])).length }];
      },
    } as unknown as Queryable;
    expect(await C.seasonEntries(100, q)).toBeNull();
    clock = new Date(2026, 10, 20, 12, 0);
    await fish(a, 133, 0); // vor der Saison
    clock = new Date(2026, 11, 5, 12, 0);
    await fish(a, 133, 0);
    await hunt(a, 'deer', 0);
    await fish(b, 133, 0);
    season.value = { id: 1, name: 'Winter', start: '2026-12-01', end: '2026-12-31', daysLeft: 20 };
    expect(await C.seasonEntries(100, q)).toEqual({ name: 'Winter', label: '01.12.2026 – 31.12.2026', daysLeft: 20, entries: 2 });
    expect((await C.seasonEntries(300, q))!.entries).toBe(0);
  });
});
