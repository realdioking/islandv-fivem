import { randomInt } from 'node:crypto';
import { logAdmin } from '../admin/log';
import { characterOf, characters } from '../character/character';
import { command } from '../chat/registry';
import { db, type Queryable, type Row, type SqlParam } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { every, stop } from '../core/timers';
import { houseById } from '../housing/houses';
import { BAG_TABLES } from '../inventory/bag';
import { VEHICLE_RECORD_TABLES } from '../vehicles/delete-records';
import { formatGermanDateTime, toDbDateTime } from '../../shared/datetime';
import { dayKey, isDue } from './schedule';

/**
 * OPS2 1 – Nächtlicher Konsistenz-Check (Betreiberwunsch 14.12.2026, docs/specs/OPS2-betrieb2.md).
 *
 * Prüft NUR LESEND eine feste Liste von Querbezügen, die das Spiel selbst nie erzeugen sollte (verwaiste Zeilen nach
 * Hand-Eingriffen in der DB, fehlenden Fremdschlüsseln in der Live-DB oder alten Fehlern):
 * - Fahrzeug-Nebentabellen ohne `character_vehicles` (Liste aus vehicles/delete-records.ts VEHICLE_RECORD_TABLES),
 * - Schlüssel (Haus, Lager, Fahrzeug) ohne Objekt oder ohne Charakter,
 * - Inventare ohne Besitzer und Inventarzeilen mit Item-ID ohne Katalogeintrag (`item_list`; Tabellen aus
 *   inventory/bag.ts BAG_TABLES – dieselbe Liste, mit der das Spiel speichert),
 * - Mieter (`house_renter`) ohne verkauftes Privathaus (werden beim Laden ohnehin ignoriert, housing/houses.ts) oder
 *   ohne Charakter,
 * - nur Bericht: Fahrzeuge gelöschter Firmen/Fraktionen/Charaktere, negative Kontostände (Charakter, Fraktion, Firma).
 *
 * Ablauf: nachts zur eingestellten Uhrzeit (Standard 04:30, zwischen Neustart 02:00, Log-Aufbewahrung 05:00 und
 * Wirtschaftsbericht 06:00), Prüfungen nacheinander mit CHECK_GAP_MS Pause (zeitversetzt, keine Lastspitze), jede
 * Abfrage mit LIMIT. Die Bedingungen prüfen über die Primärschlüssel der Elterntabellen (NOT EXISTS), die Kindtabellen
 * werden über ihren vorhandenen Schlüssel/Index gelesen. Ergebnis in `consistency_run` (V090), Zusammenfassung im
 * Wirtschafts-Tagesbericht und per /konsistenz.
 *
 * Bereinigung NUR per /konsistenz bereinigen <Nr.> mit Bestätigungscode (/konsistenz bestätigen <Code>, 60 s gültig),
 * nur für als „bereinigbar“ markierte Prüfungen. In EINER Transaktion: betroffene Zeilen sperren und vollständig als
 * JSON in `consistency_backup` sichern, dann genau diese Zeilen löschen (gleiche Bedingung + Bezugswerte), Admin-Log.
 * Bericht-Prüfungen (Fahrzeuge, Geld) löschen nie etwas – dort braucht es eine Entscheidung im Einzelfall.
 */
const log = createLogger('consistency');

export const TICK_MS = 60_000;
/** Höchstens so viele Bezüge je Prüfung (Bericht und Bereinigung je Durchgang) */
export const CHECK_LIMIT = 200;
/** Beispiele je Prüfung in Bericht und Befehl */
export const SAMPLE_COUNT = 8;
/** Pause zwischen zwei Prüfungen im Nachtlauf */
export const CHECK_GAP_MS = 2_000;
export const CONFIRM_TTL_MS = 60_000;
export const RETRY_MS = 15 * 60_000;

const CATEGORY = 'Betrieb';
const S_ENABLED = defineSetting({ key: 'ops.consistency', label: 'Konsistenz-Check: nachts ausführen', category: CATEGORY, type: 'bool', default: true });
const S_HOUR = defineSetting({ key: 'ops.consistencyHour', label: 'Konsistenz-Check: Uhrzeit (Stunde)', category: CATEGORY, hint: 'Serverzeit; verpasst (Neustart) = wird am selben Tag nachgeholt', type: 'int', default: 4, min: 0, max: 23 });
const S_MINUTE = defineSetting({ key: 'ops.consistencyMinute', label: 'Konsistenz-Check: Uhrzeit (Minute)', category: CATEGORY, type: 'int', default: 30, min: 0, max: 59 });

