import { characters, type Character } from '../character/character';
import { db, type Queryable } from '../core/db';
import { dbNum as n } from '../core/db-values';
import { logMoney } from '../core/gamelog';
import { createLogger } from '../core/logger';

/**
 * Gesamtprüfung 13.12.2026: Bankgutschrift an einen Charakter, der online ODER offline sein kann – gemeinsamer Baustein
 * (vorher nur in crime/contracts.ts; jetzt auch für den Mechaniker-Anteil der Fahrzeugwartung, vehicles/maintenance.ts).
 *
 * Gebucht wird immer in der DB (`moneyBank = moneyBank + ?`, innerhalb der Transaktion des Aufrufers). Ein geladener
 * Charakter wird nach dem Commit im Speicher nachgezogen (`bankTransaction` – das Speichern schreibt den Kontostand
 * absolut, sonst würde die DB-Buchung überschrieben; bucht zugleich log_money). Ein Offline-Charakter behält die
 * DB-Buchung, log_money wird mit dem neuen Kontostand geschrieben.
 */
const log = createLogger('bank-credit');

export interface BankCredit {
  characterId: number;
  amount: number;
  text: string;
  /** online vor der Transaktion */
  before: Character | undefined;
  total: number;
}

/** geladener Charakter zur Charakter-ID (oder undefined) */
export function loadedCharacterById(characterId: number): Character | undefined {
  for (const c of characters.values()) if (c.loaded && c.characterId === characterId) return c;
  return undefined;
}

/** Gutschrift in der DB innerhalb einer Transaktion; null = nichts gebucht (Betrag ≤ 0 oder Charakter gelöscht) */
export async function creditBankInTx(tx: Queryable, characterId: number, amount: number, text: string): Promise<BankCredit | null> {
  if (!(amount > 0)) return null;
  const before = loadedCharacterById(characterId);
  const res = await tx.execute('UPDATE `characters` SET `moneyBank` = `moneyBank` + ? WHERE `id` = ?', [amount, characterId]);
  if (res.affectedRows === 0) {
    log.warn(`Gutschrift ${amount}$ an Charakter #${characterId} nicht möglich (Charakter gelöscht) – „${text}“`);
    return null;
  }
  const [m] = await tx.query('SELECT `moneyBank` FROM `characters` WHERE `id` = ?', [characterId]);
  return { characterId, amount, text, before, total: n(m?.moneyBank) };
}

/** Nach dem Commit: geladene Konten im Speicher nachziehen, sonst log_money für die Offline-Buchung */
export function applyBankCredits(credits: readonly (BankCredit | null)[]): void {
  for (const x of credits) {
    if (!x) continue;
    const now = loadedCharacterById(x.characterId);
    if (now && now === x.before) now.bankTransaction(x.text, x.amount);
    else {
      if (now || x.before) log.warn(`Charakter #${x.characterId} hat sich während der Gutschrift ein-/ausgeloggt – ${x.amount}$ sind in der DB gebucht, bitte Kontostand prüfen`);
      logMoney(x.characterId, x.total, x.amount, x.text, true);
    }
  }
}

/** Einzelne Gutschrift in eigener Transaktion (online oder offline); liefert, ob gebucht wurde */
export async function creditBank(characterId: number, amount: number, text: string): Promise<BankCredit | null> {
  const credit = await db().transaction((tx) => creditBankInTx(tx, characterId, amount, text));
  applyBankCredits([credit]);
  return credit;
}
