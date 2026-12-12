import type { ClothShopCategory } from '../appearance/clothes';
import type { Queryable, SqlParam } from '../core/db';
import { dbNum as n } from '../core/db-values';
import type { Migration } from '../core/migrations';
import { CLOTHING_ADD_JSON, CLOTHING_KEEP_JSON, VEHICLES_JSON } from './data/v028-catalog';

/**
 * V028 – Kleidungskatalog, Ladenkategorien und fehlende Fahrzeugmodelle (Betreiberwunsch 12.12.2026).
 *
 * - `clothshop.category` + `clothshop_category_goods`: Ponsonbys, Binco, Suburban, Discount Store, Maskenladen,
 *   Hutladen, Juwelier. Alle Läden einer Kategorie verkaufen dieselbe Ware; Preis je Kategorie (Binco = Discount × 1,3).
 * - Fehlende GTA-Kleidung (Männer/Frauen-Freemode) als `clothitem` (notiz 'V028 Katalog'): nur Alltagskleidung, keine
 *   Uniformen, Einsatz-/Schutzausrüstung, Kostüme oder Feiertagsteile; Teile ohne GTA-Ladennamen (NO_LABEL) nicht –
 *   außer Körpern (Arme), die zu Oberteilen gebraucht werden. Neue Körper gehen in die allgemeine Ware (-1).
 * - Bestand: Teile der bisherigen Läden kommen in die Kategorie ihres Ladens (gefiltert wie oben); die alten
 *   Zuordnungen in `clothgoods` bleiben unverändert stehen (für Läden ohne Kategorie und zur Rückverfolgung).
 * - Discount Store 1 (Textile City) und 3 (Vespucci) liegen an den GTA-Binco-Standorten → Binco 1 und 2.
 * - Fehlende GTA-Fahrzeugmodelle (Build 3751) in `vehicles`; Werte nach den Klassenwerten des Bestands, Einsatz-,
 *   Militär-, bewaffnete Fahrzeuge, Züge und Anhänger wie im Bestand nicht kaufbar (Preis 10.000.000), Flugzeuge wie im
 *   Bestand deaktiviert.
 *
 * Nur INSERT/UPDATE, nichts wird gelöscht; idempotent (erneuter Lauf fügt nichts doppelt ein).
 */

export const CATEGORY_BITS: readonly [number, ClothShopCategory][] = [
  [1, 'ponsonbys'],
  [2, 'binco'],
  [4, 'suburban'],
  [8, 'discount'],
  [16, 'mask'],
  [32, 'hat'],
  [64, 'jewelry'],
];
/** Körper: allgemeine Ware (clothgoods -1), in jedem Laden */
export const BODY_BIT = 128;
export const BINCO_MARKUP = 1.3;
export const CATALOG_NOTE = 'V028 Katalog';

/** Läden → Kategorie (id + bisheriger Name, damit nur die erwarteten Läden geändert werden) */
export const SHOP_CATEGORIES: readonly { id: number; name: string; category: ClothShopCategory; rename?: string }[] = [
  { id: 1, name: 'Sub Urban 1', category: 'suburban' },
  { id: 2, name: 'Sub Urban 2', category: 'suburban' },
  { id: 3, name: 'Sub Urban 3', category: 'suburban' },
  { id: 4, name: 'Sub Urban 4', category: 'suburban' },
  { id: 5, name: 'Ponsonbys 1', category: 'ponsonbys' },
  { id: 6, name: 'Ponsonbys 2', category: 'ponsonbys' },
  { id: 7, name: 'Ponsonbys 3', category: 'ponsonbys' },
  { id: 24, name: 'Ponsonbys 4', category: 'ponsonbys' },
  { id: 8, name: 'Discount Store 1', category: 'binco', rename: 'Binco 1' },
  { id: 10, name: 'Discount Store 3', category: 'binco', rename: 'Binco 2' },
  { id: 9, name: 'Discount Store 2', category: 'discount' },
  { id: 11, name: 'Discount Store 4', category: 'discount' },
  { id: 12, name: 'Discount Store 5', category: 'discount' },
  { id: 13, name: 'Discount Store 6', category: 'discount' },
  { id: 14, name: 'Discount Store 7', category: 'discount' },
  { id: 15, name: 'Juwelier', category: 'jewelry' },
  { id: 16, name: 'Hut Shop 1', category: 'hat' },
  { id: 18, name: 'Hut Shop 2', category: 'hat' },
  { id: 19, name: 'Hut Shop 3', category: 'hat' },
  { id: 17, name: 'Masken Shop', category: 'mask' },
];

