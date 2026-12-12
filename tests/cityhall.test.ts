import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** WRL-07 Rathaus. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const inVeh = new Map<number, number>();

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
  GetPlayerRoutingBucket: (src: string) => buckets.get(Number(src)) ?? 0,
  SetPlayerRoutingBucket: (src: string, b: number) => buckets.set(Number(src), b),
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const load = { storages: [] as Row[], inv: [] as Row[], keys: [] as Row[], points: [] as Row[], due: [] as Row[], spind: [] as Row[], fspind: [] as Row[] };
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `storage_upgrade`')) return load.due as T[];
    if (sql.includes('FROM `storage`')) return load.storages as T[];
    if (sql.includes('FROM `storage_inventory`')) return load.inv as T[];
    if (sql.includes('FROM `storage_key`')) return load.keys as T[];
    if (sql.includes('FROM `fraction_interaction`')) return load.points as T[];
    if (sql.includes('FROM `character_spind`')) return load.spind as T[];
    if (sql.includes('FROM `fraction_spind`')) return load.fspind as T[];
    if (sql.includes('FROM `characters`')) return [{ firstname: 'Anna', lastname: 'Test' }] as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
let a: Ch;
let pressE: typeof import('../src/server/keypress/press-e').pressE;

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const HALL = [-698.7243, 271.2017, 83.10873];

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  ({ pressE } = await import('../src/server/keypress/press-e'));
  (await import('../src/server/world/cityhall')).registerCityhall();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const p = players.get(1);
  p.accountId = 10;
  a = new chars.Character(p, 10, 100);
  a.loaded = true;
  a.online = true;
  chars.characters.set(10, a);
});

beforeEach(() => {
  emitted.length = 0;
  coords.set(1, [...HALL]);
  a.jobId = 0;
  a.inJob = false;
  a.truck = false;
});

describe('Rathaus', () => {
  it('E öffnet die Stadthalle nur am Rathaus', async () => {
    coords.set(1, [0, 0, 0]);
    await pressE(a.player, a);
    expect(to(1, 'window_show')).toHaveLength(0);
    coords.set(1, [...HALL]);
    await pressE(a.player, a);
    const w = to(1, 'window_show').at(-1)!;
    expect(w.args[0]).toBe('NativeUI');
    expect(JSON.parse(String(w.args[1])).windowTitle).toBe('Stadthalle');
  });
  it('SEC-55: Job annehmen nur nach Menü am Rathaus', async () => {
    await call('nativeUI_takeJob_priest', 1);
    expect(a.jobId).toBe(0);
    await pressE(a.player, a);
    await call('nativeUI_getJoblist', 1);
    const list = JSON.parse(String(to(1, 'nativeUI_sendData').at(-1)!.args[0])) as { options: { function: string }[] };
    expect(list.options).toHaveLength(10); // 12.12.2026: + Trucker, Lieferfahrer, Busfahrer
    await call('nativeUI_takeJob_priest', 1);
    expect(a.jobId).toBe(6);
    expect(notes(1).at(-1)).toBe('Du hast den Job als Priester angenommen!');
  });
  it('bereits Job / Müllmann ohne LKW-Lizenz', async () => {
    await pressE(a.player, a);
    await call('nativeUI_getJoblist', 1);
    await call('nativeUI_takeJob_garbageman', 1);
    expect(notes(1).at(-1)).toBe('Du brauchst eine LKW Lizenz!');
    expect(a.jobId).toBe(0);
    a.truck = true;
    await call('nativeUI_takeJob_garbageman', 1); // Fenster war offen geblieben
    expect(a.jobId).toBe(2);
    await pressE(a.player, a);
    await call('nativeUI_getJoblist', 1);
    await call('nativeUI_takeJob_mechanic', 1);
    expect(notes(1).at(-1)).toBe('Du hast bereits einen Job!');
    expect(a.jobId).toBe(2);
  });
  it('kündigen setzt Job zurück; weit weg wirkungslos', async () => {
    a.jobId = 4;
    a.inJob = true;
    await pressE(a.player, a);
    coords.set(1, [0, 0, 0]);
    await call('nativeUI_getSocialpay', 1);
    expect(a.jobId).toBe(4);
    coords.set(1, [...HALL]);
    await pressE(a.player, a);
    await call('nativeUI_getSocialpay', 1);
    expect([a.jobId, a.inJob]).toEqual([0, false]);
    expect(notes(1).at(-1)).toBe('Du hast den Job gekündigt!');
    // SEC-55: laufender Job wird sauber beendet (Checkpoint/Jobfahrzeug)
    expect(to(1, 'job_stop')).toHaveLength(1);
  });
});
