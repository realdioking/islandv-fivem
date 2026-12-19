import { describe, expect, it } from 'vitest';
import { distance3, round2 } from '../src/shared/math';
import { Fraction, isGang, isWeaponGang, PUBLIC_SERVICE_FRACTIONS, STATE_AND_MEDIC_FRACTIONS, STATE_FRACTIONS } from '../src/shared/fractions';
import { dbBool, dbNum } from '../src/server/core/db-values';

/** Phase 1c: gemeinsame Helfer verhalten sich exakt wie die ersetzten Kopien. */
describe('gemeinsame Helfer', () => {
  it('round2 entspricht Math.round(v * 100) / 100 (auch bei Gleitkomma-Grenzfällen)', () => {
    for (const v of [0, 1.005, 2.675, -1.005, 1234.5678, 0.1 + 0.2, -0.004]) expect(round2(v)).toBe(Math.round(v * 100) / 100);
  });
  it('distance3', () => {
    expect(distance3({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 12 })).toBe(13);
  });
  it('dbNum/dbBool wie die alten Kopien', () => {
    expect([dbNum(null), dbNum(undefined), dbNum('abc', 5), dbNum('12.5'), dbNum(''), dbNum(7, 1)]).toEqual([0, 0, 5, 12.5, 0, 7]);
    expect([dbBool(true), dbBool(1), dbBool('1'), dbBool(0), dbBool(null), dbBool('true')]).toEqual([true, true, true, false, false, false]);
  });
  it('Fraktions-IDs und Listen wie im Bestand', () => {
    expect(Fraction).toEqual({ SAMD: 1, SAPD: 2, FIB: 3, DMV: 4, NEWS: 5, DOJ: 6, ARMY: 7 });
    expect(STATE_FRACTIONS).toEqual([2, 3, 6, 7]);
    expect(STATE_AND_MEDIC_FRACTIONS).toEqual([1, 2, 3, 6, 7]);
    expect(PUBLIC_SERVICE_FRACTIONS).toEqual([1, 2, 3, 4, 6, 7]);
    expect([10, 11, 30, 31, 40, 41, 50, 51].map(isGang)).toEqual([false, true, true, true, true, true, true, false]); // 19.12.2026: Gangwar 11–50
    expect([30, 31, 40, 41, 50, 51].map(isWeaponGang)).toEqual([false, true, true, true, true, false]); // WAFFEN2 19.12.2026: Waffenfraktionen bis 50
  });
});

describe('roundMoney (Phase 3, kaufmännisch)', () => {
  it('rundet x,5 von null weg und ignoriert Gleitkomma-Reste', async () => {
    const { roundMoney } = await import('../src/shared/math');
    expect([roundMoney(2.5), roundMoney(-2.5), roundMoney(2.49), roundMoney(0.1 + 0.2), roundMoney(1.005 * 1000)]).toEqual([3, -3, 2, 0, 1005]);
    expect(roundMoney(2.4999999999)).toBe(3); // auf Cent = 2,50
    expect(Object.is(roundMoney(-0.2), 0)).toBe(true);
  });
});
