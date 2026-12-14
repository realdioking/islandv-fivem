import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';
import {
  buildRoute,
  formatTime,
  lapLength,
  previousWeekKey,
  sphereEntry,
  step,
  validateDraft,
  vehicleClassOf,
  weekKey,
  type Checkpoint,
  type Draft,
  type Progress,
  type StepRules,
} from '../src/server/races/races-core';

/** RACE – Rennstrecken mit Bestzeiten (races/races*.ts), 13.12.2026 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
/** ped → Fahrzeug, Fahrzeug → Fahrer-Ped */
const inVeh = new Map<number, number>();
const driver = new Map<number, number>();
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
  GetEntityHeading: () => 90,
  SetEntityHeading: () => undefined,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: (src: string) => (Number(src) === 9 ? 5 : 0),
  SetPlayerRoutingBucket: () => undefined,
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  GetPedInVehicleSeat: (veh: number, seat: number) => (seat === -1 ? driver.get(veh) ?? 0 : 0),
  GetAllVehicles: () => [],
  GetHashKey: () => 1,
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const timers = vi.hoisted(() => ({ after: [] as (() => unknown)[] }));
vi.mock('../src/server/core/timers', () => ({
  every: () => undefined,
  after: (_ms: number, fn: () => unknown) => timers.after.push(fn),
  stop: () => undefined,
}));