export const OPS_CONSISTENCY_RIGHTS = defineRights('Betrieb', {
  consistency: { label: '/konsistenz – Datenkonsistenz-Prüfung ansehen und neu starten', minRank: 6 },
  consistencyCleanup: { label: '/konsistenz bereinigen – verwaiste Zeilen löschen (mit Sicherung in consistency_backup)', minRank: 8 },
});

/* ---------- Prüfungen ---------- */

export interface ConsistencyCheck {
  /** stabiler Schlüssel (Bericht, Sicherung) */
  key: string;
  group: 'Fahrzeuge' | 'Schlüssel' | 'Inventare' | 'Items' | 'Häuser' | 'Geld';
  label: string;
  /** Tabelle mit den betroffenen Zeilen */
  table: string;
  /** Spalte, deren Wert als Bezug gemeldet wird */
  ref: string;
  /** Bedingung über vollqualifizierte Spalten (`tabelle`.`spalte`), die eine Zeile als inkonsistent kennzeichnet */
  condition: string;
  /** weitere Tabellen, die für die Bedingung vorhanden sein müssen */
  needs: readonly string[];
  /** optionaler SQL-Ausdruck für eine Zusatzangabe (nur Bericht-Prüfungen) */
  info?: string;
  /** darf per /konsistenz bereinigen gelöscht werden */
  cleanable: boolean;
  /** nach dem Löschen innerhalb der Transaktion (z. B. ownHouse zurücksetzen) und danach im Speicher */
  afterCleanup?: { db(tx: Queryable, rows: readonly Row[]): Promise<void>; memory(rows: readonly Row[]): void };
}

const col = (table: string, column: string) => `\`${table}\`.\`${column}\``;
const missing = (table: string, column: string, parent: string, pk = 'id') => `NOT EXISTS (SELECT 1 FROM \`${parent}\` p WHERE p.\`${pk}\` = ${col(table, column)})`;

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Mieter: Hausbezug im Speicher und ownHouse der betroffenen Charaktere (DB und online) zurücksetzen */
const renterCleanup: ConsistencyCheck['afterCleanup'] = {
  async db(tx, rows) {
    for (const r of rows) await tx.execute('UPDATE `characters` SET `ownHouse` = 0 WHERE `id` = ? AND `ownHouse` = ?', [num(r.characterID), num(r.houseID)]);
  },
  memory(rows) {
    for (const r of rows) {
      const houseId = num(r.houseID);
      const charId = num(r.characterID);
      houseById(houseId)?.renters.delete(charId);
      for (const c of characters.values()) if (c.characterId === charId && c.ownHouse === houseId) c.ownHouse = 0;
    }
  },
};
/** Hausschlüssel eines nicht vorhandenen Charakters auch aus dem geladenen Haus entfernen */
const houseKeyCleanup: ConsistencyCheck['afterCleanup'] = {
  async db() {},
  memory(rows) {
    for (const r of rows) houseById(num(r.houseID))?.keys.delete(num(r.characterID));
  },
};

/** Besitzer-Tabelle je Inventar aus BAG_TABLES (Fahrzeug-Behälter prüft die Fahrzeug-Gruppe) */
const BAG_OWNERS: Readonly<Record<keyof typeof BAG_TABLES, { parent: string; what: string } | null>> = {
  character: { parent: 'characters', what: 'Charakter' },
  backpack: { parent: 'characters', what: 'Charakter' },
  fraction: { parent: 'fraction', what: 'Fraktion' },
  trunk: null,
  gloveBox: null,
  camper: null,
  house: { parent: 'house', what: 'Haus' },
  houseExpansion: { parent: 'house', what: 'Haus' },
  storage: { parent: 'storage', what: 'Lager' },
  characterSpind: { parent: 'characters', what: 'Charakter' },
  fractionSpind: { parent: 'characters', what: 'Charakter' },
  laboratory: { parent: 'characters', what: 'Charakter' },
  farmingProcess: { parent: 'characters', what: 'Charakter' },
};

