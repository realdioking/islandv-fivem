import { createLogger } from '../core/logger';
import { registerClientErrors, startClientErrors } from './client-errors';
import { registerConsistency, startConsistency } from './consistency';
import { registerEconomyReport, startEconomyReport } from './economy-report';
import { startHeartbeat } from './heartbeat';
import { registerMaintenance, startMaintenance } from './maintenance';
import { registerSupportContext } from './support-context';

/**
 * OPS – Betriebs-Paket für Betreiber und Team (Betreiberwunsch 13.12.2026, docs/specs/OPS-betrieb.md):
 * 1. Fehlertelemetrie Client/Oberfläche (client-errors.ts, /fehler),
 * 2. Tagesbericht Wirtschaft (economy-report.ts, /wirtschaft),
 * 3. Support-Kontext an Tickets (support-context.ts, Ticketansicht im Support-Laptop).
 *
 * OPS2 (Betreiberwunsch 14.12.2026, docs/specs/OPS2-betrieb2.md):
 * 4. Nächtlicher Konsistenz-Check mit Bereinigung per Befehl (consistency.ts, /konsistenz),
 * 5. Dupe-Frühwarnung im Tagesbericht (item-anomalies.ts; Item-Fluss im Support-Laptop: laptop/support-itemflow.ts),
 * 6. Wartungsmodus (maintenance.ts, /wartung, Schalter in /settings, Prüfung in auth/connect.ts),
 * 7. Ausgehender Heartbeat an einen Überwachungsdienst (heartbeat.ts, Convar islandv_heartbeat_url).
 */
const log = createLogger('ops');

export function registerOps(): void {
  registerClientErrors();
  registerEconomyReport();
  registerSupportContext();
  registerConsistency();
  registerMaintenance();
}

/** Zeitgeber starten (nach dem Laden der Datenbank) */
export function startOps(): void {
  startClientErrors();
  startEconomyReport();
  startConsistency();
  startHeartbeat();
  // Wartungszustand lesen; ein Fehler legt nur die Fortsetzung einer Ankündigung still (Schalter gilt weiter)
  startMaintenance().catch((e: unknown) => log.error('Wartungszustand konnte nicht geladen werden', e));
}
