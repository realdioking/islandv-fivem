import { characterOf, type Character } from '../character/character';
import { logAdmin } from '../admin/log';
import { db, type Row } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { can } from '../core/rights';
import { fractionById } from '../fraction/core';
import { arg, cleanText, escapeLike } from '../../shared/validation';
import { formatGermanDateTime, parseDbDate } from '../../shared/datetime';
import { SUPPORT_RIGHTS } from './support';

/**
 * Geldfluss-Auswertung im Support-Laptop (Betreiber-freigegeben 13.12.2026), Reiter „Geldfluss“ in SUPPORT.vue.
 *
 * - Spielersuche nach Vor-/Nachname, Accountname oder Charakter-ID (auch offline; höchstens 20 Treffer).
 * - Für einen Charakter die größten Zu- und Abgänge im Zeitraum 1/24/72 h, gruppiert nach Buchungstext (= Quelle/Grund)
 *   und Bar/Bank, aus log_money; zusätzlich seine Buchungen in Fraktionskassen (log_fraction_money) und Business-Kassen
 *   (log_business_money). log_company_money hat keine Datumsspalte und bleibt deshalb außen vor.
 * - Serverweit die Top-10 Charaktere nach Netto-Zuwachs (log_money) im Zeitraum.
 * - Recht support.moneyflow (Standard ab Teamlevel 3 wie support.use) und support.use für die App; jeder Abruf landet im
 *   Admin-Log (Ziel-Account bei der Spieler-Auswertung).
 * - Alle Abfragen haben eine Zeitgrenze auf der Datumsspalte und ein LIMIT. Indizes: log_money (characterID, date) und
 *   (date), log_business_money (characterID, dateTime) aus V047, log_fraction_money (characterID, fractionID, date) aus V040.
 */
const log = createLogger('laptop-moneyflow');

export const MONEYFLOW_HOURS = [1, 24, 72] as const;
export type MoneyflowHours = (typeof MONEYFLOW_HOURS)[number];
export const isMoneyflowHours = (h: number): h is MoneyflowHours => (MONEYFLOW_HOURS as readonly number[]).includes(h);
export const MONEYFLOW_LIMITS = { groups: 15, search: 20, top: 10, queryMin: 2, queryMax: 64, reasonLength: 120 } as const;

export interface MoneyflowGroup {
  reason: string;
  /** log_money: Bank (true) oder Bar (false); bei Kassen die Kasse */
  source: string;
  total: number;
  count: number;
  last: string;
}
export interface MoneyflowResult {
  character: { id: number; name: string; account: string; accountId: number };
  hours: MoneyflowHours;
  totals: { in: number; out: number; net: number; count: number };
  incoming: MoneyflowGroup[];
  outgoing: MoneyflowGroup[];
  fraction: MoneyflowGroup[];
  business: MoneyflowGroup[];
}
export interface MoneyflowTopEntry {
  characterId: number;
  name: string;
  account: string;
  net: number;
  gross: number;
  count: number;
}
export interface MoneyflowSearchHit {
  id: number;
  name: string;
  account: string;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const when = (v: unknown) => {
  const d = parseDbDate(v);
  return d ? formatGermanDateTime(d) : '';
};
const nameOf = (r: Row) => `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim() || '?';

/** Spielersuche: Charakter-ID, exakter Accountname oder Teil des Namens */
export async function searchCharacters(queryIn: string): Promise<{ error: string } | { hits: MoneyflowSearchHit[] }> {
  const query = cleanText(queryIn, MONEYFLOW_LIMITS.queryMax);
  if (query.length < MONEYFLOW_LIMITS.queryMin) return { error: `Mindestens ${MONEYFLOW_LIMITS.queryMin} Zeichen eingeben.` };
  const base =
    'SELECT c.`id`, c.`firstname`, c.`lastname`, a.`username` FROM `characters` c LEFT JOIN `account` a ON a.`id` = c.`account_id` WHERE ';
  const rows = /^\d+$/.test(query)
    ? await db().query(`${base}c.\`id\` = ? LIMIT 1`, [Number(query)])
    : await db().query(`${base}a.\`username\` = ? OR CONCAT(c.\`firstname\`, ' ', c.\`lastname\`) LIKE ? ORDER BY c.\`id\` LIMIT ?`, [
        query,
        `%${escapeLike(query)}%`,
        MONEYFLOW_LIMITS.search,
      ]);
  return { hits: rows.map((r) => ({ id: num(r.id), name: nameOf(r), account: String(r.username ?? '?') })) };
}

