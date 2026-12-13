import { afterEach, describe, expect, it } from 'vitest';
import { inviteLevelError, kickSperre, minLevelForRank, rankLevelError, RECRUIT_PAY_FACTOR, startRank } from '../src/server/fraction/recruit';
import { resetSettingValues, setSetting } from '../src/server/core/server-settings';
import type { Queryable } from '../src/server/core/db';
import { isBadFraction } from '../src/shared/fractions';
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

describe('Mindest-Visum je Rang (Betreiberentscheidung 13.12.2026)', () => {
  const fakeDb = { query: async () => [], execute: async () => ({ affectedRows: 1, insertId: 0 }) } as unknown as Queryable;
  afterEach(() => resetSettingValues());

  it('Rekrut (Rang 0) in jede Fraktion ab Visum 3', () => {
    for (const f of ALL) expect(minLevelForRank(f, 0)).toBe(3);
    expect(inviteLevelError(2, 3, 'A B')).toBeNull();
    expect(inviteLevelError(12, 2, 'A B')).toBe('A B braucht für eine Einladung mindestens Visum 3 (aktuell Visum 2).');
  });
  it('ab Rang 1: Staat (IDs 1–10) Visum 4, Bad-Fraktionen (ab ID 11) Visum 5', () => {
    for (const f of [1, 2, 3, 4, 5, 6, 7]) expect([minLevelForRank(f, 1), minLevelForRank(f, 12)]).toEqual([4, 4]);
    for (const f of [11, 12, 15, 31, 40]) expect([minLevelForRank(f, 1), minLevelForRank(f, 11)]).toEqual([5, 5]);
    expect(isBadFraction(10)).toBe(false);
    expect(isBadFraction(11)).toBe(true);
    expect(rankLevelError(2, 1, 4, 'X')).toBeNull();
    expect(rankLevelError(2, 1, 3, 'X')).toBe('X braucht für Rang 1 in Staatsfraktionen mindestens Visum 4 (aktuell Visum 3).');
    expect(rankLevelError(12, 1, 4, 'X')).toBe('X braucht für Rang 1 in Bad-Fraktionen mindestens Visum 5 (aktuell Visum 4).');
    expect(rankLevelError(12, 1, 5, 'X')).toBeNull();
  });
  it('keine Fraktion: keine Prüfung', () => {
    expect(minLevelForRank(0, 0)).toBe(0);
    expect(rankLevelError(0, 5, 1, 'X')).toBeNull();
  });
  it('Werte über das Einstellungs-Panel änderbar; Rang ≥ 1 nie unter der Einladungsstufe', async () => {
    await setSetting(fakeDb, 'fraction.badMinLevel', 7, 1);
    expect(minLevelForRank(12, 1)).toBe(7);
    await setSetting(fakeDb, 'fraction.recruitMinLevel', 6, 1);
    expect(minLevelForRank(2, 0)).toBe(6);
    expect(minLevelForRank(2, 1)).toBe(6); // Staat 4 < Einladung 6
    expect(RECRUIT_PAY_FACTOR.get()).toBe(0.9);
    expect(await setSetting(fakeDb, 'fraction.recruitPayFactor', 1.5, 1)).toEqual({ error: 'Erlaubt: 0–1.' });
  });
});
