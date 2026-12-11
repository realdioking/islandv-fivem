import { appendFileSync, mkdirSync } from 'node:fs';
import { afterAll, vi } from 'vitest';
import type { Database, Queryable, SqlParam } from '../../src/server/core/db';

/**
 * Zeichnet jede SQL-Anweisung mit ihren Parametern auf, die der Code in den Tests an die (gefälschte) DB schickt
 * – nur mit IV_SQL_RECORD=1. scripts/sql-check.mjs spielt sie gegen eine echte Schema-Kopie ab und findet so
 * falsche Spalten, Tabellen und Typen (z. B. DB-08: Text in FLOAT-Spalte), ohne dass jemand im Spiel sein muss.
 */
const enabled = process.env.IV_SQL_RECORD === '1';
const recorded: { sql: string; params: readonly SqlParam[] }[] = [];

export function recordSql(sql: string, params: readonly SqlParam[] = []): void {
  if (enabled) recorded.push({ sql, params });
}

export function recording<T extends Queryable>(db: T): T {
  if (!enabled) return db;
  return new Proxy(db, {
    get(target, key, recv) {
      const v = Reflect.get(target, key, recv) as unknown;
      if ((key === 'query' || key === 'execute') && typeof v === 'function') {
        return (sql: string, params?: readonly SqlParam[]) => {
          recordSql(sql, params);
          return (v as (...a: unknown[]) => unknown).call(target, sql, params);
        };
      }
      if (key === 'transaction' && typeof v === 'function') {
        return (fn: (q: Queryable) => unknown) => (v as (f: unknown) => unknown).call(target, (q: Queryable) => fn(recording(q)));
      }
      return v;
    },
  });
}

if (enabled) {
  vi.doMock('../../src/server/core/db', async (orig) => {
    const m = await orig<typeof import('../../src/server/core/db')>();
    return { ...m, setDb: (d: Database) => m.setDb(recording(d)) };
  });
  afterAll(() => {
    if (recorded.length === 0) return;
    mkdirSync('.tmp/sql-record', { recursive: true });
    const lines = recorded.map((r) => JSON.stringify({ sql: r.sql, params: r.params.map((p) => (p instanceof Date ? { date: p.toISOString() } : typeof p === 'bigint' ? String(p) : p)) }));
    appendFileSync(`.tmp/sql-record/${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.jsonl`, lines.join('\n') + '\n');
  });
}
