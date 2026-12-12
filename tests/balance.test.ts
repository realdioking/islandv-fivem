import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Phase 2b: Balancing – Waffenschaden je Waffe, Handling je Modell, Rechte, Verlauf/Rückgängig. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const g = globalThis as Record<string, unknown>;
const vehicleOfPed = new Map<number, number>();
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
  GetHashKey: (s: string) => [...s.toUpperCase()].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 0),
  GetVehiclePedIsIn: (ped: number) => vehicleOfPed.get(ped) ?? 0,
  GetPedInVehicleSeat: (veh: number) => veh - 1000,
  GetEntityModel: (veh: number) => (veh === 1001 || veh === 1002 ? (g.GetHashKey as (s: string) => number)('sultan') : 7),
  Player: () => ({ state: { set: () => undefined } }),
  GetPlayerRoutingBucket: () => 0,
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let historyRows: Row[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `balance_history`')) return historyRows.filter((r) => !r.undone).slice(-1) as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.startsWith('INSERT INTO `balance_history`')) historyRows.push({ id: historyRows.length + 1, kind: params[0], target: params[1], field: params[2], before_value: params[3], undone: 0 });
    if (sql.startsWith('UPDATE `balance_history` SET `undone`')) historyRows.find((r) => r.id === params[0])!.undone = 1;
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let B: typeof import('../src/server/balance');
let perm: typeof import('../src/server/core/permissions');
let owner: Ch;
let driver: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  B = await import('../src/server/balance');
  perm = await import('../src/server/core/permissions');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { loaded: true, online: true, firstname: 'T' + src, lastname: 'Test' });
    chars.characters.set(p.accountId, c);
    return c;
  };
  owner = mk(1);
  driver = mk(2);
  perm.setAdminLevel(owner.player, 8);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
});

describe('Waffenschaden', () => {
  it('ohne Eintrag gilt der bisherige Faktor 0,35', () => {
    expect(B.weaponFactor('Pistol')).toBe(0.35);
    expect(B.weaponFactor(undefined)).toBe(0.35);
  });
  it('Projektleiter setzt den Faktor; Grenzen und Rechte werden geprüft; Log mit Vorher/Nachher', async () => {
    expect(await B.setWeaponFactor(driver.player, 'Pistol', 0.5)).toBe('Keine Berechtigung');
    expect(await B.setWeaponFactor(owner.player, 'Pistol', 9)).toMatch(/Faktor/);
    expect(await B.setWeaponFactor(owner.player, 'Laserkanone', 0.5)).toBe('Unbekannte Waffe');
    expect(await B.setWeaponFactor(owner.player, 'pistol', 0.5)).toBeNull();
    expect(B.weaponFactor('Pistol')).toBe(0.5);
    const logRow = executed.find((e) => e.sql.startsWith('INSERT INTO `log_admin`'))!;
    expect(logRow.params.slice(-2)).toEqual(['0.35', '0.5']);
  });
  it('Rückgängig stellt den vorherigen Wert wieder her', async () => {
    expect(await B.undoLast(owner.player)).toMatch(/Zurückgenommen/);
    expect(B.weaponFactor('Pistol')).toBe(0.35);
    expect(executed.some((e) => e.sql.startsWith('DELETE FROM `weapon_balance`'))).toBe(true);
  });
  it('Rolle Gamedesign darf ändern', async () => {
    driver.player.data.set('roles', ['gamedesign']);
    expect(await B.setWeaponFactor(driver.player, 'Smg', 0.3)).toBeNull();
    driver.player.data.set('roles', []);
  });
});

describe('Fahrzeug-Handling', () => {
  it('nur erlaubte Felder mit Grenzen; sitzende Fahrer bekommen die Änderung sofort', async () => {
    vehicleOfPed.set(2, 1002); // Spieler 2 fährt einen Sultan (Fahrersitz)
    expect(await B.setHandling(owner.player, 'sultan', 'fGravity', 5)).toBe('Unbekanntes Feld');
    expect(await B.setHandling(owner.player, 'sultan', 'fBrakeForce', 99)).toMatch(/Bremskraft/);
    expect(await B.setHandling(owner.player, 'sultan', 'fBrakeForce', 1.2)).toBeNull();
    expect(JSON.parse(String(to(2, 'iv:handling:apply')[0]!.args[0]))).toEqual({ fBrakeForce: 1.2 });
  });
  it('beim Einsteigen bekommt der Fahrer alle Werte seines Modells, andere Modelle nichts', () => {
    B.applyHandlingOnEnter(driver.player, 1002);
    expect(JSON.parse(String(to(2, 'iv:handling:apply')[0]!.args[0]))).toEqual({ fBrakeForce: 1.2 });
    B.applyHandlingOnEnter(driver.player, 5);
    expect(to(2, 'iv:handling:apply')).toHaveLength(1);
  });
  it('zurück auf Standard schickt null (Client setzt den Originalwert)', async () => {
    expect(await B.setHandling(owner.player, 'sultan', 'fBrakeForce', null)).toBeNull();
    expect(JSON.parse(String(to(2, 'iv:handling:apply')[0]!.args[0]))).toEqual({ fBrakeForce: null });
    expect(B.handlingFor((g.GetHashKey as (s: string) => number)('sultan'))).toBeNull();
  });
});
