import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * ECO2 (14.12.2026): Firma sauber schließen (business/close.ts). Schemaabgleich: jede Tabelle mit Firmen-Spalte aus
 * Basisschema und Migrationen ist eingeordnet (löschen / freigeben / Sonderfall / bewusst behalten). Ablauf mit
 * Kasse und Fahrzeugen in einer Transaktion; Dialogtext.
 */
const g = globalThis as Record<string, unknown>;
Object.assign(g, { on: () => undefined, onNet: () => undefined, emitNet: () => undefined, GetConvar: (_n: string, fb: string) => fb, source: 0 });

const ROOT = resolve(__dirname, '..');
const BASE_SCHEMA = resolve(ROOT, '..', 'islandv_rageNEW.sql');
const BIZ_COL = /^(business_?id|payer_business_id|owningbusinessid|ownerbusinessid|businessownerid)$/i;

let C: typeof import('../src/server/business/close');

/** Tabelle → Firmen-Spalten aus CREATE-TABLE-Blöcken (Dump oder Migrations-Quelltext; Ende „) ENGINE“ oder „) ${TABLE}“) */
function businessColumns(src: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const text = src.replace(/\\`/g, '`');
  for (const m of text.matchAll(/CREATE TABLE IF NOT EXISTS `([a-z0-9_]+)` \(([\s\S]*?)\n\s*\)/gi)) {
    const cols = [...m[2]!.matchAll(/^\s*`([A-Za-z0-9_]+)`\s+[a-z]/gim)].map((c) => c[1]!).filter((c) => BIZ_COL.test(c));
    if (cols.length) out.set(m[1]!, [...(out.get(m[1]!) ?? []), ...cols]);
  }
  for (const m of text.matchAll(/addColumnIfMissing\(\s*'([a-z0-9_]+)'\s*,\s*'([A-Za-z0-9_]+)'/g)) if (BIZ_COL.test(m[2]!)) out.set(m[1]!, [...(out.get(m[1]!) ?? []), m[2]!]);
  return out;
}
const migrationSources = () =>
  readdirSync(join(ROOT, 'src/server/migrations'))
    .filter((f) => f.endsWith('.ts'))
    .map((f) => readFileSync(join(ROOT, 'src/server/migrations', f), 'utf8'));

function check(found: Map<string, string[]>): void {
  const handled = new Map<string, string>();
  for (const t of C.BUSINESS_DELETE_TABLES) handled.set(t.table, t.column);
  for (const t of C.BUSINESS_RELEASE_TABLES) handled.set(t.table, t.column);
  for (const [table, cols] of found) {
    const lists = [handled.has(table), table in C.BUSINESS_SPECIAL_TABLES, table in C.BUSINESS_RECORD_KEEP].filter(Boolean).length;
    expect(lists, `${table} (${cols.join(', ')}) muss in genau einer Liste stehen`).toBe(1);
    if (handled.has(table)) expect(cols, `${table}: Spalte`).toContain(handled.get(table));
  }
}

beforeAll(async () => {
  C = await import('../src/server/business/close');
});

describe('deleteBusinessRecords – Schemaabgleich', () => {
  it('Migrationen (u. a. Mietflotte, Weazel News, Geldwäsche, Wartung) sind eingeordnet', () => {
    const found = new Map<string, string[]>();
    for (const src of migrationSources()) for (const [t, c] of businessColumns(src)) found.set(t, [...(found.get(t) ?? []), ...c]);
    expect([...found.keys()]).toEqual(expect.arrayContaining(['business_rental_fleet', 'news_articles', 'news_ads', 'laundering_order', 'log_vehicle_maintenance']));
    check(found);
  });
  it.skipIf(!existsSync(BASE_SCHEMA))('Basisschema islandv_rageNEW.sql ist eingeordnet', () => {
    const found = businessColumns(readFileSync(BASE_SCHEMA, 'utf8'));
    expect([...found.keys()]).toEqual(expect.arrayContaining(['business_member', 'business_store_order', 'characters', 'character_vehicles', 'house', 'shop', 'fuelstation']));
    check(found);
  });
});

describe('deleteBusinessRecords – Ablauf', () => {
  const mk = (opts: { exists: boolean; money: number; vehicles: number[]; ownerExists?: boolean }) => {
    const log: { sql: string; params: readonly SqlParam[] }[] = [];
    const tx: Queryable = {
      async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
        log.push({ sql, params });
        if (sql.startsWith('SELECT `id`, `name`, `money` FROM `business`')) return (opts.exists ? [{ id: params[0], name: 'Firma', money: opts.money }] : []) as unknown as T[];
        if (sql.startsWith('SELECT `id` FROM `character_vehicles`')) return opts.vehicles.map((id) => ({ id })) as unknown as T[];
        if (sql.startsWith('SELECT `moneyBank`')) return [{ moneyBank: 1000 + opts.money }] as unknown as T[];
        return [];
      },
      async execute(sql: string, params: readonly SqlParam[] = []) {
        log.push({ sql, params });
        if (sql.startsWith('UPDATE `characters` SET `moneyBank`')) return { affectedRows: opts.ownerExists === false ? 0 : 1, insertId: 0 };
        return { affectedRows: 1, insertId: 0 };
      },
    };
    return { tx, log };
  };

  it('Kasse an den Inhaber, Fahrzeuge übertragen, Flotte/Mitglieder gelöscht, Immobilien frei, Firma gelöscht', async () => {
    const { tx, log } = mk({ exists: true, money: 12_345.4, vehicles: [5, 9] });
    const r = await C.deleteBusinessRecords(tx, 3, 77);
    expect(r).toMatchObject({ name: 'Firma', cash: 12_345, vehicleIds: [5, 9] });
    expect(r!.credit).toMatchObject({ characterId: 77, amount: 12_345 });
    const sqls = log.map((e) => e.sql);
    expect(sqls[0]).toBe('SELECT `id`, `name`, `money` FROM `business` WHERE `id` = ? FOR UPDATE');
    const transfer = log.find((e) => e.sql.startsWith('UPDATE `character_vehicles` SET `ownerCharacterID` = ?'))!;
    expect(transfer.params).toEqual([77, 3]);
    expect(transfer.sql).toContain('`businessID` = NULL');
    expect(log.find((e) => e.sql.startsWith('INSERT INTO `log_business_money`'))!.params).toEqual([77, 0, -12_345, C.CLOSE_PAYOUT_TEXT, 3]);
    expect(log.find((e) => e.sql.startsWith('UPDATE `characters` SET `moneyBank`'))!.params).toEqual([12_345, 77]);
    expect(sqls).toContain('UPDATE `characters` SET `inBusiness` = 0, `businessID` = NULL WHERE `businessID` = ?');
    for (const t of C.BUSINESS_DELETE_TABLES) expect(sqls).toContain(`DELETE FROM \`${t.table}\` WHERE \`${t.column}\` = ?`);
    for (const t of C.BUSINESS_RELEASE_TABLES) expect(sqls).toContain(`UPDATE \`${t.table}\` SET \`${t.column}\` = NULL WHERE \`${t.column}\` = ?`);
    expect(sqls.at(-1)).toBe('DELETE FROM `business` WHERE `id` = ?');
    // Firmensitz wird vor dem Lösen der Spalte wieder verkäuflich
    expect(sqls.findIndex((s) => s.startsWith('UPDATE `house` SET `sold` = 0'))).toBeLessThan(sqls.indexOf('UPDATE `house` SET `ownerBusinessID` = NULL WHERE `ownerBusinessID` = ?'));
  });

  it('leere Kasse: keine Gutschrift; Firma fehlt: nichts geändert', async () => {
    const empty = mk({ exists: true, money: 0, vehicles: [] });
    expect((await C.deleteBusinessRecords(empty.tx, 3, 77))!.credit).toBeNull();
    expect(empty.log.some((e) => e.sql.includes('`moneyBank`'))).toBe(false);
    const gone = mk({ exists: false, money: 50, vehicles: [1] });
    expect(await C.deleteBusinessRecords(gone.tx, 3, 77)).toBeNull();
    expect(gone.log).toHaveLength(1);
  });

  it('Inhaber nicht gefunden → Fehler (Transaktion rollt zurück, Geld geht nicht verloren)', async () => {
    const { tx } = mk({ exists: true, money: 100, vehicles: [], ownerExists: false });
    await expect(C.deleteBusinessRecords(tx, 3, 77)).rejects.toThrow(/nicht geschlossen/);
  });

  it('Dialog: Kassenstand und Zahl der Firmenfahrzeuge', async () => {
    const B = await import('../src/server/business/index');
    expect(B.closeQuestion({ cash: 1500, vehicles: 2 })).toBe('Möchtest du deine Firma schließen? Kassenstand 1.500 $ geht auf dein Bankkonto, 2 Firmenfahrzeuge gehen in deinen Besitz über.');
    expect(B.closeQuestion({ cash: 0, vehicles: 1 })).toContain('1 Firmenfahrzeug geht');
    expect(B.closeQuestion(undefined)).toBe('Möchtest du deine Firma schließen?');
    const q = {
      async query<T extends Row = Row>(sql: string): Promise<T[]> {
        if (sql.startsWith('SELECT `name`, `money`')) return [{ name: 'X', money: 99.6 }] as unknown as T[];
        if (sql.startsWith('SELECT COUNT(*)')) return [{ n: 3 }] as unknown as T[];
        return [];
      },
      async execute() {
        return { affectedRows: 0, insertId: 0 };
      },
    } as Queryable;
    expect(await C.businessCloseSummary(q, 4)).toEqual({ name: 'X', cash: 100, vehicles: 3 });
    expect(await C.businessCloseSummary(q, 0)).toBeUndefined();
  });
});
