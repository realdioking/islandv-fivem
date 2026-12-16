import { sqlOffset } from './timezone';
import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';
import { createLogger } from './logger';

/**
 * Datenbankschicht (ersetzt Objects/MySQLHandler.cs).
 * - Ausschließlich parametrisierte Abfragen ("?"-Platzhalter) → keine SQL-Injection.
 * - Asynchron, blockiert den Server-Tick nicht (vgl. PERF-01).
 * - transaction() für Geld- und Item-Bewegungen (vgl. DB-06).
 * Verbindungsoptionen entsprechen dem Bestand: dateStrings für '0000-00-00'-Werte (Allow/Convert Zero Datetime).
 */
const log = createLogger('db');

export type SqlParam = string | number | boolean | null | Date | Buffer | bigint;
export type Row = Record<string, unknown>;

export interface Queryable {
  query<T extends Row = Row>(sql: string, params?: readonly SqlParam[]): Promise<T[]>;
  execute(sql: string, params?: readonly SqlParam[]): Promise<{ affectedRows: number; insertId: number }>;
}

/** Fehler einer toten Pool-Verbindung (z. B. nach Ruhezustand oder Neustart von MariaDB) */
const LOST_CONNECTION = new Set(['ECONNRESET', 'EPIPE', 'PROTOCOL_CONNECTION_LOST', 'ETIMEDOUT']);
export const isLostConnection = (e: unknown) => LOST_CONNECTION.has(String((e as { code?: unknown })?.code ?? ''));

class Executor implements Queryable {
  constructor(private readonly target: Pool | PoolConnection, private readonly name: string, private readonly retryReads = false) {}

  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    try {
      const [rows] = await this.target.query<RowDataPacket[]>(sql, params as SqlParam[]);
      return rows as unknown as T[];
    } catch (e) {
      // Lesen ist wiederholbar: einmal mit frischer Pool-Verbindung neu versuchen (Schreiben nicht – keine Doppelbuchung)
      if (this.retryReads && isLostConnection(e)) {
        log.warn(`[${this.name}] Verbindung verloren, Abfrage wird einmal wiederholt`);
        const [rows] = await this.target.query<RowDataPacket[]>(sql, params as SqlParam[]);
        return rows as unknown as T[];
      }
      log.error(`[${this.name}] Abfrage fehlgeschlagen: ${sql}`, e);
      throw e;
    }
  }

  async execute(sql: string, params: readonly SqlParam[] = []): Promise<{ affectedRows: number; insertId: number }> {
    try {
      const [res] = await this.target.query<ResultSetHeader>(sql, params as SqlParam[]);
      return { affectedRows: res.affectedRows, insertId: res.insertId };
    } catch (e) {
      log.error(`[${this.name}] Ausführung fehlgeschlagen: ${sql}`, e);
      throw e;
    }
  }
}

export class Database extends Executor {
  private constructor(private readonly pool: Pool, name: string) {
    super(pool, name, true);
  }

  static connect(url: string, name = 'main'): Database {
    if (!url) throw new Error(`Keine Datenbank-URL für "${name}" konfiguriert (Convar islandv_mysql)`);
    const pool = mysql.createPool({
      uri: url,
      connectionLimit: 10,
      waitForConnections: true,
      dateStrings: true,
      supportBigNumbers: true,
      bigNumberStrings: false,
      charset: 'utf8mb4',
      namedPlaceholders: false,
      multipleStatements: false,
      // Tote Verbindungen vermeiden: TCP-Keep-Alive, ungenutzte Verbindungen nach 60 s schließen
      enableKeepAlive: true,
      keepAliveInitialDelay: 10_000,
      maxIdle: 2,
      idleTimeout: 60_000,
    });
    // TZ 17.12.2026: Sitzungszeitzone = Prozesszeitzone (core/timezone.ts), damit NOW()/CURDATE() zu den Zeiten aus Node
    // passen. Läuft als erster Befehl jeder neuen Verbindung (vor jeder Abfrage); neue Verbindungen nach Sommer-/Winterzeit-
    // wechsel bekommen den neuen Versatz (ungenutzte Verbindungen schließen nach 60 s).
    pool.pool.on('connection', (conn) => {
      conn.query('SET time_zone = ?', [sqlOffset()], (err: unknown) => {
        if (err) log.warn(`[${name}] SET time_zone fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
      });
    });
    return new Database(pool, name);
  }

  /** Führt fn in einer Transaktion aus; bei Fehler Rollback. */
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await fn(new Executor(conn, 'tx'));
      await conn.commit();
      return result;
    } catch (e) {
      await conn.rollback().catch(() => undefined);
      throw e;
    } finally {
      conn.release();
    }
  }

  /** Mehrere Statements (nur für Migrationen) über eine eigene Verbindung. */
  async runScript(statements: readonly string[]): Promise<void> {
    const conn = await this.pool.getConnection();
    try {
      for (const s of statements) await conn.query(s);
    } finally {
      conn.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

let mainDb: Database | null = null;
export function setDb(db: Database): void {
  mainDb = db;
}
/** Zugriff auf die Hauptdatenbank (nach dem Start verfügbar). */
export function db(): Database {
  if (!mainDb) throw new Error('Datenbank noch nicht initialisiert');
  return mainDb;
}
