import { afterEach, describe, expect, it } from 'vitest';
import { compatLevel, rankAtStage, rankIdFor, resetLadder, setLadder, stageForAccount, stageOf } from '../src/server/core/admin-ladder';
import { defineRight, rankAllowed, resetRights, setMinRank } from '../src/server/core/rights';

const L = (ids: number[]) => ids.map((id) => ({ id, name: `R${id}`, builtin: id <= 8 }));

describe('ADMINLEITER: Rang einfügen, Stufen rücken hoch, Rechte wandern mit (17.12.2026)', () => {
  afterEach(() => {
    resetLadder();
    resetRights();
  });

  it('Grundleiter: Einreisebeamter Stufe 1 … Projektleiter Stufe 7; Level 1 ist kein Rang mehr', () => {
    expect(stageOf(2)).toBe(1);
    expect(stageOf(3)).toBe(2);
    expect(stageOf(8)).toBe(7);
    expect(rankIdFor(1, null)).toBe(0);
    expect(stageForAccount(0, null)).toBe(0);
    expect(rankAtStage(2)?.id).toBe(3);
  });

  it('eingefügter Rang über Moderator: darüber eine Stufe höher, Vergleichs-Level = Moderator', () => {
    expect(setLadder(L([2, 3, 4, 9, 5, 6, 7, 8]))).toBe(true);
    expect(stageOf(9)).toBe(4);
    expect(stageOf(5)).toBe(5);
    expect(stageOf(8)).toBe(8);
    expect(compatLevel(9)).toBe(4);
    expect(rankIdFor(4, 9)).toBe(9);
    expect(rankIdFor(4, 99)).toBe(4); // unbekannter/archivierter eigener Rang → Grundrang
  });

  it('Projektleiter muss oben stehen, IDs eindeutig', () => {
    expect(setLadder(L([2, 8, 3]))).toBe(false);
    expect(setLadder(L([2, 2, 8]))).toBe(false);
  });

  it('Rechte hängen an Rang-IDs: Standard „ab Moderator“ gilt für den eingefügten Rang, Überschreibung auf ihn wandert mit', async () => {
    defineRight({ key: 'test.ban', label: 'Test', category: 'Test', minRank: 4 });
    defineRight({ key: 'test.team', label: 'Test', category: 'Test', minRank: 1 });
    setLadder(L([2, 3, 4, 9, 5, 6, 7, 8]));
    expect(rankAllowed('test.ban', 3)).toBe(false);
    expect(rankAllowed('test.ban', 9)).toBe(true);
    expect(rankAllowed('test.team', 2)).toBe(true);
    expect(rankAllowed('test.team', 0)).toBe(false);
    const q = { execute: async () => ({ affectedRows: 1, insertId: 0 }), query: async () => [] } as never;
    await setMinRank(q, 'test.ban', 9);
    expect(rankAllowed('test.ban', 4)).toBe(false);
    expect(rankAllowed('test.ban', 9)).toBe(true);
    // weiterer Rang unter 9 eingefügt → 9 rückt hoch, Recht bleibt bei 9
    setLadder(L([2, 3, 4, 10, 9, 5, 6, 7, 8]));
    expect(stageOf(9)).toBe(5);
    expect(rankAllowed('test.ban', 10)).toBe(false);
    expect(rankAllowed('test.ban', 5)).toBe(true);
    expect(rankAllowed('test.ban', 8)).toBe(true);
  });
});
