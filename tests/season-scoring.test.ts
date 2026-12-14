import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';
import { inWindow, pointsText, raceStandings, trackBoards, windowOf, windowOfInfo, type TrackTimeRow } from '../src/server/events/season-core';

/** SEASON – Saison-Wertung Rennen/Wettbewerbe (events/season-*.ts), 14.12.2026 */
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
  GetEntityHeading: () => 0,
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

/* ---------- Mini-Datenbank ---------- */
interface TimeRow {
  id: number;
  track_id: number;
  character_id: number;
  time_ms: number;
  created_at: string;
  invalidated_at: string | null;
}
interface SeasonRow {
  id: number;
  name: string;
  starts_at: string;
  ends_at: string;
  deleted_at: string | null;
}
interface ResultRow {
  season_id: number;
  board: string;
  place: number;
  character_id: number;
  name: string;
  label: string;
  value: number;
  display: string;
  amount: number;
  notified: number;
}
const t = {
  tracks: new Map<number, { name: string; deleted: boolean }>(),
  times: [] as TimeRow[],
  seasons: [] as SeasonRow[],
  settlements: new Map<number, { name: string; starts_at: string; ends_at: string }>(),
  results: [] as ResultRow[],
  bank: new Map<number, number>(),
  names: new Map<number, [string, string]>(),
  moneyLog: [] as SqlParam[][],
  queries: 0,
};
const n = (v: unknown) => Number(v);

const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
    const rows = (r: unknown[]) => r as T[];
    if (sql.includes('FROM `race_times` t JOIN `race_tracks` r')) {
      t.queries++;
      const from = String(p[0]);
      const to = String(p[1]);
      const best = new Map<string, Row>();
      for (const x of t.times) {
        const tr = t.tracks.get(x.track_id);
        if (!tr || tr.deleted || x.invalidated_at !== null || x.created_at < from || x.created_at >= to) continue;
        const k = `${x.track_id}|${x.character_id}`;
        const prev = best.get(k);
        if (!prev || n(prev.best) > x.time_ms)
          best.set(k, { track_id: x.track_id, track_name: tr.name, character_id: x.character_id, best: x.time_ms, firstname: t.names.get(x.character_id)?.[0] ?? null, lastname: t.names.get(x.character_id)?.[1] ?? null });
      }
      return rows([...best.values()]);
    }
    if (sql.startsWith('SELECT `season_id`, `name`, `starts_at`, `ends_at` FROM `season_settlements`')) {
      const list = [...t.settlements.entries()].sort((a, b) => b[1].ends_at.localeCompare(a[1].ends_at) || b[0] - a[0]);
      return rows(list.slice(0, 1).map(([season_id, s]) => ({ season_id, ...s })));
    }
    if (sql.startsWith('SELECT `board`, `label`, `place`')) {
      return rows(t.results.filter((r) => r.season_id === n(p[0])).sort((a, b) => a.board.localeCompare(b.board) || a.place - b.place));
    }
    if (sql.includes('FROM `calendar_seasons` s LEFT JOIN `season_settlements`')) {
      return rows(
        t.seasons
          .filter((s) => s.deleted_at === null && s.ends_at < String(p[0]) && s.ends_at >= String(p[1]) && !t.settlements.has(s.id))
          .sort((a, b) => a.ends_at.localeCompare(b.ends_at) || a.id - b.id)
          .slice(0, 5),
      );
    }
    if (sql.includes('FROM `season_results` r JOIN `season_settlements` s')) {
      return rows(t.results.filter((r) => r.character_id === n(p[0]) && r.notified === 0).map((r) => ({ ...r, season_name: t.settlements.get(r.season_id)?.name })));
    }
    if (sql.startsWith('SELECT `moneyBank` FROM `characters`')) return rows(t.bank.has(n(p[0])) ? [{ moneyBank: t.bank.get(n(p[0])) }] : []);
    return [];
  },
  async execute(sql: string, p: readonly SqlParam[] = []) {
    const ok = (affectedRows = 1) => ({ affectedRows, insertId: 0 });
    if (sql.startsWith('INSERT IGNORE INTO `season_settlements`')) {
      if (t.settlements.has(n(p[0]))) return ok(0);
      t.settlements.set(n(p[0]), { name: String(p[1]), starts_at: String(p[2]), ends_at: String(p[3]) });
      return ok();
    }
    if (sql.startsWith('INSERT INTO `season_results`')) {
      for (let i = 0; i < p.length; i += 10) {
        const r: ResultRow = { season_id: n(p[i]), board: String(p[i + 1]), place: n(p[i + 2]), character_id: n(p[i + 3]), name: String(p[i + 4]), label: String(p[i + 5]), value: n(p[i + 6]), display: String(p[i + 7]), amount: n(p[i + 8]), notified: n(p[i + 9]) };
        if (t.results.some((x) => x.season_id === r.season_id && x.board === r.board && x.place === r.place)) throw new Error('Duplicate entry');
        t.results.push(r);
      }
      return ok(p.length / 10);
    }
    if (sql.startsWith('UPDATE `characters` SET `moneyBank` = `moneyBank` + ?')) {
      const id = n(p[1]);
      if (!t.bank.has(id)) return ok(0);
      t.bank.set(id, t.bank.get(id)! + n(p[0]));
      return ok();
    }
    if (sql.startsWith('UPDATE `season_results` SET `notified` = 1')) {
      const r = t.results.find((x) => x.season_id === n(p[0]) && x.board === String(p[1]) && x.place === n(p[2]) && x.character_id === n(p[3]));
      if (!r) return ok(0);
      r.notified = 1;
      return ok();
    }
    if (sql.includes('INSERT INTO `log_money`')) t.moneyLog.push([...p]);
    return ok(0);
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    const snap = JSON.stringify({ s: [...t.settlements], r: t.results, b: [...t.bank] });
    try {
      return await fn(fakeDb);
    } catch (e) {
      const s = JSON.parse(snap) as { s: [number, { name: string; starts_at: string; ends_at: string }][]; r: ResultRow[]; b: [number, number][] };
      t.settlements = new Map(s.s);
      t.results = s.r;
      t.bank = new Map(s.b);
      throw e;
    }
  },
};

