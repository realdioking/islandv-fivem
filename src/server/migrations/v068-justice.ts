import type { Migration } from '../core/migrations';

/**
 * V068 (13.12.2026, Betreiberwunsch): DOJ-Paket (src/server/justice/*) – Kaution, Anwaltszulassung mit Mandaten,
 * Durchsuchungsbeschlüsse für Häuser, Fahrzeuge und Lagerhallen samt Protokoll.
 * Nur neue Tabellen – vorhandene Daten bleiben unberührt. Jede Zeile ist zugleich der Nachweis (wer, wann, was);
 * Geldbewegungen zusätzlich in log_money/log_fraction_money.
 */
const TABLE_OPTS = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci';

const v068: Migration = {
  version: 68,
  name: 'justice',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`justice_bails\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`prisoner_character_id\` INT NOT NULL,
      \`prisoner_name\` VARCHAR(128) NOT NULL DEFAULT '',
      \`amount\` INT UNSIGNED NOT NULL,
      \`reason\` VARCHAR(500) NOT NULL DEFAULT '',
      \`status\` VARCHAR(16) NOT NULL DEFAULT 'open' COMMENT 'open, paid, cancelled, void (Häftling anderweitig entlassen)',
      \`set_by_character_id\` INT NOT NULL,
      \`set_by_name\` VARCHAR(128) NOT NULL DEFAULT '',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`paid_by_character_id\` INT NULL DEFAULT NULL,
      \`paid_by_name\` VARCHAR(128) NULL DEFAULT NULL,
      \`paid_method\` VARCHAR(8) NULL DEFAULT NULL COMMENT 'cash, card',
      \`share_amount\` INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'an die DOJ-Kasse gebucht',
      \`closed_at\` DATETIME NULL DEFAULT NULL,
      \`closed_by_name\` VARCHAR(128) NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_justice_bails_status\` (\`status\`, \`created_at\`),
      KEY \`idx_justice_bails_prisoner\` (\`prisoner_character_id\`, \`status\`)
    ) ${TABLE_OPTS}`);

    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`justice_lawyer_licenses\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`character_id\` INT NOT NULL,
      \`character_name\` VARCHAR(128) NOT NULL DEFAULT '',
      \`issued_by_character_id\` INT NOT NULL,
      \`issued_by_name\` VARCHAR(128) NOT NULL DEFAULT '',
      \`issued_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`expires_at\` DATETIME NULL DEFAULT NULL COMMENT 'NULL = unbefristet',
      \`revoked_at\` DATETIME NULL DEFAULT NULL,
      \`revoked_by_name\` VARCHAR(128) NULL DEFAULT NULL,
      \`revoke_reason\` VARCHAR(255) NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_justice_lawyer_character\` (\`character_id\`, \`revoked_at\`),
      KEY \`idx_justice_lawyer_active\` (\`revoked_at\`, \`expires_at\`)
    ) ${TABLE_OPTS}`);

    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`justice_mandates\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`lawyer_character_id\` INT NOT NULL,
      \`lawyer_name\` VARCHAR(128) NOT NULL DEFAULT '',
      \`client_character_id\` INT NOT NULL,
      \`client_name\` VARCHAR(128) NOT NULL DEFAULT '',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`expires_at\` DATETIME NOT NULL,
      \`ended_at\` DATETIME NULL DEFAULT NULL,
      \`ended_by_name\` VARCHAR(128) NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_justice_mandates_lawyer\` (\`lawyer_character_id\`, \`ended_at\`, \`expires_at\`),
      KEY \`idx_justice_mandates_client\` (\`client_character_id\`, \`ended_at\`, \`expires_at\`)
    ) ${TABLE_OPTS}`);

    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`justice_search_warrants\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`target_kind\` VARCHAR(8) NOT NULL COMMENT 'house, vehicle, storage',
      \`target_id\` INT NOT NULL COMMENT 'house.id, character_vehicles.id bzw. storage.id',
      \`target_label\` VARCHAR(128) NOT NULL DEFAULT '' COMMENT 'Anzeige (Haus-Nr., Kennzeichen, Lagerhalle)',
      \`owner_character_id\` INT NULL DEFAULT NULL,
      \`reason\` VARCHAR(1000) NOT NULL DEFAULT '',
      \`status\` VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT 'pending, approved, rejected (abgelaufen = Zeit überschritten)',
      \`requested_by_character_id\` INT NOT NULL,
      \`requested_by_name\` VARCHAR(128) NOT NULL DEFAULT '',
      \`requested_fraction_id\` INT NOT NULL,
      \`requested_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`decided_by_character_id\` INT NULL DEFAULT NULL,
      \`decided_by_name\` VARCHAR(128) NULL DEFAULT NULL,
      \`decided_at\` DATETIME NULL DEFAULT NULL,
      \`decision_note\` VARCHAR(500) NULL DEFAULT NULL,
      \`valid_until\` DATETIME NULL DEFAULT NULL,
      \`owner_notified\` TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Mail „Durchsuchung begonnen“ verschickt',
      \`summary_sent\` TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Abschlussmail nach Ablauf verschickt',
      PRIMARY KEY (\`id\`),
      KEY \`idx_justice_sw_target\` (\`target_kind\`, \`target_id\`, \`status\`),
      KEY \`idx_justice_sw_status\` (\`status\`, \`valid_until\`),
      KEY \`idx_justice_sw_requested\` (\`requested_at\`)
    ) ${TABLE_OPTS}`);

    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`justice_search_log\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`warrant_id\` INT UNSIGNED NOT NULL,
      \`character_id\` INT NOT NULL,
      \`character_name\` VARCHAR(128) NOT NULL DEFAULT '',
      \`action\` VARCHAR(16) NOT NULL COMMENT 'enter, open, seize',
      \`item_id\` INT NULL DEFAULT NULL,
      \`item_name\` VARCHAR(64) NULL DEFAULT NULL,
      \`amount\` INT NULL DEFAULT NULL,
      \`source\` VARCHAR(32) NULL DEFAULT NULL COMMENT 'Hauslager, Lagerhalle, Kofferraum, Handschuhfach',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_justice_search_log_warrant\` (\`warrant_id\`, \`id\`)
    ) ${TABLE_OPTS}`);
  },
};

export const JUSTICE_MIGRATIONS: readonly Migration[] = [v068];
