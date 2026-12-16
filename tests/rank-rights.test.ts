import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Phase 3: Spielerfenster im Support-Laptop – Daten, Rechte je Rang, Geld geben/nehmen, Teleport an Position, Knast. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const g = globalThis as Record<string, unknown>;
const coords = new Map<number, [number, number, number]>();
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (ped: number) => coords.get(ped) ?? [0, 0, 0],
  SetEntityCoords: (ped: number, x: number, y: number, z: number) => coords.set(ped, [x, y, z]),
  GetEntityHeading: () => 0,
  GetHashKey: () => 1,
  Player: () => ({ state: { set: () => undefined } }),
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  GetEntityHealth: () => 200,
  GetPedArmour: () => 0,
  SetEntityHealth: () => undefined,
  SetPedArmour: () => undefined,
  DropPlayer: () => undefined,
  source: 0,
});

const rights: { character_id: number; fraction_id: number; right_key: string }[] = [];
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.includes('SELECT 1 FROM `fraction_member_rights`'))
      return rights.filter((r) => r.character_id === params[0] && r.fraction_id === params[1] && r.right_key === params[2]).map(() => ({ 1: 1 })) as unknown as T[];
    if (sql.includes('FROM `fraction_member_rights`')) return rights.filter((r) => r.fraction_id === params[0]) as unknown as T[];
    if (sql.includes('FROM `characters` WHERE `account_id`')) return params[0] === 990 ? ([{ id: 9900, firstname: 'Off', lastname: 'Line', fractionID: 4, fracRank: 2 }] as unknown as T[]) : [];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.startsWith('INSERT INTO `fraction_member_rights`')) rights.push({ character_id: Number(params[0]), fraction_id: Number(params[1]), right_key: String(params[2]) });
    if (sql.startsWith('DELETE FROM `fraction_member_rights`')) {
      const i = rights.findIndex((r) => r.character_id === params[0] && r.right_key === params[1]);
      if (i >= 0) rights.splice(i, 1);
    }
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let W: typeof import('../src/server/laptop/members');
let MR: typeof import('../src/server/fraction/member-rights');
let lead: Ch;
let member: Ch;

/** FRAKRECHTE 16.12.2026 – Aufbau wie tests/member-rights-window.test.ts */
beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  W = await import('../src/server/laptop/members');
  MR = await import('../src/server/fraction/member-rights');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fractionId: number, fracRank: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { loaded: true, online: true, firstname: 'T' + src, lastname: 'Test', fractionId, fracRank, duty: true }); // Gesamtprüfung 13.12.2026: Verwaltung nur im Dienst
    chars.characters.set(p.accountId, c);
    return c;
  };
  lead = mk(1, 4, 10); // DMV-Leitung
  member = mk(2, 4, 1);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  rights.length = 0;
  lead.fractionId = 4;
  lead.fracRank = 10;
  member.fractionId = 4;
  member.fracRank = 1;
  lead.duty = true;
  lead.suspend = null;
});


