import type { Migration } from '../core/migrations';

/**
 * V074 (13.12.2026, Betreiberwunsch „Instagram-Abklatsch im Tablet“): Tablet-App „IslaPic“ (laptop/social.ts,
 * docs/specs/SOCIAL-app.md).
 *
 * - social_profiles: ein Profil je Charakter (Handle eindeutig – Kollation general_ci, also ohne Groß/Klein-Unterschied),
 *   Anzeigename, Bio, Profilbild aus fester Auswahl, Benachrichtigungen an/aus, Sperre durch das Team (bis/Grund/von).
 * - social_posts: Beiträge (Text, Bild aus fester Auswahl, optionaler Ort). Soft Delete über deleted_at/deleted_by/
 *   delete_reason – gelöschte Beiträge bleiben für das Team nachvollziehbar.
 * - social_comments: Kommentare, ebenfalls Soft Delete.
 * - social_likes / social_follows: reine Zuordnungen (Primärschlüssel verhindert Doppel-Likes/-Follows); Entfernen
 *   eines Likes/Follows ist eine Spieleraktion und löscht die Zuordnung.
 * - social_reports: Meldungen an das Team (eine je Melder und Ziel), Status open/done/dismissed.
 * Kein Fremdschlüssel auf `characters` (wie die übrigen character_*-Tabellen des Bestands). Rein additiv, idempotent.
 */
const v074: Migration = {
  version: 74,
  name: 'social',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`social_profiles\` (
      \`character_id\` INT NOT NULL,
      \`account_id\` INT NOT NULL,
      \`handle\` VARCHAR(20) NOT NULL,
      \`display_name\` VARCHAR(32) NOT NULL,
      \`bio\` VARCHAR(160) NOT NULL DEFAULT '',
      \`avatar\` TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Index der festen Profilbild-Auswahl (UI social-media.js)',
      \`notify\` TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'Benachrichtigung bei Like/Kommentar/Follow',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NULL DEFAULT NULL,
      \`handle_changed_at\` DATETIME NULL DEFAULT NULL,
      \`banned_until\` DATETIME NULL DEFAULT NULL COMMENT 'Sperre durch das Team; NULL = nicht gesperrt',
      \`ban_reason\` VARCHAR(255) NULL DEFAULT NULL,
      \`banned_by\` INT NULL DEFAULT NULL COMMENT 'Account-ID des Teammitglieds',
      PRIMARY KEY (\`character_id\`),
      UNIQUE KEY \`uq_social_handle\` (\`handle\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`social_posts\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`character_id\` INT NOT NULL,
      \`text\` VARCHAR(500) NOT NULL DEFAULT '',
      \`image\` TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '0 = ohne Bild, sonst Index der festen Bildauswahl',
      \`location\` VARCHAR(100) NOT NULL DEFAULT '',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`deleted_at\` DATETIME NULL DEFAULT NULL,
      \`deleted_by\` INT NULL DEFAULT NULL COMMENT 'Charakter-ID (eigene Löschung) bzw. Account-ID (Team)',
      \`delete_reason\` VARCHAR(255) NULL DEFAULT NULL COMMENT 'nur bei Löschung durch das Team',
      PRIMARY KEY (\`id\`),
      KEY \`idx_social_posts_feed\` (\`deleted_at\`, \`id\`),
      KEY \`idx_social_posts_author\` (\`character_id\`, \`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`social_comments\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`post_id\` INT UNSIGNED NOT NULL,
      \`character_id\` INT NOT NULL,
      \`text\` VARCHAR(300) NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`deleted_at\` DATETIME NULL DEFAULT NULL,
      \`deleted_by\` INT NULL DEFAULT NULL,
      \`delete_reason\` VARCHAR(255) NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_social_comments_post\` (\`post_id\`, \`id\`),
      KEY \`idx_social_comments_author\` (\`character_id\`, \`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`social_likes\` (
      \`post_id\` INT UNSIGNED NOT NULL,
      \`character_id\` INT NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`post_id\`, \`character_id\`),
      KEY \`idx_social_likes_char\` (\`character_id\`, \`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`social_follows\` (
      \`follower_id\` INT NOT NULL,
      \`followee_id\` INT NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`follower_id\`, \`followee_id\`),
      KEY \`idx_social_follows_followee\` (\`followee_id\`, \`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`social_reports\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`kind\` ENUM('post','comment','profile') NOT NULL,
      \`target_id\` INT UNSIGNED NOT NULL COMMENT 'Beitrags-/Kommentar-ID bzw. Charakter-ID des Profils',
      \`reporter_character_id\` INT NOT NULL,
      \`reporter_account_id\` INT NOT NULL,
      \`reason\` VARCHAR(255) NOT NULL,
      \`status\` ENUM('open','done','dismissed') NOT NULL DEFAULT 'open',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`handled_by\` INT NULL DEFAULT NULL COMMENT 'Account-ID des Teammitglieds',
      \`handled_at\` DATETIME NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_social_report\` (\`kind\`, \`target_id\`, \`reporter_character_id\`),
      KEY \`idx_social_reports_open\` (\`status\`, \`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const SOCIAL_MIGRATIONS: readonly Migration[] = [v074];
