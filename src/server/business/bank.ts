import { db } from '../core/db';
import { createLogger } from '../core/logger';

/**
 * Übergangslösung bis ECO-05 (Business-System): BusinessHandler.transaction(title, amount, player).
 * Wie fraction/bank.ts atomar in der Datenbank gebucht, inkl. log_business_money mit neuem Kontostand.
 * ECO-05 ersetzt den Körper durch die Buchung am geladenen Business; die Aufrufer bleiben gleich.
 */
const log = createLogger('business:bank');

export async function businessBankTransaction(businessId: number, title: string, amount: number, characterId = -99): Promise<void> {
  if (!Number.isFinite(amount)) throw new RangeError('Ungültiger Betrag');
  await db().transaction(async (tx) => {
    const res = await tx.execute('UPDATE `business` SET `money` = ROUND(`money` + ?, 2) WHERE `id` = ?', [amount, businessId]);
    if (res.affectedRows === 0) {
      log.warn(`Business ${businessId} nicht gefunden – Buchung ${amount} verworfen`);
      return;
    }
    const [row] = await tx.query<{ money: number }>('SELECT `money` FROM `business` WHERE `id` = ?', [businessId]);
    await tx.execute('INSERT INTO `log_business_money` (`characterID`, `total`, `amount`, `text`, `businessID`) VALUES (?, ?, ?, ?, ?)', [
      characterId,
      Math.round(Number(row?.money ?? 0) * 100) / 100,
      Math.round(amount * 100) / 100,
      title,
      businessId,
    ]);
  });
}
