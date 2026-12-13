import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';

/** EVT-01 Paintball: Tod kurz vor Rundenende/Verlassen – Wiederbelebung am Eingang (13.12.2026). */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const given: { ped: number; hash: number }[] = [];
const armor = new Map<number, number>();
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
  GetEntityHealth: () => 150,
  GetPedArmour: (e: number) => armor.get(e) ?? 0,
  SetPedArmour: (e: number, v: number) => armor.set(e, v),
  GetPlayerRoutingBucket: (s: string) => buckets.get(Number(s)) ?? 0,
  SetPlayerRoutingBucket: (s: string, b: number) => buckets.set(Number(s), b),
  GetVehiclePedIsIn: () => 0,
  RemoveAllPedWeapons: () => undefined,
  GiveWeaponToPed: (ped: number, hash: number) => given.push({ ped, hash }),
  SetCurrentPedWeapon: () => undefined,
  GetHashKey: (s: string) => [...s.toUpperCase()].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 0),
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute() {
    return { affectedRows: 1, insertId: 0 };
  },
};
type Ch = import('../src/server/character/character').Character;
let P: typeof import('../src/server/events/paintball');
let a: Ch;
let b: Ch;
let c3: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const fire = async (name: string, src: number, ...args: unknown[]) => {
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
  await Promise.resolve();
};
const atEntrance = (src: number) => coords.set(src, [P.ENTRANCE.x, P.ENTRANCE.y, P.ENTRANCE.z]);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  P = await import('../src/server/events/paintball');
  P.registerPaintball();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.loaded = true;
    c.online = true;
    c.firstname = 'Spieler';
    c.lastname = String(src);
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1);
  b = mk(2);
  c3 = mk(3);
});
beforeEach(() => {
  emitted.length = 0;
  given.length = 0;
  P.resetPaintball();
  P.setArenas([{ id: 1, name: 'Schlachtschiff', spawns: [{ x: 3000, y: -4700, z: 10 }] }]);
  for (const c of [a, b, c3]) {
    c.moneyHand = 20_000;
    c.inPaintball = false;
    c.dead = false;
    c.cuffed = false;
    c.inPrison = false;
    atEntrance(c.player.id);
    buckets.set(c.player.id, 0);
    armor.set(c.player.id, 0);
  }
});

const create = (src: number, pot = 1000, primary = 'Assaultrifle', max = 8) => fire('paintball_lobby_create', src, 1, '', max, primary, 'Pistol', pot, 5);
const resurrects = (src: number) => to(src, 'iv:death:resurrect');
const lastHealth = (src: number) => to(src, 'iv:core:setHealth').at(-1)?.args[0];

describe('Tod in der Arena und Verlassen', () => {
  it('Tod kurz vor Rundenende: Spieler wird am Eingang mit vollem Leben wiederbelebt, Timer tut danach nichts', async () => {
    armor.set(2, 30);
    await create(1, 0);
    await fire('paintball_lobby_join', 2, 1);
    // Tod 2 s vor Rundenende (vor dem 6-s-Respawn)
    vi.advanceTimersByTime(5 * 60 * 1000 - 2000);
    expect(P.paintballDeath(b, a)).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(resurrects(2)).toHaveLength(0);
    P.tickPaintball();
    expect(b.inPaintball).toBe(false);
    expect(resurrects(2)).toHaveLength(1);
    expect(resurrects(2)[0]!.args[0]).toEqual([P.ENTRANCE.x, P.ENTRANCE.y, P.ENTRANCE.z]);
    expect(lastHealth(2)).toBe(100);
    expect(armor.get(2)).toBe(30);
    expect(buckets.get(2)).toBe(0);
    // Respawn-Timer läuft ab: keine zweite Wiederbelebung, kein Arena-Spawn
    vi.advanceTimersByTime(10_000);
    expect(resurrects(2)).toHaveLength(1);
    // Lebender Spieler bekommt wie bisher seine alte Gesundheit (P-07), keine Wiederbelebung
    expect(resurrects(1)).toHaveLength(0);
  });

  it('/quitarena als Toter belebt am Eingang; Verbindungsende räumt den Zustand ohne Wiederbelebung', async () => {
    await create(1, 0);
    await fire('paintball_lobby_join', 2, 1);
    P.paintballDeath(a, b);
    P.leaveLobby(a, true);
    expect(resurrects(1)).toHaveLength(1);
    expect(lastHealth(1)).toBe(100);
    P.paintballDeath(b, undefined);
    P.leaveLobby(b, false, false);
    vi.advanceTimersByTime(10_000);
    expect(resurrects(2)).toHaveLength(0);
  });

  it('Gesamtprüfung 13.12.2026: Verbindungsende in der Arena speichert den Eingang statt der Arena-Position', async () => {
    await create(1, 0);
    await fire('paintball_lobby_join', 2, 1);
    b.spawned = true;
    b.lastKnownPosition = { x: 3000, y: -4700, z: 10 }; // playerDropped erfasst die Arena-Position
    b.online = false;
    P.leaveLobby(b, false, false);
    expect(b.inPaintball).toBe(false);
    expect(b.positionToSave()).toMatchObject({ x: P.ENTRANCE.x, y: P.ENTRANCE.y, z: P.ENTRANCE.z });
    b.online = true;
    b.lastKnownPosition = null;
  });

  it('normaler Respawn in der Arena bleibt unverändert und gilt danach nicht mehr als tot', async () => {
    await create(1, 0);
    await fire('paintball_lobby_join', 2, 1);
    P.paintballDeath(b, a);
    vi.advanceTimersByTime(6000);
    expect(resurrects(2)).toHaveLength(1);
    expect(resurrects(2)[0]!.args[0]).toEqual([3000, -4700, 10]);
    P.leaveLobby(b, false);
    expect(resurrects(2)).toHaveLength(1);
  });
});
