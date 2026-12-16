import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * FRAKRECHTE 16.12.2026: Rechte für Kasse, Lager und Fahrzeuge (fraction/economy-rights.ts).
 * Vorgaben = bisherige feste Rangschwellen; Einzelrecht und Fraktions-Schwelle (Reiter „Rangrechte“) geben sie tiefer frei.
 */
Object.assign(globalThis as Record<string, unknown>, { GetConvar: (_n: string, fb: string) => fb });
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute(_sql: string, _params: readonly SqlParam[] = []) {
    return { affectedRows: 1, insertId: 0 };
  },
};

let MR: typeof import('../src/server/fraction/member-rights');
let R: typeof import('../src/server/fraction/economy-rights');
beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  MR = await import('../src/server/fraction/member-rights');
  R = await import('../src/server/fraction/economy-rights');
});
afterEach(() => {
  MR.resetRankRights();
  MR.resetMemberRightsCache();
});

const ch = (fractionId: number, fracRank: number, characterId = 500) => ({ characterId, fractionId, fracRank });

describe('Vorgaben unverändert', () => {
  const cases: [string, () => import('../src/server/fraction/member-rights').MemberRight, number, number][] = [
    ['bankWithdraw (Staat)', () => R.RIGHT_BANK_WITHDRAW, 2, 10],
    ['bankWithdraw (Gang)', () => R.RIGHT_BANK_WITHDRAW, 12, 10],
    ['storageUpgrade', () => R.RIGHT_STORAGE_UPGRADE, 12, 11],
    ['leaderGarage (Staat)', () => R.RIGHT_LEADER_GARAGE, 2, 10],
    ['leaderGarage (Gang)', () => R.RIGHT_LEADER_GARAGE, 12, 10],
    ['towService', () => R.RIGHT_TOW_SERVICE, 4, 3],
    ['gangDealer', () => R.RIGHT_GANG_DEALER, 12, 12],
  ];
  it.each(cases)('%s: unter der Schwelle nein, ab der Schwelle ja', (_n, def, fid, rank) => {
    expect(MR.memberRight(ch(fid, rank - 1), def())).toBe(false);
    expect(MR.memberRight(ch(fid, rank), def())).toBe(true);
    expect(MR.effectiveMinRank(fid, def())).toBe(rank);
  });
  it('nur in den vorgesehenen Fraktionen', () => {
    expect(MR.memberRight(ch(2, 12), R.RIGHT_STORAGE_UPGRADE)).toBe(false); // Staat hat keinen Lagerausbau
    expect(MR.memberRight(ch(2, 12), R.RIGHT_GANG_DEALER)).toBe(false);
    expect(MR.memberRight(ch(2, 12), R.RIGHT_TOW_SERVICE)).toBe(false); // nur DMV
    expect(MR.memberRight(ch(0, 12), R.RIGHT_BANK_WITHDRAW)).toBe(false);
    const keys = MR.rightsForFraction(12).map((r) => r.key);
    expect(keys).toEqual(expect.arrayContaining(['bankWithdraw', 'storageUpgrade', 'leaderGarage', 'gangDealer']));
    expect(keys).not.toContain('towService');
    expect(MR.rightsForFraction(4).map((r) => r.key)).toEqual(expect.arrayContaining(['bankWithdraw', 'leaderGarage', 'towService']));
  });
  it('Gruppen im Laptop', () => {
    expect([R.RIGHT_BANK_WITHDRAW.group, R.RIGHT_STORAGE_UPGRADE.group]).toEqual(['Lager & Kasse', 'Lager & Kasse']);
    expect([R.RIGHT_LEADER_GARAGE.group, R.RIGHT_TOW_SERVICE.group, R.RIGHT_GANG_DEALER.group]).toEqual(['Fahrzeuge', 'Fahrzeuge', 'Fahrzeuge']);
  });
});

describe('Einzelrecht und Fraktions-Schwelle', () => {
  it('Einzelrecht gibt das Recht unterhalb der Schwelle – nur in der eigenen Fraktion', async () => {
    await MR.loadMemberRights(fakeDb);
    expect(MR.memberRight(ch(12, 3), R.RIGHT_GANG_DEALER)).toBe(false);
    await MR.setMemberRight(12, 500, 'gangDealer', true, 1);
    expect(MR.memberRight(ch(12, 3), R.RIGHT_GANG_DEALER)).toBe(true);
    expect(MR.memberRight(ch(13, 3), R.RIGHT_GANG_DEALER)).toBe(false); // Fraktion gewechselt
    expect(MR.memberRight(ch(12, 3, 501), R.RIGHT_GANG_DEALER)).toBe(false); // anderer Charakter
    await MR.setMemberRight(12, 500, 'gangDealer', false, 1);
    expect(MR.memberRight(ch(12, 3), R.RIGHT_GANG_DEALER)).toBe(false);
  });
  it('abgesenkte Fraktions-Schwelle gilt nur für diese Fraktion; zurücksetzen stellt die Vorgabe her', async () => {
    await MR.setRankRight(4, 'towService', 0, 1);
    expect(MR.memberRight(ch(4, 0), R.RIGHT_TOW_SERVICE)).toBe(true);
    await MR.setRankRight(2, 'bankWithdraw', 5, 1);
    expect(MR.memberRight(ch(2, 5), R.RIGHT_BANK_WITHDRAW)).toBe(true);
    expect(MR.memberRight(ch(3, 5), R.RIGHT_BANK_WITHDRAW)).toBe(false);
    MR.resetRankRights();
    expect(MR.memberRight(ch(4, 0), R.RIGHT_TOW_SERVICE)).toBe(false);
    expect(MR.memberRight(ch(2, 5), R.RIGHT_BANK_WITHDRAW)).toBe(false);
  });
  it('angehobene Fraktions-Schwelle sperrt auch die bisherige Mindeststufe', async () => {
    await MR.setRankRight(12, 'storageUpgrade', 12, 1);
    expect(MR.memberRight(ch(12, 11), R.RIGHT_STORAGE_UPGRADE)).toBe(false);
    expect(MR.memberRight(ch(12, 12), R.RIGHT_STORAGE_UPGRADE)).toBe(true);
  });
});