/* ---------- Modul und Charaktere ---------- */
type Ch = import('../src/server/character/character').Character;
let Z: typeof import('../src/server/events/season-scoring');
let SS: typeof import('../src/server/core/server-settings');
let chars: typeof import('../src/server/character/character');
let anna: Ch;
let ben: Ch;
let clock = new Date(2026, 11, 14, 12, 0);
type Info = { id: number; name: string; start: string; end: string; daysLeft: number };
let season: Info | null = null;
/** Wettbewerbe (economy/competitions.ts ranking) – hier als einfache Liste mit Zeitpunkt */
let catches: { characterId: number; name: string; value: number; at: Date }[] = [];
const announcements = () => emitted.filter((e) => e.name === 'announce_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const notes = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const WINTER: Info = { id: 7, name: 'Winter', start: '2026-12-01', end: '2026-12-31', daysLeft: 18 };
const time = (id: number, track: number, char: number, ms: number, at: string, invalid = false): TimeRow => ({ id, track_id: track, character_id: char, time_ms: ms, created_at: at, invalidated_at: invalid ? 'x' : null });

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  SS = await import('../src/server/core/server-settings');
  Z = await import('../src/server/events/season-scoring');
  chars = await import('../src/server/character/character');
  Z.registerSeasonScoring({
    season: () => season,
    compRanking: async (category, scope, limit) => {
      if (category !== 'fishBiggest') return [];
      return catches
        .filter((c) => c.at >= scope.from && c.at < scope.to)
        .sort((a, b) => b.value - a.value)
        .slice(0, limit)
        .map(({ characterId, name, value }) => ({ characterId, name, value }));
    },
  });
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
  anna = mk(1, 'Anna');
  ben = mk(2, 'Ben');
  t.names.set(900, ['Olga', 'Offline']);
  t.names.set(901, ['Paul', 'Offline']);
});