function buildChecks(): ConsistencyCheck[] {
  const out: ConsistencyCheck[] = [];
  for (const t of VEHICLE_RECORD_TABLES) {
    out.push({
      key: `veh.${t.table}`,
      group: 'Fahrzeuge',
      label: `${t.table}: Zeilen ohne Fahrzeug`,
      table: t.table,
      ref: t.column,
      condition: missing(t.table, t.column, 'character_vehicles'),
      needs: ['character_vehicles'],
      cleanable: true,
    });
  }
  const keys: [table: string, column: string, parent: string, what: string, after?: ConsistencyCheck['afterCleanup']][] = [
    ['house_key', 'houseID', 'house', 'Haus'],
    ['house_key', 'characterID', 'characters', 'Charakter', houseKeyCleanup],
    ['storage_key', 'storageID', 'storage', 'Lager'],
    ['storage_key', 'characterID', 'characters', 'Charakter'],
    ['vehicle_key', 'characterID', 'characters', 'Charakter'],
  ];
  for (const [table, column, parent, what, after] of keys) {
    out.push({
      key: `key.${table}.${column}`,
      group: 'Schlüssel',
      label: `${table}: Schlüssel ohne ${what}`,
      table,
      ref: column,
      condition: missing(table, column, parent),
      needs: [parent],
      cleanable: true,
      ...(after ? { afterCleanup: after } : {}),
    });
  }
  for (const [kind, def] of Object.entries(BAG_TABLES) as [keyof typeof BAG_TABLES, (typeof BAG_TABLES)[keyof typeof BAG_TABLES]][]) {
    const owner = BAG_OWNERS[kind];
    if (!owner) continue;
    out.push({
      key: `inv.${def.table}`,
      group: 'Inventare',
      label: `${def.table}: Inventar ohne ${owner.what}`,
      table: def.table,
      ref: def.owner,
      condition: missing(def.table, def.owner, owner.parent),
      needs: [owner.parent],
      cleanable: true,
    });
  }
  for (const def of Object.values(BAG_TABLES)) {
    out.push({
      key: `item.${def.table}`,
      group: 'Items',
      label: `${def.table}: Item-ID ohne Katalogeintrag`,
      table: def.table,
      ref: def.item,
      condition: missing(def.table, def.item, 'item_list', 'itemID'),
      needs: ['item_list'],
      cleanable: true,
    });
  }
  out.push(
    {
      key: 'house.renter.unsold',
      group: 'Häuser',
      label: 'house_renter: Mieter ohne verkauftes Privathaus',
      table: 'house_renter',
      ref: 'houseID',
      condition: `NOT EXISTS (SELECT 1 FROM \`house\` h WHERE h.\`id\` = ${col('house_renter', 'houseID')} AND h.\`sold\` = 1 AND (h.\`ownerBusinessID\` IS NULL OR h.\`ownerBusinessID\` = 0))`,
      needs: ['house'],
      cleanable: true,
      afterCleanup: renterCleanup,
    },
    {
      key: 'house.renter.character',
      group: 'Häuser',
      label: 'house_renter: Mieter ohne Charakter',
      table: 'house_renter',
      ref: 'characterID',
      condition: missing('house_renter', 'characterID', 'characters'),
      needs: ['characters'],
      cleanable: true,
      afterCleanup: renterCleanup,
    },
    {
      key: 'veh.business',
      group: 'Fahrzeuge',
      label: 'character_vehicles: Fahrzeug einer gelöschten Firma (nur Bericht)',
      table: 'character_vehicles',
      ref: 'id',
      condition: `${col('character_vehicles', 'businessID')} IS NOT NULL AND ${col('character_vehicles', 'businessID')} <> 0 AND ${missing('character_vehicles', 'businessID', 'business')}`,
      info: `CONCAT('Firma ', ${col('character_vehicles', 'businessID')}, ', ', ${col('character_vehicles', 'numberPlate')})`,
      needs: ['business'],
      cleanable: false,
    },
    {
      key: 'veh.fraction',
      group: 'Fahrzeuge',
      label: 'character_vehicles: Fahrzeug einer nicht vorhandenen Fraktion (nur Bericht)',
      table: 'character_vehicles',
      ref: 'id',
      condition: `${col('character_vehicles', 'fractionID')} IS NOT NULL AND ${col('character_vehicles', 'fractionID')} <> 0 AND ${missing('character_vehicles', 'fractionID', 'fraction')}`,
      info: `CONCAT('Fraktion ', ${col('character_vehicles', 'fractionID')}, ', ', ${col('character_vehicles', 'numberPlate')})`,
      needs: ['fraction'],
      cleanable: false,
    },
    {
      key: 'veh.owner',
      group: 'Fahrzeuge',
      label: 'character_vehicles: Fahrzeug eines nicht vorhandenen Charakters (nur Bericht)',
      table: 'character_vehicles',
      ref: 'id',
      condition: `${col('character_vehicles', 'ownerCharacterID')} IS NOT NULL AND ${col('character_vehicles', 'ownerCharacterID')} <> 0 AND ${missing('character_vehicles', 'ownerCharacterID', 'characters')}`,
      info: `CONCAT('Charakter ', ${col('character_vehicles', 'ownerCharacterID')}, ', ', ${col('character_vehicles', 'numberPlate')})`,
      needs: ['characters'],
      cleanable: false,
    },
    {
      key: 'money.characters',
      group: 'Geld',
      label: 'characters: negativer Kontostand Bar/Bank (nur Bericht)',
      table: 'characters',
      ref: 'id',
      condition: `(${col('characters', 'moneyHand')} < 0 OR ${col('characters', 'moneyBank')} < 0)`,
      info: `CONCAT('Bar ', ${col('characters', 'moneyHand')}, ' / Bank ', ${col('characters', 'moneyBank')})`,
      needs: [],
      cleanable: false,
    },
    {
      key: 'money.fraction',
      group: 'Geld',
      label: 'fraction: negative Fraktionskasse (nur Bericht)',
      table: 'fraction',
      ref: 'id',
      condition: `${col('fraction', 'money')} < 0`,
      info: `CONCAT('Kasse ', ${col('fraction', 'money')})`,
      needs: [],
      cleanable: false,
    },
    {
      key: 'money.business',
      group: 'Geld',
      label: 'business: negative Firmenkasse (nur Bericht)',
      table: 'business',
      ref: 'id',
      condition: `${col('business', 'money')} < 0`,
      info: `CONCAT('Kasse ', ${col('business', 'money')})`,
      needs: [],
      cleanable: false,
    },
  );
  return out;
}

