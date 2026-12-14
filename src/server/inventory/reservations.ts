import type { Character } from '../character/character';

/**
 * ECO2 (14.12.2026): Reservierte Taschen-Items (sicherer Tausch, economy/trade.ts). Solange ein Tausch offen ist, sind
 * die angebotenen Stück für den Anbieter gesperrt: nicht benutzen, ablegen, geben oder verschieben (inventory/index.ts,
 * inventory/use/index.ts fragen hier). Eigenes Modul ohne weitere Abhängigkeiten – sonst entstünde ein Importzyklus
 * zwischen Inventar und Tausch. Reserviert wird nur im Speicher; die endgültige Buchung prüft den Bestand erneut.
 */
const reserved = new Map<number, Map<number, number>>();

export const RESERVED_TEXT = 'Dieser Gegenstand ist für einen laufenden Tausch reserviert.';

/** Reservierung eines Charakters ersetzen (leere Liste = aufheben) */
export function setReservation(characterId: number, items: ReadonlyMap<number, number>): void {
  const m = new Map<number, number>();
  for (const [id, n] of items) if (n > 0) m.set(id, n);
  if (m.size === 0) reserved.delete(characterId);
  else reserved.set(characterId, m);
}
export const clearReservation = (characterId: number): void => void reserved.delete(characterId);
export const reservedAmount = (characterId: number, itemId: number): number => reserved.get(characterId)?.get(itemId) ?? 0;

/** Würde das Entnehmen von `amount` Stück aus der Tasche reservierte Stück antasten? */
export function reservationBlocks(c: Character, itemId: number, amount: number): boolean {
  const r = reservedAmount(c.characterId, itemId);
  return r > 0 && c.inv.getItemAmount(itemId) - Math.max(0, amount) < r;
}

/** Tests */
export const resetReservations = (): void => reserved.clear();
