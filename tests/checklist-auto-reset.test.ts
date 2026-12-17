import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHECKLIST_AUTO_RESET_MIGRATIONS } from '../src/server/migrations/v110-checklist-auto-reset';

/** CHECKRESET (V110) und SFRANK (16.12.2026). Ingame nicht getestet. */
function ctxWith(tables: string[]) {
  const sql: string[] = [];
  const ctx = {
    db: {
      query: async () => [],
      execute: async (s: string) => {
        sql.push(s);
        if (s.startsWith('CREATE TABLE `test_checklist_auto_bak_v110`')) tables.push('test_checklist_auto_bak_v110');
        return { affectedRows: 3, insertId: 0 };
      },
    },
    tableExists: async (t: string) => tables.includes(t),
    log: () => undefined,
  };
  return { ctx: ctx as never, sql };
}

describe('V110 – alte Checklisten-Erkennungen zurücksetzen', () => {
  const m = CHECKLIST_AUTO_RESET_MIGRATIONS[0]!;

  it('sichert vorher (Backup + Tabellenkopie) und leert dann nur test_checklist_auto', async () => {
    expect(m.version).toBe(110);
    expect(m.backupFirst).toBe(true);
    const { ctx, sql } = ctxWith(['test_checklist_auto']);
    await m.up(ctx);
    expect(sql).toEqual(['CREATE TABLE `test_checklist_auto_bak_v110` AS SELECT * FROM `test_checklist_auto`', 'DELETE FROM `test_checklist_auto`']);
  });

  it('überschreibt eine vorhandene Kopie nicht und tut ohne Tabelle nichts', async () => {
    const a = ctxWith(['test_checklist_auto', 'test_checklist_auto_bak_v110']);
    await m.up(a.ctx);
    expect(a.sql).toEqual(['DELETE FROM `test_checklist_auto`']);
    const b = ctxWith([]);
    await m.up(b.ctx);
    expect(b.sql).toEqual([]);
  });
});

describe('SFRANK – /sf meldet reine Rangänderungen', () => {
  it('ruft announceRankChange nur bei gleicher Fraktion und anderem Rang', () => {
    const src = readFileSync('src/server/admin/commands/rights.ts', 'utf8');
    expect(src).toContain('const rankChange = t.fractionId === fid && t.fracRank !== rank ? { oldRank: t.fracRank, newRank: rank } : null;');
    // ACPEDIT 18.12.2026: Kern setFractionOf liefert rankChange, /sf meldet es
    expect(src).toContain('if (r.rankChange) announceRankChange(');
    expect(src.indexOf('const rankChange')).toBeLessThan(src.indexOf('t.fracRank = rank;'));
  });
});
