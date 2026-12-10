import { loadConfig } from './core/config';
import { Database, setDb } from './core/db';
import { clearPlayerEventState } from './core/events';
import { createLogger, setDebug } from './core/logger';
import { runMigrations } from './core/migrations';
import { players } from './core/player';
import { MIGRATIONS } from './migrations';

/**
 * Einstieg der Serverressource (Ersatz für Main.OnResourceStart).
 * Systeme werden in Phase 3 welleweise hier registriert (siehe MIGRATION_PLAN).
 */
const log = createLogger('main');

async function start(): Promise<void> {
  const config = loadConfig();
  setDebug(config.debug);
  log.info('IslandV wird gestartet …');

  const db = Database.connect(config.mysqlUrl, 'islandv_gameserver');
  setDb(db);
  const applied = await runMigrations(db, MIGRATIONS, GetConvar('islandv_migrate_structural', 'false') === 'true');
  log.info(applied.length ? `Migrationen angewendet: ${applied.join(', ')}` : 'Datenbankschema aktuell');

  on('playerJoining', () => {
    players.get(source);
  });
  on('playerDropped', () => {
    const p = players.remove(source);
    if (p) clearPlayerEventState(p);
  });

  log.info(`IslandV gestartet (${config.testServer ? 'Testmodus' : 'Livemodus'})`);
}

on('onResourceStart', (name: string) => {
  if (name !== GetCurrentResourceName()) return;
  start().catch((e) => {
    log.error('Start fehlgeschlagen – Ressource wird nicht betrieben', e);
  });
});
