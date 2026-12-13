import type { Migration } from '../core/migrations';

/**
 * V069 (13.12.2026, Betreiberwunsch): Saison- und Event-Kalender (events/calendar.ts, docs/specs/CAL-kalender.md).
 *
 * - calendar_entries: Termine (einmalig / wöchentlich), optionaler Ort mit Koordinaten (Blip zur Event-Zeit), optionaler
 *   Effekt aus der festen Liste (none, double_payday, event_mode, job_bonus). Soft Delete über deleted_at/deleted_by –
 *   gelöschte Termine bleiben nachvollziehbar. Index (deleted_at, recurrence, ends_at) für das Laden beim Start.
 * - calendar_seasons: Saison (Name, erster und letzter Tag), ebenfalls Soft Delete.
 * - character_calendar_settings: Erinnerung je Charakter (an/aus, Minuten vorher).
 * created_by/updated_by/deleted_by = Charakter-ID des Bearbeiters (Admin-Log enthält zusätzlich den Account).
 * Kein Fremdschlüssel auf `characters` (wie die übrigen character_*-Tabellen des Bestands). Rein additiv.
 */
const v069: Migration = {
  version: 69,
  name: 'calendar',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`calendar_entries\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`title\` VARCHAR(64) NOT NULL,
      \`description\` VARCHAR(500) NOT NULL DEFAULT '',
      \`category\` VARCHAR(16) NOT NULL DEFAULT 'event' COMMENT 'CALENDAR_CATEGORIES (events/calendar-core.ts)',
      \`starts_at\` DATETIME NOT NULL COMMENT 'Beginn (bei wöchentlich: erster Termin, bestimmt Wochentag und Uhrzeit)',
      \`ends_at\` DATETIME NOT NULL COMMENT 'Ende (bei wöchentlich: Ende des ersten Termins, bestimmt die Dauer)',
      \`recurrence\` ENUM('once','weekly') NOT NULL DEFAULT 'once',
      \`repeat_until\` DATE NULL DEFAULT NULL COMMENT 'wöchentlich: letzter Tag mit Terminbeginn; NULL = unbegrenzt',
      \`location\` VARCHAR(64) NOT NULL DEFAULT '',
      \`pos_x\` FLOAT NULL DEFAULT NULL,
      \`pos_y\` FLOAT NULL DEFAULT NULL,
      \`pos_z\` FLOAT NULL DEFAULT NULL,
      \`effect\` VARCHAR(16) NOT NULL DEFAULT 'none' COMMENT 'none, double_payday, event_mode, job_bonus',
      \`effect_factor\` DECIMAL(4,2) NULL DEFAULT NULL COMMENT 'Faktor für double_payday/job_bonus',
      \`effect_mode\` VARCHAR(16) NULL DEFAULT NULL COMMENT 'Event-Name für event_mode (z. B. halloween)',
      \`created_by\` INT NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_by\` INT NULL DEFAULT NULL,
      \`updated_at\` DATETIME NULL DEFAULT NULL,
      \`deleted_at\` DATETIME NULL DEFAULT NULL,
      \`deleted_by\` INT NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_calendar_active\` (\`deleted_at\`, \`recurrence\`, \`ends_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`calendar_seasons\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`name\` VARCHAR(48) NOT NULL,
      \`starts_at\` DATE NOT NULL,
      \`ends_at\` DATE NOT NULL COMMENT 'letzter Tag (einschließlich)',
      \`created_by\` INT NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_by\` INT NULL DEFAULT NULL,
      \`updated_at\` DATETIME NULL DEFAULT NULL,
      \`deleted_at\` DATETIME NULL DEFAULT NULL,
      \`deleted_by\` INT NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_calendar_season_active\` (\`deleted_at\`, \`ends_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`character_calendar_settings\` (
      \`character_id\` INT NOT NULL,
      \`remind\` TINYINT(1) NOT NULL DEFAULT 0,
      \`minutes\` SMALLINT UNSIGNED NOT NULL DEFAULT 15,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`character_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const CALENDAR_MIGRATIONS: readonly Migration[] = [v069];