export const CONSISTENCY_CHECKS: readonly ConsistencyCheck[] = buildChecks();

/** Prüfung per laufender Nummer (1-basiert, Reihenfolge von CONSISTENCY_CHECKS) oder Schlüssel */
export function findCheck(token: string | undefined): { no: number; check: ConsistencyCheck } | null {
  if (!token) return null;
  const t = token.trim();
  if (/^\d+$/.test(t)) {
    const i = Number(t) - 1;
    const check = CONSISTENCY_CHECKS[i];
    return check ? { no: i + 1, check } : null;
  }
  const i = CONSISTENCY_CHECKS.findIndex((c) => c.key.toLowerCase() === t.toLowerCase());
  return i >= 0 ? { no: i + 1, check: CONSISTENCY_CHECKS[i]! } : null;
}

/* ---------- Ausführen (nur lesend) ---------- */

export interface CheckResult {
  no: number;
  key: string;
  group: string;
  label: string;
  cleanable: boolean;
  /** Anzahl gefundener Bezüge (höchstens CHECK_LIMIT) */
  found: number;
  /** Limit erreicht – es kann mehr geben */
  capped: boolean;
  samples: string[];
  /** Tabelle fehlt (z. B. Migration nicht gelaufen) – nicht geprüft */
  skipped?: string;
  error?: string;
}
export type RunKind = 'nightly' | 'manual';
export interface ConsistencySummary {
  runId: number;
  kind: RunKind;
  at: string;
  total: number;
  checks: number;
  errors: number;
  findings: CheckResult[];
}

export const findSql = (c: ConsistencyCheck): string =>
  `SELECT DISTINCT ${col(c.table, c.ref)} AS \`ref\`${c.info ? `, ${c.info} AS \`info\`` : ''} FROM \`${c.table}\` WHERE ${c.condition} AND ${col(c.table, c.ref)} IS NOT NULL LIMIT ?`;

