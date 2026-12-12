import type { Migration, MigrationContext } from '../core/migrations';
import { ident } from '../core/migrations';

/**
 * V036–V038 – Datenbank aufräumen (KNOWN_ISSUES DB-05, DATABASE_ANALYSIS Abschnitt 4).
 * Live-Analyse 12.12.2026 (islandv_fivem, 219 Tabellen): 74 Tabellen ohne Primärschlüssel, 27 Tabellen latin1,
 * 107 utf8mb3, 85 utf8mb4; `0000-00-00`-Werte nur in account.timeban/birthdate (je 4 Zeilen, Standardwert 0000-…).
 * Die Schritte ermitteln die betroffenen Tabellen/Spalten zur Laufzeit über information_schema, damit sie auf jedem
 * Stand (Dump, Live) dasselbe Ergebnis haben, und sind mehrfach ausführbar. Daten werden nicht gelöscht; alle drei
 * laufen nach einem vollständigen Backup (backupFirst).
 *
 * Ausgelassen werden Sicherungs-/Alt-Kopien (`backup_…`, `…_legacy`, `…_merged`): sie sollen unverändert bleiben.
 */
export const isArchiveTable = (t: string) => /^backup_/i.test(t) || /_(legacy|merged)$/i.test(t);

/* ------------------------------------------------------------------------------------------------------------
 * V036 – Primärschlüssel.
 * 1. Gibt es einen eindeutigen Index nur aus NOT-NULL-Spalten (InnoDB nutzt ihn ohnehin als Clustered Key), wird er
 *    zum PRIMARY KEY (DROP INDEX + ADD PRIMARY KEY in einer Anweisung; schlägt das wegen eines Fremdschlüssels fehl,
 *    bleibt der Index und der PRIMARY KEY kommt zusätzlich). Duplikate sind ausgeschlossen (Index ist eindeutig).
 * 2. Sonst: vorhandene Spalte `id` (NOT NULL, ohne Duplikate) → PRIMARY KEY (`id`). Ist `id` nullable oder doppelt,
 *    wird die Tabelle ausgelassen und gemeldet (z. B. server_informations).
 * 3. Sonst: neue Spalte `id` INT UNSIGNED AUTO_INCREMENT PRIMARY KEY (am Ende). Geprüft: der Port schreibt keine dieser
 *    Tabellen ohne Spaltenliste (kein `INSERT INTO t VALUES`/`INSERT … SELECT *`), `SELECT *` gibt es nur auf
 *    slots_position (liest x/y/z per Name) – eine zusätzliche Spalte bricht nichts.
 *    Hinweis: log_weaponcreated/log_weaponammunationcreated bekommen so einen Schlüssel, aber keinen eindeutigen Index
 *    auf (characterID, day, month, year) – das ON DUPLICATE KEY in weapon-crafting.ts summiert weiter über SUM().
 * ---------------------------------------------------------------------------------------------------------- */
export const NO_PK_TABLES_SQL =
  "SELECT t.TABLE_NAME AS t FROM information_schema.TABLES t WHERE t.TABLE_SCHEMA = DATABASE() AND t.TABLE_TYPE = 'BASE TABLE' " +
  "AND NOT EXISTS (SELECT 1 FROM information_schema.TABLE_CONSTRAINTS c WHERE c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME AND c.CONSTRAINT_TYPE = 'PRIMARY KEY') ORDER BY t.TABLE_NAME";
export const UNIQUE_INDEX_SQL =
  'SELECT INDEX_NAME AS i, COLUMN_NAME AS c, NULLABLE AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND NON_UNIQUE = 0 ORDER BY INDEX_NAME, SEQ_IN_INDEX';
export const ID_COLUMN_SQL =
  "SELECT IS_NULLABLE AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'id' LIMIT 1";

