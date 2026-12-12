import { roundMoney } from '../../shared/math';
import { tryParseAmount } from '../../shared/validation';
import { characters, type Character } from '../character/character';
import { notify } from '../core/notify';
import { hasPhone } from './data';

/**
 * Handy-Banking: Überweisung an andere Spieler (neue Funktion, Betreiberwunsch 12.12.2026; im Original gab es
 * Überweisungen nur am Geldautomaten). Ziel ist ein eingeloggter Charakter, angegeben mit Vor- und Nachname
 * (Betreiberwunsch 12.12.2026; vorher Kontonummer wie am ATM). Gleichnamige Charaktere online → keine Überweisung.
 * Gebühr 1 % der Summe (kaufmännisch gerundet), zusätzlich abgebucht; Betrag 1.000–1.000.000 $.
 * Alle Prüfungen serverseitig; der Client schickt nur Name und Betrag.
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
export function phoneTransfer(c: Character, recipientName: string, value: unknown): boolean {
  const p = c.player;
  const title = 'Banking';
  if (!hasPhone(c) || c.flightMode) return false;
  if (c.dead || c.cuffed || c.policeCuffed) return false;
  const amount = tryParseAmount(value, { min: TRANSFER_MIN, minInclusive: true, max: TRANSFER_MAX, integer: true });
  if (amount === null) {
    notify(p, 'red', title, `Überweisungen sind von ${TRANSFER_MIN.toLocaleString('de-DE')} $ bis ${TRANSFER_MAX.toLocaleString('de-DE')} $ möglich (ganze Dollar).`);
    return false;
  }
  const wanted = recipientName.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!wanted.includes(' ')) {
    notify(p, 'red', title, 'Bitte Vor- und Nachname des Empfängers angeben.');
    return false;
  }
  if (wanted === `${c.firstname} ${c.lastname}`.toLowerCase()) {
    notify(p, 'red', title, 'Du kannst nicht an dich selbst überweisen.');
    return false;
  }
  const fee = transferFee(amount);
  if (c.moneyBank < amount + fee) {
    notify(p, 'red', title, `Nicht genug Guthaben – benötigt werden ${(amount + fee).toLocaleString('de-DE')} $ inkl. ${fee.toLocaleString('de-DE')} $ Gebühr.`);
    return false;
  }
  const matches = [...characters.values()].filter((o) => o !== c && o.loaded && `${o.firstname} ${o.lastname}`.toLowerCase() === wanted);
  if (matches.length === 0) {
    notify(p, 'red', title, 'Der Empfänger wurde nicht gefunden oder ist nicht erreichbar!');
    return false;
  }
  if (matches.length > 1) {
    notify(p, 'red', title, 'Der Name ist nicht eindeutig – Überweisung bitte am Geldautomaten per Kontonummer.');
    return false;
  }
  const to = matches[0]!;
  const toName = `${to.firstname} ${to.lastname}`;
  c.bankTransaction(`Überweisung an ${toName}`, -amount);
  c.bankTransaction('Überweisungsgebühr (1 %)', -fee);
  to.bankTransaction(`Überweisung von ${c.firstname} ${c.lastname}`, amount);
  notify(p, 'green', title, `Du hast ${toName} ${amount.toLocaleString('de-DE')} $ überwiesen (Gebühr ${fee.toLocaleString('de-DE')} $).`);
  notify(to.player, 'green', title, `Eingang: ${amount.toLocaleString('de-DE')} $ von ${c.firstname} ${c.lastname}.`);
  return true;
}
