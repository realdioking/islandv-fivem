import { describe, expect, it } from 'vitest';
import { kickSperre, RECRUIT_FRACTIONS, startRank } from '../src/server/fraction/recruit';
import { rankName } from '../src/server/interaction/documents';

const DAY = 86_400_000;
const now = new Date('2026-12-12T12:00:00Z').getTime();
const joined = (days: number) => new Date(now - days * DAY);
const lockDays = (f: number, rank: number, days: number) => {
  const s = kickSperre(f, rank, joined(days), now);
  return s ? Math.round((s.getTime() - now) / DAY) : 0;
};

describe('Rekrutenrang und Fraktionssperre (Betreiberwunsch 12.12.2026)', () => {
  it('SAMD, SAPD und Army stellen mit Rang 0 ein, andere mit Rang 1', () => {
    expect([...RECRUIT_FRACTIONS].sort()).toEqual([1, 2, 7]);
    expect(startRank(1)).toBe(0);
    expect(startRank(2)).toBe(0);
    expect(startRank(7)).toBe(0);
    expect(startRank(3)).toBe(1);
    expect(startRank(4)).toBe(1);
    expect(startRank(15)).toBe(1);
  });
  it('Rang 0 heißt „Rekrut“, Rang 1 bleibt unverändert', () => {
    expect(rankName(2, 0)).toBe('Rekrut');
    expect(rankName(2, 1)).toBe('Cadet');
    expect(rankName(3, 0)).toBe('');
  });
  it('Rekrut (Rang 0): keine Sperre', () => {
    for (const f of RECRUIT_FRACTIONS) expect(lockDays(f, 0, 1)).toBe(0);
  });
  it('ab Rang 1: < 3 Tage → 7 Tage, Tag 3–7 → 3 Tage, danach keine', () => {
    for (const f of RECRUIT_FRACTIONS) {
      expect(lockDays(f, 1, 0.5)).toBe(7);
      expect(lockDays(f, 5, 2.99)).toBe(7);
      expect(lockDays(f, 1, 3)).toBe(3);
      expect(lockDays(f, 1, 7)).toBe(3);
      expect(lockDays(f, 1, 7.01)).toBe(0);
      expect(lockDays(f, 1, 30)).toBe(0);
    }
  });
  it('andere Fraktionen: Bestandsregel (≤ 7 → 7, ≤ 14 → 3)', () => {
    expect(lockDays(3, 1, 5)).toBe(7);
    expect(lockDays(3, 1, 10)).toBe(3);
    expect(lockDays(3, 1, 15)).toBe(0);
    expect(kickSperre(3, 1, null, now)).toBeNull();
  });
});
