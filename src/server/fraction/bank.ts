import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { mirrorFractionMoney } from './core';

/**
 * FractionHandler.bankTransaction(amount): atomar in der Datenbank buchen und das geladene Fraktionsobjekt (FRA-01)
 * nachziehen. Der Bestand hielt das Geld nur im Speicher und schrieb den absoluten Betrag zurück.
 */
const log = createLogger('fraction:bank');

export async function fractionBankTransaction(fractionId: number, amount: number): Promise<void> {
  if (!Number.isFinite(amount)) throw new RangeError('Ungültiger Betrag');
  const res = await db().execute('UPDATE `fraction` SET `money` = ROUND(`money` + ?, 2) WHERE `id` = ?', [amount, fractionId]);
  if (res.affectedRows > 0) mirrorFractionMoney(fractionId, amount);
  if (res.affectedRows === 0) log.warn(`Fraktion ${fractionId} nicht gefunden – Buchung ${amount} verworfen`);
}
