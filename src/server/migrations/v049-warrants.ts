import type { Migration } from '../core/migrations';

/**
 * V049 (13.12.2026, Betreiberwunsch): Haftbefehle mit Kopfgeld beim DOJ (laptop/warrants.ts). Eigene Tabelle, getrennt
 * von Fahndungsliste und Akte (die bleiben unverändert). Jede Zeile ist zugleich der Nachweis: wer ausgestellt,
 * vollstreckt, aufgehoben hat und wohin das Kopfgeld ging (Geldbewegungen zusätzlich in log_fraction_money/log_money).
 * Nur neue Tabelle – vorhandene Daten bleiben unberührt.
 */
const v049: Migration = {
  version: 49,
  name: 'warrants',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`warrants\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`target_character_id\` INT NOT NULL,
      \`target_name\` VARCHAR(128) NOT NULL DEFAULT '',
      \`crimes\` TEXT NOT NULL COMMENT 'JSON [{category, paragraph, text}] – Paragraphen zum Zeitpunkt der Ausstellung',
      \`reason\` VARCHAR(1000) NOT NULL DEFAULT '',
      \`bounty\` INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'bei Ausstellung aus der DOJ-Kasse reserviert',
      \`status\` VARCHAR(16) NOT NULL DEFAULT 'active' COMMENT 'active, executed, revoked, expired',
      \`issued_by_character_id\` INT NOT NULL,
      \`issued_by_name\` VARCHAR(128) NOT NULL DEFAULT '',
      \`issued_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`expires_at\` DATETIME NOT NULL,
      \`closed_at\` DATETIME NULL DEFAULT NULL,
      \`closed_by_character_id\` INT NULL DEFAULT NULL COMMENT 'vollstreckender Beamter bzw. aufhebendes DOJ-Mitglied',
      \`closed_by_name\` VARCHAR(128) NULL DEFAULT NULL,
      \`bounty_paid_to_character_id\` INT NULL DEFAULT NULL COMMENT 'NULL = Kopfgeld zurück an die DOJ-Kasse',
      PRIMARY KEY (\`id\`),
      KEY \`idx_warrants_target_status\` (\`target_character_id\`, \`status\`),
      KEY \`idx_warrants_status_expires\` (\`status\`, \`expires_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const WARRANT_MIGRATIONS: readonly Migration[] = [v049];