export async function addPrimaryKey(ctx: MigrationContext, table: string): Promise<'unique' | 'id' | 'surrogate' | 'skipped'> {
  const t = ident(table);
  const uniq = await ctx.db.query<{ i: string; c: string; n: string }>(UNIQUE_INDEX_SQL, [table]);
  const byIndex = new Map<string, { cols: string[]; nullable: boolean }>();
  for (const r of uniq) {
    const e = byIndex.get(r.i) ?? { cols: [], nullable: false };
    e.cols.push(String(r.c));
    if (String(r.n ?? '').toUpperCase() === 'YES') e.nullable = true;
    byIndex.set(r.i, e);
  }
  const candidate = [...byIndex.entries()].find(([, e]) => !e.nullable);
  if (candidate) {
    const [index, { cols }] = candidate;
    const list = cols.map(ident).join(', ');
    try {
      await ctx.db.execute(`ALTER TABLE ${t} DROP INDEX ${ident(index)}, ADD PRIMARY KEY (${list})`);
    } catch {
      // Index wird z. B. von einem Fremdschlüssel gebraucht → behalten, Primärschlüssel zusätzlich
      await ctx.db.execute(`ALTER TABLE ${t} ADD PRIMARY KEY (${list})`);
    }
    ctx.log(`${table}: eindeutiger Index ${index} (${cols.join(', ')}) ist jetzt PRIMARY KEY`);
    return 'unique';
  }
  const id = await ctx.db.query<{ n: string }>(ID_COLUMN_SQL, [table]);
  if (id.length > 0) {
    const dup = await ctx.db.query<{ n: number }>(`SELECT COUNT(*) - COUNT(DISTINCT \`id\`) AS n FROM ${t}`);
    if (String(id[0]!.n).toUpperCase() === 'YES' || Number(dup[0]?.n ?? 0) > 0) {
      ctx.log(`${table}: Spalte id ist nullable oder doppelt – kein Primärschlüssel gesetzt (manuell prüfen)`);
      return 'skipped';
    }
    await ctx.db.execute(`ALTER TABLE ${t} ADD PRIMARY KEY (\`id\`)`);
    ctx.log(`${table}: PRIMARY KEY (id)`);
    return 'id';
  }
  await ctx.db.execute(`ALTER TABLE ${t} ADD COLUMN \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY`);
  ctx.log(`${table}: neue Spalte id als PRIMARY KEY`);
  return 'surrogate';
}

const v036: Migration = {
  version: 36,
  name: 'db05_primary_keys',
  backupFirst: true,
  async up(ctx) {
    const tables = (await ctx.db.query<{ t: string }>(NO_PK_TABLES_SQL)).map((r) => String(r.t)).filter((t) => !isArchiveTable(t));
    const result = { unique: 0, id: 0, surrogate: 0, skipped: 0 };
    for (const table of tables) result[await addPrimaryKey(ctx, table)]++;
    ctx.log(`DB-05 Primärschlüssel: ${tables.length} Tabellen – ${result.unique} aus eindeutigem Index, ${result.id} auf id, ${result.surrogate} neue id, ${result.skipped} ausgelassen`);
  },
};

/* ------------------------------------------------------------------------------------------------------------
 * V037 – Zeichensatz einheitlich utf8mb4.
 * Ziel-Kollation utf8mb4_general_ci (nicht unicode_ci): Standard der Datenbank, aller 85 vorhandenen utf8mb4-Tabellen
 * und aller CREATE TABLE der Migrationen. Eine zweite Kollation würde bei Vergleichen/Joins zwischen Textspalten
 * „Illegal mix of collations“ auslösen und eindeutige Indizes anders vergleichen (unicode_ci: ß = ss).
 * Geprüft (live): keine Fremdschlüssel auf Textspalten, alle Tabellen ROW_FORMAT=Dynamic (Indexgrenze 3072 Byte,
 * kein Index überschreitet sie mit 4 Byte/Zeichen), latin1-Spalten enthalten nur ASCII → verlustfrei.
 * Scheitert eine Tabelle (z. B. Zeilengröße), wird sie als Fehler gemeldet und die übrigen laufen weiter.
 * ---------------------------------------------------------------------------------------------------------- */
export const TARGET_CHARSET = 'utf8mb4';
export const TARGET_COLLATION = 'utf8mb4_general_ci';
export const CHARSET_TABLES_SQL =
  "SELECT t.TABLE_NAME AS t FROM information_schema.TABLES t WHERE t.TABLE_SCHEMA = DATABASE() AND t.TABLE_TYPE = 'BASE TABLE' AND (t.TABLE_COLLATION <> ? " +
  'OR EXISTS (SELECT 1 FROM information_schema.COLUMNS c WHERE c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME AND c.COLLATION_NAME IS NOT NULL AND c.COLLATION_NAME <> ?)) ORDER BY t.TABLE_NAME';
