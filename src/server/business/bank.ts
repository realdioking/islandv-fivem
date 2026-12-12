import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { roundMoney } from '../../shared/math';

/**
 * Übergangslösung bis ECO-05 (Business-System): BusinessHandler.transaction(title, amount, player).
 * Wie fraction/bank.ts atomar in der Datenbank gebucht, inkl. log_business_money mit neuem Kontostand.
 * ECO-05 ersetzt den Körper durch die Buchung am geladenen Business; die Aufrufer bleiben gleich.
 */
const log = createLogger('business:bank');

/** Gutschrift/Buchung; false = Business existiert nicht (mehr), nichts gebucht (Aufrufer muss ggf. erstatten) */
export async function businessBankTransaction(businessId: number, title: string, amount: number, characterId = -99): Promise<boolean> {
  if (!Number.isFinite(amount)) throw new RangeError('Ungültiger Betrag');
  amount = roundMoney(amount);
  let booked = false;
  await db().transaction(async (tx) => {
    const res = await tx.execute('UPDATE `business` SET `money` = ROUND(`money` + ?) WHERE `id` = ?', [amount, businessId]);
    if (res.affectedRows === 0) {
      log.warn(`Business ${businessId} nicht gefunden – Buchung ${amount} verworfen`);
      return;
    }
    booked = true;
    const [row] = await tx.query<{ money: number }>('SELECT `money` FROM `business` WHERE `id` = ?', [businessId]);
    await tx.execute('INSERT INTO `log_business_money` (`characterID`, `total`, `amount`, `text`, `businessID`) VALUES (?, ?, ?, ?, ?)', [
      characterId,
      roundMoney(Number(row?.money ?? 0)),
      amount,
      title,
      businessId,
    ]);
  });
  return booked;
}

/** Abbuchung nur bei Deckung (atomar). false = nicht genug Geld oder Business fehlt. */
export async function businessBankDebit(businessId: number, title: string, amount: number, characterId = -99): Promise<boolean> {
  if (!Number.isFinite(amount) || amount <= 0) throw new RangeError('Ungültiger Betrag');
  amount = roundMoney(amount);
  if (amount <= 0) return true; // unter 0,50 $: nichts abzubuchen
  let ok = false;
  await db().transaction(async (tx) => {
    const res = await tx.execute('UPDATE `business` SET `money` = ROUND(`money` - ?) WHERE `id` = ? AND `money` >= ?', [amount, businessId, amount]);
    if (res.affectedRows === 0) return;
    ok = true;
    const [row] = await tx.query<{ money: number }>('SELECT `money` FROM `business` WHERE `id` = ?', [businessId]);
    await tx.execute('INSERT INTO `log_business_money` (`characterID`, `total`, `amount`, `text`, `businessID`) VALUES (?, ?, ?, ?, ?)', [
      characterId,
      roundMoney(Number(row?.money ?? 0)),
      -amount,
      title,
      businessId,
    ]);
  });
  return ok;
}

export async function businessInfo(businessId: number): Promise<{ id: number; name: string; money: number; ownHouse: boolean } | undefined> {
  if (businessId <= 0) return undefined;
  const [r] = await db().query('SELECT `id`, `name`, `money`, `ownHouse` FROM `business` WHERE `id` = ? LIMIT 1', [businessId]);
  return r ? { id: Number(r.id), name: String(r.name ?? ''), money: Number(r.money ?? 0), ownHouse: Number(r.ownHouse) === 1 } : undefined;
}
