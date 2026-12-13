import type { Migration } from '../core/migrations';

/**
 * V056 (13.12.2026): Boombox-Senderliste (OPEN-W4, world/boombox.ts).
 * Vom Admin gepflegte Stream-Sender (/boomboxsender), Spieler wählen an der Boombox nur aus dieser Liste – keine
 * frei eingebbaren URLs (Datenschutz: Spieler-IPs gingen sonst an beliebige fremde Server).
 * Entfernen ist weich (removed_at/removed_by), damit Name und URL für das Admin-Log nachvollziehbar bleiben.
 */
const v056: Migration = {
  version: 56,
  name: 'boombox_stations',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`boombox_station\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`name\` VARCHAR(32) NOT NULL,
      \`url\` VARCHAR(500) NOT NULL COMMENT 'nur https',
      \`created_by\` INT NOT NULL DEFAULT -1 COMMENT 'account.id des Admins',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`removed_by\` INT NULL DEFAULT NULL,
      \`removed_at\` DATETIME NULL DEFAULT NULL COMMENT 'NULL = aktiv',
      PRIMARY KEY (\`id\`),
      KEY \`idx_boombox_station_active\` (\`removed_at\`, \`id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const BOOMBOX_MIGRATIONS: readonly Migration[] = [v056];
