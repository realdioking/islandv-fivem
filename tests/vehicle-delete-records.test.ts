import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';
import { deleteVehicleRecords, vehicleHasStoredItems, VEHICLE_RECORD_KEEP, VEHICLE_RECORD_TABLES } from '../src/server/vehicles/delete-records';
import { ItemBag } from '../src/server/inventory/bag';

/**
 * Gesamtprüfung 13.12.2026: vehicles/delete-records.ts – jede Tabelle mit Fahrzeug-ID-Spalte (vehID, vehicleID,
 * vehicle_ID, vehicle_id) aus Basisschema und Migrationen muss entweder mitgelöscht oder begründet ausgenommen sein.
 */
const ROOT = resolve(__dirname, '..');
const BASE_SCHEMA = resolve(ROOT, '..', 'islandv_rageNEW.sql');
const VEH_COL = /^veh(icle)?_?id$/i;

/** Tabelle → Fahrzeug-Spalten aus CREATE-TABLE-Blöcken (SQL-Dump oder Migrations-Quelltext mit \` escaped) */
function vehicleColumns(src: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const text = src.replace(/\\`/g, '`');
  const re = /CREATE TABLE IF NOT EXISTS `([a-z0-9_]+)` \(([\s\S]*?)\n\s*\)\s*ENGINE/gi;
  for (const m of text.matchAll(re)) {
    const cols = [...m[2]!.matchAll(/^\s*`([A-Za-z0-9_]+)`\s+[a-z]/gim)].map((c) => c[1]!).filter((c) => VEH_COL.test(c));
    if (cols.length) out.set(m[1]!, cols);
  }
  for (const m of text.matchAll(/addColumnIfMissing\(\s*'([a-z0-9_]+)'\s*,\s*'([A-Za-z0-9_]+)'/g)) {
    if (VEH_COL.test(m[2]!)) out.set(m[1]!, [...(out.get(m[1]!) ?? []), m[2]!]);
  }
  return out;
}

function migrationSources(): string[] {
  const dir = join(ROOT, 'src/server/migrations');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.ts'))
    .map((f) => readFileSync(join(dir, f), 'utf8'));
}

const listed = new Map(VEHICLE_RECORD_TABLES.map((t) => [t.table, t.column]));

function checkAgainstLists(found: Map<string, string[]>): void {
  for (const [table, cols] of found) {
    const inDelete = listed.has(table);
    const inKeep = table in VEHICLE_RECORD_KEEP;
    expect(inDelete || inKeep, `${table} (${cols.join(', ')}) fehlt in VEHICLE_RECORD_TABLES/VEHICLE_RECORD_KEEP`).toBe(true);
    expect(inDelete && inKeep, `${table} steht in beiden Listen`).toBe(false);
    if (inDelete) expect(cols, `${table}: Spalte stimmt nicht`).toContain(listed.get(table));
  }
}

describe('deleteVehicleRecords – Schemaabgleich', () => {
  it('Migrationen: jede Tabelle mit Fahrzeug-Spalte ist eingeordnet (u. a. vehicle_maintenance, business_rental_fleet)', () => {
    const found = new Map<string, string[]>();
    for (const src of migrationSources()) for (const [t, c] of vehicleColumns(src)) found.set(t, [...(found.get(t) ?? []), ...c]);
    expect([...found.keys()]).toEqual(expect.arrayContaining(['vehicle_maintenance', 'log_vehicle_maintenance', 'business_rental_fleet']));
    checkAgainstLists(found);
  });

  it.skipIf(!existsSync(BASE_SCHEMA))('Basisschema islandv_rageNEW.sql: jede Tabelle mit Fahrzeug-Spalte ist eingeordnet', () => {
    const found = vehicleColumns(readFileSync(BASE_SCHEMA, 'utf8'));
    expect([...found.keys()]).toEqual(expect.arrayContaining(['vehicle_inventory', 'vehicle_gloveboxinventory', 'camper_inv', 'vehicle_key', 'character_vehicles_sync', 'character_vehicles_tuning', 'vehicle_tuningtime']));
    checkAgainstLists(found);
  });

  it('jede Löschtabelle kommt in Basisschema oder Migrationen vor (keine Tippfehler)', () => {
    // Ohne Basisschema (VPS: liegt nicht im Repo) zählen ersatzweise die übrigen Serverquellen – eine Tabelle, die
    // sonst nirgends vorkommt, ist ein Tippfehler. Mit Basisschema (lokal) bleibt die strenge Prüfung.
    const all = migrationSources().join('\n') + (existsSync(BASE_SCHEMA) ? readFileSync(BASE_SCHEMA, 'utf8') : otherServerSources());
    for (const t of VEHICLE_RECORD_TABLES) expect(all.includes(`\`${t.table}\``) || all.includes(`\\\`${t.table}\\\``) || (!existsSync(BASE_SCHEMA) && all.includes(`'${t.table}'`)), t.table).toBe(true);
  });
});

function otherServerSources(): string {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (f.endsWith('.ts') && !f.endsWith('delete-records.ts')) out.push(readFileSync(f, 'utf8'));
    }
  };
  walk(join(ROOT, 'src/server'));
  return out.join('\n');
}