/* Erfolge (ACH): Aufrufe mitschreiben, echtes Modul sonst unverändert */
const ach = vi.hoisted(() => ({ calls: [] as [number | undefined, string, number][] }));
vi.mock('../src/server/character/achievements', async (orig) => ({
  ...(await orig<typeof import('../src/server/character/achievements')>()),
  trackAchievement: (c: { characterId: number } | undefined, stat: string, amount = 1) => void ach.calls.push([c?.characterId, stat, amount]),
}));
const achOf = (stat: string) => ach.calls.filter((x) => x[1] === stat).map((x) => x[0]);
/* ---------- Mini-Datenbank ---------- */
const t = {
  tracks: [] as Row[],
  cps: [] as Row[],
  times: [] as Row[],
  prizes: [] as Row[],
  chars: new Map<number, Row>(),
  logs: [] as { sql: string; params: readonly SqlParam[] }[],
  seq: 1,
};
const n = (v: unknown) => Number(v);
const valid = (r: Row) => r.invalidated_at === null || r.invalidated_at === undefined;
/** je Charakter die beste Zeit, sortiert, höchstens `limit` */
function bests(rows: Row[], limit: number): Row[] {
  const best = new Map<number, number>();
  for (const r of rows) {
    const id = n(r.character_id);
    best.set(id, Math.min(best.get(id) ?? Infinity, n(r.time_ms)));
  }
  return [...best.entries()]
    .sort((a, b) => a[1] - b[1] || a[0] - b[0])
    .slice(0, limit)
    .map(([character_id, b]) => ({ character_id, best: b, firstname: t.chars.get(character_id)?.firstname ?? null, lastname: t.chars.get(character_id)?.lastname ?? null }));
}
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
  async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.includes('FROM `race_tracks`')) return t.tracks.filter((r) => r.deleted_at === null) as T[];
    if (sql.includes('FROM `race_checkpoints`')) return t.cps.filter((c) => t.tracks.some((r) => r.id === c.track_id && r.deleted_at === null)) as T[];
    if (sql.startsWith('SELECT x.`character_id`')) {
      const week = sql.includes('`week_key` = ?') ? String(p[1]) : null;
      return bests(t.times.filter((r) => r.track_id === n(p[0]) && valid(r) && (week === null || r.week_key === week)), 10) as T[];
    }
    if (sql.startsWith('SELECT MIN(`time_ms`) AS `best` FROM `race_times` WHERE `track_id` = ? AND `character_id` = ?')) {
      const rows = t.times.filter((r) => r.track_id === n(p[0]) && r.character_id === n(p[1]) && valid(r));
      return [{ best: rows.length ? Math.min(...rows.map((r) => n(r.time_ms))) : null }] as unknown as T[];
    }
    if (sql.startsWith('SELECT COUNT(DISTINCT `character_id`)')) {
      return [{ n: new Set(t.times.filter((r) => r.week_key === p[0] && r.track_id === n(p[1]) && valid(r)).map((r) => r.character_id)).size }] as unknown as T[];
    }
    if (sql.startsWith('SELECT `character_id`, MIN(`time_ms`) AS `best` FROM `race_times` WHERE `week_key` = ? AND `track_id` = ?')) {
      return bests(t.times.filter((r) => r.week_key === p[0] && r.track_id === n(p[1]) && valid(r)), 3) as T[];
    }
    if (sql.startsWith('SELECT `track_id`, MIN(`time_ms`) AS `best` FROM `race_times` WHERE `character_id`')) {
      const out = new Map<number, number>();
      for (const r of t.times.filter((x) => x.character_id === n(p[0]) && valid(x))) out.set(n(r.track_id), Math.min(out.get(n(r.track_id)) ?? Infinity, n(r.time_ms)));
      return [...out.entries()].map(([track_id, best]) => ({ track_id, best })) as unknown as T[];
    }
    if (sql.startsWith('SELECT `track_id`, MIN(`time_ms`) AS `best` FROM `race_times` WHERE `week_key`')) {
      const out = new Map<number, number>();
      for (const r of t.times.filter((x) => x.week_key === p[0] && valid(x))) out.set(n(r.track_id), Math.min(out.get(n(r.track_id)) ?? Infinity, n(r.time_ms)));
      return [...out.entries()].map(([track_id, best]) => ({ track_id, best })) as unknown as T[];
    }
    if (sql.startsWith('SELECT `track_id`, `character_id`, `time_ms` FROM `race_times` WHERE `id` = ?')) return t.times.filter((r) => r.id === n(p[0]) && valid(r)) as T[];
    if (sql.startsWith('SELECT `moneyBank` FROM `characters`')) return (t.chars.has(n(p[0])) ? [{ moneyBank: t.chars.get(n(p[0]))!.moneyBank }] : []) as unknown as T[];
    return [];
  },
  async execute(sql: string, p: readonly SqlParam[] = []) {
    if (sql.startsWith('INSERT INTO `race_tracks`')) {
      const row: Row = { id: t.seq++, name: p[0], start_x: p[1], start_y: p[2], start_z: p[3], start_heading: p[4], kind: p[5], laps: p[6], vehicle_class: p[7], length_m: p[8], enabled: 1, created_by: p[9], deleted_at: null };
      t.tracks.push(row);
      return { affectedRows: 1, insertId: row.id as number };
    }
    if (sql.startsWith('INSERT INTO `race_checkpoints`')) {
      for (let i = 0; i < p.length; i += 6) t.cps.push({ track_id: p[i], idx: p[i + 1], x: p[i + 2], y: p[i + 3], z: p[i + 4], radius: p[i + 5] });
      return { affectedRows: p.length / 6, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `race_tracks` SET `enabled`')) {
      const row = t.tracks.find((r) => r.id === n(p[2]) && r.deleted_at === null);
      if (!row) return { affectedRows: 0, insertId: 0 };
      row.enabled = p[0];
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `race_tracks` SET `deleted_at`')) {
      const row = t.tracks.find((r) => r.id === n(p[1]) && r.deleted_at === null);
      if (!row) return { affectedRows: 0, insertId: 0 };
      row.deleted_at = 'jetzt';
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('INSERT INTO `race_times`')) {
      const row: Row = { id: t.seq++, track_id: p[0], character_id: p[1], time_ms: p[2], mode: p[3], place: p[4], vehicle_model: p[5], week_key: p[6], invalidated_at: null };
      t.times.push(row);
      return { affectedRows: 1, insertId: row.id as number };
    }
    if (sql.startsWith('UPDATE `race_times` SET `invalidated_at`')) {
      const row = t.times.find((r) => r.id === n(p[1]) && valid(r));
      if (!row) return { affectedRows: 0, insertId: 0 };
      row.invalidated_at = 'jetzt';
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('INSERT IGNORE INTO `race_weekly_prizes`')) {
      if (t.prizes.some((r) => r.track_id === p[0] && r.week_key === p[1] && r.place === p[2])) return { affectedRows: 0, insertId: 0 };
      t.prizes.push({ track_id: p[0], week_key: p[1], place: p[2], character_id: p[3], time_ms: p[4], amount: p[5] });
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `characters` SET `moneyBank` = `moneyBank` +')) {
      const row = t.chars.get(n(p[1]));
      if (!row) return { affectedRows: 0, insertId: 0 };
      row.moneyBank = n(row.moneyBank) + n(p[0]);
      return { affectedRows: 1, insertId: 0 };
    }
    t.logs.push({ sql, params: p });
    return { affectedRows: 0, insertId: 0 };
  },
};

/* ---------- Reine Logik ---------- */
const rules: StepRules = { maxSpeed: 110, tolerance: 6, minSectionMs: 300 };
const cp = (x: number, y: number, radius = 8): Checkpoint => ({ x, y, z: 0, radius });
const origin = { x: 0, y: 0, z: 0 };

