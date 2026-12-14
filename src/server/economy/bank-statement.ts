import { arg } from '../../shared/validation';
import { characterOf, localIso, type Character } from '../character/character';
import { db, type Queryable, type SqlParam } from '../core/db';
import { dbNum as n } from '../core/db-values';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { daysFor } from '../core/log-retention';
import type { IvPlayer } from '../core/player';
import { hasPhone } from '../phone/data';
import { roundMoney } from '../../shared/math';
import { atAtm } from './atm';

/**
 * ECO2 (14.12.2026, docs/specs/ECO2-wirtschaft-komfort.md): Kontoauszug der letzten 30 Tage aus `log_money`.
 *
 * Handy-Banking und Geldautomat zeigten bisher nur die Buchungen der laufenden Sitzung (c.atmHistory, nur im Speicher,
 * Bestand). Die Sitzungsliste bleibt; zusätzlich gibt es den Auszug aus der Datenbank:
 * - nur eigene Daten: die Charakter-ID kommt immer vom Server (characterOf), der Client schickt nur Filter und Cursor;
 * - Zeitraum: höchstens 30 Tage und nie länger, als log_money aufbewahrt wird (log-retention.ts, Kategorie „support“,
 *   Einstellung logs.supportDays, Standard 30, Minimum 7) – sonst verspräche die Oberfläche Zeilen, die gelöscht sind;
 * - Filter: Richtung (alle / Eingänge / Ausgänge) und Art (Konto / Bargeld / alle);
 * - seitenweise per Keyset (date, id) – nutzt den Index idx_lm_char_date (characterID, date; InnoDB hängt id an, V047),
 *   kein OFFSET; je Seite 25 Zeilen, Cursor „<Unix-Sekunden>:<id>“ wird streng geprüft;
 * - Ort: Handy (Handy im Inventar) oder Geldautomat (dieselbe Prüfung wie Abheben/Einzahlen: am Automaten, nicht tot/
 *   gefesselt, Ping); Ratenlimit über core/events (Gewicht 3).
 * Buchungstexte: Kontobuchungen beginnen mit „Vorname Nachname(Accountname)“ (Character.bankTransaction) – dieser
 * eigene Vorsatz wird entfernt. Accountnamen anderer Spieler (z. B. „Geld an Max Muster(acc) gegeben!“) sind OOC-Daten
 * und werden ausgeblendet: „(…)“ direkt hinter einem Wort, ohne Leerzeichen darin.
 */
const log = createLogger('bank-statement');

export const STATEMENT_MAX_DAYS = 30;
export const STATEMENT_PAGE = 25;
export const STATEMENT_DIRS = ['all', 'in', 'out'] as const;
export const STATEMENT_KINDS = ['bank', 'cash', 'all'] as const;
export type StatementDir = (typeof STATEMENT_DIRS)[number];
export type StatementKind = (typeof STATEMENT_KINDS)[number];
export const STATEMENT_SOURCES = ['phone', 'atm'] as const;
export type StatementSource = (typeof STATEMENT_SOURCES)[number];

export interface StatementCursor {
  ts: number;
  id: number;
}
export interface StatementEntry {
  id: number;
  time: string;
  title: string;
  amount: number;
  bank: boolean;
}
export interface StatementPage {
  days: number;
  dir: StatementDir;
  kind: StatementKind;
  items: StatementEntry[];
  /** Cursor der nächsten Seite oder null (keine weiteren Zeilen) */
  next: string | null;
  /** true = Folgeseite (Client hängt an) */
  more: boolean;
}

/** Zeitraum in Tagen: 30, aber nie länger als die Aufbewahrung von log_money */
export const statementDays = (): number => Math.max(1, Math.min(STATEMENT_MAX_DAYS, daysFor('support')));

/** Cursor „<Sekunden>:<id>“ – nur positive ganze Zahlen; sonst null (= erste Seite) */
export function parseCursor(raw: string): StatementCursor | null {
  const m = /^(\d{1,12}):(\d{1,18})$/.exec(raw.trim());
  if (!m) return null;
  const ts = Number(m[1]);
  const id = Number(m[2]);
  return Number.isSafeInteger(ts) && Number.isSafeInteger(id) && ts > 0 && id > 0 ? { ts, id } : null;
}
export const formatCursor = (c: StatementCursor): string => `${c.ts}:${c.id}`;

