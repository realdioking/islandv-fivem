import type { Migration } from '../core/migrations';

/**
 * V093 ARMYPAT (Betreiberauftrag 14.12.2026, docs/specs/ARMYPAT-streifenfreigabe.md) – Streifendienst-Freigabe der Army.
 * Rein additiv, wiederholbar (IF NOT EXISTS / INSERT IGNORE), keine Bestandsdaten geändert (kein Backup nötig).
 *
 * - army_patrol_clearance: genau eine Zeile (id = 1) mit dem aktuellen Zustand der Freigabe (fraction/army-patrol.ts):
 *   aktiv ja/nein, Quelle der letzten Änderung (DEFCON-Automatik oder manuell durch SAPD/FIB ab Rang 8) mit Name,
 *   Fraktion und Rang des Handelnden, Zeitpunkt. Zusätzlich die zuletzt ausgerufene DEFCON-Stufe (`current_defcon`),
 *   damit Freigabe und angezeigte DEFCON-Stufe nach einem Neustart zusammenpassen (vorher fiel DEFCON auf 3 zurück).
 *   Startzeile: DEFCON 3 (Standard des Bestands) → Freigabe aktiv durch „DEFCON 3“ – genau die Regel des Betreibers.
 * - army_patrol_clearance_log: Verlauf jeder Änderung (wer, wodurch, wann) für Leitung und Administration.
 */
const v093: Migration = {
  version: 93,
  name: 'army_patrol_clearance',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`army_patrol_clearance\` (
      \`id\` TINYINT UNSIGNED NOT NULL COMMENT 'immer 1',
      \`active\` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = Army darf Streifendienst fahren',
      \`source\` ENUM('defcon','manual') NOT NULL DEFAULT 'defcon' COMMENT 'Quelle der letzten Änderung',
      \`source_defcon\` TINYINT UNSIGNED NULL DEFAULT NULL COMMENT 'DEFCON-Stufe bei source = defcon',
      \`actor_char_id\` INT NULL DEFAULT NULL COMMENT 'Charakter bei source = manual',
      \`actor_name\` VARCHAR(64) NULL DEFAULT NULL,
      \`actor_fraction\` INT NULL DEFAULT NULL,
      \`actor_rank\` INT NULL DEFAULT NULL,
      \`changed_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'seit wann der Zustand gilt',
      \`current_defcon\` TINYINT UNSIGNED NOT NULL DEFAULT 3 COMMENT 'zuletzt ausgerufene DEFCON-Stufe',
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(
      "INSERT IGNORE INTO `army_patrol_clearance` (`id`, `active`, `source`, `source_defcon`, `current_defcon`) VALUES (1, 1, 'defcon', 3, 3)",
    );
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`army_patrol_clearance_log\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`active\` TINYINT(1) NOT NULL,
      \`source\` ENUM('defcon','manual') NOT NULL,
      \`source_defcon\` TINYINT UNSIGNED NULL DEFAULT NULL,
      \`actor_char_id\` INT NULL DEFAULT NULL,
      \`actor_name\` VARCHAR(64) NULL DEFAULT NULL,
      \`actor_fraction\` INT NULL DEFAULT NULL,
      \`actor_rank\` INT NULL DEFAULT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_army_patrol_log_created\` (\`created_at\`),
      KEY \`idx_army_patrol_log_actor\` (\`actor_char_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const ARMY_PATROL_MIGRATIONS: readonly Migration[] = [v093];