function groups(rows: Row[], source: (r: Row) => string): MoneyflowGroup[] {
  return rows.map((r) => ({ reason: String(r.reason ?? ''), source: source(r), total: num(r.total), count: num(r.n), last: when(r.last) }));
}

/** Auswertung eines Charakters; null, wenn es den Charakter nicht gibt */
export async function moneyflowFor(characterId: number, hours: MoneyflowHours): Promise<MoneyflowResult | null> {
  const q = db();
  const [ch] = await q.query(
    'SELECT c.`id`, c.`firstname`, c.`lastname`, c.`account_id`, a.`username` FROM `characters` c LEFT JOIN `account` a ON a.`id` = c.`account_id` WHERE c.`id` = ? LIMIT 1',
    [characterId],
  );
  if (!ch) return null;
  const L = MONEYFLOW_LIMITS;
  const window = '`characterID` = ? AND `date` >= NOW() - INTERVAL ? HOUR';
  const moneyGroups = (sign: '>' | '<', order: 'DESC' | 'ASC') =>
    q.query(
      `SELECT LEFT(\`text\`, ${L.reasonLength}) AS \`reason\`, \`isBankTransaction\` AS \`bank\`, SUM(\`amount\`) AS \`total\`, COUNT(*) AS \`n\`, MAX(\`date\`) AS \`last\` FROM \`log_money\` WHERE ${window} AND \`amount\` ${sign} 0 GROUP BY \`reason\`, \`bank\` ORDER BY \`total\` ${order} LIMIT ?`,
      [characterId, hours, L.groups],
    );
  const [totals] = await q.query(
    `SELECT COALESCE(SUM(CASE WHEN \`amount\` > 0 THEN \`amount\` ELSE 0 END), 0) AS \`inSum\`, COALESCE(SUM(CASE WHEN \`amount\` < 0 THEN -\`amount\` ELSE 0 END), 0) AS \`outSum\`, COUNT(*) AS \`n\` FROM \`log_money\` WHERE ${window}`,
    [characterId, hours],
  );
  const incoming = await moneyGroups('>', 'DESC');
  const outgoing = await moneyGroups('<', 'ASC');
  const fraction = await q.query(
    `SELECT \`fractionID\`, LEFT(\`text\`, ${L.reasonLength}) AS \`reason\`, SUM(\`amount\`) AS \`total\`, COUNT(*) AS \`n\`, MAX(\`date\`) AS \`last\` FROM \`log_fraction_money\` WHERE ${window} GROUP BY \`fractionID\`, \`reason\` ORDER BY ABS(SUM(\`amount\`)) DESC LIMIT ?`,
    [characterId, hours, L.groups],
  );
  const business = await q.query(
    `SELECT \`businessID\`, LEFT(\`text\`, ${L.reasonLength}) AS \`reason\`, SUM(\`amount\`) AS \`total\`, COUNT(*) AS \`n\`, MAX(\`dateTime\`) AS \`last\` FROM \`log_business_money\` WHERE \`characterID\` = ? AND \`dateTime\` >= NOW() - INTERVAL ? HOUR GROUP BY \`businessID\`, \`reason\` ORDER BY ABS(SUM(\`amount\`)) DESC LIMIT ?`,
    [characterId, hours, L.groups],
  );
  const inSum = num(totals?.inSum);
  const outSum = num(totals?.outSum);
  return {
    character: { id: num(ch.id), name: nameOf(ch), account: String(ch.username ?? '?'), accountId: num(ch.account_id) },
    hours,
    totals: { in: inSum, out: outSum, net: inSum - outSum, count: num(totals?.n) },
    incoming: groups(incoming, (r) => (num(r.bank) === 1 ? 'Bank' : 'Bar')),
    outgoing: groups(outgoing, (r) => (num(r.bank) === 1 ? 'Bank' : 'Bar')),
    fraction: groups(fraction, (r) => fractionById(num(r.fractionID))?.name ?? `Fraktion ${num(r.fractionID)}`),
    business: groups(business, (r) => `Business ${num(r.businessID)}`),
  };
}