describe('Geometrie und Durchfahrt', () => {
  it('sphereEntry: Eintritt ins Tor auch zwischen zwei Proben außerhalb, sonst null', () => {
    expect(sphereEntry({ x: 0, y: 0, z: 0 }, { x: 0, y: 100, z: 0 }, { x: 0, y: 50, z: 0 }, 10)).toBeCloseTo(0.4);
    expect(sphereEntry({ x: 0, y: 0, z: 0 }, { x: 0, y: 100, z: 0 }, { x: 30, y: 50, z: 0 }, 10)).toBeNull();
    expect(sphereEntry({ x: 0, y: 48, z: 0 }, { x: 0, y: 100, z: 0 }, { x: 0, y: 50, z: 0 }, 10)).toBe(0);
    expect(sphereEntry({ x: 0, y: 0, z: 0 }, { x: 0, y: 30, z: 0 }, { x: 0, y: 50, z: 0 }, 10)).toBeNull();
  });
  it('Route: Sprint endet am letzten Checkpoint; Rundkurs = je Runde Checkpoints + Startlinie', () => {
    const cps = [cp(0, 200), cp(0, 400)];
    const sprint = buildRoute({ kind: 'sprint', laps: 1, checkpoints: cps, start: origin }, 8);
    expect(sprint.map((x) => [x.y, x.finish])).toEqual([[200, false], [400, true]]);
    const circuit = buildRoute({ kind: 'circuit', laps: 2, checkpoints: cps, start: origin }, 8);
    expect(circuit.map((x) => [x.y, x.lap, x.finish])).toEqual([[200, 1, false], [400, 1, false], [0, 1, false], [200, 2, false], [400, 2, false], [0, 2, true]]);
    expect(lapLength({ kind: 'circuit', checkpoints: cps, start: origin })).toBe(800);
  });
  it('step: Durchfahrt mit interpolierter Zeit, mehrere Tore in einer Probe', () => {
    const route = buildRoute({ kind: 'sprint', laps: 1, checkpoints: [cp(0, 200), cp(0, 400)], start: origin }, 8);
    const prog: Progress = { next: 0, lastT: 0, lastGate: { ...origin, radius: 0 } };
    expect(step(route, prog, { pos: { x: 0, y: 0, z: 0 }, t: 0 }, { pos: { x: 0, y: 100, z: 0 }, t: 2000 }, rules)).toEqual({ kind: 'ok', crossed: [] });
    const r = step(route, prog, { pos: { x: 0, y: 100, z: 0 }, t: 2000 }, { pos: { x: 0, y: 300, z: 0 }, t: 4000 }, rules);
    expect(r).toEqual({ kind: 'ok', crossed: [{ gate: 0, t: 2860 }] });
    expect(prog.next).toBe(1);
    // beide Tore in einer (langen) Probe
    const prog2: Progress = { next: 0, lastT: 0, lastGate: { ...origin, radius: 0 } };
    const r2 = step(route, prog2, { pos: { x: 0, y: 0, z: 0 }, t: 0 }, { pos: { x: 0, y: 420, z: 0 }, t: 10_000 }, rules);
    expect(r2.kind === 'ok' && r2.crossed.map((c) => c.gate)).toEqual([0, 1]);
    expect(prog2.next).toBe(2);
  });
  it('step: Teleport (zu viel Weg) und zu schneller Abschnitt werden erkannt', () => {
    const route = buildRoute({ kind: 'sprint', laps: 1, checkpoints: [cp(0, 200), cp(0, 400)], start: origin }, 8);
    const prog: Progress = { next: 0, lastT: 0, lastGate: { ...origin, radius: 0 } };
    expect(step(route, prog, { pos: origin, t: 0 }, { pos: { x: 0, y: 2000, z: 0 }, t: 1000 }, rules)).toMatchObject({ kind: 'teleport', meters: 2000 });
    // 230 m in 1,6 s ist unter der Teleport-Grenze (235 m), aber Abschnitt 1 in < Mindestzeit (180 m / 110 m/s ≈ 1636 ms)
    const prog2: Progress = { next: 0, lastT: 0, lastGate: { ...origin, radius: 0 } };
    expect(step(route, prog2, { pos: origin, t: 0 }, { pos: { x: 0, y: 230, z: 0 }, t: 1600 }, rules)).toMatchObject({ kind: 'tooFast', gate: 0 });
  });
});