type AddRow = [component: number, accessoire: number, gender: number, drawable: number, texture: number, name: string, price: number, cats: number];
type KeepRow = [id: number, component: number, accessoire: number, gender: number, drawable: number, texture: number, cats: number];
type VehicleRow = [name: string, hash: string, display: string, price: number, fuelMax: number, fuelKm: number, fuelType: number, vehicleType: number, payment: number, maxWeight: number, deactivated: number];

const clothKey = (component: number, accessoire: number, gender: number, drawable: number, texture: number) => `${accessoire}:${component}:${gender}:${drawable}:${texture}`;

/** Kategoriepreise eines Teils: Binco ist teurer als der Discount Store, sonst gilt der Grundpreis */
export function categoryPrices(cats: number, base: number): [ClothShopCategory, number][] {
  const out: [ClothShopCategory, number][] = [];
  for (const [bit, cat] of CATEGORY_BITS) {
    if (!(cats & bit)) continue;
    out.push([cat, cat === 'binco' && cats & 8 ? Math.round(base * BINCO_MARKUP) : base]);
  }
  return out;
}

async function insertBatched(db: Queryable, head: string, rowSql: string, rows: SqlParam[][], size = 400): Promise<void> {
  for (let i = 0; i < rows.length; i += size) {
    const part = rows.slice(i, i + size);
    await db.execute(head + part.map(() => rowSql).join(', '), part.flat());
  }
}