beforeEach(() => {
  emitted.length = 0;
  t.tracks = new Map([
    [1, { name: 'Hafenrunde', deleted: false }],
    [2, { name: 'Bergsprint', deleted: false }],
    [3, { name: 'Alt', deleted: true }],
  ]);
  t.times = [];
  t.seasons = [];
  t.settlements = new Map();
  t.results = [];
  t.moneyLog = [];
  t.queries = 0;
  t.bank = new Map([
    [100, 1000],
    [200, 1000],
    [900, 1000],
    [901, 1000],
  ]);
  anna.moneyBank = 1000;
  ben.moneyBank = 1000;
  chars.characters.set(anna.accountId, anna);
  chars.characters.set(ben.accountId, ben);
  catches = [];
  season = null;
  SS.resetSettingValues();
  Z.resetSeasonScoring();
  clock = new Date(2026, 11, 14, 12, 0);
  Z.setSeasonClock(() => clock);
});

/* ---------- Reine Logik ---------- */
describe('Saisonfenster (Kalender-Saison) und Grenzen', () => {
  it('erster Tag 00:00 bis letzter Tag 24:00 (exklusiv), Anzeige deutsch', () => {
    const w = windowOfInfo(WINTER)!;
    expect(w.from).toEqual(new Date(2026, 11, 1));
    expect(w.to).toEqual(new Date(2027, 0, 1));
    expect(w.label).toBe('01.12.2026 – 31.12.2026');
    expect(inWindow(w, new Date(2026, 11, 1, 0, 0, 0))).toBe(true);
    expect(inWindow(w, new Date(2026, 11, 31, 23, 59, 59))).toBe(true);
    expect(inWindow(w, new Date(2027, 0, 1, 0, 0, 0))).toBe(false);
    expect(inWindow(w, new Date(2026, 10, 30, 23, 59, 59))).toBe(false);
  });
  it('keine Saison bzw. ungültige Daten → kein Fenster', () => {
    expect(windowOfInfo(null)).toBeNull();
    expect(windowOfInfo({ ...WINTER, start: 'kaputt' })).toBeNull();
    expect(windowOf(1, 'X', new Date(2026, 11, 5), new Date(2026, 11, 4))).toBeNull();
    expect(windowOf(1, 'Eintägig', new Date(2026, 11, 5, 15), new Date(2026, 11, 5))!.to).toEqual(new Date(2026, 11, 6));
  });
});

describe('Renn-Gesamtwertung über Punkte', () => {
  const row = (trackId: number, characterId: number, best: number): TrackTimeRow => ({ trackId, trackName: trackId === 1 ? 'Hafenrunde' : 'Bergsprint', characterId, name: `#${characterId}`, best });
  it('Ranglisten je Strecke (schnellste zuerst, Gleichstand kleinere ID), Punkte je Platz, Sortierung Punkte → Siege → Podest', () => {
    const boards = trackBoards([row(1, 3, 50_000), row(1, 1, 40_000), row(1, 2, 40_000), row(2, 3, 30_000), row(2, 1, 31_000), row(2, 4, 0)]);
    expect(boards.map((b) => b.trackName)).toEqual(['Bergsprint', 'Hafenrunde']);
    expect(boards[1]!.rows.map((r) => r.characterId)).toEqual([1, 2, 3]);
    expect(boards[0]!.rows.map((r) => r.characterId)).toEqual([3, 1]); // ungültige 0-ms-Zeile verworfen
    const s = raceStandings(boards, [10, 6, 4]);
    // #1: 10 (Hafen) + 6 (Berg) = 16; #3: 4 + 10 = 14; #2: 6
    expect(s.map((x) => [x.characterId, x.points, x.wins, x.podiums, x.tracks])).toEqual([
      [1, 16, 1, 2, 2],
      [3, 14, 1, 2, 2],
      [2, 6, 0, 1, 1],
    ]);
    // Punktgleichstand → mehr Siege vorn
    const tie = raceStandings(trackBoards([row(1, 5, 1000), row(1, 6, 2000), row(2, 6, 1000), row(2, 7, 1500)]), [10, 10]);
    expect(tie.map((x) => [x.characterId, x.points])).toEqual([[6, 20], [5, 10], [7, 10]]);
  });
  it('Plätze ohne Punkte zählen nicht; Fahrer ohne Punkte erscheinen nicht; Anzeige der Punkteskala', () => {
    const s = raceStandings(trackBoards([row(1, 1, 1), row(1, 2, 2), row(1, 3, 3)]), [5, 0, -3]);
    expect(s.map((x) => x.characterId)).toEqual([1]);
    expect(pointsText([25, 18, 15, 0, 0])).toBe('25 · 18 · 15');
    expect(pointsText([0, 0])).toBe('');
  });
});

