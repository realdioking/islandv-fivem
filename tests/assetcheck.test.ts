import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

/** ASSETS 16.12.2026: /assetcheck (Auswertung) und Vorlagen für eigene Inhalte. Ingame nicht getestet. */
Object.assign(globalThis as Record<string, unknown>, { GetConvar: (_n: string, fb: string) => fb, on: () => undefined, onNet: () => undefined, emitNet: () => undefined });

let A: typeof import('../src/server/admin/commands/assetcheck');
beforeAll(async () => {
  A = await import('../src/server/admin/commands/assetcheck');
});

const counts = (comp: number, prop: number) => ({ comp: Array(12).fill(comp) as number[], prop: Array(8).fill(prop) as number[] });
const row = (id: number, o: Partial<{ component: number; drawable: number; gender: number; accessoire: number }>) => ({ id, clothName: 'x' + id, component: 11, drawable: 0, gender: 0, accessoire: 0, ...o });

describe('/assetcheck – Auswertung', () => {
  it('Kleidung: Drawable muss kleiner als die Anzahl im Spiel sein, je Geschlecht; Props getrennt', () => {
    const male = counts(10, 5);
    const female = counts(20, 5);
    const rows = [
      row(1, { drawable: 9 }), // Mann ok
      row(2, { drawable: 10 }), // Mann fehlt
      row(3, { drawable: 15, gender: 1 }), // Frau ok
      row(4, { drawable: 15, gender: 2 }), // beide: Mann fehlt
      row(5, { drawable: 5, accessoire: 1, component: 0 }), // Prop fehlt
      row(6, { drawable: -1 }), // „nichts tragen“
    ];
    expect(A.missingCloth(rows, male, female).map((r) => r.id)).toEqual([2, 4, 5]);
    expect(A.missingCloth(rows, null, null)).toEqual([]); // ohne Messung nichts behaupten
  });

  it('Bericht: nur angefragte Modelle, Zählungen mit fester Länge, sonst verworfen', () => {
    const known = new Set(['adder', 'ivcar']);
    const c = A.sanitizeAssetCheck({ missingVehicles: ['ivcar', 'ivcar', 'fremd'], male: counts(3, 2), female: { comp: [1], prop: [] } }, known)!;
    expect(c.missingVehicles).toEqual(['ivcar']);
    expect(c.male?.comp).toHaveLength(12);
    expect(c.female).toBeNull();
    expect(A.sanitizeAssetCheck('x', known)).toBeNull();
    expect(A.sanitizeAssetCheck({ male: { comp: Array(12).fill(-1), prop: Array(8).fill(0) } }, known)!.male).toBeNull();
  });

  it('Einbindung: Befehl, Recht, Client-Modul, Rückkanal nur nach Anfrage', () => {
    const srv = readFileSync('src/server/admin/commands/assetcheck.ts', 'utf8');
    expect(srv).toContain("command('/assetcheck'");
    expect(srv).toContain('requireExpectation: true');
    expect(readFileSync('src/server/admin/commands/index.ts', 'utf8')).toContain('registerAssetCheckCommands();');
    expect(readFileSync('src/server/chat/command-catalog.ts', 'utf8')).toContain("'/assetcheck': { group: 'Team'");
    expect(readFileSync('src/client/main.ts', 'utf8')).toContain('initAssetCheck();');
    const cli = readFileSync('src/client/modules/asset-check.ts', 'utf8');
    expect(cli).toContain("callRemote('assetcheck_result'");
    expect(cli).toContain('DeleteEntity(ped)');
  });
});

describe('Vorlagen [assets]', () => {
  const T = 'deploy/assets-template/[assets]';
  it('drei Ressourcen mit fxmanifest; Fahrzeuge laden Meta-Dateien, Maps sind als Map markiert', () => {
    const cars = readFileSync(`${T}/[cars]/islandv_cars/fxmanifest.lua`, 'utf8');
    for (const f of ['HANDLING_FILE', 'VEHICLE_METADATA_FILE', 'CARCOLS_FILE', 'VEHICLE_VARIATION_FILE']) expect(cars).toContain(`data_file '${f}'`);
    expect(readFileSync(`${T}/[maps]/islandv_maps/fxmanifest.lua`, 'utf8')).toContain("this_is_a_map 'yes'");
    expect(existsSync(`${T}/[clothes]/islandv_clothes_01/fxmanifest.lua`)).toBe(true);
    for (const d of ['[cars]/islandv_cars/stream', '[clothes]/islandv_clothes_01/stream', '[maps]/islandv_maps/stream']) expect(existsSync(`${T}/${d}/.gitkeep`), d).toBe(true);
  });
  it('Anleitung: feste Reihenfolge der Kleidung, kein ensure [assets]', () => {
    const doc = readFileSync('docs/ASSETS.md', 'utf8');
    // CLOTHORDER 16.12.2026: Kleidung startet IslandV selbst; server.cfg nur Kategorien Fahrzeuge/Maps
    // PACKSTART 16.12.2026: StartResource statt ensure – keine add_ace-Zeile mehr nötig
    expect(doc).not.toMatch(/^add_ace resource\.islandv/m);
    expect(doc).toMatch(/ensure \[cars\]\nensure \[maps\]\nensure islandv/);
    expect(doc).toContain('**Kleidung steht absichtlich nicht in der server.cfg**');
  });
});
