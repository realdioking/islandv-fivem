import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';

/** EVT-01 Paintball-Lobbys. */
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
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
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

describe('Lobby erstellen / beitreten', () => {
  it('Prüfungen beim Erstellen; Ersteller zahlt den Pot (P-01); Spiel startet sofort in Dimension 1001', async () => {
    await fire('paintball_lobby_create', 1, 9, '', 8, 'Assaultrifle', 'Pistol', 0, 5);
    expect(notes(1)).toContain('Ungültige Arena!');
    await fire('paintball_lobby_create', 1, 1, '', 13, 'Assaultrifle', 'Pistol', 0, 5);
    expect(notes(1)).toContain('Spieleranzahl muss zwischen 2 und 12 liegen!');
    await fire('paintball_lobby_create', 1, 1, '', 8, 'Assaultrifle', 'Pistol', 0, 31);
    expect(notes(1)).toContain('Spielzeit muss zwischen 5 und 30 Minuten liegen!');
    await fire('paintball_lobby_create', 1, 1, '', 8, 'Assaultrifle', 'Pistol', 400, 5);
    expect(notes(1)).toContain('Pot muss zwischen 500$ und 10000$ liegen!');
    await create(1, 1000, 'Rpg');
    expect(notes(1)).toContain('Ungültige Waffe!');
    coords.set(1, [0, 0, 0]);
    await create(1);
    expect(P.lobbies.size).toBe(0);
    atEntrance(1);
    await create(1);
    expect(a.moneyHand).toBe(19_000);
    expect(a.inPaintball).toBe(true);
    expect(buckets.get(1)).toBe(1001);
    expect(coords.get(1)).toEqual([3000, -4700, 10]);
    expect(notes(1)).toContain('Das Spiel beginnt!');
    expect(to(1, 'hud_show')[0]!.args[0]).toBe('Paintball');
    await create(1);
    expect(notes(1)).toContain('Du bist bereits in einer Lobby!');
  });

  it('Beitritt zahlt, Passwort, volle Lobby, gefesselt (P-04)', async () => {
    await fire('paintball_lobby_create', 1, 1, 'geheim', 2, 'Mg', 'NavyRevolver', 1000, 5);
    await fire('paintball_lobby_join', 2, 1);
    expect(b.inPaintball).toBe(false);
    await fire('paintball_lobby_joinWithPassword', 2, 'falsch');
    expect(notes(2)).toContain('Falsches Passwort!');
    await fire('paintball_lobby_join', 2, 1);
    await fire('paintball_lobby_joinWithPassword', 2, 'geheim');
    expect(b.inPaintball).toBe(true);
    expect(b.moneyHand).toBe(19_000);
    expect(notes(1)).toContain('Spieler 2 ist der Lobby beigetreten! (2/2)');
    await fire('paintball_lobby_join', 3, 1);
    expect(notes(3)).toContain('Die Lobby ist voll!');
    c3.cuffed = true;
    await create(3);
    expect(c3.inPaintball).toBe(false);
  });
});

describe('Kills, Ende, Verlassen', () => {
  it('Kill zählt, Respawn nach 6 s, Sieger bekommt eingezahlten Pot, Rückkehr mit alter Weste (P-07)', async () => {
    armor.set(1, 20);
    await create(1, 1000, 'Mg');
    await fire('paintball_lobby_join', 2, 1);
    expect(P.paintballDeath(b, a)).toBe(true);
    expect(P.killsOf(a)).toBe(1);
    vi.advanceTimersByTime(6000);
    expect(to(2, 'iv:death:resurrect')).toHaveLength(1);
    // Fremder Killer aus anderer Lobby zählt nicht
    expect(P.paintballDeath(a, c3)).toBe(true);
    expect(P.killsOf(c3)).toBe(0);
    vi.advanceTimersByTime(5 * 60 * 1000);
    P.tickPaintball();
    expect(notes(1)).toContain('Du hast 2000$ gewonnen!');
    expect(a.moneyHand).toBe(19_000 + 2000);
    expect(a.inPaintball).toBe(false);
    expect(buckets.get(1)).toBe(0);
    expect(armor.get(1)).toBe(20);
    expect(P.lobbies.size).toBe(0);
  });

  it('/quitarena, Verbindungsende räumt auf, Waffenwechsel MG in Arena erlaubt', async () => {
    await create(1, 0, 'Combatmg');
    expect(P.paintballWeaponAllowed(a, 'Combatmg')).toBe(true);
    expect(P.paintballWeaponAllowed(b, 'Combatmg')).toBe(false);
    await fire('paintball_lobby_join', 2, 1);
    P.leaveLobby(b, false, false);
    expect(P.lobbies.get(1)!.players).toEqual([100]);
    const { commandHandler } = await import('../src/server/chat/registry');
    await commandHandler('/quitarena')!({ p: a.player, c: a, message: '/quitarena', words: ['/quitarena'], check: ['/quitarena'] });
    expect(notes(1)).toContain('Du hast die Arena verlassen!');
    expect(P.lobbies.size).toBe(0);
    await commandHandler('/quitarena')!({ p: a.player, c: a, message: '/quitarena', words: ['/quitarena'], check: ['/quitarena'] });
    expect(notes(1)).toContain('Du bist in keiner Paintball Arena!');
  });

  it('Waffennamen der UI werden aufgelöst', () => {
    expect(P.weaponOf('Sawedoffshotgun', ['Sawedoffshotgun'])).toBe('Sawnoffshotgun');
    expect(P.weaponOf('NavyRevolver', ['NavyRevolver'])).toBe('Navyrevolver');
    expect(P.weaponOf('Rpg', ['Mg'])).toBeUndefined();
  });
});
