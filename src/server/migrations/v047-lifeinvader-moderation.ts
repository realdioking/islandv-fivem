import type { Migration } from '../core/migrations';

/**
 * V047 (13.12.2026): Lifeinvader-Erweiterung und Geldfluss-Auswertung im Support-Laptop – rein additiv.
 *
 * Lifeinvader (world/lifeinvader.ts):
 * - log_lifeinvader bekommt Kategorie, Telefonnummer, Ablaufzeit und Moderationsstatus. Bestandszeilen erhalten
 *   `expires_at` = NULL und gelten damit als abgelaufen (sie waren im Bestand nur ein Log und nach dem Neustart weg).
 * - lifeinvader_reports: Meldungen von Spielern (je Account und Anzeige nur einmal → UNIQUE).
 *
 * Geldfluss (laptop/support-moneyflow.ts): log_money hatte nur den Primärschlüssel – jede Zeitraum-Abfrage war ein
 * Vollscan. Indizes auf (characterID, date) für die Spieler-Auswertung und (date) für die serverweite Top-10;
 * log_business_money entsprechend (characterID, dateTime).
 */
const v047: Migration = {
  version: 47,
  name: 'lifeinvader_moderation_moneyflow_indexes',
  async up(ctx) {
    if (await ctx.tableExists('log_lifeinvader')) {
      await ctx.addColumnIfMissing('log_lifeinvader', 'category', "VARCHAR(16) NOT NULL DEFAULT 'other' COMMENT 'sale, search, service, event, other'");
      await ctx.addColumnIfMissing('log_lifeinvader', 'phone_number', 'INT NOT NULL DEFAULT 0');
      await ctx.addColumnIfMissing('log_lifeinvader', 'expires_at', 'DATETIME NULL DEFAULT NULL');
      await ctx.addColumnIfMissing('log_lifeinvader', 'status', "VARCHAR(16) NOT NULL DEFAULT 'active' COMMENT 'active, hidden (Team), deleted (Team/nicht bezahlt)'");
      await ctx.addColumnIfMissing('log_lifeinvader', 'moderated_by', "INT NULL DEFAULT NULL COMMENT 'account.id'");
      await ctx.addColumnIfMissing('log_lifeinvader', 'moderated_at', 'DATETIME NULL DEFAULT NULL');
      await ctx.addColumnIfMissing('log_lifeinvader', 'moderation_reason', 'VARCHAR(255) NULL DEFAULT NULL');
      await ctx.db.execute('CREATE INDEX IF NOT EXISTS `idx_li_status_expires` ON `log_lifeinvader` (`status`, `expires_at`)');
      if (await ctx.columnExists('log_lifeinvader', 'time')) {
        await ctx.db.execute('CREATE INDEX IF NOT EXISTS `idx_li_time` ON `log_lifeinvader` (`time`)');
      }
    }
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`lifeinvader_reports\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`ad_id\` INT UNSIGNED NOT NULL COMMENT 'log_lifeinvader.id',
      \`reporter_account_id\` INT NOT NULL,
      \`reporter_character_id\` INT NOT NULL,
      \`reason\` VARCHAR(200) NOT NULL,
      \`status\` VARCHAR(16) NOT NULL DEFAULT 'open' COMMENT 'open, resolved (Anzeige ausgeblendet/gelöscht), dismissed (verworfen)',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`resolved_by\` INT NULL DEFAULT NULL COMMENT 'account.id',
      \`resolved_at\` DATETIME NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_ad_reporter\` (\`ad_id\`, \`reporter_account_id\`),
      KEY \`idx_status_ad\` (\`status\`, \`ad_id\`),
      KEY \`idx_created\` (\`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);

    if (await ctx.tableExists('log_money')) {
      if ((await ctx.columnExists('log_money', 'characterID')) && (await ctx.columnExists('log_money', 'date'))) {
        await ctx.db.execute('CREATE INDEX IF NOT EXISTS `idx_lm_char_date` ON `log_money` (`characterID`, `date`)');
        await ctx.db.execute('CREATE INDEX IF NOT EXISTS `idx_lm_date` ON `log_money` (`date`)');
      }
    }
    if (await ctx.tableExists('log_business_money')) {
      if ((await ctx.columnExists('log_business_money', 'characterID')) && (await ctx.columnExists('log_business_money', 'dateTime'))) {
        await ctx.db.execute('CREATE INDEX IF NOT EXISTS `idx_lbm_char_date` ON `log_business_money` (`characterID`, `dateTime`)');
      }
    }
  },
};

export const LIFEINVADER_MODERATION_MIGRATIONS: readonly Migration[] = [v047];
