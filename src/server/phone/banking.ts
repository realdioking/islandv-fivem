import { roundMoney } from '../../shared/math';
import { tryParseAmount } from '../../shared/validation';
import { characters, type Character } from '../character/character';
import { notify } from '../core/notify';
import { hasPhone } from './data';

/**
 * Handy-Banking: Überweisung an andere Spieler (neue Funktion, Betreiberwunsch 12.12.2026; im Original gab es
 * Überweisungen nur am Geldautomaten). Ziel ist die Kontonummer eines eingeloggten Charakters – wie am ATM.
 * Gebühr 1 % der Summe (kaufmännisch gerundet), zusätzlich abgebucht; Betrag 1.000–1.000.000 $.
 * Alle Prüfungen serverseitig; der Client schickt nur Kontonummer und Betrag.
 */
export const TRANSFER_MIN = 1_000;
export const TRANSFER_MAX = 1_000_000;
export const TRANSFER_FEE_RATE = 0.01;

export const transferFee = (amount: number): number => roundMoney(amount * TRANSFER_FEE_RATE);

export function bankData(c: Character): string {
  return JSON.stringify({
    bankID: c.bankId,
    bankMoney: c.moneyBank,
    history: c.atmHistory.map(({ amount, time, title }) => ({ amount, time, title })),
    transfer: { min: TRANSFER_MIN, max: TRANSFER_MAX, feeRate: TRANSFER_FEE_RATE },
  });
}

/** Führt die Überweisung aus; Rückgabe: Erfolg (für die Rückmeldung an die App) */
export function phoneTransfer(c: Character, bankId: string, value: unknown): boolean {
  const p = c.player;
  const title = 'Banking';
  if (!hasPhone(c) || c.flightMode) return false;
  if (c.dead || c.cuffed || c.policeCuffed) return false;
  const amount = tryParseAmount(value, { min: TRANSFER_MIN, minInclusive: true, max: TRANSFER_MAX, integer: true });
  if (amount === null) {
    notify(p, 'red', title, `Überweisungen sind von ${TRANSFER_MIN.toLocaleString('de-DE')} $ bis ${TRANSFER_MAX.toLocaleString('de-DE')} $ möglich (ganze Dollar).`);
    return false;
  }
  const target = bankId.trim();
  if (target === '' || target === c.bankId) {
    notify(p, 'red', title, 'Bitte eine fremde Kontonummer angeben.');
    return false;
  }
  const fee = transferFee(amount);
  if (c.moneyBank < amount + fee) {
    notify(p, 'red', title, `Nicht genug Guthaben – benötigt werden ${(amount + fee).toLocaleString('de-DE')} $ inkl. ${fee.toLocaleString('de-DE')} $ Gebühr.`);
    return false;
  }
  const to = [...characters.values()].find((o) => o.bankId === target && o !== c);
  if (!to) {
    notify(p, 'red', title, 'Das Konto wurde nicht gefunden oder der Inhaber ist nicht erreichbar!');
    return false;
  }
  c.bankTransaction(`Überweisung an Konto ${target}`, -amount);
  c.bankTransaction('Überweisungsgebühr (1 %)', -fee);
  to.bankTransaction(`Überweisung von Konto ${c.bankId}`, amount);
  notify(p, 'green', title, `Du hast ${amount.toLocaleString('de-DE')} $ überwiesen (Gebühr ${fee.toLocaleString('de-DE')} $).`);
  notify(to.player, 'green', title, `Eingang: ${amount.toLocaleString('de-DE')} $ von Konto ${c.bankId}.`);
  return true;
}
