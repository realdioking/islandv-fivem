import type { Migration } from '../core/migrations';

/**
 * V123 REFERRAL (Betreiber 18.12.2026: „User werben User – eigener Code, den jemand beim Account-Erstellen eingeben
 * kann; beide werden belohnt, einmal bei der Charaktererstellung und dann noch 3 weitere Male anhand des Visums des
 * neuen Spielers“). Rein additiv (drei neue Tabellen).
 *
 * - referral_code: ein fester Werbe-Code je Account (wird beim ersten Abruf erzeugt)
 * - referral: wer wen geworben hat (je geworbenem Account höchstens ein Werber)
 * - referral_reward: jede ausgezahlte Stufe (0 = Charakter erstellt, 1–3 = Visumstufen). UNIQUE (geworben, Stufe)
 *   verhindert doppelte Auszahlung; referrer_paid = 0, solange der Werber noch keinen Charakter hatte (wird beim
 *   nächsten Spawn des Werbers nachgezahlt).
 */
const v123: Migration = {
  version: 123,
  name: 'referral',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`referral_code\` (
      \`account_id\` INT NOT NULL,
      \`code\` CHAR(8) NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`account_id\`),
      UNIQUE KEY \`uq_referral_code\` (\`code\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='REFERRAL: Werbe-Code je Account'`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`referral\` (
      \`referred_account_id\` INT NOT NULL,
      \`referrer_account_id\` INT NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`referred_account_id\`),
      KEY \`idx_referral_referrer\` (\`referrer_account_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='REFERRAL: wer wen geworben hat'`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`referral_reward\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`referred_account_id\` INT NOT NULL,
      \`referrer_account_id\` INT NOT NULL,
      \`step\` TINYINT NOT NULL,
      \`level\` INT NOT NULL DEFAULT 1,
      \`new_character_id\` INT NULL,
      \`new_amount\` INT NOT NULL DEFAULT 0,
      \`referrer_character_id\` INT NULL,
      \`referrer_amount\` INT NOT NULL DEFAULT 0,
      \`referrer_paid\` TINYINT(1) NOT NULL DEFAULT 0,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`paid_at\` DATETIME NULL,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_referral_step\` (\`referred_account_id\`, \`step\`),
      KEY \`idx_referral_reward_open\` (\`referrer_account_id\`, \`referrer_paid\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='REFERRAL: ausgezahlte Stufen'`);
  },
};

export const REFERRAL_MIGRATIONS: readonly Migration[] = [v123];
