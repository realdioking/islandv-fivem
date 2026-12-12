import type { Migration } from '../core/migrations';

/**
 * V044 (12.12.2026): Tabellen/Spalten für neue Funktionen dieser Runde – nur Anlegen, keine Bestandsdaten.
 * - gang_territory: Gang-Gebiete (fraction/territories.ts), Besitz je Gangwar-Ort
 * - characters.tutorialStep: Einsteiger-Tutorial (character/tutorial.ts); NULL = Altbestand/fertig
 * - support_tickets, support_ticket_messages: Ticketsystem (laptop/tickets.ts, ticket-store.ts)
 * - market_ads: Marktplatz im Tablet (laptop/market.ts)
 * - business_rental_fleet: Firmen-Mietflotte (vehicles/rental.ts); ohne Fremdschlüssel, damit der Spaltentyp von
 *   character_vehicles.id keine Rolle spielt – verwaiste Einträge ignoriert rental.ts
 */
const v044: Migration = {
  version: 44,
  name: 'features_territory_tutorial_tickets_market',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`gang_territory\` (
      \`location_id\` INT NOT NULL,
      \`fraction_id\` INT NOT NULL,
      \`since\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`location_id\`),
      KEY \`idx_gang_territory_fraction\` (\`fraction_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    if (await ctx.tableExists('characters')) {
      await ctx.addColumnIfMissing('characters', 'tutorialStep', "TINYINT NULL DEFAULT NULL COMMENT 'Einsteiger-Tutorial: NULL=fertig/Altbestand, 0=übersprungen (Belohnung offen), 1-7=Schritt'");
    }
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`support_tickets\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`account_id\` INT NOT NULL COMMENT 'Ersteller (account.id)',
      \`character_id\` INT NOT NULL,
      \`account_name\` VARCHAR(64) NOT NULL DEFAULT '',
      \`character_name\` VARCHAR(128) NOT NULL DEFAULT '',
      \`text\` VARCHAR(500) NOT NULL,
      \`nearby\` VARCHAR(1000) NOT NULL DEFAULT '' COMMENT 'Spieler in der Nähe beim Erstellen',
      \`pos_x\` FLOAT NOT NULL DEFAULT 0,
      \`pos_y\` FLOAT NOT NULL DEFAULT 0,
      \`pos_z\` FLOAT NOT NULL DEFAULT 0,
      \`status\` VARCHAR(16) NOT NULL DEFAULT 'open' COMMENT 'open, in_progress, done',
      \`assignee_account_id\` INT NULL DEFAULT NULL COMMENT 'Bearbeiter (account.id)',
      \`assignee_name\` VARCHAR(128) NULL DEFAULT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`closed_at\` DATETIME NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_status_updated\` (\`status\`, \`updated_at\`),
      KEY \`idx_account_status\` (\`account_id\`, \`status\`),
      KEY \`idx_assignee_status\` (\`assignee_account_id\`, \`status\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`support_ticket_messages\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`ticket_id\` INT UNSIGNED NOT NULL,
      \`kind\` VARCHAR(16) NOT NULL COMMENT 'player, support, internal, system',
      \`author_account_id\` INT NOT NULL DEFAULT 0,
      \`author_name\` VARCHAR(128) NOT NULL DEFAULT '',
      \`text\` VARCHAR(500) NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_ticket\` (\`ticket_id\`, \`id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`market_ads\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`character_id\` INT NOT NULL,
      \`account_id\` INT NOT NULL,
      \`author_name\` VARCHAR(128) NOT NULL DEFAULT '',
      \`category\` VARCHAR(16) NOT NULL COMMENT 'vehicles, realestate, items, services, wanted',
      \`title\` VARCHAR(60) NOT NULL,
      \`text\` VARCHAR(500) NOT NULL,
      \`price\` INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'ganze Dollar, 0 = auf Anfrage',
      \`phone_number\` INT NOT NULL DEFAULT 0,
      \`fee\` INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'bezahlte Gebühr',
      \`status\` VARCHAR(16) NOT NULL DEFAULT 'active' COMMENT 'active, deleted (Ersteller), removed (Team)',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`expires_at\` DATETIME NOT NULL,
      \`deleted_at\` DATETIME NULL DEFAULT NULL,
      \`deleted_by\` INT NULL DEFAULT NULL COMMENT 'account.id',
      \`delete_reason\` VARCHAR(255) NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_status_expires\` (\`status\`, \`expires_at\`),
      KEY \`idx_character_status\` (\`character_id\`, \`status\`),
      KEY \`idx_category_status\` (\`category\`, \`status\`, \`expires_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`business_rental_fleet\` (
      \`vehicleID\` INT UNSIGNED NOT NULL,
      \`businessID\` INT UNSIGNED NOT NULL,
      \`pricePerHour\` INT UNSIGNED NOT NULL,
      \`createdAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`vehicleID\`),
      KEY \`idx_brf_business\` (\`businessID\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const FEATURE_MIGRATIONS: readonly Migration[] = [v044];
