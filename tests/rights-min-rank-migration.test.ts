import { describe, expect, it } from 'vitest';
import type { MigrationContext } from '../src/server/core/migrations';
import type { RightDef } from '../src/server/core/rights';
import { convertLegacyRankRights, MIN_RANK_TABLE, RIGHTS_MIN_RANK_MIGRATIONS, TEAM_MUTE_TABLE } from '../src/server/migrations/v085-rights-min-rank';

/** RIGHTS (Welle 4, 14.12.2026): Überführung der alten Häkchen je Rang in den Mindestrang je Recht (V085). */
const defs: RightDef[] = [
  { key: 'm.ab5', label: 'a', category: 'T', minRank: 5 },
  { key: 'm.ab3', label: 'b', category: 'T', minRank: 3 },
  { key: 'm.only7', label: 'c', category: 'T', minRank: 7, defaultRanks: [7] },
  { key: 'm.ab1', label: 'd', category: 'T', minRank: 1 },
];

describe('convertLegacyRankRights', () => {
  it('Mindestrang = niedrigster Rang, der das Recht heute hat; höhere Ränge mit entzogenem Häkchen bekommen es (gained)', () => {
    const { conversions } = convertLegacyRankRights(
      [
        { rank: 2, right_key: 'm.ab5', allowed: 1 }, // Rang 2 zusätzlich → Mindestrang 2, Ränge 3 und 4 neu
        { rank: 6, right_key: 'm.ab5', allowed: 0 }, // Rang 6 entzogen → bekommt es wieder (Vererbung)
      ],
      defs,
    );
    expect(conversions).toEqual([{ key: 'm.ab5', minRank: 2, gained: [3, 4, 6], store: true }]);
  });

  it('niedrigere Ränge entzogen → Mindestrang steigt; keinem Rang 1–7 erlaubt → 8 (niemand)', () => {
    const { conversions } = convertLegacyRankRights(
      [
        { rank: 3, right_key: 'm.ab3', allowed: 0 },
        { rank: 4, right_key: 'm.ab3', allowed: 0 },
        { rank: 7, right_key: 'm.only7', allowed: 0 },
      ],
      defs,
    );
    expect(conversions).toEqual([
      { key: 'm.ab3', minRank: 5, gained: [], store: true },
      { key: 'm.only7', minRank: 8, gained: [], store: true },
    ]);
  });

  it('Lücke über dem Standard-Mindestrang: nur Protokoll (store=false), keine Zeile', () => {
    const { conversions } = convertLegacyRankRights([{ rank: 4, right_key: 'm.ab1', allowed: 0 }], defs);
    expect(conversions).toEqual([{ key: 'm.ab1', minRank: 1, gained: [4], store: false }]);
  });

  it('Häkchen gleich Standard ändern nichts; unbekannte Schlüssel und Rang 0/8 werden übergangen', () => {
    const { conversions, unknown } = convertLegacyRankRights(
      [
        { rank: 5, right_key: 'm.ab5', allowed: 1 },
        { rank: 8, right_key: 'm.ab5', allowed: 0 },
        { rank: 0, right_key: 'm.ab5', allowed: 1 },
        { rank: 2, right_key: 'weg.alt', allowed: 1 },
      ],
      defs,
    );
    expect(conversions).toEqual([]);
    expect(unknown).toEqual(['weg.alt']);
  });
});

describe('V085', () => {
  function ctx(legacy: unknown[] | null) {
    const executed: { sql: string; params: readonly unknown[] }[] = [];
    const logs: string[] = [];
    const c: MigrationContext = {
      db: {
        async query(sql: string) {
          if (sql.includes('FROM `admin_rank_rights`')) return (legacy ?? []) as never;
          return [] as never;
        },
        async execute(sql: string, params: readonly unknown[] = []) {
          executed.push({ sql, params });
          return { affectedRows: 1, insertId: 0 };
        },
      } as never,
      allowStructural: false,
      columnExists: async () => true,
      tableExists: async (t) => t !== 'admin_rank_rights' || legacy !== null,
      rowCount: async () => 0,
      addColumnIfMissing: async () => false,
      log: (m) => logs.push(m),
    };
    return { c, executed, logs };
  }

  it('legt beide Tabellen additiv an, überführt Häkchen per INSERT IGNORE, löscht die alte Tabelle nicht', async () => {
    const R = await import('../src/server/core/rights');
    R.defineRight({ key: 'migtest.ab4', label: 'Mig', category: 'MigTest', minRank: 4 });
    const m = RIGHTS_MIN_RANK_MIGRATIONS[0]!;
    expect(m.version).toBe(85);
    const { c, executed, logs } = ctx([
      { rank: 2, right_key: 'migtest.ab4', allowed: 1 },
      { rank: 6, right_key: 'migtest.ab4', allowed: 0 },
    ]);
    await m.up(c);
    expect(executed.some((e) => e.sql.includes(`CREATE TABLE IF NOT EXISTS \`${MIN_RANK_TABLE}\``))).toBe(true);
    expect(executed.some((e) => e.sql.includes(`CREATE TABLE IF NOT EXISTS \`${TEAM_MUTE_TABLE}\``))).toBe(true);
    const ins = executed.filter((e) => e.sql.startsWith(`INSERT IGNORE INTO \`${MIN_RANK_TABLE}\``));
    expect(ins.map((e) => e.params)).toEqual([['migtest.ab4', 2]]);
    expect(executed.some((e) => /DROP|DELETE|TRUNCATE|UPDATE/i.test(e.sql))).toBe(false);
    expect(logs.join('\n')).toMatch(/migtest\.ab4: Mindestrang 2 \(bekommen neu: Rang 3, 6\)/);
    expect(logs.at(-1)).toMatch(/bleibt als Sicherung erhalten/);
  });

  it('ohne alte Tabelle: nur Anlage, keine Überführung', async () => {
    const { c, executed } = ctx(null);
    await RIGHTS_MIN_RANK_MIGRATIONS[0]!.up(c);
    expect(executed).toHaveLength(2);
  });
});