/* ---------- Live-Anzeige ---------- */
describe('Rennen-App: Reiter „Saison“', () => {
  it('ohne laufende Saison: Hinweis (active = null), keine DB-Abfrage der Zeiten', async () => {
    t.times.push(time(1, 1, 100, 40_000, '2026-12-10 12:00:00'));
    const v = await Z.raceSeasonView(100);
    expect(v.active).toBeNull();
    expect(v.last).toBeNull();
    expect(await Z.seasonTrackView(1, 100)).toBeNull();
    expect(t.queries).toBe(0);
  });
  it('wertet nur gültige Zeiten im Saisonfenster auf nicht gelöschten Strecken (Grenzen exakt)', async () => {
    season = WINTER;
    t.times.push(
      time(1, 1, 100, 40_000, '2026-12-01 00:00:00'), // erster Moment – zählt
      time(2, 1, 200, 39_000, '2026-11-30 23:59:59'), // vor der Saison
      time(3, 1, 200, 45_000, '2026-12-31 23:59:59'), // letzter Moment – zählt
      time(4, 1, 900, 30_000, '2027-01-01 00:00:00'), // nach der Saison
      time(5, 1, 901, 20_000, '2026-12-10 12:00:00', true), // ungültig erklärt
      time(6, 3, 100, 10_000, '2026-12-10 12:00:00'), // gelöschte Strecke
      time(7, 2, 200, 60_000, '2026-12-11 12:00:00'),
      time(8, 2, 100, 61_000, '2026-12-11 12:05:00'),
    );
    const v = await Z.raceSeasonView(200);
    expect(v.active).toMatchObject({ name: 'Winter', label: '01.12.2026 – 31.12.2026', daysLeft: 18, points: '25 · 18 · 15 · 12 · 10 · 8 · 6 · 4 · 2 · 1', participants: 2 });
    // Anna (100): Hafen 1. (25) + Berg 2. (18) = 43; Ben (200): Hafen 2. (18) + Berg 1. (25) = 43 → gleiche Punkte, gleiche Siege → kleinere ID
    expect(v.active!.standings).toEqual([
      { place: 1, name: 'Anna Muster', points: 43, wins: 1, me: false },
      { place: 2, name: 'Ben Muster', points: 43, wins: 1, me: true },
    ]);
    expect(v.active!.own).toEqual({ place: 2, points: 43, wins: 1 });
    expect(v.active!.tracks.map((x) => [x.name, x.leader, x.drivers, x.mine, x.myPlace])).toEqual([
      ['Bergsprint', 'Ben Muster 1:00.000', 2, '1:00.000', 1],
      ['Hafenrunde', 'Anna Muster 0:40.000', 2, '0:45.000', 2],
    ]);
    const tr = await Z.seasonTrackView(1, 200);
    expect(tr).toMatchObject({ name: 'Winter', mine: '0:45.000', myPlace: 2 });
    expect(tr!.top.map((r) => r.name)).toEqual(['Anna Muster', 'Ben Muster']);
  });
  it('Gesamtprüfung 13.12.2026 (Perf.): gleichzeitige Aufrufe teilen eine laufende Berechnung (Single-Flight)', async () => {
    season = WINTER;
    t.times.push(time(1, 1, 100, 40_000, '2026-12-10 12:00:00'));
    const views = await Promise.all([Z.raceSeasonView(100), Z.raceSeasonView(200), Z.seasonTrackView(1, 100), Z.raceSeasonView(100)]);
    expect(t.queries).toBe(1); // vorher je Aufruf eine Aggregation
    expect(views[0]!.active!.standings[0]!.name).toBe('Anna Muster');
    expect(views[1]!.active!.standings[0]!.name).toBe('Anna Muster');
    // Invalidierung während einer laufenden Berechnung: der veraltete Stand wird nicht gespeichert
    Z.invalidateRaceSeasonCache();
    const pending = Z.raceSeasonView(100);
    Z.invalidateRaceSeasonCache();
    t.times.push(time(2, 1, 200, 30_000, '2026-12-10 13:00:00'));
    await pending;
    expect((await Z.raceSeasonView(100)).active!.standings[0]!.name).toBe('Ben Muster');
  });
  it('Zwischenspeicher 30 s; neue/ungültige Zeiten leeren ihn (races.ts ruft invalidateRaceSeasonCache)', async () => {
    season = WINTER;
    t.times.push(time(1, 1, 100, 40_000, '2026-12-10 12:00:00'));
    await Z.raceSeasonView(100);
    await Z.raceSeasonView(100);
    expect(t.queries).toBe(1);
    t.times.push(time(2, 1, 200, 30_000, '2026-12-10 13:00:00'));
    expect((await Z.raceSeasonView(100)).active!.standings[0]!.name).toBe('Anna Muster');
    Z.invalidateRaceSeasonCache();
    expect((await Z.raceSeasonView(100)).active!.standings[0]!.name).toBe('Ben Muster');
    clock = new Date(clock.getTime() + 31_000);
    await Z.raceSeasonView(100);
    expect(t.queries).toBe(3);
  });
});

