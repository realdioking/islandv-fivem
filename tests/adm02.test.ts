import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** ADM-02 Anticheat-Meldungen, AFK-Kick, Schadens-Distanz. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const kicked: { src: string; reason: string }[] = [];
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetEntityHealth: () => 200,
  GetPedArmour: () => 0,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  GetVehiclePedIsIn: () => 0,
  DropPlayer: (src: string, reason: string) => kicked.push({ src, reason }),
  GetPlayerEndpoint: () => '1.2.3.4',
  CancelEvent: () => undefined,
  NetworkGetEntityFromNetworkId: (id: number) => id,
  DoesEntityExist: (e: number) => e > 0,
  IsPedAPlayer: () => true,
  GetHashKey: (s: string) => [...s.toUpperCase()].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 0),
  NetworkGetEntityOwner: (e: number) => e,
  Player: () => ({ state: { set: () => undefined } }),
  RemoveAllPedWeapons: () => undefined,
  GiveWeaponToPed: () => undefined,
  SetCurrentPedWeapon: () => undefined,
  SetEntityCoords: () => undefined,
  SetPlayerRoutingBucket: () => undefined,
  GetPlayerRoutingBucket: () => 0,
  source: 0,
});
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};
type Ch = import('../src/server/character/character').Character;
let AC: typeof import('../src/server/admin/anticheat');
let S: typeof import('../src/server/anticheat/strikes');
let D: typeof import('../src/server/weapons/damage');
let perm: typeof import('../src/server/core/permissions');
let a: Ch;
let adm: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const fire = async (name: string, src: number, ...args: unknown[]) => {
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
  await Promise.resolve();
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  AC = await import('../src/server/admin/anticheat');
  S = await import('../src/server/anticheat/strikes');
  D = await import('../src/server/weapons/damage');
  perm = await import('../src/server/core/permissions');
  AC.registerAnticheat();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1);
  adm = mk(2);
  perm.setAdminLevel(adm.player, 4);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  kicked.length = 0;
  S.resetStrikes();
  a.cpjail = false;
  a.newLogin = false;
  a.exitPointUntil = 0;
  a.fracFight = false;
});

const acDetections = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `ac_detection`')).map((e) => e.params[2]);

describe('anticheat_send (Phase 1b: Stufenmodell statt Kick/Bann)', () => {
  it('Flyhack-Meldung: ausgenommen ExitPoint/neuer Login; drei Meldungen bestätigen → Checkpoint-Prison, kein Kick', async () => {
    a.exitPointUntil = Date.now() + 5000;
    await fire('anticheat_send', 1, 'Flyhack/Teleport');
    a.exitPointUntil = 0;
    a.newLogin = true;
    await fire('anticheat_send', 1, 'Flyhack/Teleport');
    expect(acDetections()).toEqual([]);
    a.newLogin = false;
    // Gesamtprüfung 13.12.2026: Client-Meldungen werden je Art höchstens alle 30 s verarbeitet
    const t0 = Date.now();
    await fire('anticheat_send', 1, 'Flyhack/Teleport');
    await fire('anticheat_send', 1, 'Flyhack/Teleport'); // gedrosselt
    await AC.anticheatReport(a.player, a, 'Flyhack/Teleport', t0 + 31_000);
    expect(a.cpjail).toBe(false);
    await AC.anticheatReport(a.player, a, 'Flyhack/Teleport', t0 + 62_000);
    expect(acDetections()).toEqual(['client', 'client', 'client']);
    expect(a.cpjail).toBe(true);
    expect(a.cpjailCheckpointsTotal).toBe(30);
    vi.advanceTimersByTime(5000);
    expect(kicked).toHaveLength(0);
    expect(notes(1).at(-1)).toContain('Du musst 30 Checkpoints ablaufen');
  });

  it('Unerlaubte Waffe: eindeutig → sofort Prison, Team informiert, kein Bann/Kick', async () => {
    await fire('anticheat_send', 1, 'Unallowed Weapon');
    expect(acDetections()).toEqual(['weapon']);
    expect(notes(2).some((t) => t.startsWith('Bestätigt:'))).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(executed.some((e) => e.sql.includes('`banned`') || e.sql.includes('log_acp'))).toBe(false);
    expect(a.cpjail).toBe(true);
    expect(kicked).toHaveLength(0);
  });

  // WAFFEN2 19.12.2026: Schuss mit einer per /adminwaffe ausgegebenen Waffe → keine Erkennung, kein Entzug
  it('Admin-Waffe in der Hand: keine Erkennung', async () => {
    const g = globalThis as Record<string, unknown>;
    const H = (await import('../src/server/weapons/hashes')).weaponHash;
    g.GetSelectedPedWeapon = () => H('Rpg');
    a.weapons.admin.set('Rpg', { kind: 'normal', prev: null });
    try {
      await fire('anticheat_send', 1, 'Unallowed Weapon');
      expect(acDetections()).toEqual([]);
      expect(a.cpjail).toBe(false);
    } finally {
      a.weapons.admin.clear();
      delete g.GetSelectedPedWeapon;
    }
  });

  it('Gesamtprüfung 13.12.2026: Meldungs-Spam wird gedrosselt, keine zweite Sanktion während laufender', async () => {
    for (let i = 0; i < 20; i++) await fire('anticheat_send', 1, 'Unallowed Weapon');
    expect(acDetections()).toEqual(['weapon']);
    expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `ac_case`'))).toHaveLength(1);
    expect(notes(2).filter((t) => t.startsWith('Bestätigt:'))).toHaveLength(1);
    expect(a.cpjailCheckpointsTotal).toBe(30);
    // nach 30 s wieder protokolliert (mit Zähler), aber keine neue Sanktion, solange das Prison läuft
    const now = Date.now() + 31_000;
    await AC.anticheatReport(a.player, a, 'Unallowed Weapon', now);
    expect(acDetections()).toEqual(['weapon', 'weapon']);
    const last = executed.filter((e) => e.sql.startsWith('INSERT INTO `ac_detection`')).at(-1)!;
    expect(String(last.params[4])).toContain('+19 gedrosselte Meldungen');
    expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `ac_case`'))).toHaveLength(1);
    // auch ohne Prison innerhalb des Fensters nach der letzten Sanktion keine neue
    a.cpjail = false;
    await AC.anticheatReport(a.player, a, 'Unallowed Weapon', now + 31_000);
    expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `ac_case`'))).toHaveLength(1);
    // andere Meldungsart hat eine eigene Drossel
    await fire('anticheat_send', 1, 'irgendwas');
    await fire('anticheat_send', 1, 'irgendwas');
    expect(acDetections().filter((d) => d === 'client')).toHaveLength(1);
  });

  it('AFK-Kick nach 1,5 s mit Log', async () => {
    await fire('afk_kick', 1);
    vi.advanceTimersByTime(1400);
    expect(kicked).toHaveLength(0);
    vi.advanceTimersByTime(200);
    expect(kicked[0]!.reason).toBe('AFK zu lange.');
    expect(executed.some((e) => e.sql.includes('log_anticheat') && e.params[2] === 'Zu lange AFK')).toBe(true);
  });
});