describe('Entwurf, Klassen, Zeiten, Woche', () => {
  const draft = (over: Partial<Draft> = {}): Draft => ({ name: 'Hafenrunde', start: origin, heading: 0, laps: 1, vehicleClass: 'any', checkpoints: [cp(0, 200), cp(0, 400)], ...over });
  const dr = { maxCheckpoints: 60, minGap: 15, radiusMin: 3, radiusMax: 30, tolerance: 6 };
  it('validateDraft: Name, Anzahl, Abstand, Runden', () => {
    expect(validateDraft(draft(), dr, 8)).toEqual({ ok: { name: 'Hafenrunde', kind: 'sprint', lengthM: 400 } });
    expect(validateDraft(draft({ name: ' a ' }), dr, 8)).toMatchObject({ error: expect.stringMatching(/Name/) });
    expect(validateDraft(draft({ checkpoints: [cp(0, 200)] }), dr, 8)).toMatchObject({ error: expect.stringMatching(/mindestens 2/) });
    expect(validateDraft(draft({ checkpoints: [cp(0, 200), cp(0, 215)] }), dr, 8)).toMatchObject({ error: expect.stringMatching(/Checkpoint 1 und 2 liegen zu dicht/) });
    expect(validateDraft(draft({ laps: 3 }), dr, 8)).toEqual({ ok: { name: 'Hafenrunde', kind: 'circuit', lengthM: 800 } });
    expect(validateDraft(draft({ laps: 3, checkpoints: [cp(0, 200), cp(0, 20)] }), dr, 8)).toMatchObject({ error: expect.stringMatching(/Checkpoint 2 und Start\/Ziel/) });
  });
  it('Fahrzeugklasse aus Modell und vehicleType', () => {
    expect(vehicleClassOf('sultan', 0)).toBe('car');
    expect(vehicleClassOf('bati', 0)).toBe('bike');
    expect(vehicleClassOf('mule', 1)).toBe('truck');
    expect(vehicleClassOf('dinghy', 2)).toBe('boat');
    expect(vehicleClassOf('maverick', 3)).toBe('air');
    expect(vehicleClassOf('trailers', 0)).toBeNull();
  });
  it('Zeitformat und ISO-Woche', () => {
    expect(formatTime(83_456)).toBe('1:23.456');
    expect(formatTime(5_007)).toBe('0:05.007');
    expect(weekKey(new Date(2026, 11, 13, 23, 59))).toBe('2026-W50'); // Sonntag
    expect(weekKey(new Date(2026, 11, 14, 0, 1))).toBe('2026-W51'); // Montag
    expect(weekKey(new Date(2027, 0, 1))).toBe('2026-W53');
    expect(weekKey(new Date(2024, 11, 30))).toBe('2025-W01');
    expect(previousWeekKey(new Date(2026, 11, 14, 0, 1))).toBe('2026-W50');
  });
});

/* ---------- Modul mit Spielern, DB und Events ---------- */
type Ch = import('../src/server/character/character').Character;
let K: typeof import('../src/server/races/races');
let SS: typeof import('../src/server/core/server-settings');
let perms: typeof import('../src/server/core/permissions');
let EV: typeof import('../src/server/core/events');
let REG: typeof import('../src/server/chat/registry');
let team: Ch;
let paul: Ch;
let olga: Ch;
let clock = 1_000_000;

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => String((JSON.parse(String(e.args[0])) as { text: string }).text));
const lastNote = (src: number) => notes(src).at(-1) ?? '';
const call = async (name: string, src: number, ...args: unknown[]) => {
  g.source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const cmd = async (c: Ch, message: string) => {
  const words = message.split(' ');
  await REG.commandHandler(words[0]!)!({ p: c.player, c, message, words, check: message.toLowerCase().split(' ') });
};
const move = (src: number, x: number, y: number, z = 0) => {
  coords.set(src, [x, y, z]);
  const veh = inVeh.get(src);
  if (veh) coords.set(veh, [x, y, z]);
};
const sit = (src: number, veh: number) => {
  inVeh.set(src, veh);
  driver.set(veh, src);
};
const runAfter = () => {
  const list = timers.after.splice(0);
  for (const f of list) f();
};
const flush = () => new Promise((r) => setTimeout(r, 0));

/** Strecke über die Befehlsfolge anlegen: Start (0,0), Checkpoints (0,200), (0,400) */
async function makeTrack(name = 'Hafenrunde', extra: string[] = []): Promise<number> {
  move(1, 0, 0);
  await cmd(team, `/strecke neu ${name}`);
  move(1, 0, 200);
  await cmd(team, '/strecke cp');
  move(1, 0, 400);
  await cmd(team, '/strecke cp 8');
  for (const e of extra) await cmd(team, e);
  await cmd(team, '/strecke fertig');
  move(1, 500, 500);
  return n(t.tracks.at(-1)?.id);
}

/** Paul am Start im eigenen Fahrzeug, Zeitfahren über das E-Menü starten, Startsignal */
async function startSolo(trackId: number): Promise<void> {
  move(2, 0, 0);
  expect(K.pressERace(paul.player, paul)).toBe(true);
  expect(K.raceState().menuTrack.get(2)).toBe(trackId);
  await call('nativeUI_raceSolo', 2);
  clock += 5000;
  runAfter();
}

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  SS = await import('../src/server/core/server-settings');
  perms = await import('../src/server/core/permissions');
  EV = await import('../src/server/core/events');
  REG = await import('../src/server/chat/registry');
  K = await import('../src/server/races/races');
  K.registerRaces();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const veh = await import('../src/server/vehicles/vehicle');
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = 'acc' + src;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { firstname: first, lastname: 'Muster', loaded: true, online: true });
    chars.characters.set(p.accountId, c);
    t.chars.set(src * 100, { firstname: first, lastname: 'Muster', moneyBank: 0 });
    return c;
  };
  team = mk(1, 'Tina');
  paul = mk(2, 'Paul');
  olga = mk(3, 'Olga');
  perms.setAdminLevel(team.player, 6);
  // eigene Fahrzeuge: Paul Auto (502), Olga Auto (503), Olga Motorrad (504), Fraktionswagen (505)
  const add = (id: number, entity: number, model: string, owner: number, fraction = 0) => {
    const v = new veh.IvVehicle({ id, vehicleName: model, ownerCharacterID: owner, fractionID: fraction, vehicleType: 0 });
    v.entity = entity;
    veh.addVehicle(v);
  };
  add(1, 502, 'sultan', 200);
  add(2, 503, 'sultan', 300);
  add(3, 504, 'bati', 300);
  add(4, 505, 'police', 0, 1);
});

