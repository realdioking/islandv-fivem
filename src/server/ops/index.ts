import { registerClientErrors, startClientErrors } from './client-errors';
import { registerEconomyReport, startEconomyReport } from './economy-report';
import { registerSupportContext } from './support-context';

/**
 * OPS – Betriebs-Paket für Betreiber und Team (Betreiberwunsch 13.12.2026, docs/specs/OPS-betrieb.md):
 * 1. Fehlertelemetrie Client/Oberfläche (client-errors.ts, /fehler),
 * 2. Tagesbericht Wirtschaft (economy-report.ts, /wirtschaft),
 * 3. Support-Kontext an Tickets (support-context.ts, Ticketansicht im Support-Laptop).
 */
export function registerOps(): void {
  registerClientErrors();
  registerEconomyReport();
  registerSupportContext();
}

/** Zeitgeber starten (nach dem Laden der Datenbank) */
export function startOps(): void {
  startClientErrors();
  startEconomyReport();
}
