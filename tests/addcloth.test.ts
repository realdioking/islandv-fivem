import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

/** ADDCLOTH 16.12.2026: /addcloth (Eingabe, Spielwerte, Speichern). Ingame nicht getestet. */
Object.assign(globalThis as Record<string, unknown>, { GetConvar: (_n: string, fb: string) => fb, on: () => undefined, onNet: () => undefined, emitNet: () => undefined });

let A: typeof import('../src/server/admin/commands/addcloth');
beforeAll(async () => {
  A = await import('../src/server/admin/commands/addcloth');
});
const w = (s: string) => ('/addcloth ' + s).split(' ');

describe('/addcloth – Eingabe', () => {
  it('liest Geschlecht, Slot, Drawable, Texturen, Preis, Ziel und Name', () => {
    expect(A.parseAddCloth(w('m 11 392 0-3 850 binco IslandV Hoodie'), 1_000_000)).toEqual({
      gender: 0, accessoire: false, component: 11, drawable: 392, textures: { from: 0, to: 3 }, price: 850, target: { kind: 'category', category: 'binco' }, name: 'IslandV Hoodie',
    });
    expect(A.parseAddCloth(w('w p0 200 alle 0 f2 Polizeimütze'), 100)).toMatchObject({ gender: 1, accessoire: true, component: 0, textures: null, target: { kind: 'fraction', fractionId: 2 } });
    expect(A.parseAddCloth(w('b 4 10 2 100 -1 Jeans'), 100)).toMatchObject({ gender: 2, textures: { from: 2, to: 2 }, target: { kind: 'shop', shopId: -1 } });
    expect(A.parseAddCloth(w('m 4 10 2 100 - Jeans'), 100)).toMatchObject({ target: { kind: 'none' } });
  });

  it('lehnt Fehler mit verständlichem Text ab', () => {
    expect(A.parseAddCloth(w('m 11 1 0 10 binco'), 100)).toBe(A.USAGE); // Name fehlt
    expect(A.parseAddCloth(w('x 11 1 0 10 binco N'), 100)).toMatch(/Geschlecht/);
    expect(A.parseAddCloth(w('m 12 1 0 10 binco N'), 100)).toMatch(/Slot/);
    expect(A.parseAddCloth(w('m p8 1 0 10 binco N'), 100)).toMatch(/Slot/);
    expect(A.parseAddCloth(w('m 11 1 5-2 10 binco N'), 100)).toMatch(/Texturbereich/);
    expect(A.parseAddCloth(w('m 11 1 0-40 10 binco N'), 100)).toMatch(/höchstens 30/);
    expect(A.parseAddCloth(w('m 11 1 0 101 binco N'), 100)).toMatch(/Preis/);
    expect(A.parseAddCloth(w('m 11 1 0 10 kaufhaus N'), 100)).toMatch(/Ziel unbekannt/);
  });
});

describe('/addcloth – Spielwerte', () => {
  const req = (o: Partial<ReturnType<typeof A.parseAddCloth> & object> = {}) => ({ ...(A.parseAddCloth(w('b 11 5 alle 10 binco T'), 100) as object), ...o }) as never;
  it('Drawable und Texturen gegen beide Geschlechter, „alle“ = kleinste Anzahl', () => {
    expect(A.resolveTextures(req(), { drawables: 10, textures: 4 }, { drawables: 8, textures: 3 })).toEqual([0, 1, 2]);
    expect(A.resolveTextures(req(), { drawables: 10, textures: 4 }, { drawables: 5, textures: 3 })).toMatch(/Frauen nur die Drawables 0–4/);
    expect(A.resolveTextures(req(), null, { drawables: 8, textures: 3 })).toMatch(/nicht gemessen/);
    expect(A.resolveTextures(req({ textures: { from: 1, to: 3 } } as never), { drawables: 10, textures: 4 }, { drawables: 8, textures: 4 })).toEqual([1, 2, 3]);
    expect(A.resolveTextures(req({ textures: { from: 1, to: 4 } } as never), { drawables: 10, textures: 4 }, { drawables: 8, textures: 4 })).toMatch(/Texturen 0–3/);
    expect(A.sanitizeClothProbe({ male: { drawables: 5, textures: -1 }, female: { drawables: 3, textures: 2 } })).toEqual({ male: null, female: { drawables: 3, textures: 2 } });
  });

  it('Speichern: vorhandene Zeile wiederverwenden, sonst anlegen; Zuordnung ohne Doppelte', async () => {
    const sql: { s: string; p: unknown[] }[] = [];
    const tx = {
      query: async (s: string, p: unknown[]) => (sql.push({ s, p }), s.includes('FROM `clothitem`') && p[2] === 0 ? [{ id: 7 }] : []),
      execute: async (s: string, p: unknown[]) => (sql.push({ s, p }), { affectedRows: 1, insertId: 100 + Number(p[3] ?? 0) }),
    } as never;
    const r = A.parseAddCloth(w('m 11 5 0-1 10 binco Shirt'), 100) as never;
    expect(await A.storeCloth(tx, r, [0, 1])).toEqual({ ids: [7, 101], created: 1, linked: 2 });
    const ins = sql.find((x) => x.s.startsWith('INSERT INTO `clothitem`'))!;
    expect(ins.p).toEqual(['Shirt 2', 11, 5, 1, 10, 0, 0, A.ADDCLOTH_NOTE]);
    expect(sql.filter((x) => x.s.startsWith('INSERT IGNORE INTO `clothshop_category_goods`')).map((x) => x.p)).toEqual([['binco', 7, 10], ['binco', 101, 10]]);
  });
});

describe('Einbindung', () => {
  it('Befehl, Recht ab Rang 6, Einstellung, Rückkanal nur nach Anfrage, Transaktion, Client-Messung', () => {
    const srv = readFileSync('src/server/admin/commands/addcloth.ts', 'utf8');
    for (const s of ["command('/addcloth'", 'requireExpectation: true', "key: 'clothes.addMaxPrice'", 'db().transaction(', 'loadClothes(db(), false)']) expect(srv).toContain(s);
    expect(srv).toMatch(/addcloth: \{ label: [^}]*minRank: 6 \}/);
    expect(readFileSync('src/server/admin/commands/index.ts', 'utf8')).toContain('registerAddClothCommands();');
    expect(readFileSync('src/server/chat/command-catalog.ts', 'utf8')).toContain("'/addcloth': { group: 'Team'");
    const cli = readFileSync('src/client/modules/asset-check.ts', 'utf8');
    expect(cli).toContain("onEvent('iv:addcloth_probe'");
    expect(cli).toContain('GetNumberOfPedTextureVariations');
  });
});