/** FRAKRECHTE 16.12.2026: Rangschwellen je Fraktion (Reiter „Rangrechte“), Vergabe nur mit eigenem Rang, Registry */
describe('Rangrechte (FRAKRECHTE)', () => {
  it('Vorgaben unverändert: PKW ab 1, LKW ab 3; Leitung erreicht Rechte nur noch über die Schwelle', () => {
    expect(MR.effectiveMinRank(4, 'dmvCar')).toBe(1);
    expect(MR.effectiveMinRank(4, 'dmvTruck')).toBe(3);
    expect(MR.implicitRight(lead, 'dmvPlaneB')).toBe(true);
    expect(MR.implicitRight({ fractionId: 4, fracRank: 6 }, 'dmvPlaneB')).toBe(false);
    expect(MR.effectiveMinRank(2, 'weaponLicense')).toBe(10); // ohne Vorgabe: Leitung
  });
  it('Fraktions-Schwelle senken wirkt nur in dieser Fraktion; Vorgabe-Wert löscht die Zeile', async () => {
    await MR.setRankRight(4, 'dmvTruck', 1, 10);
    expect(MR.implicitRight(member, 'dmvTruck')).toBe(true);
    expect(MR.effectiveMinRank(1, 'firstAidLicense')).toBe(8);
    expect(executed.at(-1)!.sql).toContain('INSERT INTO `fraction_rank_rights`');
    await MR.setRankRight(4, 'dmvTruck', 3, 10);
    expect(executed.at(-1)!.sql).toContain('DELETE FROM `fraction_rank_rights`');
    expect(MR.implicitRight(member, 'dmvTruck')).toBe(false);
    MR.resetRankRights();
  });
  it('Reiter: nur Leitung; Rang 0 bis eigener Rang; Rechte über dem eigenen Rang gesperrt; -1 = Vorgabe', async () => {
    expect(typeof W.rankRightsWindow(member)).toBe('string');
    const d = W.rankRightsWindow(lead);
    if (typeof d === 'string') throw new Error(d);
    expect(d.maxRank).toBe(10);
    expect(d.rights.find((r) => r.key === 'dmvTruck')).toMatchObject({ minRank: 3, defaultRank: 3, editable: true });
    expect(await W.setRankRightFor(lead.player, lead, 'dmvTruck', 11)).toBe('Rang 0 bis 10 möglich');
    expect(await W.setRankRightFor(lead.player, lead, 'weaponLicense', 5)).toBe('Dieses Recht gibt es in deiner Fraktion nicht');
    expect(await W.setRankRightFor(member.player, member, 'dmvTruck', 1)).toContain('Nur die Leitung');
    expect(await W.setRankRightFor(lead.player, lead, 'dmvTruck', 0)).toBeNull();
    expect(MR.effectiveMinRank(4, 'dmvTruck')).toBe(0);
    expect(await W.setRankRightFor(lead.player, lead, 'dmvTruck', null)).toBeNull();
    expect(MR.effectiveMinRank(4, 'dmvTruck')).toBe(3);
    // Schwelle über dem eigenen Rang: weder ändern noch weitergeben
    await MR.setRankRight(4, 'dmvPlaneB', 12, 0);
    expect(await W.setRankRightFor(lead.player, lead, 'dmvPlaneB', 5)).toBe('Dieses Recht liegt über deinem Rang');
    expect(await W.setRight(lead.player, lead, 20, 'dmvPlaneB', true)).toBe('Dieses Recht hast du selbst nicht über deinen Rang');
    const v = await W.memberWindow(lead, 20);
    if (typeof v === 'string') throw new Error(v);
    expect(v.rights.find((r) => r.key === 'dmvPlaneB')).toMatchObject({ minRank: 12, grantable: false });
    MR.resetRankRights();
  });
  it('Außer Dienst: Rangrechte ansehen ja, ändern nein', async () => {
    lead.duty = false;
    expect(await W.setRankRightFor(lead.player, lead, 'dmvTruck', 2)).toBe('Du musst im Dienst sein, um die Fraktion zu verwalten!');
    expect(typeof W.rankRightsWindow(lead)).toBe('object');
  });
  it('Registry: eigene Rechte mit Vorgabe je Fraktion; doppelte/ungültige Schlüssel abgelehnt', () => {
    const r = MR.defineFractionRight({ key: 'testRightX', label: 'Test', group: 'Test', fractions: (f: number) => f === 4 || f === 12, minRankFor: (f: number) => (f === 12 ? 7 : undefined), minRank: 2 });
    expect(MR.effectiveMinRank(12, r)).toBe(7);
    expect(MR.effectiveMinRank(4, r)).toBe(2);
    expect(MR.memberRight({ characterId: 1, fractionId: 1, fracRank: 12 }, r)).toBe(false);
    expect(() => MR.defineFractionRight({ key: 'testRightX', label: 'x', fractions: [1] })).toThrow();
    expect(() => MR.defineFractionRight({ key: 'bad key', label: 'x', fractions: [1] })).toThrow();
    expect(MR.memberRight(member, 'gibtsNicht')).toBe(false);
  });
});
