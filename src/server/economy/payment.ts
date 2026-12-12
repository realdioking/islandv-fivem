import { arg } from '../../shared/validation';
import { characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { roundMoney } from '../../shared/math';

/**
 * ECO-02 Zahlungsauswahl (Objects/PaymentSelection.cs, Handler/Payment, RemoteEvent/Payment/PaymentSelectionEvent.cs).
 * Bar oder Karte; danach läuft die Fortsetzung des aufrufenden Systems.
 *
 * SEC-39: Im Bestand schickte der Server nach der Zahlung ein Client-Event („…_paid“, „shop_buy_complete“ …), das der
 * Client als Remote-Event zurückschickte – jeder konnte diese Events direkt senden und bekam Ware/Tuning ohne Zahlung.
 * Hier ist die Fortsetzung eine Server-Funktion; die „…_paid“-Events sind vom Client nicht erreichbar.
 */
const log = createLogger('payment');
export type PaymentType = 'cash' | 'card';
export type PaidHandler = (c: Character, type: PaymentType) => void | Promise<void>;

interface Pending {
  accountId: number;
  title: string;
  description: string;
  price: number;
  onPaid: PaidHandler;
  expires: number;
}
const pending = new Map<number, Pending>();
let counter = 0;
const TTL_MS = 10 * 60_000;

export function clearPayments(): void {
  pending.clear();
}

/** PaymentSelection.ShowPaymentSelection – öffnet die Auswahl; jede ältere offene Zahlung des Spielers verfällt */
export function requestPayment(c: Character, title: string, description: string, price: number, onPaid: PaidHandler): number {
  if (!Number.isFinite(price) || price < 0) throw new Error(`Ungültiger Preis ${price} für ${title}`);
  for (const [id, x] of pending) if (x.accountId === c.accountId || x.expires < Date.now()) pending.delete(id);
  const transactionId = ++counter;
  pending.set(transactionId, { accountId: c.accountId, title, description, price, onPaid, expires: Date.now() + TTL_MS });
  const p = c.player;
  p.triggerEvent('window_close', '');
  p.triggerEvent(
    'window_show',
    'PaymentSelection',
    JSON.stringify({ transactionId, title, description, price, canPayCash: c.moneyHand >= price, canPayCard: c.moneyBank >= price }),
  );
  p.triggerEvent('mouse_set', true);
  return transactionId;
}

/** paymentSelection_trigger */
export async function settlePayment(c: Character, type: string, transactionId: number): Promise<void> {
  const p = c.player;
  const x = pending.get(transactionId);
  if (!x) return;
  if (x.accountId !== c.accountId) {
    notify(p, 'red', 'Zahlung', 'Ungültige Transaktion!');
    return;
  }
  pending.delete(transactionId);
  if (type === 'cancel' || x.expires < Date.now()) return;
  let method: string;
  if (type === 'cash') {
    if (c.moneyHand < x.price) {
      notify(p, 'red', 'Zahlung', 'Du hast nicht genug Bargeld!');
      return;
    }
    c.handTransaction(x.description, -x.price);
    method = 'Bargeld';
  } else if (type === 'card') {
    if (c.moneyBank < x.price) {
      notify(p, 'red', 'Zahlung', 'Du hast nicht genug Geld auf der Bank!');
      return;
    }
    c.bankTransaction(x.description, -x.price);
    method = 'Karte';
  } else return;
  try {
    await x.onPaid(c, type);
  } catch (e) {
    // Bezahlt, aber die Fortsetzung schlug fehl: Geld zurück, damit niemand ohne Gegenleistung zahlt
    log.error(`Fortsetzung von "${x.title}" fehlgeschlagen – Zahlung wird erstattet`, e);
    if (type === 'cash') c.handTransaction(`Erstattung: ${x.description}`, x.price);
    else c.bankTransaction(`Erstattung: ${x.description}`, x.price);
    notify(p, 'red', 'Zahlung', 'Der Kauf konnte nicht abgeschlossen werden – du hast dein Geld zurückbekommen.');
    return;
  }
  notify(p, 'green', 'Zahlung', `Die Zahlung von $${roundMoney(x.price)} per ${method} war erfolgreich!`);
}

export function registerPayment(): void {
  onClient('paymentSelection_trigger', [arg.str(16), arg.int()] as const, async (p, type, transactionId) => {
    const c = characterOf(p);
    if (c) await settlePayment(c, type, transactionId);
  });
}
