import type { Migration } from '../core/migrations';

/**
 * V053 (13.12.2026): Erfolge/Achievements je Charakter (character/achievements.ts). Nur neue Tabelle – vorhandene
 * Daten bleiben unberührt. Eine Zeile je Charakter und Erfolg; `progress` ist auf den Zielwert des Erfolgs begrenzt,
 * `unlocked_at` NULL = noch gesperrt. Primärschlüssel (character_id, achievement_id) für das gebündelte
 * INSERT … ON DUPLICATE KEY UPDATE und das Laden je Charakter; Index achievement_id für Auswertungen je Erfolg.
 * Kein Fremdschlüssel auf `characters` (wie die übrigen character_*-Tabellen des Bestands).
 */
const v053: Migration = {
  version: 53,
  name: 'character_achievements',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`character_achievements\` (
      \`character_id\` INT NOT NULL,
      \`achievement_id\` VARCHAR(48) NOT NULL COMMENT 'ID aus ACHIEVEMENTS (character/achievements.ts)',
      \`progress\` INT UNSIGNED NOT NULL DEFAULT 0,
      \`unlocked_at\` DATETIME NULL DEFAULT NULL,
      PRIMARY KEY (\`character_id\`, \`achievement_id\`),
      KEY \`idx_achievement\` (\`achievement_id\`, \`unlocked_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const ACHIEVEMENT_MIGRATIONS: readonly Migration[] = [v053];