export async function upClothing(db: Queryable, log: (m: string) => void, data = { add: JSON.parse(CLOTHING_ADD_JSON) as AddRow[], keep: JSON.parse(CLOTHING_KEEP_JSON) as KeepRow[] }): Promise<void> {
  // Läden
  for (const s of SHOP_CATEGORIES) {
    await db.execute('UPDATE `clothshop` SET `category` = ? WHERE `id` = ? AND `name` = ? AND `category` IS NULL', [s.category, s.id, s.name]);
    if (s.rename) await db.execute('UPDATE `clothshop` SET `name` = ? WHERE `id` = ? AND `name` = ?', [s.rename, s.id, s.name]);
  }

  // Neue Teile (nur wenn genau dieses Teil noch nicht existiert)
  const existing = new Map<string, number>();
  const keyById = new Map<number, string>();
  for (const r of await db.query('SELECT `id`, `component`, `accessoire`, `gender`, `drawable`, `texture` FROM `clothitem`')) {
    const key = clothKey(n(r.component), n(r.accessoire), n(r.gender), n(r.drawable), n(r.texture));
    if (!existing.has(key)) existing.set(key, n(r.id));
    keyById.set(n(r.id), key);
  }
  const missing = data.add.filter(([c, a, g, d, t]) => !existing.has(clothKey(c, a, g, d, t)));
  await insertBatched(
    db,
    'INSERT INTO `clothitem` (`clothName`, `component`, `drawable`, `texture`, `price`, `gender`, `accessoire`, `notiz`) VALUES ',
    '(?, ?, ?, ?, ?, ?, ?, ?)',
    missing.map(([c, a, g, d, t, name, price]) => [name, c, d, t, price, g, a, CATALOG_NOTE]),
  );
  log(`${missing.length} Kleidungsstücke angelegt`);
  for (const r of await db.query('SELECT `id`, `component`, `accessoire`, `gender`, `drawable`, `texture` FROM `clothitem` WHERE `notiz` = ?', [CATALOG_NOTE])) {
    const key = clothKey(n(r.component), n(r.accessoire), n(r.gender), n(r.drawable), n(r.texture));
    if (!existing.has(key)) existing.set(key, n(r.id));
  }

  // Zuordnungen
  const goods: SqlParam[][] = [];
  const bodies: SqlParam[][] = [];
  const priceOf = new Map<number, number>();
  for (const r of await db.query('SELECT `id`, `price` FROM `clothitem`')) priceOf.set(n(r.id), n(r.price));
  for (const [c, a, g, d, t, , , cats] of data.add) {
    const id = existing.get(clothKey(c, a, g, d, t));
    if (id === undefined) continue;
    const base = priceOf.get(id) ?? 0;
    for (const [cat, price] of categoryPrices(cats, base)) goods.push([cat, id, price]);
    if (cats & BODY_BIT) bodies.push([-1, id]);
  }
  let skipped = 0;
  for (const [id, c, a, g, d, t, cats] of data.keep) {
    // nur zuordnen, wenn die ID noch dasselbe Teil ist
    if (keyById.get(id) !== clothKey(c, a, g, d, t)) {
      skipped++;
      continue;
    }
    const base = priceOf.get(id);
    if (base === undefined) continue;
    for (const [cat, price] of categoryPrices(cats, base)) goods.push([cat, id, price]);
    if (cats & BODY_BIT) bodies.push([-1, id]);
  }
  await insertBatched(db, 'INSERT IGNORE INTO `clothshop_category_goods` (`category`, `clothItemID`, `price`) VALUES ', '(?, ?, ?)', goods);
  await insertBatched(db, 'INSERT IGNORE INTO `clothgoods` (`clothShopID`, `clothItemID`) VALUES ', '(?, ?)', bodies);
  log(`${goods.length} Kategoriezuordnungen, ${bodies.length} Körper in der allgemeinen Ware${skipped ? `, ${skipped} Bestandsteile übersprungen` : ''}`);
}

export async function upVehicles(db: Queryable, log: (m: string) => void, rows = JSON.parse(VEHICLES_JSON) as VehicleRow[]): Promise<void> {
  const have = new Set((await db.query('SELECT LOWER(`vehicleName`) AS `name` FROM `vehicles`')).map((r) => String(r.name)));
  const missing = rows.filter(([name]) => !have.has(name.toLowerCase()));
  await insertBatched(
    db,
    'INSERT INTO `vehicles` (`vehicleName`, `vehicleHash`, `displayName`, `price`, `fuelMax`, `fuelKm`, `fuelType`, `vehicleType`, `vehiclePayment`, `maxWeight`, `deactivated`) VALUES ',
    '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    missing,
  );
  log(`${missing.length} Fahrzeugmodelle angelegt`);
}

export const v028: Migration = {
  version: 28,
  name: 'clothing_catalog_vehicles',
  backupFirst: true,
  async up(ctx) {
    if (await ctx.tableExists('clothshop')) {
      await ctx.addColumnIfMissing('clothshop', 'category', "VARCHAR(16) NULL DEFAULT NULL COMMENT 'ponsonbys, binco, suburban, discount, mask, hat, jewelry; NULL = eigene Ware aus clothgoods'");
    }
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`clothshop_category_goods\` (
      \`category\` VARCHAR(16) NOT NULL,
      \`clothItemID\` INT UNSIGNED NOT NULL,
      \`price\` BIGINT NOT NULL,
      PRIMARY KEY (\`category\`, \`clothItemID\`),
      KEY \`idx_item\` (\`clothItemID\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    if ((await ctx.tableExists('clothitem')) && (await ctx.tableExists('clothshop')) && (await ctx.tableExists('clothgoods'))) await upClothing(ctx.db, ctx.log);
    if (await ctx.tableExists('vehicles')) await upVehicles(ctx.db, ctx.log);
  },
};
