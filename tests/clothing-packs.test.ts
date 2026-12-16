import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clothingOrderProblem, isClothesPath, loadClothingPacks, planPackOrder, type PackEnv, type ResourceInfo } from '../src/server/assets/clothing-packs';

/** CLOTHORDER 16.12.2026: Kleidungs-Packs in fester Reihenfolge, neue hinten. Auf dem VPS/ingame nicht getestet. */
const P = '/home/iv/fivem/data/resources/[assets]/[clothes]';

function env(res: ResourceInfo[], startedBefore = false) {
  const state = new Map(res.map((r) => [r.name, r.state]));
  const ensured: string[] = [];
  let marked = false;
  const e: PackEnv = {
    list: () => res.map((r) => ({ ...r, state: state.get(r.name)! })),
    start: (n) => {
      ensured.push(n);
      state.set(n, 'started');
    },
    state: (n) => state.get(n) ?? 'missing',
    startedBefore: () => startedBefore,
    markStarted: () => void (marked = true),
  };
  return { e, ensured, state, marked: () => marked };
}
function db(known: string[]) {
  const inserted: string[] = [];
  return {
    inserted,
    q: { query: async () => known.map((name) => ({ name })), execute: async (_s: string, p: unknown[]) => (inserted.push(String(p[0])), { affectedRows: 1, insertId: 0 }) } as never,
  };
}

describe('Kleidungs-Packs – Reihenfolge', () => {
  it('erkennt [clothes]-Pfade (Linux/Windows, Unterordner), nicht andere Kategorien', () => {
    expect(isClothesPath(`${P}/islandv_clothes_01`)).toBe(true);
    expect(isClothesPath('C:\\fx\\resources\\[assets]\\[clothes]\\[neu]\\pack_b')).toBe(true);
    expect(isClothesPath('/fx/resources/[assets]/[cars]/onx')).toBe(false);
    expect(isClothesPath('/fx/resources/[clothes]')).toBe(true);
  });

  it('bekannte in gespeicherter Reihenfolge, neue alphabetisch hinten, fehlende gemeldet', () => {
    expect(planPackOrder(['zeta', 'alpha'], ['alpha', 'neu_b', 'zeta', 'neu_a'])).toEqual({ order: ['zeta', 'alpha', 'neu_a', 'neu_b'], added: ['neu_a', 'neu_b'], missing: [] });
    expect(planPackOrder(['a', 'b', 'c'], ['a', 'c'])).toMatchObject({ order: ['a', 'c'], missing: ['b'] });
  });

  it('startet in fester Reihenfolge, speichert neue, ungültige Namen werden nie gestartet', async () => {
    const x = env([
      { name: 'islandv', path: '/r/[islandv]/islandv', state: 'started' },
      { name: 'b_neu', path: `${P}/b_neu`, state: 'stopped' },
      { name: 'z_alt', path: `${P}/z_alt`, state: 'stopped' },
      { name: 'bad;quit', path: `${P}/bad;quit`, state: 'stopped' },
      { name: 'onx', path: '/r/[assets]/[cars]/onx', state: 'started' },
    ]);
    const d = db(['z_alt']);
    const line = await loadClothingPacks(d.q, x.e);
    expect(x.ensured).toEqual(['z_alt', 'b_neu']);
    expect(d.inserted).toEqual(['b_neu']);
    expect(line).toContain('z_alt → b_neu');
    expect(x.marked()).toBe(true);
    expect(clothingOrderProblem()).toBeNull();
  });

  it('fehlendes Pack, Start über server.cfg oder fehlendes add_ace → Problem gemeldet', async () => {
    await loadClothingPacks(db(['a', 'b']).q, env([{ name: 'b', path: `${P}/b`, state: 'stopped' }]).e);
    expect(clothingOrderProblem()).toMatch(/fehlt: a/);

    await loadClothingPacks(db(['a']).q, env([{ name: 'a', path: `${P}/a`, state: 'started' }]).e);
    expect(clothingOrderProblem()).toMatch(/server\.cfg gestartet \(a\)/);
    // islandv neu gestartet: Packs liefen schon durch IslandV → kein Problem
    await loadClothingPacks(db(['a']).q, env([{ name: 'a', path: `${P}/a`, state: 'started' }], true).e);
    expect(clothingOrderProblem()).toBeNull();

    const y = env([{ name: 'a', path: `${P}/a`, state: 'stopped' }]);
    y.e.start = () => undefined; // Start scheitert → bleibt gestoppt
    await loadClothingPacks(db(['a']).q, y.e);
    expect(clothingOrderProblem()).toMatch(/nicht gestartet: .* – Fehler darüber in der Konsole prüfen/);
  });

  it('Einbindung: Ladeschritt, V112, /addcloth gesperrt bei Problem, /assetcheck zeigt Reihenfolge', () => {
    expect(readFileSync('src/server/modules.ts', 'utf8')).toContain("name: 'clothing-packs'");
    expect(readFileSync('src/server/migrations/index.ts', 'utf8')).toContain('...CLOTHING_PACKS_MIGRATIONS');
    expect(readFileSync('src/server/admin/commands/addcloth.ts', 'utf8')).toMatch(/const orderProblem = clothingOrderProblem\(\);\s*if \(orderProblem\)/);
    expect(readFileSync('src/server/admin/commands/assetcheck.ts', 'utf8')).toContain('Kleidungs-Packs (feste Reihenfolge)');
  });
});
