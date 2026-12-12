import { describe, expect, it } from 'vitest';
import { kickSperre, startRank } from '../src/server/fraction/recruit';
import { rankName } from '../src/server/interaction/documents';

const DAY = 86_400_000;
const now = new Date('2026-12-12T12:00:00Z').getTime();
const joined = (days: number) => new Date(now - days * DAY);
const lockDays = (f: number, rank: number, days: number) => {
  const s = kickSperre(f, rank, joined(days), now);
  return s ? Math.round((s.getTime() - now) / DAY) : 0;
};
const ALL = [1, 2, 3, 4, 6, 7, 12, 15, 31];

describe('Rekrutenrang und Fraktionssperre (Betreiberwunsch 12.12.2026, alle Fraktionen)', () => {
  it('jede Fraktion stellt mit Rang 0 ein', () => {
    for (const f of ALL) expect(startRank(f)).toBe(0);
  });
  it('Rang 0 heißt „Rekrut“, Rang 1 bleibt unverändert', () => {
    expect(rankName(2, 0)).toBe('Rekrut');
    expect(rankName(3, 0)).toBe('Rekrut');
    expect(rankName(2, 1)).toBe('Cadet');
    expect(rankName(0, 0)).toBe('');
  });
  it('Rekrut (Rang 0): keine Sperre nur im öffentlichen Dienst (SAMD, SAPD, FIB, DMV, DOJ, Army)', () => {
    for (const f of [1, 2, 3, 4, 6, 7]) expect(lockDays(f, 0, 1)).toBe(0);
    for (const f of [12, 15, 31]) {
      expect(lockDays(f, 0, 1)).toBe(7); // Gang: Staffel gilt auch für Rang 0
      expect(lockDays(f, 0, 5)).toBe(3);
      expect(lockDays(f, 0, 8)).toBe(0);
    }
  });
  it('ab Rang 1: < 3 Tage → 7 Tage, Tag 3–7 → 3 Tage, danach keine', () => {
    for (const f of ALL) {
      expect(lockDays(f, 1, 0.5)).toBe(7);
      expect(lockDays(f, 5, 2.99)).toBe(7);
      expect(lockDays(f, 1, 3)).toBe(3);
      expect(lockDays(f, 1, 7)).toBe(3);
      expect(lockDays(f, 1, 7.01)).toBe(0);
      expect(lockDays(f, 1, 30)).toBe(0);
    }
    expect(kickSperre(3, 1, null, now)).toBeNull();
  });
});