const v037: Migration = {
  version: 37,
  name: 'db05_utf8mb4',
  backupFirst: true,
  async up(ctx) {
    const tables = (await ctx.db.query<{ t: string }>(CHARSET_TABLES_SQL, [TARGET_COLLATION, TARGET_COLLATION])).map((r) => String(r.t)).filter((t) => !isArchiveTable(t));
    const failed: string[] = [];
    for (const table of tables) {
      try {
        await ctx.db.execute(`ALTER TABLE ${ident(table)} CONVERT TO CHARACTER SET ${TARGET_CHARSET} COLLATE ${TARGET_COLLATION}`);
      } catch (e) {
        failed.push(`${table} (${e instanceof Error ? e.message : String(e)})`);
      }
    }
    ctx.log(`DB-05 Zeichensatz: ${tables.length - failed.length} Tabellen auf ${TARGET_COLLATION} umgestellt`);
    if (failed.length) ctx.log(`FEHLER DB-05 Zeichensatz – nicht umgestellt, bitte prüfen: ${failed.join('; ')}`);
  },
};

/* ------------------------------------------------------------------------------------------------------------
 * V038 – `0000-00-00`-Datumswerte → NULL.
 * Der Port behandelt 0000-00-00 überall als „kein Datum“ (shared/datetime.ts parseDbDate → null) und schreibt selbst
 * NULL (z. B. /unban: `timeban = NULL` – scheiterte bisher an NOT NULL). Spalten mit Nullwert im Bestand oder als
 * Standardwert werden nullable (Standard NULL statt 0000-…, sonst bleibt der Standard), danach Nullwerte → NULL.
 * Website/ACP lesen account.birthdate evtl. noch – NULL statt 0000-00-00 dort prüfen.
 * ---------------------------------------------------------------------------------------------------------- */
export const DATE_COLUMNS_SQL =
  "SELECT TABLE_NAME AS t, COLUMN_NAME AS c, COLUMN_TYPE AS ty, IS_NULLABLE AS nl, COLUMN_DEFAULT AS d, EXTRA AS x, COLUMN_COMMENT AS cm FROM information_schema.COLUMNS c " +
  "WHERE c.TABLE_SCHEMA = DATABASE() AND c.DATA_TYPE IN ('date', 'datetime', 'timestamp') ORDER BY TABLE_NAME, ORDINAL_POSITION";
const isZeroDefault = (d: unknown) => d !== null && d !== undefined && /^'?0000-00-00/.test(String(d));
export function nullableDefinition(col: { ty: string; d: unknown; x: unknown; cm: unknown }): string {
  const def = col.d === null || col.d === undefined || String(col.d).toUpperCase() === 'NULL' || isZeroDefault(col.d) ? 'NULL' : String(col.d);
  const onUpdate = /on update current_timestamp(\(\))?/i.exec(String(col.x ?? ''));
  const comment = String(col.cm ?? '') ? ` COMMENT '${String(col.cm).replace(/\\/g, '\\\\').replace(/'/g, "''")}'` : '';
  return `${col.ty} NULL DEFAULT ${def}${onUpdate ? ' ON UPDATE CURRENT_TIMESTAMP' : ''}${comment}`;
}
const v038: Migration = {
  version: 38,
  name: 'db05_zero_dates',
  backupFirst: true,
  async up(ctx) {
    const cols = await ctx.db.query<{ t: string; c: string; ty: string; nl: string; d: unknown; x: unknown; cm: unknown }>(DATE_COLUMNS_SQL);
    for (const col of cols) {
      if (isArchiveTable(String(col.t))) continue;
      const t = ident(String(col.t));
      const c = ident(String(col.c));
      const zero = await ctx.db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t} WHERE CAST(${c} AS CHAR) LIKE '0000-00-00%'`);
      const n = Number(zero[0]?.n ?? 0);
      if (n === 0 && !isZeroDefault(col.d)) continue;
      if (String(col.nl).toUpperCase() !== 'YES' || isZeroDefault(col.d)) {
        await ctx.db.execute(`ALTER TABLE ${t} MODIFY COLUMN ${c} ${nullableDefinition(col)}`);
      }
      if (n > 0) await ctx.db.execute(`UPDATE ${t} SET ${c} = NULL WHERE CAST(${c} AS CHAR) LIKE '0000-00-00%'`);
      ctx.log(`${col.t}.${col.c}: nullable, ${n} Nullwerte → NULL`);
    }
  },
};

export const DB05_MIGRATIONS: readonly Migration[] = [v036, v037, v038];