/** Vorhandene Tabellen (eine Abfrage für alle Prüfungen) */
export async function existingTables(q: Queryable, names: readonly string[]): Promise<Set<string>> {
  const unique = [...new Set(names)];
  if (!unique.length) return new Set();
  const rows = await q.query(
    `SELECT \`TABLE_NAME\` AS \`t\` FROM \`information_schema\`.\`TABLES\` WHERE \`TABLE_SCHEMA\` = DATABASE() AND \`TABLE_NAME\` IN (${unique.map(() => '?').join(', ')})`,
    unique,
  );
  return new Set(rows.map((r) => String(r.t)));
}

export async function runCheck(q: Queryable, c: ConsistencyCheck, no: number, tables: Set<string>, limit = CHECK_LIMIT): Promise<CheckResult> {
  const base: CheckResult = { no, key: c.key, group: c.group, label: c.label, cleanable: c.cleanable, found: 0, capped: false, samples: [] };
  const absent = [c.table, ...c.needs].filter((t) => !tables.has(t));
  if (absent.length) return { ...base, skipped: `Tabelle fehlt: ${absent.join(', ')}` };
  try {
    const rows = await q.query(findSql(c), [limit + 1]);
    const capped = rows.length > limit;
    const list = rows.slice(0, limit);
    return {
      ...base,
      found: list.length,
      capped,
      samples: list.slice(0, SAMPLE_COUNT).map((r) => (r.info !== undefined && r.info !== null ? `${String(r.ref)} (${String(r.info)})` : String(r.ref))),
    };
  } catch (e) {
    return { ...base, error: e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200) };
  }
}

export interface RunOptions {
  gapMs?: number;
  sleep?: (ms: number) => Promise<void>;
}
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Alle Prüfungen nacheinander (mit Pause), Ergebnis speichern */
export async function runConsistency(q: Queryable, kind: RunKind, accountId: number | null, now = new Date(), opts: RunOptions = {}): Promise<ConsistencySummary> {
  const gap = opts.gapMs ?? CHECK_GAP_MS;
  const sleep = opts.sleep ?? defaultSleep;
  const tables = await existingTables(q, CONSISTENCY_CHECKS.flatMap((c) => [c.table, ...c.needs]));
  const results: CheckResult[] = [];
  for (let i = 0; i < CONSISTENCY_CHECKS.length; i++) {
    if (i > 0 && gap > 0) await sleep(gap);
    results.push(await runCheck(q, CONSISTENCY_CHECKS[i]!, i + 1, tables));
  }
  const findings = results.filter((r) => r.found > 0 || r.error);
  const total = results.reduce((s, r) => s + r.found, 0);
  const errors = results.filter((r) => r.error).length;
  const res = await q.execute('INSERT INTO `consistency_run` (`kind`, `started_at`, `finished_at`, `findings`, `account_id`, `result`) VALUES (?, ?, NOW(), ?, ?, ?)', [
    kind,
    toDbDateTime(now),
    total,
    accountId,
    JSON.stringify(results),
  ]);
  return { runId: res.insertId, kind, at: formatGermanDateTime(now), total, checks: results.length, errors, findings };
}

/** Letzter Prüflauf (nachts oder manuell) – für Bericht und Befehl */
export async function latestConsistency(q: Queryable): Promise<ConsistencySummary | null> {
  const [r] = await q.query("SELECT `id`, `kind`, `started_at`, `findings`, `result` FROM `consistency_run` WHERE `kind` IN ('nightly', 'manual') ORDER BY `id` DESC LIMIT 1");
  if (!r) return null;
  let results: CheckResult[];
  try {
    results = JSON.parse(String(r.result)) as CheckResult[];
    if (!Array.isArray(results)) return null;
  } catch {
    return null;
  }
  const at = String(r.started_at ?? '');
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(at);
  return {
    runId: num(r.id),
    kind: r.kind === 'nightly' ? 'nightly' : 'manual',
    at: m ? `${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]}` : at,
    total: num(r.findings),
    checks: results.length,
    errors: results.filter((x) => x.error).length,
    findings: results.filter((x) => x.found > 0 || x.error),
  };
}

/* ---------- Ausgabe ---------- */

export function findingLine(f: CheckResult): string {
  if (f.error) return `#${f.no} ${f.label}: Fehler bei der Prüfung (${f.error})`;
  const count = `${f.found}${f.capped ? '+' : ''}`;
  return `#${f.no} ${f.label}: ${count}${f.cleanable ? ' [bereinigbar]' : ''}${f.samples.length ? ` – z. B. ${f.samples.join(', ')}` : ''}`;
}

