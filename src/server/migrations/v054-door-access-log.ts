import type { Migration } from '../core/migrations';

/**
 * V054 (13.12.2026): Zugangsprotokoll für Fraktionstüren und Fraktions-Jumppoints (world/door-access-log.ts).
 * Nur neue Tabelle – vorhandene Daten bleiben unberührt. Aufbewahrung 30 Tage (core/log-retention.ts, Kategorie support).
 * Index (fraction_id, created_at) für /tuerlog (neueste Einträge einer Fraktion), created_at für die Log-Aufbewahrung.
 */
const v054: Migration = {
  version: 54,
  name: 'door_access_log',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`log_door_access\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`fraction_id\` INT NOT NULL COMMENT 'Fraktion, der die Tür gehört',
      \`kind\` VARCHAR(16) NOT NULL COMMENT 'door, jumppoint',
      \`target_id\` INT NOT NULL COMMENT 'doors.id bzw. jumppoint.id',
      \`target_name\` VARCHAR(64) NOT NULL DEFAULT '',
      \`action\` VARCHAR(16) NOT NULL COMMENT 'lock, unlock',
      \`character_id\` INT NOT NULL,
      \`character_name\` VARCHAR(64) NOT NULL DEFAULT '',
      \`account_id\` INT NOT NULL,
      \`admin_duty\` TINYINT(1) NOT NULL DEFAULT 0,
      PRIMARY KEY (\`id\`),
      KEY \`idx_door_access_fraction_created\` (\`fraction_id\`, \`created_at\`),
      KEY \`idx_door_access_created\` (\`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const DOOR_ACCESS_MIGRATIONS: readonly Migration[] = [v054];
