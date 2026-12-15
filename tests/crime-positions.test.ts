import { describe, expect, it } from 'vitest';
import { CRIME_POSITION_MIGRATIONS, V102_FENCE_POINTS, V102_SMUGGLE_ROUTES } from '../src/server/migrations/v102-crime-positions';

/** V102 (15.12.2026): Schmuggelrouten und Hehler-Standorte – nur ergänzen, nichts überschreiben */
const run = async (opts: { routeNames: string[]; activeFences: number }) => {
  const sql: { sql: string; params: unknown[] }[] = [];
  let id = 50;
  const db = {
    query: async (s: string, p: unknown[] = []) => {
      if (s.includes('FROM `smuggle_route`')) return opts.routeNames.includes(String(p[0])) ? [{ id: 1 }] : [];
      if (s.includes('FROM `fence_point`')) return [{ c: opts.activeFences }];
      return [];
    },
    execute: async (s: string, p: unknown[] = []) => {
      sql.push({ sql: s, params: p });
      return { affectedRows: 1, insertId: id++ };
    },
  };
  await CRIME_POSITION_MIGRATIONS[0]!.up({ db, log: () => undefined } as never);
  return sql;
};

describe('V102 Schmuggel-/Hehler-Positionen', () => {
  it('legt fehlende Routen an, vorhandene (gleicher Name) bleiben', async () => {
    const sql = await run({ routeNames: [V102_SMUGGLE_ROUTES[0]![0]], activeFences: 1 });
    const routes = sql.filter((e) => e.sql.includes('INTO `smuggle_route`'));
    expect(routes).toHaveLength(V102_SMUGGLE_ROUTES.length - 1);
    expect(sql.some((e) => e.sql.includes('fence_point'))).toBe(false); // es gibt schon Standorte
  });
  it('ohne aktive Hehler-Standorte: Ped + Standort je Punkt, Standort verweist auf die Ped-Zeile', async () => {
    const sql = await run({ routeNames: V102_SMUGGLE_ROUTES.map((r) => r[0]), activeFences: 0 });
    const peds = sql.filter((e) => e.sql.includes('INTO `ped`'));
    const fences = sql.filter((e) => e.sql.includes('INTO `fence_point`'));
    expect(peds).toHaveLength(V102_FENCE_POINTS.length);
    expect(fences).toHaveLength(V102_FENCE_POINTS.length);
    expect(fences[0]!.params[5]).toBe(50); // insertId der ersten Ped-Zeile
    expect(sql.every((e) => e.sql.startsWith('INSERT'))).toBe(true); // rein additiv
  });
  it('Routen: See/Luft gültig, Koordinaten auf der Karte', () => {
    for (const [, kind, ...xyz] of V102_SMUGGLE_ROUTES) {
      expect(['sea', 'air']).toContain(kind);
      for (const v of xyz) expect(Math.abs(v)).toBeLessThan(10_000);
    }
  });
});

describe('V105 SEAROUTE: Seerouten auf offener See', () => {
  it('neue Start-/Zielpunkte liegen weit von den Bootsgaragen, Updates nur auf alten Garagen-Koordinaten', async () => {
    const { SEA_ROUTE_MOVES, SEA_POINTS } = await import('../src/server/migrations/v105-sea-routes');
    const garages = SEA_ROUTE_MOVES.flatMap(([, oldStart, , oldDrop]) => [oldStart, oldDrop]);
    for (const p of Object.values(SEA_POINTS)) {
      expect(p[2]).toBe(0);
      for (const g of garages) expect(Math.hypot(p[0] - g[0], p[1] - g[1])).toBeGreaterThan(700);
    }
    const sqls: string[] = [];
    const { SEA_ROUTE_MIGRATIONS } = await import('../src/server/migrations/v105-sea-routes');
    await SEA_ROUTE_MIGRATIONS[0]!.up({
      db: { query: async () => [], execute: async (sql: string) => (sqls.push(sql), { affectedRows: 1, insertId: 0 }) },
      tableExists: async () => true,
      log: () => undefined,
    } as never);
    const updates = sqls.filter((s) => s.startsWith('UPDATE'));
    expect(updates).toHaveLength(8);
    expect(updates.every((s) => s.includes('ABS(') && s.includes("`kind` = 'sea'"))).toBe(true);
    expect(sqls.filter((s) => s.includes('NOT EXISTS'))).toHaveLength(2);
    expect(sqls.some((s) => /DELETE/i.test(s))).toBe(false);
  });
});
