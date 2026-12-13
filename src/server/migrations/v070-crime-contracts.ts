import type { Migration } from '../core/migrations';

/**
 * V070 (13.12.2026, Betreiberwunsch CRIME1, docs/specs/CRIME1-auftraege-einbruch.md): Auftragsbrett (Laptop-App
 * „Auftragsbrett“, crime/contracts.ts) und Hauseinbruch (crime/burglary.ts).
 *
 * - darknet_aliases: stabiles Pseudonym je Charakter (zufällig erzeugt, eindeutig) – der echte Name verlässt den
 *   Server im Auftragsbrett nie.
 * - darknet_contracts: Aufträge mit treuhänderisch gehaltener Belohnung (`escrow`). Abgerechnet wird genau einmal:
 *   jede Auszahlung/Erstattung setzt `escrow` in derselben Transaktion bedingt auf 0 (WHERE `escrow` = alter Wert).
 *   Erledigte/abgebrochene Aufträge bleiben als Datensatz erhalten (Status, closed_at/closed_by/close_reason).
 * - darknet_contract_takers: Auftragnehmer je Auftrag (active / withdrawn / paid), Auszahlungsbetrag.
 * - darknet_contract_messages: anonyme Nachrichten zwischen Auftraggeber und Auftragnehmern.
 * - darknet_contract_reports: Meldungen an das Team (je Charakter und Auftrag einmal).
 * - crime_burglaries: Protokoll der Hauseinbrüche (Ergebnis, Beute).
 * Kein Fremdschlüssel auf `characters` (wie die übrigen character_*-Tabellen des Bestands). Rein additiv, idempotent.
 */
const v070: Migration = {
  version: 70,
  name: 'crime-contracts',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`darknet_aliases\` (
      \`character_id\` INT NOT NULL,
      \`alias\` VARCHAR(32) NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`character_id\`),
      UNIQUE KEY \`uq_darknet_alias\` (\`alias\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`darknet_contracts\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`poster_character_id\` INT NOT NULL,
      \`poster_account_id\` INT NOT NULL,
      \`title\` VARCHAR(60) NOT NULL,
      \`description\` VARCHAR(600) NOT NULL,
      \`reward\` INT UNSIGNED NOT NULL COMMENT 'Belohnung (ganze Dollar), beim Einstellen eingezogen',
      \`escrow\` INT UNSIGNED NOT NULL COMMENT 'noch treuhänderisch gehalten; 0 = abgerechnet',
      \`fee_percent\` TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Gebühr beim Einstellen (Stand der Einstellung)',
      \`max_takers\` TINYINT UNSIGNED NOT NULL DEFAULT 1,
      \`paid_from\` ENUM('bank','cash') NOT NULL DEFAULT 'bank',
      \`status\` VARCHAR(16) NOT NULL DEFAULT 'open' COMMENT 'open, disputed, completed, cancelled, expired, paid, refunded, removed',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`expires_at\` DATETIME NOT NULL,
      \`closed_at\` DATETIME NULL DEFAULT NULL,
      \`closed_by\` INT NULL DEFAULT NULL COMMENT 'Account-ID (Team) bzw. NULL = Spieler/System',
      \`close_reason\` VARCHAR(255) NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_darknet_contract_status\` (\`status\`, \`expires_at\`),
      KEY \`idx_darknet_contract_poster\` (\`poster_character_id\`, \`status\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`darknet_contract_takers\` (
      \`contract_id\` INT UNSIGNED NOT NULL,
      \`character_id\` INT NOT NULL,
      \`account_id\` INT NOT NULL,
      \`status\` VARCHAR(16) NOT NULL DEFAULT 'active' COMMENT 'active, withdrawn, paid',
      \`payout\` INT UNSIGNED NOT NULL DEFAULT 0,
      \`accepted_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`contract_id\`, \`character_id\`),
      KEY \`idx_darknet_taker_character\` (\`character_id\`, \`status\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`darknet_contract_messages\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`contract_id\` INT UNSIGNED NOT NULL,
      \`character_id\` INT NOT NULL,
      \`text\` VARCHAR(300) NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_darknet_message_contract\` (\`contract_id\`, \`id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`darknet_contract_reports\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`contract_id\` INT UNSIGNED NOT NULL,
      \`reporter_character_id\` INT NOT NULL,
      \`reporter_account_id\` INT NOT NULL,
      \`reason\` VARCHAR(255) NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`handled_at\` DATETIME NULL DEFAULT NULL,
      \`handled_by\` INT NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_darknet_report\` (\`contract_id\`, \`reporter_character_id\`),
      KEY \`idx_darknet_report_open\` (\`handled_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`crime_burglaries\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`house_id\` INT NOT NULL,
      \`character_id\` INT NOT NULL,
      \`account_id\` INT NOT NULL,
      \`owner_character_id\` INT NULL DEFAULT NULL COMMENT 'NULL = unbewohntes Haus',
      \`result\` VARCHAR(16) NOT NULL COMMENT 'success, failed',
      \`loot\` VARCHAR(500) NOT NULL DEFAULT '',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_burglary_house\` (\`house_id\`, \`created_at\`),
      KEY \`idx_burglary_character\` (\`character_id\`, \`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const CRIME_CONTRACT_MIGRATIONS: readonly Migration[] = [v070];
