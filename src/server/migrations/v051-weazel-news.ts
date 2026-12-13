import type { Migration } from '../core/migrations';

/**
 * V051 (13.12.2026, Betreiberfreigabe): Weazel News als Firma (business/weazel-news.ts) – nur neue Tabellen, keine
 * Bestandsdaten. Die Fraktion NEWS (ID 5) bleibt unverändert.
 *
 * Kein Business-Eintrag per Migration: Welches Unternehmen die Redaktion ist, setzt der Admin über die Einstellung
 * „weazel.businessId“ (Begründung im Modulkopf von business/weazel-news.ts).
 *
 * - news_articles: Artikel der Redaktion. `status` draft → published (→ draft) bzw. hidden (Team) / deleted (weich
 *   gelöscht, nie hart). Index (status, published_at) für die App-Liste „neueste zuerst“, (business_id, status, id)
 *   für die Redaktionsliste.
 * - news_ads: gebuchte Werbeplätze. `price` ist der bezahlte Betrag (ganze Dollar), `payer_business_id` gesetzt, wenn
 *   aus einer Firmenkasse bezahlt wurde. Index (expires_at) für laufende/abgelaufene Werbung, (status, expires_at) für
 *   die Platzzählung, (buyer_account_id, created_at) für Auswertungen je Käufer.
 */
const v051: Migration = {
  version: 51,
  name: 'weazel_news_articles_ads',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`news_articles\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`business_id\` INT NOT NULL COMMENT 'business.id der Redaktion beim Schreiben',
      \`author_character_id\` INT NOT NULL,
      \`author_account_id\` INT NOT NULL,
      \`author_name\` VARCHAR(64) NOT NULL DEFAULT '' COMMENT 'Name beim Schreiben (Anzeige)',
      \`title\` VARCHAR(80) NOT NULL,
      \`body\` TEXT NOT NULL,
      \`category\` VARCHAR(16) NOT NULL DEFAULT 'other' COMMENT 'local, politics, economy, crime, sport, culture, other',
      \`status\` VARCHAR(16) NOT NULL DEFAULT 'draft' COMMENT 'draft, published, hidden (Team), deleted',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NULL DEFAULT NULL,
      \`published_at\` DATETIME NULL DEFAULT NULL COMMENT 'erste Veröffentlichung',
      \`edited_by_character_id\` INT NULL DEFAULT NULL,
      \`moderated_by\` INT NULL DEFAULT NULL COMMENT 'account.id',
      \`moderated_at\` DATETIME NULL DEFAULT NULL,
      \`moderation_reason\` VARCHAR(255) NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_news_articles_status_published\` (\`status\`, \`published_at\`),
      KEY \`idx_news_articles_business\` (\`business_id\`, \`status\`, \`id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`news_ads\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`business_id\` INT NOT NULL COMMENT 'business.id der Weazel News (Empfänger der Zahlung)',
      \`buyer_account_id\` INT NOT NULL,
      \`buyer_character_id\` INT NOT NULL,
      \`payer_business_id\` INT NULL DEFAULT NULL COMMENT 'business.id, wenn aus einer Firmenkasse bezahlt',
      \`advertiser\` VARCHAR(64) NOT NULL DEFAULT '' COMMENT 'angezeigter Werbender (Charakter- oder Firmenname)',
      \`phone_number\` INT NOT NULL DEFAULT 0,
      \`text\` VARCHAR(200) NOT NULL,
      \`category\` VARCHAR(16) NOT NULL DEFAULT 'other' COMMENT 'wie Lifeinvader: sale, search, service, event, other',
      \`days\` TINYINT UNSIGNED NOT NULL,
      \`price\` INT UNSIGNED NOT NULL COMMENT 'bezahlter Betrag (ganze Dollar)',
      \`status\` VARCHAR(16) NOT NULL DEFAULT 'active' COMMENT 'active, hidden (Team), deleted (Team/nicht bezahlt)',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`expires_at\` DATETIME NOT NULL,
      \`moderated_by\` INT NULL DEFAULT NULL COMMENT 'account.id',
      \`moderated_at\` DATETIME NULL DEFAULT NULL,
      \`moderation_reason\` VARCHAR(255) NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_news_ads_expires\` (\`expires_at\`),
      KEY \`idx_news_ads_status_expires\` (\`status\`, \`expires_at\`),
      KEY \`idx_news_ads_buyer\` (\`buyer_account_id\`, \`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const WEAZEL_NEWS_MIGRATIONS: readonly Migration[] = [v051];