describe('deleteVehicleRecords – Ablauf', () => {
  const mk = (exists: boolean) => {
    const log: { sql: string; params: readonly SqlParam[] }[] = [];
    const tx: Queryable = {
      async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
        log.push({ sql, params });
        return (exists ? [{ id: params[0] }] : []) as unknown as T[];
      },
      async execute(sql: string, params: readonly SqlParam[] = []) {
        log.push({ sql, params });
        return { affectedRows: 1, insertId: 0 };
      },
    };
    return { tx, log };
  };

  it('sperrt die Zeile mit Bedingung, löscht alle abhängigen Tabellen und zuletzt das Fahrzeug', async () => {
    const { tx, log } = mk(true);
    expect(await deleteVehicleRecords(tx, 42, { ownerCharacterId: 7 })).toBe(true);
    expect(log[0]!.sql).toBe('SELECT `id` FROM `character_vehicles` WHERE `id` = ? AND `ownerCharacterID` = ? FOR UPDATE');
    expect(log[0]!.params).toEqual([42, 7]);
    expect(log.slice(1, -1).map((e) => e.sql)).toEqual(VEHICLE_RECORD_TABLES.map((t) => `DELETE FROM \`${t.table}\` WHERE \`${t.column}\` = ?`));
    expect(log.slice(1, -1).every((e) => e.params.length === 1 && e.params[0] === 42)).toBe(true);
    expect(log.at(-1)).toEqual({ sql: 'DELETE FROM `character_vehicles` WHERE `id` = ? AND `ownerCharacterID` = ?', params: [42, 7] });
  });

  it('Fraktions-Bedingung; passt die Zeile nicht (mehr), wird nichts gelöscht', async () => {
    const { tx, log } = mk(false);
    expect(await deleteVehicleRecords(tx, 9, { fractionOnly: true })).toBe(false);
    expect(log).toHaveLength(1);
    expect(log[0]!.sql).toBe('SELECT `id` FROM `character_vehicles` WHERE `id` = ? AND `fractionID` IS NOT NULL AND `fractionID` <> 0 FOR UPDATE');
  });

  it('vehicleHasStoredItems: Kofferraum, Handschuhfach und Camper-Lager', () => {
    const bags = () => ({ trunk: new ItemBag(), gloveBox: new ItemBag(), camper: null as ItemBag | null });
    const v = bags();
    const check = (x: ReturnType<typeof bags>) => vehicleHasStoredItems(x as unknown as Parameters<typeof vehicleHasStoredItems>[0]);
    expect(check(v)).toBe(false);
    v.gloveBox.load(1, 1);
    expect(check(v)).toBe(true);
    const w = bags();
    w.camper = new ItemBag();
    w.camper.load(3, 2);
    expect(check(w)).toBe(true);
  });
});