/** Zeilen für Tagesbericht und Befehl */
export function summaryLines(s: ConsistencySummary | null): string[] {
  if (!s) return ['Noch keine Konsistenz-Prüfung gelaufen.'];
  const head = `Prüfung vom ${s.at} (${s.kind === 'nightly' ? 'nachts' : 'manuell'}): ${s.findings.filter((f) => f.found > 0).length} von ${s.checks} Prüfungen mit Funden, ${s.total} Bezüge${s.errors ? `, ${s.errors} Fehler` : ''}`;
  return [head, ...s.findings.map(findingLine)];
}

function showSummary(p: IvPlayer, s: ConsistencySummary | null): void {
  const lines = summaryLines(s);
  notify(p, 'yellow', 'Konsistenz', lines[0]!, 60);
  for (let i = 1; i < lines.length; i += 4) notify(p, 'grey', 'Konsistenz', lines.slice(i, i + 4).join(' · '), 60);
}

/* ---------- Bereinigung (nur Admin-Befehl, mit Bestätigung und Sicherung) ---------- */

const cleanupWhere = (c: ConsistencyCheck, refs: readonly SqlParam[]) => `${c.condition} AND ${col(c.table, c.ref)} IN (${refs.map(() => '?').join(', ')})`;

/** Anzahl der Zeilen, die eine Bereinigung jetzt löschen würde (höchstens CHECK_LIMIT Bezüge) */
export async function previewCleanup(q: Queryable, c: ConsistencyCheck): Promise<{ refs: SqlParam[]; rows: number }> {
  const refs = (await q.query(`SELECT DISTINCT ${col(c.table, c.ref)} AS \`ref\` FROM \`${c.table}\` WHERE ${c.condition} AND ${col(c.table, c.ref)} IS NOT NULL LIMIT ?`, [CHECK_LIMIT])).map(
    (r) => r.ref as SqlParam,
  );
  if (!refs.length) return { refs, rows: 0 };
  const [n] = await q.query(`SELECT COUNT(*) AS \`n\` FROM \`${c.table}\` WHERE ${cleanupWhere(c, refs)}`, refs);
  return { refs, rows: num(n?.n) };
}

export interface CleanupResult {
  runId: number;
  deleted: number;
  backedUp: number;
  refs: number;
}

/**
 * Löscht die inkonsistenten Zeilen einer Prüfung (höchstens CHECK_LIMIT Bezüge je Aufruf). Alles in einer Transaktion:
 * Bezüge ermitteln → Zeilen sperren und lesen → Lauf anlegen → Zeilen sichern → genau diese Zeilen löschen.
 * Schlägt etwas fehl, bleibt alles unverändert (Rollback).
 */
export async function cleanupCheck(
  run: <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T>,
  c: ConsistencyCheck,
  accountId: number,
  now = new Date(),
): Promise<CleanupResult> {
  if (!c.cleanable) throw new Error(`Prüfung ${c.key} ist nicht bereinigbar`);
  const result = await run(async (tx) => {
    const refs = (await tx.query(`SELECT DISTINCT ${col(c.table, c.ref)} AS \`ref\` FROM \`${c.table}\` WHERE ${c.condition} AND ${col(c.table, c.ref)} IS NOT NULL LIMIT ?`, [CHECK_LIMIT])).map(
      (r) => r.ref as SqlParam,
    );
    if (!refs.length) return { runId: 0, deleted: 0, backedUp: 0, refs: 0, rows: [] as Row[] };
    const where = cleanupWhere(c, refs);
    const rows = await tx.query(`SELECT * FROM \`${c.table}\` WHERE ${where} FOR UPDATE`, refs);
    const runRes = await tx.execute('INSERT INTO `consistency_run` (`kind`, `started_at`, `finished_at`, `findings`, `account_id`, `result`) VALUES (?, ?, NOW(), ?, ?, ?)', [
      'cleanup',
      toDbDateTime(now),
      rows.length,
      accountId,
      JSON.stringify({ check: c.key, table: c.table, refs }),
    ]);
    const runId = runRes.insertId;
    // Sicherung in Blöcken (eine Anweisung je 100 Zeilen)
    for (let i = 0; i < rows.length; i += 100) {
      const chunk = rows.slice(i, i + 100);
      const params: SqlParam[] = [];
      for (const r of chunk) params.push(runId, c.key, c.table, JSON.stringify(r), accountId);
      await tx.execute(
        `INSERT INTO \`consistency_backup\` (\`run_id\`, \`check_key\`, \`source_table\`, \`row_data\`, \`account_id\`) VALUES ${chunk.map(() => '(?, ?, ?, ?, ?)').join(', ')}`,
        params,
      );
    }
    const del = await tx.execute(`DELETE FROM \`${c.table}\` WHERE ${where}`, refs);
    if (del.affectedRows !== rows.length) throw new Error(`Bereinigung ${c.key}: ${del.affectedRows} gelöscht, ${rows.length} gesichert – abgebrochen`);
    if (c.afterCleanup) await c.afterCleanup.db(tx, rows);
    return { runId, deleted: del.affectedRows, backedUp: rows.length, refs: refs.length, rows };
  });
  if (c.afterCleanup && result.rows.length) c.afterCleanup.memory(result.rows);
  return { runId: result.runId, deleted: result.deleted, backedUp: result.backedUp, refs: result.refs };
}

