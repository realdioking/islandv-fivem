import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { defineSetting } from '../core/server-settings';
import { roundMoney } from '../../shared/math';

/**
 * Einzige Stelle, die Fraktionsgeld bucht (Phase 1c: vorher buchten `fraction/core.ts` und diese Datei getrennt).
 * Atomar in der Datenbank (`money = ROUND(money + ?)`, ganze Dollar wie roundMoney) und danach das geladene Fraktionsobjekt nachziehen (FRA-01).
 * Der Bestand hielt das Geld nur im Speicher und schrieb den absoluten Betrag zurück.
 *
 * Das Nachziehen meldet `fraction/core.ts` per `setFractionMoneyMirror` an – so hängt diese Datei nicht von core ab
 * (löst den Import-Zyklus fraction/bank → fraction/core → housing/houses → vehicles/garage → fraction/bank).
 */
const log = createLogger('fraction:bank');

let mirror: ((fractionId: number, amount: number) => void) | undefined;
export function setFractionMoneyMirror(fn: (fractionId: number, amount: number) => void): void {
  mirror = fn;
}

/** Bucht den Betrag; false, wenn es die Fraktion nicht gibt */
export async function bookFractionMoney(fractionId: number, amount: number): Promise<boolean> {
  if (!Number.isFinite(amount)) throw new RangeError('Ungültiger Betrag');
  amount = roundMoney(amount);
  const res = await db().execute('UPDATE `fraction` SET `money` = ROUND(`money` + ?) WHERE `id` = ?', [amount, fractionId]);
  if (res.affectedRows === 0) return false;
  mirror?.(fractionId, amount);
  return true;
}

/**
 * Abbuchung nur bei Deckung, atomar in einer Anweisung (Audit 12.12.2026). Vorher prüften Aufrufer den Kontostand und
 * buchten nach einem await ab – zwei gleichzeitige Käufe konnten das Fraktionskonto ins Minus ziehen.
 */
export async function debitFractionMoneyIfCovered(fractionId: number, amount: number): Promise<boolean> {
  if (!Number.isFinite(amount) || amount < 0) throw new RangeError('Ungültiger Betrag');
  amount = roundMoney(amount);
  const res = await db().execute('UPDATE `fraction` SET `money` = ROUND(`money` - ?) WHERE `id` = ? AND `money` >= ?', [amount, fractionId, amount]);
  if (res.affectedRows === 0) return false;
  mirror?.(fractionId, -amount);
  return true;
}

/** FractionHandler.bankTransaction(amount) – ohne Eintrag in log_fraction_money (wie im Bestand) */
export async function fractionBankTransaction(fractionId: number, amount: number): Promise<void> {
  if (!(await bookFractionMoney(fractionId, amount))) log.warn(`Fraktion ${fractionId} nicht gefunden – Buchung ${amount} verworfen`);
}

/* ---------- Abhebe-Limits (Betreiberwunsch 12.12.2026, „setzen wir um“) ---------- */

/**
 * Abheben dürfen nur Leitungsränge (10–12, siehe fraction/core.ts bankWithdraw; FRAKRECHTE 16.12.2026: Recht bankWithdraw,
 * auch unterhalb von Rang 10 vergebbar – dann mit dem Limit von Rang 10). Je Rang gilt ein Tageslimit pro
 * Mitglied, ingame änderbar unter /settings (Kategorie „Fraktionsbank“); 0 = ohne Limit (Standard für Rang 12).
 * Der Zähler braucht keine eigene Tabelle: Er summiert die Abhebungen des Charakters in `log_fraction_money` seit
 * Tagesbeginn (CURDATE() der Datenbank). Abhebungen ab einer Schwelle werden der Fraktionsleitung gemeldet.
 */
const BANK_CATEGORY = 'Fraktionsbank';
/** Text-Endung der Abhebungen in log_fraction_money – daran erkennt die Tagessumme die Abhebungen */
export const WITHDRAW_LOG_SUFFIX = ' hat Geld abgehoben';
export const WITHDRAW_MIN_RANK = 10;
export const WITHDRAW_MAX_RANK = 12;

const limitSetting = (rank: number, def: number, hint: string) =>
  defineSetting({ key: `fractionBank.dailyLimitRank${rank}`, label: `Tageslimit Abheben Rang ${rank} ($)`, category: BANK_CATEGORY, hint, type: 'int', default: def, min: 0, max: 1_000_000_000 });
const DAILY_LIMIT: Record<number, { get(): number }> = {
  10: limitSetting(10, 50_000, 'Je Mitglied und Kalendertag; 0 = ohne Limit'),
  11: limitSetting(11, 150_000, 'Je Mitglied und Kalendertag; 0 = ohne Limit'),
  12: limitSetting(12, 0, 'Höchster Rang (Leitung); 0 = ohne Limit'),
};
const REPORT_FROM = defineSetting({
  key: 'fractionBank.reportFrom',
  label: 'Abhebung der Leitung melden ab ($)',
  category: BANK_CATEGORY,
  hint: 'Online-Mitglieder ab dem Melde-Rang erhalten eine Nachricht; 0 = nie',
  type: 'int',
  default: 25_000,
  min: 0,
  max: 1_000_000_000,
});
const REPORT_RANK = defineSetting({ key: 'fractionBank.reportToRank', label: 'Meldung über Abhebungen an Mitglieder ab Rang', category: BANK_CATEGORY, type: 'int', default: 11, min: WITHDRAW_MIN_RANK, max: WITHDRAW_MAX_RANK });

/**
 * Tageslimit für einen Rang; 0 = ohne Limit. Ränge über 12 wie 12, darunter wie 10.
 * FRAKRECHTE 16.12.2026: Abheben ist jetzt das Recht bankWithdraw (Vorgabe Rang 10, fraction/economy-rights.ts). Wer es
 * unterhalb von Rang 10 per Einzelrecht oder abgesenkter Fraktions-Schwelle hat, bekommt bewusst das Limit von Rang 10.
 */
export function dailyWithdrawLimit(rank: number): number {
  const r = Math.min(WITHDRAW_MAX_RANK, Math.max(WITHDRAW_MIN_RANK, Math.trunc(rank)));
  return DAILY_LIMIT[r]!.get();
}
/** Ab diesem Betrag wird eine Abhebung gemeldet; 0 = nie */
export const withdrawReportThreshold = (): number => REPORT_FROM.get();
export const withdrawReportRank = (): number => REPORT_RANK.get();

/** Summe der heutigen Abhebungen eines Charakters bei seiner Fraktion (positiver Betrag) */
export async function withdrawnToday(q: Queryable, fractionId: number, characterId: number): Promise<number> {
  const rows = await q.query<{ total: unknown }>(
    'SELECT COALESCE(SUM(-`amount`), 0) AS `total` FROM `log_fraction_money` WHERE `characterID` = ? AND `fractionID` = ? AND `amount` < 0 AND `text` LIKE ? AND `date` >= CURDATE()',
    [characterId, fractionId, `%${WITHDRAW_LOG_SUFFIX}`],
  );
  const total = Number(rows[0]?.total ?? 0);
  return Number.isFinite(total) && total > 0 ? roundMoney(total) : 0;
}
