/**
 * OPS 3 – letzte Todesursache je Charakter für den Support-Kontext (docs/specs/OPS-betrieb.md).
 *
 * Bewusst ohne Abhängigkeiten (death/index.ts trägt hier ein, ops/support-context.ts liest): log_death hat keinen
 * Index auf characterID – eine Abfrage je Ticket wäre ein Volltabellen-Scan. Nur im Speicher, begrenzt auf
 * MAX_ENTRIES Charaktere (älteste fliegen raus); nach einem Neustart gibt es bis zum nächsten Tod keinen Eintrag.
 */
export interface DeathRecord {
  at: number;
  /** GTA-Waffen-/Ursachen-Hash wie im Tod-Ereignis */
  reason: number;
  /** Name des Täters (Anzeigename) oder '' ohne Täter */
  killer: string;
}

export const MAX_ENTRIES = 5_000;
const deaths = new Map<number, DeathRecord>();

export function rememberDeath(characterId: number, reason: number, killer: string, at = Date.now()): void {
  deaths.delete(characterId);
  deaths.set(characterId, { at, reason: Number(reason) || 0, killer });
  if (deaths.size > MAX_ENTRIES) deaths.delete(deaths.keys().next().value as number);
}

export function lastDeathOf(characterId: number): DeathRecord | undefined {
  return deaths.get(characterId);
}

export function clearDeathsForTests(): void {
  deaths.clear();
}
