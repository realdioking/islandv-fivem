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