describe('Schadens-Distanz', () => {
  it('Nahkampf 4 m, Sprengstoff 35 m, sonst 520 m', () => {
    expect(D.distancePlausible(0xa2719263, 3.9)).toBe(true);
    expect(D.distancePlausible(0xa2719263, 4.1)).toBe(false);
    expect(D.distancePlausible(0x93e220bd, 36)).toBe(false);
    expect(D.distancePlausible(0x1b06d571, 500)).toBe(true);
    expect(D.distancePlausible(0x1b06d571, 521)).toBe(false);
    expect(D.distancePlausible(0x1b06d571, Number.NaN)).toBe(false);
  });
  it('Treffer aus unplausibler Entfernung wird verworfen und geloggt', () => {
    coords.set(1, [0, 0, 0]);
    coords.set(2, [10, 0, 0]);
    // Faust (WEAPON_UNARMED) aus 10 m
    expect(D.handleWeaponDamage(a.player, { hitGlobalId: 2, weaponType: 0xa2719263 | 0, weaponDamage: 50 })).toBe(true);
    expect(to(2, 'iv:dmg:apply')).toHaveLength(0);
    expect(acDetections()).toEqual(['damage_distance']);
    coords.set(2, [2, 0, 0]);
    // NATIVEDMG 15.12.2026: Treffer gehen nativ durch (GTA-Trefferreaktion, Faktor beim Schützen, keine „tote“ Kopie)
    expect(D.handleWeaponDamage(a.player, { hitGlobalId: 2, weaponType: 0xa2719263 | 0, weaponDamage: 50 })).toBe(false);
    expect(D.handleWeaponDamage(a.player, { hitGlobalId: 2, weaponType: 0x1b06d571, weaponDamage: 30 })).toBe(false);
    expect(to(2, 'iv:dmg:apply')).toHaveLength(0);
    // über MAX_DAMAGE_PER_HIT (manipulierter Client) → Abbruch, Schaden mit 35 % über den Server
    expect(D.handleWeaponDamage(a.player, { hitGlobalId: 2, weaponType: 0x1b06d571, weaponDamage: 1000 })).toBe(true);
    expect(to(2, 'iv:dmg:apply')[0]!.args).toEqual([350]);
  });
  it('NATIVEDMG: nativ bis MAX_DAMAGE_PER_HIT; Faktoren für alle Waffen außer Elektroschocker/Feuerwerk', () => {
    expect(D.nativeHit(50)).toBe(true);
    expect(D.nativeHit(D.MAX_DAMAGE_PER_HIT)).toBe(true);
    expect(D.nativeHit(D.MAX_DAMAGE_PER_HIT + 1)).toBe(false);
    expect(D.nativeHit(0)).toBe(false);
    const f = D.weaponDamageFactors();
    expect(f.length).toBeGreaterThan(90);
    expect(f.every(([, x]) => x > 0 && x <= 1)).toBe(true);
  });
});
