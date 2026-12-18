// TZ 17.12.2026: Zeitzone vor allem anderen setzen (islandv_timezone, Standard Europe/Berlin) – bleibt der erste Import.
import './core/timezone-init';
// Danach das Manifest: es lädt alle Module in der bisherigen Reihenfolge (siehe Kopf von modules.ts).
import { LOAD_STEPS, REGISTER_STEPS, START_STEPS } from './modules';
import { runBackup } from './core/backup';
import { loadConfig } from './core/config';
import { Database, setDb } from './core/db';
import { clearPlayerEventState } from './core/events';
import { createLogger, setDebug } from './core/logger';
import { runMigrations } from './core/migrations';
import { runPendingErasures } from './admin/privacy';
import { runLoadSteps, runRegisterSteps, runStartSteps } from './core/modules';
import { announceTuning, quickTest } from './core/tuning';
import { players } from './core/player';
import { MIGRATIONS } from './migrations';
import { registerConnectionChecks } from './auth/connect';
import { world } from './core/world';
import { appliedTimezone, sqlOffset } from './core/timezone';

/**
 * Einstieg der Serverressource (Ersatz für Main.OnResourceStart).
 *
 * Architektur-Review 14.12.2026 (Schwäche 4): Die Systeme stehen nicht mehr als Handliste hier, sondern als Einträge im
 * Modul-Manifest src/server/modules.ts (Ablauf und Typen: core/modules.ts). Reihenfolge und Fehlerbehandlung sind
 * unverändert gegenüber Commit 30f2db9 (Nachweis: tests/server-modules.test.ts gegen tests/support/startup-order-30f2db9.json).
 * Ablauf: Konfiguration → DB → Migrationen → LOAD_STEPS → REGISTER_STEPS → playerJoining/playerDropped → world.ready →
 * START_STEPS → Tuning-Hinweis → Startmeldung.
 */
const log = createLogger('main');

/**
 * Alle Systeme registrieren (Events, Befehle, Hooks, Timer). Eigene Funktion, damit ein Test den vollständigen
 * Satz ohne Datenbank durchlaufen kann (Doppelregistrierungen, Event-Abdeckung).
 */
export function registerSystems(): void {
  // Systeme zuerst registrieren: ihre playerDropped-Handler laufen vor dem Entfernen aus dem Register.
  runRegisterSteps(REGISTER_STEPS);
}

async function start(): Promise<void> {
  const config = loadConfig();
  setDebug(config.debug);
  log.info('IslandV wird gestartet …');
  const tz = appliedTimezone();
  if (tz && !tz.ok) log.warn(`Zeitzone „${tz.zone}“ (islandv_timezone) ist ungültig – Systemzeitzone bleibt`);
  else if (tz) log.info(`Zeitzone ${tz.zone} (${sqlOffset()}), Serverzeit ${new Date().toTimeString().slice(0, 5)}`);

  const db = Database.connect(config.mysqlUrl, 'islandv_gameserver');
  setDb(db);
  const applied = await runMigrations(db, MIGRATIONS, GetConvar('islandv_migrate_structural', 'false') === 'true', () => runBackup(new Date(), 'vor-migration'));
  log.info(applied.length ? `Migrationen angewendet: ${applied.join(', ')}` : 'Datenbankschema aktuell');
  // PRIVACY 18.12.2026: offene Löschaufträge (DSGVO Art. 17) ausführen, solange die Welt noch nicht im Speicher ist
  try {
    const erased = await runPendingErasures(db);
    if (erased) log.info(`Löschaufträge ausgeführt: ${erased}`);
  } catch (e) {
    log.error('Löschaufträge konnten nicht ausgeführt werden', e);
  }

  // Lader (Bestand: Load-Ordner) – vor den Verbindungen, Spieler brauchen die Daten. Reihenfolge, fatal/optional: modules.ts
  await runLoadSteps(LOAD_STEPS, db, log);

  registerSystems();

  on('playerJoining', () => {
    players.get(source);
  });
  on('playerDropped', () => {
    const p = players.remove(source);
    if (p) clearPlayerEventState(p);
  });

  world.ready = true;
  // CORE-04-Sicherung, Log-Aufbewahrung, Monitoring, OPS – START_STEPS in modules.ts
  runStartSteps(START_STEPS);
  announceTuning();
  log.info(`IslandV gestartet (${config.testServer ? (quickTest() ? 'Testmodus, Schnellmodus' : 'Testmodus') : 'Livemodus'})`);
}

// Verbindungsprüfung sofort registrieren; bis Datenbank und Migrationen bereit sind, wird abgewiesen.
registerConnectionChecks();

/**
 * 13.12.2026 – Auffangnetz für Promise-Ablehnungen ohne catch (z. B. `void asyncFn()` mit DB-Fehler): bisher gingen sie still
 * verloren bzw. landeten ohne Bereich in der Konsole. Jetzt mit Stacktrace im Log; der Server läuft weiter. Kein Ersatz für
 * Fehlerbehandlung am Aufrufer – jeder Eintrag hier ist ein Fehler, der dort behoben werden sollte.
 */
process.on('unhandledRejection', (reason) => {
  log.error('Unbehandelte Promise-Ablehnung', reason instanceof Error ? reason.stack ?? reason : reason);
});

on('onResourceStart', (name: string) => {
  if (name !== GetCurrentResourceName()) return;
  start().catch((e) => {
    log.error('Start fehlgeschlagen – Ressource wird nicht betrieben', e);
  });
});
