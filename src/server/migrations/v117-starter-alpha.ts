import type { Migration } from '../core/migrations';

/**
 * V117 STARTER (Betreiber 17.12.2026): Startpaket je Account + Login-Bonus der ersten Tage, Closed-Alpha-Teilnahme.
 * Rein additiv (zwei neue Tabellen).
 *
 * - `account_starter`: Startpaket erhalten (einmal je Account, Primärschlüssel = Sperre gegen Doppelgutschrift),
 *   Anzahl Tage mit Login-Bonus und letzter Bonustag.
 * - `account_alpha`: Account hat in der Closed Alpha gespielt – erster/letzter Login, Anzahl Spieltage. Grundlage für
 *   die Alpha-Belohnung nach dem Release-Wipe.
 */
const v117: Migration = {
  version: 117,
  name: 'starter_alpha',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`account_starter\` (
      \`account_id\` INT NOT NULL,
      \`package_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`package_character_id\` INT NOT NULL DEFAULT 0,
      \`login_days\` INT NOT NULL DEFAULT 0,
      \`last_bonus_date\` DATE NULL DEFAULT NULL,
      PRIMARY KEY (\`account_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='STARTER: Startpaket und Login-Bonus je Account'`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`account_alpha\` (
      \`account_id\` INT NOT NULL,
      \`first_at\` DATETIME NOT NULL,
      \`last_at\` DATETIME NOT NULL,
      \`days\` INT NOT NULL DEFAULT 1,
      \`last_day\` DATE NOT NULL,
      PRIMARY KEY (\`account_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='STARTER: Teilnahme an der Closed Alpha je Account'`);
  },
};

export const STARTER_MIGRATIONS: readonly Migration[] = [v117];
