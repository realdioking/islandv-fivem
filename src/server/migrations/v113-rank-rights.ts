import type { Migration } from '../core/migrations';

/**
 * V113 FRAKRECHTE (Betreiber 16.12.2026): Rangschwellen für Fraktionsrechte je Fraktion („ab Rang X“), im Fraktions-
 * Laptop unter „Rangrechte“ von der Leitung änderbar. Nur Abweichungen von der Vorgabe; rein additiv.
 */
const v113: Migration = {
  version: 113,
  name: 'fraction_rank_rights',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`fraction_rank_rights\` (
      \`fraction_id\` INT NOT NULL,
      \`right_key\` VARCHAR(32) NOT NULL,
      \`min_rank\` TINYINT UNSIGNED NOT NULL,
      \`updated_by\` INT NOT NULL DEFAULT 0,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`fraction_id\`, \`right_key\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='FRAKRECHTE: Rangschwellen je Fraktion'`);
  },
};

export const RANK_RIGHTS_MIGRATIONS: readonly Migration[] = [v113];