/* ---------- Planer und Befehl ---------- */

interface Pending {
  no: number;
  key: string;
  code: string;
  expires: number;
}
const pending = new Map<number, Pending>();
const state = { lastNightlyDay: null as string | null, loaded: false, running: false, retryAt: 0 };

/** Läuft gerade eine Prüfung oder Bereinigung? (eine zur Zeit) */
async function exclusive<T>(fn: () => Promise<T>): Promise<T | null> {
  if (state.running) return null;
  state.running = true;
  try {
    return await fn();
  } finally {
    state.running = false;
  }
}

export async function consistencyTick(q: Queryable = db(), now = new Date(), opts: RunOptions = {}): Promise<void> {
  if (!S_ENABLED.get() || now.getTime() < state.retryAt) return;
  try {
    if (!state.loaded) {
      const [r] = await q.query("SELECT MAX(`started_at`) AS `at` FROM `consistency_run` WHERE `kind` = 'nightly'");
      state.lastNightlyDay = r?.at ? String(r.at).slice(0, 10) : null;
      state.loaded = true;
    }
    if (!isDue(now, S_HOUR.get(), S_MINUTE.get(), state.lastNightlyDay)) return;
    const s = await exclusive(() => runConsistency(q, 'nightly', null, now, opts));
    if (!s) return;
    state.lastNightlyDay = dayKey(now);
    log.info(`Konsistenz-Check: ${s.findings.filter((f) => f.found > 0).length} Prüfungen mit Funden, ${s.total} Bezüge${s.errors ? `, ${s.errors} Fehler` : ''}`);
  } catch (e) {
    state.retryAt = now.getTime() + RETRY_MS;
    log.warn(`Konsistenz-Check fehlgeschlagen, nächster Versuch in ${RETRY_MS / 60_000} min: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export function resetConsistencyForTests(): void {
  state.lastNightlyDay = null;
  state.loaded = false;
  state.running = false;
  state.retryAt = 0;
  pending.clear();
}

const who = (p: IvPlayer) => {
  const c = characterOf(p);
  return `${c ? `${c.firstname} ${c.lastname}` : p.displayName}(${p.accountName ?? ''})`;
};
const USAGE = '/konsistenz [neu] | /konsistenz bereinigen <Nr.> | /konsistenz bestätigen <Code>';

export function registerConsistency(): void {
  command(
    '/konsistenz',
    async ({ p, words }) => {
      if (!can(p, OPS_CONSISTENCY_RIGHTS.consistency)) return;
      const sub = (words[1] ?? '').toLowerCase();
      try {
        if (sub === '') return showSummary(p, await latestConsistency(db()));
        if (sub === 'neu') {
          notify(p, 'yellow', 'Konsistenz', 'Prüfung läuft (nur lesend) …', 10);
          const s = await exclusive(() => runConsistency(db(), 'manual', p.accountId, new Date(), { gapMs: 0 }));
          if (!s) return notify(p, 'red', 'Konsistenz', 'Es läuft bereits eine Prüfung oder Bereinigung – bitte gleich erneut versuchen.');
          logAdmin(p, 'Konsistenz', `${who(p)} hat den Konsistenz-Check manuell ausgeführt (${s.total} Bezüge).`, false);
          return showSummary(p, s);
        }
        if (sub === 'bereinigen') {
          if (!can(p, OPS_CONSISTENCY_RIGHTS.consistencyCleanup)) return notify(p, 'red', 'Konsistenz', 'Dazu fehlt dir das Recht.');
          const hit = findCheck(words[2]);
          if (!hit) return notify(p, 'red', 'Konsistenz', 'Unbekannte Prüfung – Nummer aus /konsistenz angeben.');
          if (!hit.check.cleanable) return notify(p, 'red', 'Konsistenz', `#${hit.no} ist eine reine Bericht-Prüfung – hier wird nichts automatisch gelöscht.`);
          const pre = await previewCleanup(db(), hit.check);
          if (!pre.rows) return notify(p, 'green', 'Konsistenz', `#${hit.no} ${hit.check.label}: nichts zu bereinigen.`);
          const code = String(randomInt(1000, 10000));
          pending.set(p.accountId ?? -1, { no: hit.no, key: hit.check.key, code, expires: Date.now() + CONFIRM_TTL_MS });
          return notify(
            p,
            'orange',
            'Konsistenz',
            `#${hit.no} ${hit.check.label}: ${pre.rows} Zeile(n) zu ${pre.refs.length} Bezug/Bezügen werden gelöscht und vorher vollständig in consistency_backup gesichert. ` +
              `Empfehlung: aktuelle DB-Sicherung vorhanden und am besten im Wartungsmodus. Bestätigen innerhalb von 60 s mit /konsistenz bestätigen ${code}`,
            60,
          );
        }
        if (sub === 'bestätigen' || sub === 'bestaetigen') {
          if (!can(p, OPS_CONSISTENCY_RIGHTS.consistencyCleanup)) return notify(p, 'red', 'Konsistenz', 'Dazu fehlt dir das Recht.');
          const pend = pending.get(p.accountId ?? -1);
          if (!pend || pend.expires < Date.now() || pend.code !== (words[2] ?? '').trim()) {
            return notify(p, 'red', 'Konsistenz', 'Kein gültiger Bestätigungscode – zuerst /konsistenz bereinigen <Nr.> ausführen.');
          }
          pending.delete(p.accountId ?? -1);
          const hit = findCheck(pend.key)!;
          const database = db();
          const r = await exclusive(() => cleanupCheck((fn) => database.transaction(fn), hit.check, p.accountId ?? 0));
          if (!r) return notify(p, 'red', 'Konsistenz', 'Es läuft bereits eine Prüfung oder Bereinigung – bitte gleich erneut versuchen.');
          logAdmin(
            p,
            'Konsistenz',
            `${who(p)} hat #${hit.no} ${hit.check.label} bereinigt: ${r.deleted} Zeile(n) aus ${hit.check.table} gelöscht, gesichert in consistency_backup (Lauf ${r.runId}).`,
            false,
          );
          log.info(`Bereinigung ${hit.check.key}: ${r.deleted} Zeile(n) gelöscht, Sicherung Lauf ${r.runId}`);
          return notify(p, 'green', 'Konsistenz', `${r.deleted} Zeile(n) gelöscht, Sicherung in consistency_backup (run_id ${r.runId}).${r.refs >= CHECK_LIMIT ? ' Es kann weitere geben – erneut ausführen.' : ''}`, 30);
        }
        notify(p, 'red', 'Konsistenz', USAGE);
      } catch (e) {
        log.warn(`/konsistenz fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
        notify(p, 'red', 'Konsistenz', 'Aktion fehlgeschlagen – nichts geändert (siehe Server-Log).');
      }
    },
    {
      group: 'Team',
      usage: '/konsistenz [neu]',
      desc: 'Datenkonsistenz-Prüfung ansehen oder neu starten (nur lesend)',
      right: OPS_CONSISTENCY_RIGHTS.consistency,
      variants: [{ usage: '/konsistenz bereinigen <Nr.> · bestätigen <Code>', desc: 'verwaiste Zeilen löschen (vorher Sicherung)', right: OPS_CONSISTENCY_RIGHTS.consistencyCleanup }],
    },
  );
}

export function startConsistency(): void {
  stopConsistency();
  every('ops-consistency', TICK_MS, () => consistencyTick());
}
export function stopConsistency(): void {
  stop('ops-consistency');
}
