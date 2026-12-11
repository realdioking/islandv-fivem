/**
 * Führt die Tests mit Aufzeichnung aus und spielt die aufgezeichnete Test-SQL (tests/support/sql-record.ts) gegen eine echte Schema-Kopie ab.
 *
 *   npm run test:sql   (= node scripts/sql-check.mjs <secrets.cfg>)
 *
 * - Legt `<db>_sqlcheck` als reine Struktur-Kopie der Server-DB an (keine Daten, nichts wird an der Server-DB geändert).
 * - Jede Anweisung läuft in einer Transaktion mit ROLLBACK, im SQL-Modus des Servers (strikt).
 * - Gemeldet werden Schemafehler: unbekannte Spalte/Tabelle, falscher Typ, zu langer Wert, Syntax.
 *   Fremdschlüssel-/Duplikatfehler gelten als OK (Testdaten verweisen auf nicht vorhandene Zeilen).
 * - DDL (ALTER/CREATE/RENAME) und information_schema-Abfragen der Migrationstests werden übersprungen.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import mysql from 'mysql2/promise';

const cfgPath = process.argv[2];
if (!cfgPath) {
  console.error('Aufruf: node scripts/sql-check.mjs <secrets.cfg>');
  process.exit(2);
}
const url = new URL(readFileSync(cfgPath, 'utf8').match(/islandv_mysql "([^"]+)"/)[1]);
const source = url.pathname.slice(1);
const target = `${source}_sqlcheck`;
if (!/^\w+$/.test(source)) throw new Error('Ungültiger DB-Name');

// 0. Tests mit Aufzeichnung laufen lassen
rmSync('.tmp/sql-record', { recursive: true, force: true });
const t = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--reporter=dot'], { env: { ...process.env, IV_SQL_RECORD: '1' }, stdio: 'inherit' });
if (t.status !== 0) process.exit(t.status ?? 1);

// 1. Struktur kopieren
const bin = 'C:/Program Files/MariaDB 11.3/bin/';
const env = { ...process.env, MYSQL_PWD: decodeURIComponent(url.password) };
const conn = ['-h', url.hostname, '-P', url.port || '3306', '-u', decodeURIComponent(url.username)];
const dump = spawnSync(bin + 'mysqldump.exe', [...conn, '--no-data', '--skip-triggers', source], { env, maxBuffer: 1 << 28 });
if (dump.status !== 0) throw new Error(String(dump.stderr));
const admin = await mysql.createConnection({ host: url.hostname, port: Number(url.port || 3306), user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), multipleStatements: true });
await admin.query(`DROP DATABASE IF EXISTS \`${target}\`; CREATE DATABASE \`${target}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci; USE \`${target}\`; SET FOREIGN_KEY_CHECKS=0;`);
await admin.query(String(dump.stdout));
await admin.end();

// 2. Aufzeichnungen laden (dedupliziert)
const dir = '.tmp/sql-record';
const seen = new Map();
for (const f of readdirSync(dir)) {
  for (const line of readFileSync(`${dir}/${f}`, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    seen.set(line, { sql: r.sql, params: r.params.map((p) => (p && typeof p === 'object' && 'date' in p ? new Date(p.date) : p)) });
  }
}
const SKIP = /^\s*(ALTER|CREATE|RENAME|DROP)\b|information_schema|islandv_schema_migrations/i;
const OK_CODES = new Set(['ER_NO_REFERENCED_ROW_2', 'ER_NO_REFERENCED_ROW', 'ER_DUP_ENTRY', 'ER_ROW_IS_REFERENCED_2']);

// 3. Abspielen
const db = await mysql.createConnection({ host: url.hostname, port: Number(url.port || 3306), user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), database: target, dateStrings: true });
let ran = 0;
const errors = new Map();
for (const { sql, params } of seen.values()) {
  if (SKIP.test(sql)) continue;
  ran++;
  await db.query('START TRANSACTION');
  try {
    await db.query(sql, params);
  } catch (e) {
    if (!OK_CODES.has(e.code)) {
      const key = `${e.code}: ${e.sqlMessage}\n    ${sql.replace(/\s+/g, ' ').slice(0, 200)}`;
      if (!errors.has(key)) errors.set(key, JSON.stringify(params).slice(0, 160));
    }
  } finally {
    await db.query('ROLLBACK');
  }
}
await db.query(`DROP DATABASE \`${target}\``);
await db.end();
rmSync(dir, { recursive: true, force: true });

console.log(`SQL-Prüfung: ${ran} Anweisungen gegen Schema von ${source} abgespielt, ${errors.size} Fehler`);
for (const [k, p] of errors) console.log(`  ✗ ${k}\n    Parameter: ${p}`);
process.exit(errors.size ? 1 : 0);
