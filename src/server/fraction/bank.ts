import { db } from '../core/db';
import { createLogger } from '../core/logger';

/**
 * Übergangslösung bis FRA-01 (Fraktionskern, Welle 6): FractionHandler.bankTransaction(amount).
 * Der Bestand hielt das Fraktionsgeld im Speicher und schrieb den absoluten Betrag zurück.
 * Bis der Fraktionskern portiert ist, wird atomar in der Datenbank gebucht. FRA-01 ersetzt diese
 * Funktion durch die Buchung am geladenen Fraktionsobjekt (Aufrufer bleiben unverändert).
 */
const log = createLogger('fraction:bank');

export async function fractionBankTransaction(fractionId: number, amount: number): Promise<void> {
  if (!Number.isFinite(amount)) throw new RangeError('Ungültiger Betrag');
  const res = await db().execute('UPDATE `fraction` SET `money` = ROUND(`money` + ?, 2) WHERE `id` = ?', [amount, fractionId]);
  if (res.affectedRows === 0) log.warn(`Fraktion ${fractionId} nicht gefunden – Buchung ${amount} verworfen`);
}
