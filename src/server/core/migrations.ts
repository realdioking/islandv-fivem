import type { Queryable } from './db';
import { createLogger } from './logger';

/**
 * Versionierte, idempotente Schema-Migrationen.
 * Regeln (Auftrag Abschnitt 8): bestehende Daten werden nie gelöscht oder überschrieben.
 * - Migrationen sind additiv (neue Tabellen/Spalten). MySQL kennt kein "ADD COLUMN IF NOT EXISTS",
 *   deshalb wird über information_schema geprüft.
 * - Strukturelle Schritte (Umbenennen) laufen nur, wenn die Convar islandv_migrate_structural=true gesetzt ist
 *   (Bestätigung, dass ein Backup existiert) und die betroffene Tabelle leer ist.
 */
const log = createLogger('migrate');

export interface MigrationContext {
  db: Queryable;
  allowStructural: boolean;
  columnExists(table: string, column: string): Promise<boolean>;
  tableExists(table: string): Promise<boolean>;
  rowCount(table: string): Promise<number>;
  addColumnIfMissing(table: string, column: string, definition: string): Promise<boolean>;
  log: (msg: string) => void;
}

export interface Migration {
  version: number;
  name: string;
  /** Ändert bestehende Daten: vorher muss ein vollständiges Datenbank-Backup erfolgreich sein (Phase 3) */
  backupFirst?: boolean;
  up(ctx: MigrationContext): Promise<void>;
}

const IDENT = /^[A-Za-z0-9_]+$/;
export function ident(name: string): string {
  if (!IDENT.test(name)) throw new Error(`Ungültiger Bezeichner: ${name}`);
  return `\`${name}\``;
}

export function createContext(db: Queryable, allowStructural: boolean): MigrationContext {
  const ctx: MigrationContext = {
    db,
    allowStructural,
    log: (m) => log.info(m),
    async tableExists(table) {
      const r = await db.query('SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? LIMIT 1', [table]);
      return r.length > 0;
    },
    async columnExists(table, column) {
      const r = await db.query(
        'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1',
        [table, column],
      );
      return r.length > 0;
    },
    async rowCount(table) {
      const r = await db.query<{ c: number }>(`SELECT COUNT(*) AS c FROM ${ident(table)}`);
      return Number(r[0]?.c ?? 0);
    },
    async addColumnIfMissing(table, column, definition) {
      if (await ctx.columnExists(table, column)) return false;
      await db.execute(`ALTER TABLE ${ident(table)} ADD COLUMN ${ident(column)} ${definition}`);
      ctx.log(`Spalte ${table}.${column} angelegt`);
      return true;
    },
  };
  return ctx;
}

export const MIGRATION_TABLE = 'islandv_schema_migrations';

/**
 * `backup` wird einmal vor der ersten Migration mit `backupFirst` aufgerufen und liefert den Dateinamen oder null.
 * Schlägt es fehl, werden diese und alle späteren Migrationen ausgelassen (nicht als angewendet markiert) –
 * der Server startet trotzdem, beim nächsten Start wird es erneut versucht.
 */
export async function runMigrations(
  db: Queryable,
  migrations: readonly Migration[],
  allowStructural: boolean,
  backup?: () => Promise<string | null>,
): Promise<number[]> {
  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  const versions = new Set(sorted.map((m) => m.version));
  if (versions.size !== sorted.length) throw new Error('Doppelte Migrationsversion');
  await db.execute(
    `CREATE TABLE IF NOT EXISTS ${ident(MIGRATION_TABLE)} (version INT NOT NULL PRIMARY KEY, name VARCHAR(128) NOT NULL, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  );
  const done = new Set((await db.query<{ version: number }>(`SELECT version FROM ${ident(MIGRATION_TABLE)}`)).map((r) => Number(r.version)));
  const ctx = createContext(db, allowStructural);
  const applied: number[] = [];
  let backedUp = false;
  for (const m of sorted) {
    if (done.has(m.version)) continue;
    if (m.backupFirst && !backedUp) {
      const file = backup ? await backup().catch((e: unknown) => (log.error('Backup fehlgeschlagen', e), null)) : null;
      if (!file) {
        log.error(`Migration V${String(m.version).padStart(3, '0')} (${m.name}) ändert Daten und braucht ein Backup – Backup fehlgeschlagen, Migration und alle folgenden ausgelassen.`);
        break;
      }
      log.info(`Backup vor Datenänderung: ${file}`);
      backedUp = true;
    }
    log.info(`Migration V${String(m.version).padStart(3, '0')} – ${m.name}`);
    await m.up(ctx);
    await db.execute(`INSERT INTO ${ident(MIGRATION_TABLE)} (version, name) VALUES (?, ?)`, [m.version, m.name]);
    applied.push(m.version);
  }
  return applied;
}
