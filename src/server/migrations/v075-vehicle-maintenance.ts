import type { Migration } from '../core/migrations';

/**
 * V075 (13.12.2026, Betreiberwunsch): Fahrzeugwartung „light“ – Ölwechsel und Reifen (vehicles/maintenance.ts,
 * docs/specs/MAINT-fahrzeugwartung.md).
 *
 * - vehicle_maintenance: je Fahrzeug (character_vehicles.id) der Kilometerstand der letzten Wartung je Art und der
 *   Zeitpunkt. Fällig = aktueller Kilometerstand − letzte Wartung ≥ Intervall (Einstellung).
 * - Startwerte: alle vorhandenen Fahrzeuge bekommen „zuletzt gewartet“ = aktueller Kilometerstand (INSERT IGNORE …
 *   SELECT), damit kein Bestandsfahrzeug sofort überfällig ist. Später gekaufte Fahrzeuge legt der Server beim ersten
 *   Zugriff ebenso mit ihrem Kilometerstand an.
 * - log_vehicle_maintenance: Protokoll jeder bezahlten Wartung (Art, Weg, Kilometerstand, Preis, Zahler, Mechaniker,
 *   Firma) – nachvollziehbare Geldflüsse. Indizes für Fahrzeughistorie und Datumsabfragen.
 * Kein Fremdschlüssel auf `character_vehicles` (wie die übrigen Zusatztabellen); verwaiste Zeilen gelöschter Fahrzeuge
 * sind harmlos. Rein additiv und wiederholbar (IF NOT EXISTS / INSERT IGNORE).
 */
const v075: Migration = {
  version: 75,
  name: 'vehicle_maintenance',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`vehicle_maintenance\` (
      \`vehicle_id\` INT UNSIGNED NOT NULL COMMENT 'character_vehicles.id',
      \`oil_km\` DOUBLE(12,3) NOT NULL DEFAULT 0 COMMENT 'Kilometerstand beim letzten Ölwechsel',
      \`tyres_km\` DOUBLE(12,3) NOT NULL DEFAULT 0 COMMENT 'Kilometerstand beim letzten Reifenwechsel',
      \`oil_at\` DATETIME NULL DEFAULT NULL,
      \`tyres_at\` DATETIME NULL DEFAULT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`vehicle_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`log_vehicle_maintenance\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`vehicle_id\` INT UNSIGNED NOT NULL,
      \`kind\` ENUM('oil','tyres') NOT NULL,
      \`mode\` ENUM('mechanic','self') NOT NULL,
      \`km\` DOUBLE(12,3) NOT NULL,
      \`price\` INT NOT NULL,
      \`payer_character_id\` INT NOT NULL,
      \`mechanic_character_id\` INT NULL DEFAULT NULL,
      \`business_id\` INT NULL DEFAULT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_maint_vehicle\` (\`vehicle_id\`, \`created_at\`),
      KEY \`idx_maint_created\` (\`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    if (await ctx.tableExists('character_vehicles')) {
      await ctx.db.execute('INSERT IGNORE INTO `vehicle_maintenance` (`vehicle_id`, `oil_km`, `tyres_km`) SELECT `id`, `km`, `km` FROM `character_vehicles`');
      ctx.log('vehicle_maintenance: Startwerte = aktueller Kilometerstand aller vorhandenen Fahrzeuge');
    }
  },
};

export const VEHICLE_MAINTENANCE_MIGRATIONS: readonly Migration[] = [v075];