/* ---------- Saisonende ---------- */
describe('Saisonende: Auswertung genau einmal', () => {
  const winterRow = (): SeasonRow => ({ id: 7, name: 'Winter', starts_at: '2026-12-01', ends_at: '2026-12-31', deleted_at: null });
  const seed = () => {
    t.seasons.push(winterRow());
    t.times.push(
      time(1, 1, 100, 40_000, '2026-12-05 12:00:00'),
      time(2, 1, 900, 41_000, '2026-12-06 12:00:00'),
      time(3, 2, 900, 50_000, '2026-12-07 12:00:00'),
      time(4, 1, 200, 10_000, '2027-01-01 00:00:30'), // nach Saisonende (in der Karenz) – zählt nicht
    );
    catches = [
      { characterId: 200, name: 'Ben Muster', value: 4200, at: new Date(2026, 11, 20) },
      { characterId: 901, name: 'Paul Offline', value: 3100, at: new Date(2026, 11, 21) },
      { characterId: 100, name: 'Anna Muster', value: 9900, at: new Date(2027, 0, 1, 0, 0, 30) },
    ];
  };
  it('läuft die Saison noch (letzter Tag) bzw. ist die Karenz nicht vorbei → nichts', async () => {
    seed();
    expect(await Z.checkSeasonEnd(new Date(2026, 11, 31, 23, 59), fakeDb)).toEqual([]);
    Z.resetSeasonScoring();
    expect(await Z.checkSeasonEnd(new Date(2027, 0, 1, 0, 1), fakeDb)).toEqual([]);
    expect(t.settlements.size).toBe(0);
  });
  it('ohne Saison bzw. gelöschte oder zu alte Saison → nichts', async () => {
    expect(await Z.checkSeasonEnd(new Date(2027, 0, 1, 0, 3), fakeDb)).toEqual([]);
    t.seasons.push({ ...winterRow(), deleted_at: 'x' }, { id: 3, name: 'Uralt', starts_at: '2026-01-01', ends_at: '2026-01-31', deleted_at: null });
    Z.resetSeasonScoring();
    expect(await Z.checkSeasonEnd(new Date(2027, 0, 1, 0, 3), fakeDb)).toEqual([]);
    expect(t.settlements.size).toBe(0);
    expect(t.results).toHaveLength(0);
  });
  it('Standard (Preise 0): Ergebnis dauerhaft gespeichert, nur Ehre, Ankündigung; zweiter Lauf und Direktaufruf ändern nichts', async () => {
    seed();
    const [s] = await Z.checkSeasonEnd(new Date(2027, 0, 1, 0, 3), fakeDb);
    expect(s).toMatchObject({ seasonId: 7, name: 'Winter', paid: [] });
    expect(t.settlements.get(7)).toEqual({ name: 'Winter', starts_at: '2026-12-01', ends_at: '2026-12-31' });
    const board = (b: string) => t.results.filter((r) => r.board === b).map((r) => [r.place, r.character_id, r.display, r.amount, r.notified]);
    // Olga (900): Hafen 2. (18) + Berg 1. (25) = 43; Anna (100): Hafen 1. (25)
    expect(board('race')).toEqual([
      [1, 900, '43 Punkte', 0, 1],
      [2, 100, '25 Punkte', 0, 1],
    ]);
    expect(board('track:1')).toEqual([
      [1, 100, '0:40.000', 0, 1],
      [2, 900, '0:41.000', 0, 1],
    ]);
    expect(board('comp:fishBiggest').map((r) => r[1])).toEqual([200, 901]); // Fang nach Saisonende zählt nicht
    expect(t.results.find((r) => r.board === 'track:2')!.label).toBe('Bergsprint');
    expect([...t.bank.values()]).toEqual([1000, 1000, 1000, 1000]);
    expect(announcements().at(-1)).toContain('Saison „Winter“ ist beendet! Rennen – Gesamtwertung: Olga Offline (43 Punkte)');
    const count = t.results.length;
    Z.resetSeasonScoring();
    expect(await Z.checkSeasonEnd(new Date(2027, 0, 1, 0, 10), fakeDb)).toEqual([]);
    expect(await Z.settleSeason({ id: 7, name: 'Winter', first: new Date(2026, 11, 1), last: new Date(2026, 11, 31) }, fakeDb)).toBeNull();
    expect(t.results).toHaveLength(count);
  });
  it('mit Preisen: online sofort (Konto im Speicher nachgezogen), offline per DB-Buchung + log_money, Meldung beim Einloggen', async () => {
    seed();
    await SS.setSetting(fakeDb, 'season.racePrize1', 5000, 1);
    await SS.setSetting(fakeDb, 'season.racePrize2', 2500, 1);
    await SS.setSetting(fakeDb, 'season.compPrize1', 1000, 1);
    await SS.setSetting(fakeDb, 'season.compPrize2', 500, 1);
    const [s] = await Z.checkSeasonEnd(new Date(2027, 0, 1, 0, 3), fakeDb);
    expect(s!.paid.map((p) => [p.board, p.place, p.characterId, p.amount])).toEqual([
      ['race', 1, 900, 5000],
      ['race', 2, 100, 2500],
      ['comp:fishBiggest', 1, 200, 1000],
      ['comp:fishBiggest', 2, 901, 500],
    ]);
    // offline: nur DB, Charakter nicht geladen; log_money mit neuem Kontostand
    expect(t.bank.get(900)).toBe(6000);
    expect(t.bank.get(901)).toBe(1500);
    expect(t.moneyLog.some((l) => l[0] === 900 && l[1] === 6000 && l[2] === 5000)).toBe(true);
    // online: DB und Speicher
    expect(t.bank.get(100)).toBe(3500);
    expect(anna.moneyBank).toBe(3500);
    expect(ben.moneyBank).toBe(2000);
    expect(notes(1).at(-1)).toContain('Platz 2 in „Rennen – Gesamtwertung“');
    const pending = (id: number) => t.results.filter((r) => r.character_id === id && r.amount > 0).map((r) => r.notified);
    expect(pending(100)).toEqual([1]);
    expect(pending(900)).toEqual([0]);
    expect(t.results.find((r) => r.board === 'track:1' && r.place === 1)!.amount).toBe(0); // je Strecke nur Ehre
    expect(announcements().at(-1)).toContain('Die Preise wurden überwiesen.');
    // Olga loggt sich später ein
    const { players } = await import('../src/server/core/player');
    const p = players.get(9);
    const olga = new chars.Character(p, 90, 900);
    expect(await Z.notifyPendingSeasonPrizes(olga, fakeDb)).toBe(1);
    expect(notes(9).at(-1)).toContain('Saison „Winter“: Platz 1 in „Rennen – Gesamtwertung“');
    expect(pending(900)).toEqual([1]);
    expect(await Z.notifyPendingSeasonPrizes(olga, fakeDb)).toBe(0);
  });
  it('Preise erst ab Mindestteilnehmern; gelöschter Charakter → kein Preis, Ergebnis bleibt', async () => {
    t.seasons.push(winterRow());
    t.times.push(time(1, 1, 950, 40_000, '2026-12-05 12:00:00'));
    t.names.set(950, ['Gelöscht', 'X']);
    await SS.setSetting(fakeDb, 'season.racePrize1', 5000, 1);
    await SS.setSetting(fakeDb, 'season.minParticipants', 1, 1);
    const [s] = await Z.checkSeasonEnd(new Date(2027, 0, 1, 0, 3), fakeDb);
    expect(s!.paid).toEqual([]); // Charakter 950 hat kein Konto mehr
    expect(t.results.find((r) => r.board === 'race')).toMatchObject({ character_id: 950, amount: 0, notified: 1 });
    // zweite Saison mit nur einem Fahrer, Mindestzahl 2 → kein Preis
    await SS.setSetting(fakeDb, 'season.minParticipants', 2, 1);
    t.seasons.push({ id: 8, name: 'Neujahr', starts_at: '2027-01-01', ends_at: '2027-01-02', deleted_at: null });
    t.times.push(time(2, 1, 100, 40_000, '2027-01-02 12:00:00'));
    Z.resetSeasonScoring();
    const [s2] = await Z.checkSeasonEnd(new Date(2027, 0, 3, 1, 0), fakeDb);
    expect(s2).toMatchObject({ seasonId: 8, paid: [] });
    expect(t.bank.get(100)).toBe(1000);
  });
  it('Einstellung „season.settle“ aus → keine Auswertung', async () => {
    seed();
    await SS.setSetting(fakeDb, 'season.settle', false, 1);
    expect(await Z.checkSeasonEnd(new Date(2027, 0, 1, 0, 3), fakeDb)).toEqual([]);
    expect(t.settlements.size).toBe(0);
  });
  it('„Letzte Saison“ in den Apps: Rennen (Gesamt + Strecken) und Wettbewerbe getrennt, eigener Platz', async () => {
    seed();
    await Z.checkSeasonEnd(new Date(2027, 0, 1, 0, 3), fakeDb);
    const race = await Z.lastSeasonView('race', 100, fakeDb);
    expect(race).toMatchObject({ name: 'Winter', label: '01.12.2026 – 31.12.2026' });
    expect(race!.boards.map((b) => b.key)).toEqual(['race', 'track:2', 'track:1']); // Gesamt, dann Strecken nach Name
    expect(race!.boards[0]!.own).toEqual({ place: 2, value: '25 Punkte' });
    expect(race!.boards[0]!.top[1]).toMatchObject({ place: 2, name: 'Anna Muster', me: true });
    const comp = await Z.lastSeasonView('comp', 200, fakeDb);
    expect(comp!.boards.map((b) => [b.key, b.category, b.label])).toEqual([['comp:fishBiggest', 'fishBiggest', 'Größter Fisch']]);
    expect(comp!.boards[0]!.own).toEqual({ place: 1, value: '4,20 kg' });
    // auch ohne laufende Saison sichtbar
    const v = await Z.raceSeasonView(100, fakeDb);
    expect(v.active).toBeNull();
    expect(v.last!.name).toBe('Winter');
  });
});