const oneOf = <T extends string>(list: readonly T[], v: string, fb: T): T => ((list as readonly string[]).includes(v) ? (v as T) : fb);
export const toDir = (v: string): StatementDir => oneOf(STATEMENT_DIRS, v, 'all');
export const toKind = (v: string): StatementKind => oneOf(STATEMENT_KINDS, v, 'bank');

/** Buchungstext für den Auszug: eigener Vorsatz weg, fremde Accountnamen ausgeblendet */
export function statementText(raw: string, ownPrefix: string): string {
  let t = raw;
  if (ownPrefix && t.startsWith(ownPrefix)) t = t.slice(ownPrefix.length);
  return t.replace(/(\S)\([^()\s]{1,40}\)/g, '$1').trim().slice(0, 160) || '–';
}

/** SQL und Parameter einer Seite (exportiert für Tests) */
export function statementQuery(characterId: number, opts: { dir: StatementDir; kind: StatementKind; cursor: StatementCursor | null; days: number; limit: number }): { sql: string; params: SqlParam[] } {
  const where = ['`characterID` = ?', '`date` >= NOW() - INTERVAL ? DAY'];
  const params: SqlParam[] = [characterId, opts.days];
  if (opts.dir === 'in') where.push('`amount` > 0');
  else if (opts.dir === 'out') where.push('`amount` < 0');
  if (opts.kind !== 'all') {
    where.push('`isBankTransaction` = ?');
    params.push(opts.kind === 'bank' ? 1 : 0);
  }
  if (opts.cursor) {
    where.push('(`date` < FROM_UNIXTIME(?) OR (`date` = FROM_UNIXTIME(?) AND `id` < ?))');
    params.push(opts.cursor.ts, opts.cursor.ts, opts.cursor.id);
  }
  params.push(opts.limit + 1);
  return {
    sql: `SELECT \`id\`, UNIX_TIMESTAMP(\`date\`) AS \`ts\`, \`amount\`, \`text\`, \`isBankTransaction\` AS \`bank\` FROM \`log_money\` WHERE ${where.join(' AND ')} ORDER BY \`date\` DESC, \`id\` DESC LIMIT ?`,
    params,
  };
}

/** Eine Seite des Auszugs für den Charakter c (nur dessen Zeilen) */
export async function loadStatement(q: Queryable, c: Character, dir: StatementDir, kind: StatementKind, cursorRaw: string): Promise<StatementPage> {
  const cursor = parseCursor(cursorRaw);
  const days = statementDays();
  const { sql, params } = statementQuery(c.characterId, { dir, kind, cursor, days, limit: STATEMENT_PAGE });
  const rows = await q.query(sql, params);
  const page = rows.slice(0, STATEMENT_PAGE);
  const prefix = `${c.fullName}(${c.player.accountName ?? ''})`;
  const items = page.map((r) => ({
    id: n(r.id),
    time: localIso(new Date(n(r.ts) * 1000)),
    title: statementText(String(r.text ?? ''), prefix),
    amount: roundMoney(n(r.amount)),
    bank: n(r.bank) === 1,
  }));
  const last = page.at(-1);
  const next = rows.length > STATEMENT_PAGE && last ? formatCursor({ ts: n(last.ts), id: n(last.id) }) : null;
  return { days, dir, kind, items, next, more: cursor !== null };
}

/** Darf c den Auszug an diesem Ort sehen? (Handy im Inventar bzw. am Geldautomaten) */
export function statementAllowed(p: IvPlayer, c: Character, source: StatementSource): boolean {
  if (source === 'atm') return atAtm(p) === c;
  return c.loaded && hasPhone(c);
}

export function registerBankStatement(): void {
  // bank_statement(Quelle, Richtung, Art, Cursor) → bank_statementResult(Quelle, JSON)
  onClient(
    'bank_statement',
    [arg.str(8), arg.str(8), arg.str(8), arg.str(40)] as const,
    async (p, sourceRaw, dirRaw, kindRaw, cursor) => {
      const c = characterOf(p);
      if (!c) return;
      const source = oneOf(STATEMENT_SOURCES, sourceRaw, 'phone');
      if (!statementAllowed(p, c, source)) return;
      try {
        const page = await loadStatement(db(), c, toDir(dirRaw), toKind(kindRaw), cursor);
        p.triggerEvent('bank_statementResult', source, JSON.stringify(page));
      } catch (e) {
        log.error(`Kontoauszug Charakter ${c.characterId}`, e);
        p.triggerEvent('bank_statementResult', source, JSON.stringify({ error: true }));
      }
    },
    { cost: 3 },
  );
}