beforeEach(() => {
  ach.calls.length = 0;
  emitted.length = 0;
  t.tracks = [];
  t.cps = [];
  t.times = [];
  t.prizes = [];
  t.logs = [];
  t.seq = 1;
  for (const r of t.chars.values()) r.moneyBank = 0;
  paul.moneyBank = 0;
  olga.moneyBank = 0;
  inVeh.clear();
  driver.clear();
  timers.after.length = 0;
  SS.resetSettingValues();
  K.resetRaces();
  clock = 1_000_000;
  K.setRaceClock(() => clock);
  for (const c of [team, paul, olga]) EV.clearPlayerEventState(c.player);
  sit(2, 502);
  sit(3, 503);
});

describe('Team: Strecke per Befehlsfolge anlegen und verwalten', () => {
  it('Spieler ohne Recht: /strecke wirkungslos; Team legt an (Blip, Admin-Log), Entwurf wird angezeigt', async () => {
    await cmd(paul, '/strecke neu Test');
    expect(K.raceState().drafts.size).toBe(0);
    const id = await makeTrack();
    expect(t.tracks).toHaveLength(1);
    expect(t.tracks[0]).toMatchObject({ name: 'Hafenrunde', kind: 'sprint', laps: 1, vehicle_class: 'any', length_m: 400 });
    expect(t.cps.map((c) => [c.idx, c.y, c.radius])).toEqual([[0, 200, 8], [1, 400, 8]]);
    expect(K.raceState().tracks.get(id)?.checkpoints).toHaveLength(2);
    expect(K.raceState().trackWorld.get(id)).toHaveLength(2);
    expect(to(1, 'race_editor').length).toBeGreaterThanOrEqual(3);
    expect(lastNote(1)).toMatch(/Strecke #1 „Hafenrunde“ gespeichert/);
    expect(t.logs.some((l) => l.sql.includes('log_admin') && String(l.params.join(' ')).includes('Hafenrunde'))).toBe(true);
  });
  it('zu dichter Checkpoint, Klasse und Runden; Laden aus der DB', async () => {
    move(1, 0, 0);
    await cmd(team, '/strecke neu Rundkurs Nord');
    move(1, 0, 10);
    await cmd(team, '/strecke cp');
    expect(lastNote(1)).toMatch(/Zu dicht/);
    await makeTrack('Rundkurs Nord', ['/strecke runden 3', '/strecke klasse motorrad']);
    expect(t.tracks[0]).toMatchObject({ kind: 'circuit', laps: 3, vehicle_class: 'bike', length_m: 800 });
    K.resetRaces();
    expect(await K.loadRaces(fakeDb)).toBe(1);
    expect(K.raceState().tracks.get(1)).toMatchObject({ kind: 'circuit', laps: 3, vehicleClass: 'bike' });
  });
  it('aus, an, löschen (Soft Delete) – laufender Lauf endet beim Sperren', async () => {
    const id = await makeTrack();
    await startSolo(id);
    expect(K.raceState().runs.size).toBe(1);
    await cmd(team, `/strecke aus ${id}`);
    expect(K.raceState().runs.size).toBe(0);
    expect(to(2, 'race_stop').at(-1)?.args[0]).toMatch(/gesperrt/);
    expect(K.raceState().trackWorld.has(id)).toBe(false);
    await cmd(team, `/strecke an ${id}`);
    expect(K.raceState().tracks.get(id)?.enabled).toBe(true);
    await cmd(team, `/strecke löschen ${id}`);
    expect(t.tracks[0]!.deleted_at).toBe('jetzt');
    expect(K.raceState().tracks.size).toBe(0);
  });
});

describe('Zeitfahren: serverseitige Prüfung', () => {
  it('Start nur im eigenen Fahrzeug am Steuer und passender Klasse', async () => {
    const id = await makeTrack('Motorradstrecke', ['/strecke klasse motorrad']);
    const tr = K.raceState().tracks.get(id)!;
    move(3, 0, 0);
    expect(K.eligible(olga.player, olga, tr, 8)).toEqual({ error: 'Auf dieser Strecke nur: Motorrad/Fahrrad.' });
    sit(3, 504);
    move(3, 0, 0);
    expect(K.eligible(olga.player, olga, tr, 8)).toMatchObject({ ok: { vehicle: 504, model: 'bati' } });
    sit(3, 505);
    expect(K.eligible(olga.player, olga, tr, 8)).toEqual({ error: 'Zeitfahren geht nur mit deinem eigenen Fahrzeug.' });
    inVeh.delete(3);
    expect(K.eligible(olga.player, olga, tr, 8)).toEqual({ error: 'Dafür brauchst du dein Fahrzeug.' });
    sit(3, 502); // Pauls Auto
    driver.set(502, 3);
    expect(K.eligible(olga.player, olga, tr, 8)).toEqual({ error: 'Zeitfahren geht nur mit deinem eigenen Fahrzeug.' });
    sit(3, 504);
    move(3, 50, 50);
    expect(K.eligible(olga.player, olga, tr, 8)).toEqual({ error: 'Du bist nicht am Start.' });
  });
  it('Menü-Ereignis ohne E am Start wird verworfen (expectCallback)', async () => {
    await makeTrack();
    move(2, 0, 0);
    await call('nativeUI_raceSolo', 2);
    expect(K.raceState().runs.size).toBe(0);
  });
  it('vollständiger Lauf: Countdown, Start, Checkpoints, Ziel, Zeit gespeichert', async () => {
    const id = await makeTrack();
    await startSolo(id);
    expect(JSON.parse(String(to(2, 'race_countdown')[0]!.args[0]))).toMatchObject({ name: 'Hafenrunde', seconds: 5, total: 2 });
    const goMsg = JSON.parse(String(to(2, 'race_go')[0]!.args[0])) as { gates: number[][] };
    expect(goMsg.gates).toEqual([[0, 200, 0, 8, 0, 1], [0, 400, 0, 8, 1, 1]]);
    clock += 2000;
    move(2, 0, 100);
    K.raceTick();
    clock += 2000;
    move(2, 0, 300);
    K.raceTick();
    expect(JSON.parse(String(to(2, 'race_progress').at(-1)!.args[0]))).toEqual({ next: 1, elapsed: 2860, lap: 1 });
    clock += 2000;
    move(2, 0, 420);
    K.raceTick();
    expect(K.raceState().runs.size).toBe(0);
    expect(JSON.parse(String(to(2, 'race_finish')[0]!.args[0]))).toEqual({ ms: 5433, place: null });
    await flush();
    await flush();
    expect(t.times).toHaveLength(1);
    expect(t.times[0]).toMatchObject({ track_id: id, character_id: 200, time_ms: 5433, mode: 'solo', vehicle_model: 'sultan' });
    expect(lastNote(2)).toMatch(/Ziel! 0:05\.433 .*erste Zeit.*Platz 1 der Bestenliste/);
    expect(achOf('racesFinished')).toEqual([200]); // Erfolge (ACH): erst nach gespeicherter Zeit
    expect(achOf('raceWeeklyBests')).toEqual([200]);
  });
  it('Abbruch bei Aussteigen und Fahrzeugwechsel; Wartezeit bis zum nächsten Start', async () => {
    const id = await makeTrack();
    await startSolo(id);
    inVeh.delete(2);
    clock += 1000;
    K.raceTick();
    expect(to(2, 'race_stop').at(-1)?.args[0]).toMatch(/ausgestiegen/);
    sit(2, 502);
    move(2, 0, 0);
    K.pressERace(paul.player, paul);
    await call('nativeUI_raceSolo', 2);
    expect(lastNote(2)).toMatch(/Warte noch/);
    clock += 10_000;
    await startSolo(id);
    sit(2, 503);
    driver.set(503, 2);
    clock += 1000;
    K.raceTick();
    expect(to(2, 'race_stop').at(-1)?.args[0]).toMatch(/Fahrzeugwechsel/);
    expect(ach.calls).toEqual([]); // abgebrochene Läufe zählen nicht
    expect(t.times).toHaveLength(0);
  });
  it('Teleport: Lauf ungültig, Anti-Cheat-Log, keine Zeit (kein Strike)', async () => {
    const id = await makeTrack();
    await startSolo(id);
    clock += 1000;
    move(2, 0, 420);
    K.raceTick();
    expect(to(2, 'race_stop').at(-1)?.args[0]).toMatch(/ungültig/);
    expect(t.logs.some((l) => l.sql.includes('log_anticheat') && String(l.params[2]).includes('Hafenrunde'))).toBe(true);
    expect(ach.calls).toEqual([]); // ungültiger Lauf zählt nicht
    expect(t.times).toHaveLength(0);
  });
  it('Fehlstart: beim Startsignal nicht am Start', async () => {
    const id = await makeTrack();
    move(2, 0, 0);
    K.pressERace(paul.player, paul);
    await call('nativeUI_raceSolo', 2);
    move(2, 0, 120);
    runAfter();
    expect(to(2, 'race_stop').at(-1)?.args[0]).toMatch(/Fehlstart/);
    expect(to(2, 'race_go')).toHaveLength(0);
    expect(id).toBe(1);
  });
  it('Disconnect beendet den Lauf still', async () => {
    const id = await makeTrack();
    await startSolo(id);
    const { hooks } = await import('../src/server/core/hooks');
    await hooks.playerLeaving.run(paul.player);
    expect(K.raceState().runs.size).toBe(0);
  });
});

describe('Gruppenrennen', () => {
  it('Lobby eröffnen, beitreten, starten; Platzierung nach Zielzeit, Ergebnis an alle', async () => {
    const id = await makeTrack();
    move(2, 0, 0);
    K.pressERace(paul.player, paul);
    await call('nativeUI_raceLobbyOpen', 2);
    expect(K.raceState().lobbies.get(id)?.members).toEqual([200]);
    move(3, 20, 0); // im Startfeld (35 m), außerhalb des Startradius
    expect(K.pressERace(olga.player, olga)).toBe(true);
    const menu = JSON.parse(String(to(3, 'window_show').at(-1)!.args[1])) as { options: { title: string }[] };
    expect(menu.options.map((o) => o.title)).toContain('Gruppenrennen beitreten (1/8)');
    await call('nativeUI_raceLobbyJoin', 3);
    expect(K.raceState().lobbies.get(id)?.members).toEqual([200, 300]);
    // nur der Ersteller startet
    await call('nativeUI_raceLobbyStart', 3);
    expect(lastNote(3)).toMatch(/Nur wer die Lobby eröffnet hat/);
    await call('nativeUI_raceLobbyStart', 2);
    expect(K.raceState().runs.size).toBe(2);
    clock += 5000;
    runAfter();
    expect(to(2, 'race_go')).toHaveLength(1);
    expect(to(3, 'race_go')).toHaveLength(1);
    // Olga etwas schneller; beide erreichen das Ziel in derselben Probe – Platz nach interpolierter Zielzeit
    clock += 2000;
    move(2, 0, 100);
    move(3, 0, 150);
    K.raceTick();
    clock += 2000;
    move(2, 0, 300);
    move(3, 0, 350);
    K.raceTick();
    clock += 2000;
    move(2, 0, 420);
    move(3, 0, 450);
    K.raceTick();
    expect(JSON.parse(String(to(3, 'race_finish')[0]!.args[0]))).toMatchObject({ place: 1 });
    expect(JSON.parse(String(to(2, 'race_finish')[0]!.args[0]))).toMatchObject({ place: 2 });
    expect(notes(2).some((x) => /^Ergebnis „Hafenrunde“: 1\. Olga Muster .* · 2\. Paul Muster/.test(x))).toBe(true);
    expect(K.raceState().lobbies.size).toBe(0);
    expect(K.raceState().lobbyOf.size).toBe(0);
    await flush();
    await flush();
    expect(t.times.map((r) => [r.character_id, r.mode, r.place])).toEqual(expect.arrayContaining([[300, 'group', 1], [200, 'group', 2]]));
    expect(achOf('raceGroupWins')).toEqual([300]); // Erfolge (ACH): nur der Sieger
    expect(achOf('racesFinished').sort()).toEqual([200, 300]);
  });
  it('Autostart nach Ablauf mit nur einem Fahrer: Lobby löst sich auf; Einstellung aus = kein Menüpunkt', async () => {
    const id = await makeTrack();
    move(2, 0, 0);
    K.pressERace(paul.player, paul);
    await call('nativeUI_raceLobbyOpen', 2);
    clock += 61_000;
    K.raceTick();
    expect(K.raceState().lobbies.size).toBe(0);
    expect(lastNote(2)).toMatch(/abgesagt/);
    await SS.setSetting(fakeDb, 'races.group', false, 1);
    K.pressERace(paul.player, paul);
    const menu = JSON.parse(String(to(2, 'window_show').at(-1)!.args[1])) as { options: { title: string }[] };
    expect(menu.options.map((o) => o.title)).toEqual(['Exit', 'Zeitfahren starten', 'Bestzeiten']);
    expect(id).toBe(1);
  });
});

describe('Bestzeiten, App, Zeiten ungültig, Wochenpreise', () => {
  const week = () => weekKey(new Date(clock));
  it('Top 10 je Charakter die beste Zeit, Woche, persönliche Bestzeit; App-Daten', async () => {
    const id = await makeTrack();
    t.times.push(
      { id: 90, track_id: id, character_id: 200, time_ms: 60_000, week_key: week(), invalidated_at: null },
      { id: 91, track_id: id, character_id: 200, time_ms: 55_000, week_key: 'alt', invalidated_at: null },
      { id: 92, track_id: id, character_id: 300, time_ms: 58_000, week_key: week(), invalidated_at: null },
    );
    const l = await K.topLists(id, fakeDb);
    expect(l.all.map((e) => [e.name, e.ms])).toEqual([['Paul Muster', 55_000], ['Olga Muster', 58_000]]);
    expect(l.week.map((e) => [e.name, e.ms])).toEqual([['Olga Muster', 58_000], ['Paul Muster', 60_000]]);
    const app = await K.appData(paul, fakeDb);
    expect(app.tracks[0]).toMatchObject({ id, name: 'Hafenrunde', mine: '0:55.000', weekBest: '0:58.000' });
    const tr = await K.appTrack(paul, id, fakeDb);
    expect(tr?.top[0]).toEqual({ place: 1, name: 'Paul Muster', time: '0:55.000', me: true });
    expect(tr?.mine).toBe('0:55.000');
    expect(tr?.season).toBeNull(); // SEASON: ohne laufende Kalender-Saison kein Saison-Reiter
  });
  it('/strecke zeit nur mit Recht events.raceTimes (Rang 7); Zeit bleibt gespeichert', async () => {
    const id = await makeTrack();
    t.times.push({ id: 90, track_id: id, character_id: 200, time_ms: 1_000, week_key: week(), invalidated_at: null });
    await cmd(team, '/strecke zeit 90');
    expect(t.times[0]!.invalidated_at).toBeNull();
    perms.setAdminLevel(team.player, 7);
    await cmd(team, '/strecke zeit 90');
    expect(t.times[0]!.invalidated_at).toBe('jetzt');
    expect((await K.topLists(id, fakeDb)).all).toHaveLength(0);
    perms.setAdminLevel(team.player, 6);
  });
  it('Wochenpreise: Standard 0 = nichts; mit Preis genau einmal je Platz (online/offline), nur ab Mindestfahrern', async () => {
    const id = await makeTrack();
    const id2 = await makeTrack('Bergsprint');
    clock = new Date(2026, 11, 14, 0, 5).getTime(); // Montag → Vorwoche 2026-W50
    const prev = '2026-W50';
    t.times.push(
      { id: 90, track_id: id, character_id: 200, time_ms: 50_000, week_key: prev, invalidated_at: null },
      { id: 91, track_id: id, character_id: 300, time_ms: 52_000, week_key: prev, invalidated_at: null },
      { id: 92, track_id: id2, character_id: 300, time_ms: 40_000, week_key: prev, invalidated_at: null },
      { id: 93, track_id: id, character_id: 100, time_ms: 30_000, week_key: '2026-W51', invalidated_at: null },
    );
    expect(await K.settleWeeklyPrizes(new Date(clock), fakeDb)).toBe(0); // Standard: Preise 0
    await SS.setSetting(fakeDb, 'races.prize1', 500, 1);
    await SS.setSetting(fakeDb, 'races.prize2', 250, 1);
    await SS.setSetting(fakeDb, 'races.prizeMinDrivers', 2, 1);
    // Strecke 2 nur 1 Fahrer (< 2) → kein Preis; Zeit der laufenden Woche zählt nicht
    expect(await K.settleWeeklyPrizes(new Date(clock), fakeDb)).toBe(2);
    expect(t.prizes.map((r) => [r.place, r.character_id, r.amount])).toEqual([[1, 200, 500], [2, 300, 250]]);
    expect(paul.moneyBank).toBe(500); // online: Konto im Speicher nachgezogen
    expect(t.chars.get(200)!.moneyBank).toBe(500);
    // zweiter Lauf (gleiche Woche, auch nach Neustart): nichts doppelt
    K.resetRaces();
    K.setRaceClock(() => clock);
    await K.loadRaces(fakeDb);
    expect(await K.settleWeeklyPrizes(new Date(clock), fakeDb)).toBe(0);
    expect(t.prizes).toHaveLength(2);
    expect(paul.moneyBank).toBe(500);
  });
});

describe('Erfolge (ACH): Rennen', () => {
  const runOf = (c: Ch, trackId: number) => ({ c, track: K.raceState().tracks.get(trackId)!, mode: 'solo', model: 'sultan' }) as unknown as Parameters<typeof K.saveTime>[0];
  it('Wochenbestzeit zählt nur, wenn die Wochenführung neu (zurück)erobert wird', async () => {
    const id = await makeTrack();
    await K.saveTime(runOf(paul, id), 5000, null, fakeDb);
    await K.saveTime(runOf(paul, id), 4900, null, fakeDb); // bleibt vorn – kein zweiter Zähler
    await K.saveTime(runOf(olga, id), 4800, null, fakeDb);
    await K.saveTime(runOf(paul, id), 5100, null, fakeDb); // langsamer – nichts
    await K.saveTime(runOf(paul, id), 4700, null, fakeDb); // zurückerobert
    expect(achOf('raceWeeklyBests')).toEqual([200, 300, 200]);
    expect(achOf('racesFinished')).toEqual([200, 200, 300, 200, 200]);
  });
  it('Speicherfehler: kein Zähler', async () => {
    const id = await makeTrack();
    const failing = { ...fakeDb, execute: async () => Promise.reject(new Error('DB weg')) } as unknown as Queryable;
    await expect(K.saveTime(runOf(paul, id), 5000, null, failing)).rejects.toThrow('DB weg');
    expect(ach.calls).toEqual([]);
  });
});
