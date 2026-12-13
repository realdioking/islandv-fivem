import type { Migration } from '../core/migrations';

/**
 * V072 (13.12.2026, Betreiberwunsch): Rennstrecken mit Bestzeiten (races/races.ts, docs/specs/RACE-rennstrecken.md).
 *
 * - race_tracks: Strecke (Start mit Richtung, Sprint/Rundkurs mit Runden, optionale Fahrzeugklasse, aktiv). Soft Delete
 *   über deleted_at/deleted_by – gelöschte Strecken und ihre Zeiten bleiben nachvollziehbar.
 * - race_checkpoints: Checkpoints je Strecke in Reihenfolge (idx ab 0) mit Radius.
 * - race_times: gültige Zielzeiten (ms) je Strecke und Charakter; week_key (ISO-Woche „JJJJ-Www“) für die
 *   Wochenrangliste; invalidated_at/by = vom Team für ungültig erklärt (bleibt gespeichert).
 * - race_weekly_prizes: ausgezahlte Wochenpreise; der Primärschlüssel (Strecke, Woche, Platz) macht die Auszahlung
 *   idempotent.
 * *_by = Charakter-ID des Bearbeiters. Kein Fremdschlüssel auf `characters` (wie die übrigen Tabellen des Bestands).
 * Rein additiv.
 */
const v072: Migration = {
  version: 72,
  name: 'races',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`race_tracks\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`name\` VARCHAR(48) NOT NULL,
      \`start_x\` FLOAT NOT NULL,
      \`start_y\` FLOAT NOT NULL,
      \`start_z\` FLOAT NOT NULL,
      \`start_heading\` FLOAT NOT NULL DEFAULT 0,
      \`kind\` ENUM('sprint','circuit') NOT NULL DEFAULT 'sprint' COMMENT 'sprint: letzter Checkpoint = Ziel; circuit: Ziel = Startlinie',
      \`laps\` TINYINT UNSIGNED NOT NULL DEFAULT 1,
      \`vehicle_class\` VARCHAR(8) NOT NULL DEFAULT 'any' COMMENT 'any, car, bike, truck, boat, air',
      \`length_m\` INT UNSIGNED NOT NULL DEFAULT 0,
      \`enabled\` TINYINT(1) NOT NULL DEFAULT 1,
      \`created_by\` INT NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_by\` INT NULL DEFAULT NULL,
      \`updated_at\` DATETIME NULL DEFAULT NULL,
      \`deleted_at\` DATETIME NULL DEFAULT NULL,
      \`deleted_by\` INT NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_race_tracks_active\` (\`deleted_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`race_checkpoints\` (
      \`track_id\` INT UNSIGNED NOT NULL,
      \`idx\` SMALLINT UNSIGNED NOT NULL,
      \`x\` FLOAT NOT NULL,
      \`y\` FLOAT NOT NULL,
      \`z\` FLOAT NOT NULL,
      \`radius\` FLOAT NOT NULL DEFAULT 8,
      PRIMARY KEY (\`track_id\`, \`idx\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`race_times\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`track_id\` INT UNSIGNED NOT NULL,
      \`character_id\` INT NOT NULL,
      \`time_ms\` INT UNSIGNED NOT NULL,
      \`mode\` ENUM('solo','group') NOT NULL DEFAULT 'solo',
      \`place\` TINYINT UNSIGNED NULL DEFAULT NULL COMMENT 'Platz im Gruppenrennen',
      \`vehicle_model\` VARCHAR(32) NOT NULL DEFAULT '',
      \`week_key\` CHAR(8) NOT NULL COMMENT 'ISO-Woche JJJJ-Www (Serverzeit)',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`invalidated_at\` DATETIME NULL DEFAULT NULL,
      \`invalidated_by\` INT NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_race_times_track\` (\`track_id\`, \`invalidated_at\`, \`time_ms\`),
      KEY \`idx_race_times_week\` (\`week_key\`, \`track_id\`, \`time_ms\`),
      KEY \`idx_race_times_character\` (\`character_id\`, \`track_id\`, \`time_ms\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`race_weekly_prizes\` (
      \`track_id\` INT UNSIGNED NOT NULL,
      \`week_key\` CHAR(8) NOT NULL,
      \`place\` TINYINT UNSIGNED NOT NULL,
      \`character_id\` INT NOT NULL,
      \`time_ms\` INT UNSIGNED NOT NULL,
      \`amount\` INT UNSIGNED NOT NULL,
      \`paid_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`track_id\`, \`week_key\`, \`place\`),
      KEY \`idx_race_prizes_character\` (\`character_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const RACE_MIGRATIONS: readonly Migration[] = [v072];
