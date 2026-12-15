import type { Migration } from '../core/migrations';

/**
 * V106 RANKNAMES (Betreiber 15.12.2026): eigene Rangbezeichnungen je Fraktion und Rang, in /settings → Rangbezeichnungen
 * bearbeitbar. Rein additiv; ohne Eintrag gilt die eingebaute Bezeichnung (Staatsfraktionen, Rekrut) bzw. keine.
 */
const v106: Migration = {
  version: 106,
  name: 'fraction_rank_names',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`fraction_rank_name\` (
      \`fraction_id\` INT NOT NULL,
      \`rank\` TINYINT UNSIGNED NOT NULL,
      \`name\` VARCHAR(40) NOT NULL,
      \`updated_by\` INT NOT NULL DEFAULT 0,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`fraction_id\`, \`rank\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='RANKNAMES: eigene Rangbezeichnungen je Fraktion'`);
  },
};

export const RANK_NAME_MIGRATIONS: readonly Migration[] = [v106];
