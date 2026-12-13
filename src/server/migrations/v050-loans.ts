import type { Migration } from '../core/migrations';

/**
 * V050 (13.12.2026, Betreiberwunsch): Finanzierung/Kredite für Autohaus und Immobilien (economy/loans.ts).
 * Rein additiv – nur neue Tabellen, keine Bestandsdaten.
 *
 * - loans: ein Kredit je Kauf. `open_slot` ist 1 solange der Kredit offen ist (active/defaulted) und NULL danach –
 *   die UNIQUE-Schlüssel erzwingen so in der Datenbank „höchstens ein offener Kredit je Art und Charakter“ und
 *   „höchstens ein offener Kredit je Fahrzeug/Haus“ (NULL-Werte kollidieren in UNIQUE nicht).
 * - loan_log: Buchungsprotokoll (Abschluss, Rate, Mahnung, Pfändung, Tilgung, Rückfall) je Kredit.
 */
const v050: Migration = {
  version: 50,
  name: 'loans',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`loans\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`character_id\` INT NOT NULL,
      \`kind\` VARCHAR(16) NOT NULL COMMENT 'vehicle (character_vehicles.id), house (house.id)',
      \`asset_id\` INT NOT NULL,
      \`label\` VARCHAR(128) NOT NULL DEFAULT '',
      \`price\` DECIMAL(14,2) NOT NULL COMMENT 'Kaufpreis',
      \`down_payment\` DECIMAL(14,2) NOT NULL,
      \`principal\` DECIMAL(14,2) NOT NULL COMMENT 'Kreditbetrag',
      \`interest_percent\` DECIMAL(6,2) NOT NULL COMMENT 'Zinssatz gesamt auf den Kreditbetrag',
      \`total_due\` DECIMAL(14,2) NOT NULL COMMENT 'Kreditbetrag + Zinsen',
      \`installment\` DECIMAL(14,2) NOT NULL COMMENT 'Rate je Payday',
      \`remaining\` DECIMAL(14,2) NOT NULL COMMENT 'Restschuld',
      \`term_paydays\` SMALLINT UNSIGNED NOT NULL,
      \`paid_count\` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      \`missed_in_row\` SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'ausgefallene Raten in Folge',
      \`missed_total\` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      \`status\` VARCHAR(16) NOT NULL DEFAULT 'active' COMMENT 'active, defaulted (gepfändet), paid, forfeited (Haus an den Staat)',
      \`open_slot\` TINYINT UNSIGNED NULL DEFAULT 1 COMMENT '1 = offen, NULL = abgeschlossen',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`last_payment_at\` DATETIME NULL DEFAULT NULL,
      \`defaulted_at\` DATETIME NULL DEFAULT NULL,
      \`seized_at\` DATETIME NULL DEFAULT NULL COMMENT 'Fahrzeug in die Verwahrstelle gebracht',
      \`forfeit_at\` DATETIME NULL DEFAULT NULL COMMENT 'Haus: Rückfall an den Staat ab',
      \`closed_at\` DATETIME NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_loans_open_kind\` (\`character_id\`, \`kind\`, \`open_slot\`),
      UNIQUE KEY \`uq_loans_open_asset\` (\`kind\`, \`asset_id\`, \`open_slot\`),
      KEY \`idx_loans_character_status\` (\`character_id\`, \`status\`),
      KEY \`idx_loans_status\` (\`status\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`loan_log\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`loan_id\` INT UNSIGNED NOT NULL,
      \`character_id\` INT NOT NULL,
      \`action\` VARCHAR(24) NOT NULL COMMENT 'open, installment, missed, default, seize, repay, paid, forfeit',
      \`amount\` DECIMAL(14,2) NOT NULL DEFAULT 0,
      \`remaining\` DECIMAL(14,2) NOT NULL DEFAULT 0,
      \`text\` VARCHAR(255) NOT NULL DEFAULT '',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_loan_log_loan\` (\`loan_id\`, \`id\`),
      KEY \`idx_loan_log_character\` (\`character_id\`, \`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const LOAN_MIGRATIONS: readonly Migration[] = [v050];
