import { describe, expect, it } from 'vitest';
import { MIGRATIONS } from '../src/server/migrations';
import type { MigrationContext } from '../src/server/core/migrations';

/**
 * HOTROW 17.12.2026 (V115): Schnelltasten „. , -“ von Slot 0–2 nach 4–6 (Reihe 2 bei 4 Spalten). Gespeicherte Taschen-
 * Anordnungen tauschen 0–2 ↔ 4–6; andere Behälter und andere Slots bleiben. Die SQL-Schritte werden hier auf einer
 * kleinen Tabelle nachgespielt.
 */
type Row = { bag_kind: string; owner_id: number; slot: number; item_id: number };

function run(rows: Row[]) {
  const ctx = {
    allowStructural: false,
    tableExists: async () => true,
    log: () => undefined,
    db: {
      query: async () => [],
      async execute(sql: string) {
        const inList = /`slot` IN \(([^)]*)\)/.exec(sql)![1]!.split(',').map((x) => Number(x.trim()));
        const hit = (r: Row) => r.bag_kind === 'character' && inList.includes(r.slot);
        let n = 0;
        if (sql.includes('`slot` + ')) {
          const off = Number(/`slot` \+ (\d+)/.exec(sql)![1]);
          for (const r of rows) if (hit(r)) (r.slot += off), n++;
        } else {
          const map = new Map([...sql.matchAll(/WHEN (\d+) THEN (\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]));
          for (const r of rows) if (hit(r)) (r.slot = map.get(r.slot)!), n++;
        }
        // Primärschlüssel (bag_kind, owner_id, slot) muss nach jedem Schritt eindeutig sein
        const keys = rows.map((r) => `${r.bag_kind}|${r.owner_id}|${r.slot}`);
        expect(new Set(keys).size).toBe(keys.length);
        return { affectedRows: n, insertId: 0 };
      },
    },
  } as unknown as MigrationContext;
  return MIGRATIONS.find((m) => m.version === 115)!.up(ctx);
}

describe('V115 Schnelltasten in Reihe 2', () => {
  it('tauscht 0–2 ↔ 4–6 nur in der Tasche, mit Backup vorher', async () => {
    const m = MIGRATIONS.find((x) => x.version === 115)!;
    expect(m.backupFirst).toBe(true);
    const rows: Row[] = [
      { bag_kind: 'character', owner_id: 1, slot: 0, item_id: 10 }, // Weste auf „.“
      { bag_kind: 'character', owner_id: 1, slot: 1, item_id: 1 }, // Verband auf „,“
      { bag_kind: 'character', owner_id: 1, slot: 3, item_id: 30 },
      { bag_kind: 'character', owner_id: 1, slot: 4, item_id: 2 },
      { bag_kind: 'character', owner_id: 1, slot: 6, item_id: 5 },
      { bag_kind: 'character', owner_id: 1, slot: 30, item_id: 7 }, // Überlauf bleibt
      { bag_kind: 'trunk', owner_id: 1, slot: 0, item_id: 9 }, // anderer Behälter bleibt
    ];
    await run(rows);
    const own = (slot: number) => rows.find((r) => r.bag_kind === 'character' && r.slot === slot)?.item_id;
    expect([own(4), own(5), own(0), own(2), own(3), own(30)]).toEqual([10, 1, 2, 5, 30, 7]);
    expect(own(1)).toBeUndefined();
    expect(own(6)).toBeUndefined();
    expect(rows.find((r) => r.bag_kind === 'trunk')!.slot).toBe(0);
  });
});
