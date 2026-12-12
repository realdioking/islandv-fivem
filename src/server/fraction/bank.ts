import { db } from '../core/db';
import { createLogger } from '../core/logger';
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
