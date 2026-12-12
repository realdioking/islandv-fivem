import { describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';
import { CLOTHING_ADD_JSON, CLOTHING_KEEP_JSON, VEHICLES_JSON } from '../src/server/migrations/data/v028-catalog';
import { BODY_BIT, CATALOG_NOTE, CATEGORY_BITS, SHOP_CATEGORIES, categoryPrices, upClothing, upVehicles } from '../src/server/migrations/v028-catalog';

/** V028: Kleidungskatalog, Ladenkategorien, Fahrzeugmodelle (Betreiberwunsch 12.12.2026). */
type AddRow = [number, number, number, number, number, string, number, number];
type KeepRow = [number, number, number, number, number, number, number];
const ADD = JSON.parse(CLOTHING_ADD_JSON) as AddRow[];
const KEEP = JSON.parse(CLOTHING_KEEP_JSON) as KeepRow[];
const VEH = JSON.parse(VEHICLES_JSON) as [string, string, string, number, number, number, number, number, number, number, number][];

const P = 1, B = 2, S = 4, D = 8, M = 16, H = 32, J = 64;
const CLOTHING = P | B | S | D;

describe('V028 Katalogdaten', () => {
  it('enthält keine Uniformen, Einsatzausrüstung, Kostüme oder Feiertagsteile in den Bekleidungsläden, Hut- und Schmuckläden', () => {
    const bad = /uniform|polizei|police|swat|\bfib\b|lspd|sheriff|milit|army|taktisch|tactical|armored|gepanzert|ballistic|security|einsatz|santa|weihnacht|christmas|festive|krampus|halloween|pumpkin|kostüm|costume|alien|astronaut|space|pilot(?!enbrille)|feuerwehr|surgical|refuse collector|pajama|pyjama|bikini|boxer/i;
    const offenders = ADD.filter(([c, a, , , , name, , cats]) => cats & (CLOTHING | H | J) && !(c === 3 && !a) && bad.test(name));
    expect(offenders.map((x) => x[5])).toEqual([]);
  });

  it('ordnet Teile nur passenden Kategorien zu', () => {
    for (const [c, a, , , , name, price, cats] of ADD) {
      expect(cats, name).toBeGreaterThan(0);
      expect(price, name).toBeGreaterThan(0);
      expect(name.length, name).toBeLessThanOrEqual(64);
      if (cats & M) expect([c, a], name).toEqual([1, 0]);
      if (cats & H) expect([c, a], name).toEqual([0, 1]);
      if (cats & J) expect(a === 1 ? [1, 2, 6, 7].includes(c) : c === 7, name).toBe(true);
      if (cats & BODY_BIT) expect([c, a], name).toEqual([3, 0]);
      if (cats & (B | S | D)) expect(a === 0 && [4, 6, 8, 11].includes(c), name).toBe(true);
      if (cats & P) expect(a === 0 && [4, 6, 7, 8, 11].includes(c), name).toBe(true);
    }
    for (const [id, c, a, , , , cats] of KEEP) {
      if (cats & M) expect([c, a], String(id)).toEqual([1, 0]);
      if (cats & H) expect([c, a], String(id)).toEqual([0, 1]);
      if (cats & J) expect(a === 1 ? c !== 0 : c === 7, String(id)).toBe(true);
      if (cats & CLOTHING) expect(a === 0 && ![1, 7, 9, 10].includes(c), String(id)).toBe(true);
    }
  });

  it('hat in jeder Kategorie Ware für Männer und Frauen und keine doppelten Teile', () => {
    for (const [bit, cat] of CATEGORY_BITS) {
      const all = [...ADD.map((x) => [x[2], x[7]] as const), ...KEEP.map((x) => [x[3], x[6]] as const)].filter(([, cats]) => cats & bit);
      expect(all.some(([g]) => g === 0 || g === 2), cat).toBe(true);
      expect(all.some(([g]) => g === 1 || g === 2), cat).toBe(true);
    }
    const keys = ADD.map(([c, a, g, d, t]) => `${a}:${c}:${g}:${d}:${t}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('setzt realistische Fahrzeugwerte', () => {
    const names = VEH.map((v) => v[0]);
    expect(new Set(names).size).toBe(names.length);
    for (const [name, hash, display, price, fuelMax, fuelKm, fuelType, type, payment, weight, deact] of VEH) {
      expect(hash, name).toMatch(/^0x[0-9A-F]{8}$/);
      expect(display.length, name).toBeGreaterThan(0);
      expect([0, 1, 2, 3, 4]).toContain(type);
      expect([0, 1, 2, 3]).toContain(fuelType);
      // Luftfahrzeuge tanken Kerosin, Boden-/Wasserfahrzeuge nie
      expect(type >= 3, name).toBe(fuelType === 3);
      expect(price, name).toBeGreaterThan(0);
      expect(payment, name).toBe(price >= 10_000_000 ? 0 : Math.round((price / 10000) * 100) / 100);
      expect(fuelMax >= 0 && fuelKm >= 0 && weight >= 0, name).toBe(true);
      expect(deact, name).toBe(type === 4 ? 1 : 0);
    }
    const by = new Map(VEH.map((v) => [v[0], v]));
    expect(by.get('omnisegt')?.[6]).toBe(0); // Elektro
    expect(by.get('phantom4')?.[6]).toBe(1); // Diesel-Lkw
    expect(by.get('phantom4')?.[7]).toBe(1);
    expect(by.get('conada')?.[7]).toBe(3);
    expect(by.get('police5')?.[3]).toBe(10_000_000); // Einsatzfahrzeug nicht kaufbar
    expect(by.get('trailers5')?.[3]).toBe(10_000_000);
  });
});

describe('V028 Preise', () => {
  it('Binco ist teurer als der Discount Store, sonst gilt der Grundpreis', () => {
    expect(categoryPrices(B | D, 50)).toEqual([
      ['binco', 65],
      ['discount', 50],
    ]);
    expect(categoryPrices(B, 50)).toEqual([['binco', 50]]);
    expect(categoryPrices(P | J, 900)).toEqual([
      ['ponsonbys', 900],
      ['jewelry', 900],
    ]);
  });
});

/** In-Memory-DB für clothitem/clothshop/clothgoods/clothshop_category_goods/vehicles */
class CatalogDb implements Queryable {
  items: Row[] = [
    { id: 1, component: 11, accessoire: 0, gender: 0, drawable: 1, texture: 0, price: 40 },
    { id: 2, component: 3, accessoire: 0, gender: 0, drawable: 1, texture: 0, price: 1 },
  ];
  shops: Row[] = SHOP_CATEGORIES.map((s) => ({ id: s.id, name: s.name, category: null }));
  goods = new Set<string>();
  catGoods = new Map<string, number>();
  vehicles = ['adder'];
  async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.startsWith('SELECT `id`, `component`') && sql.includes('WHERE `notiz`')) return this.items.filter((r) => r.notiz === p[0]) as T[];
    if (sql.startsWith('SELECT `id`, `component`')) return this.items as T[];
    if (sql.startsWith('SELECT `id`, `price`')) return this.items as T[];
    if (sql.includes('FROM `vehicles`')) return this.vehicles.map((name) => ({ name })) as unknown as T[];
    throw new Error('unerwartete Abfrage: ' + sql);
  }
  async execute(sql: string, p: readonly SqlParam[] = []) {
    if (sql.startsWith('UPDATE `clothshop` SET `category`')) {
      const s = this.shops.find((x) => x.id === p[1] && x.name === p[2] && x.category === null);
      if (s) s.category = p[0];
    } else if (sql.startsWith('UPDATE `clothshop` SET `name`')) {
      const s = this.shops.find((x) => x.id === p[1] && x.name === p[2]);
      if (s) s.name = p[0];
    } else if (sql.startsWith('INSERT INTO `clothitem`')) {
      for (let i = 0; i < p.length; i += 8) {
        this.items.push({ id: this.items.length + 1, clothName: p[i], component: p[i + 1], drawable: p[i + 2], texture: p[i + 3], price: p[i + 4], gender: p[i + 5], accessoire: p[i + 6], notiz: p[i + 7] });
      }
    } else if (sql.startsWith('INSERT IGNORE INTO `clothshop_category_goods`')) {
      for (let i = 0; i < p.length; i += 3) if (!this.catGoods.has(`${p[i]}:${p[i + 1]}`)) this.catGoods.set(`${p[i]}:${p[i + 1]}`, Number(p[i + 2]));
    } else if (sql.startsWith('INSERT IGNORE INTO `clothgoods`')) {
      for (let i = 0; i < p.length; i += 2) this.goods.add(`${p[i]}:${p[i + 1]}`);
    } else if (sql.startsWith('INSERT INTO `vehicles`')) {
      for (let i = 0; i < p.length; i += 11) this.vehicles.push(String(p[i]));
    } else throw new Error('unerwartete Anweisung: ' + sql);
    return { affectedRows: 1, insertId: 0 };
  }
}

describe('V028 Migration', () => {
  const add: AddRow[] = [
    [11, 0, 0, 1, 0, 'Vorhanden', 99, B | D], // existiert schon (id 1) → nicht neu anlegen, aber zuordnen
    [11, 0, 1, 5, 2, 'Bluse weiß', 1200, P],
    [3, 0, 0, 20, 0, 'Lederhandschuhe schwarz', 120, BODY_BIT],
    [0, 1, 0, 7, 1, 'Cap rot', 80, H],
  ];
  const keep: KeepRow[] = [
    [2, 3, 0, 0, 1, 0, BODY_BIT],
    [1, 11, 0, 9, 9, 9, S], // ID passt nicht mehr zum Teil → übersprungen
  ];

  it('legt nur fehlende Teile an, ordnet Kategorien mit Preisen zu und ist wiederholbar', async () => {
    const db = new CatalogDb();
    const logs: string[] = [];
    await upClothing(db, (m) => logs.push(m), { add, keep });
    expect(db.items.filter((r) => r.notiz === CATALOG_NOTE).map((r) => r.clothName)).toEqual(['Bluse weiß', 'Lederhandschuhe schwarz', 'Cap rot']);
    expect(Object.fromEntries(db.catGoods)).toEqual({ 'binco:1': 52, 'discount:1': 40, 'ponsonbys:3': 1200, 'hat:5': 80 });
    expect([...db.goods].sort()).toEqual(['-1:2', '-1:4']);
    expect(db.shops.find((s) => s.id === 8)).toEqual({ id: 8, name: 'Binco 1', category: 'binco' });
    expect(db.shops.find((s) => s.id === 10)).toEqual({ id: 10, name: 'Binco 2', category: 'binco' });
    expect(db.shops.find((s) => s.id === 17)?.category).toBe('mask');
    expect(logs.at(-1)).toContain('1 Bestandsteile übersprungen');

    const count = db.items.length;
    await upClothing(db, () => undefined, { add, keep });
    expect(db.items.length).toBe(count);
    expect(db.catGoods.size).toBe(4);
    expect(db.shops.find((s) => s.id === 8)?.name).toBe('Binco 1');
  });

  it('legt nur fehlende Fahrzeugmodelle an', async () => {
    const db = new CatalogDb();
    await upVehicles(db, () => undefined, [
      ['ADDER', '0xB779A091', 'Truffade Adder', 1, 70, 0.6, 2, 0, 0, 10, 0],
      ['omnisegt', '0xE1E2E6D7', 'Obey Omnis e-GT', 1100000, 70, 0.6, 0, 0, 110, 10, 0],
    ]);
    expect(db.vehicles).toEqual(['adder', 'omnisegt']);
    await upVehicles(db, () => undefined, [['omnisegt', '0xE1E2E6D7', 'Obey Omnis e-GT', 1100000, 70, 0.6, 0, 0, 110, 10, 0]]);
    expect(db.vehicles).toEqual(['adder', 'omnisegt']);
  });
});