/** Serverweite Top-10 nach Netto-Zuwachs (log_money) */
export async function moneyflowTop(hours: MoneyflowHours): Promise<MoneyflowTopEntry[]> {
  const rows = await db().query(
    'SELECT t.`characterID`, t.`net`, t.`gross`, t.`n`, c.`firstname`, c.`lastname`, a.`username` FROM (' +
      'SELECT `characterID`, SUM(`amount`) AS `net`, SUM(CASE WHEN `amount` > 0 THEN `amount` ELSE 0 END) AS `gross`, COUNT(*) AS `n` FROM `log_money` WHERE `date` >= NOW() - INTERVAL ? HOUR GROUP BY `characterID` ORDER BY `net` DESC LIMIT ?' +
      ') t LEFT JOIN `characters` c ON c.`id` = t.`characterID` LEFT JOIN `account` a ON a.`id` = c.`account_id` ORDER BY t.`net` DESC',
    [hours, MONEYFLOW_LIMITS.top],
  );
  return rows.map((r) => ({ characterId: num(r.characterID), name: nameOf(r), account: String(r.username ?? '?'), net: num(r.net), gross: num(r.gross), count: num(r.n) }));
}

const fullName = (c: Character) => `${c.firstname} ${c.lastname}`;
const send = (p: IvPlayer, what: string, data: unknown) => p.triggerEvent('laptop_support_setData', what, JSON.stringify(data));
/** App und Recht; meldet fehlendes Recht */
function allowed(p: IvPlayer): Character | undefined {
  const c = characterOf(p);
  if (!c || !can(p, SUPPORT_RIGHTS.use)) return undefined;
  if (!can(p, SUPPORT_RIGHTS.moneyflow)) {
    notify(p, 'red', 'Support', 'Keine Berechtigung für die Geldfluss-Auswertung.');
    return undefined;
  }
  return c;
}
const hoursArg = arg.int(1, 72);

export function registerSupportMoneyflow(): void {
  onClient('laptop_support_moneyflow_search', [arg.str(200)] as const, async (p, query) => {
    if (!allowed(p)) return;
    try {
      const r = await searchCharacters(query);
      if ('error' in r) return notify(p, 'red', 'Support', r.error);
      send(p, 'moneyflowSearch', r.hits);
    } catch (e) {
      log.error('Spielersuche fehlgeschlagen', e);
      notify(p, 'red', 'Support', 'Suche fehlgeschlagen.');
    }
  });
  onClient('laptop_support_moneyflow_load', [arg.int(1, 2_147_483_647), hoursArg] as const, async (p, characterId, hours) => {
    const c = allowed(p);
    if (!c) return;
    if (!isMoneyflowHours(hours)) return notify(p, 'red', 'Support', 'Zeitraum 1, 24 oder 72 Stunden.');
    try {
      const r = await moneyflowFor(characterId, hours);
      if (!r) return notify(p, 'red', 'Support', 'Charakter nicht gefunden.');
      logAdmin(p, 'Geldfluss', `${fullName(c)}(${p.accountName ?? ''}) hat den Geldfluss von ${r.character.name}(${r.character.account}, Charakter #${characterId}) der letzten ${hours} h abgerufen.`, false, {
        targetAccount: r.character.accountId || null,
      });
      send(p, 'moneyflow', r);
    } catch (e) {
      log.error(`Geldfluss für Charakter #${characterId} fehlgeschlagen`, e);
      notify(p, 'red', 'Support', 'Auswertung fehlgeschlagen.');
    }
  });
  onClient('laptop_support_moneyflow_top', [hoursArg] as const, async (p, hours) => {
    const c = allowed(p);
    if (!c) return;
    if (!isMoneyflowHours(hours)) return notify(p, 'red', 'Support', 'Zeitraum 1, 24 oder 72 Stunden.');
    try {
      const top = await moneyflowTop(hours);
      logAdmin(p, 'Geldfluss', `${fullName(c)}(${p.accountName ?? ''}) hat die serverweiten Top-${MONEYFLOW_LIMITS.top} Geldzuwächse der letzten ${hours} h abgerufen.`, false);
      send(p, 'moneyflowTop', { hours, top });
    } catch (e) {
      log.error('Top-Geldzuwächse fehlgeschlagen', e);
      notify(p, 'red', 'Support', 'Auswertung fehlgeschlagen.');
    }
  });
}
