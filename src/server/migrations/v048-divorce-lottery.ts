import type { Migration } from '../core/migrations';

/**
 * V048 (13.12.2026, Betreiberfreigabe): Staatslotterie (economy/lottery.ts) – nur neue Tabellen, keine Bestandsdaten.
 * Die Scheidung beim DOJ (world/wedding.ts) braucht keine Schemaänderung: Sie setzt `characters.marriedCharacterID`
 * zurück (wie die Hochzeit es setzt) und bucht die Gebühr über `log_fraction_money`.
 *
 * - lottery_draws: eine Zeile je Ziehungstermin. `draw_key` (Termin „YYYY-MM-DD HH:MM“) ist eindeutig, damit ein Termin
 *   nie doppelt angelegt wird; `status` open → drawn wird in derselben Transaktion gesetzt, in der gezogen und
 *   ausgezahlt wird – nach einem Neustart wird eine gezogene Ziehung nicht erneut gezogen.
 * - lottery_tickets: ein Los je Zeile (Gewinnerlos = zufällige Zeile der Ziehung).
 */
const v048: Migration = {
  version: 48,
  name: 'lottery_draws_tickets',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`lottery_draws\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`draw_key\` VARCHAR(16) NOT NULL COMMENT 'Ziehungstermin YYYY-MM-DD HH:MM (Serverzeit), eindeutig',
      \`scheduled_at\` DATETIME NOT NULL COMMENT 'geplanter Ziehungszeitpunkt',
      \`status\` VARCHAR(8) NOT NULL DEFAULT 'open' COMMENT 'open, drawn',
      \`jackpot\` BIGINT NOT NULL DEFAULT 0 COMMENT 'Übertrag + Jackpot-Anteil der Loseinnahmen (ganze Dollar)',
      \`carried_in\` BIGINT NOT NULL DEFAULT 0 COMMENT 'aus der Vorziehung übertragener Jackpot',
      \`tickets_sold\` INT UNSIGNED NOT NULL DEFAULT 0,
      \`revenue\` BIGINT NOT NULL DEFAULT 0 COMMENT 'Loseinnahmen gesamt (Jackpot-Anteil + Geldsenke)',
      \`winner_character_id\` INT NULL DEFAULT NULL,
      \`winner_ticket_id\` INT UNSIGNED NULL DEFAULT NULL,
      \`payout\` BIGINT NOT NULL DEFAULT 0 COMMENT 'ausgezahlter Gewinn, 0 = kein Gewinner',
      \`carried_over\` BIGINT NOT NULL DEFAULT 0 COMMENT 'in die nächste Ziehung übertragener Jackpot',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`drawn_at\` DATETIME NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_lottery_draws_key\` (\`draw_key\`),
      KEY \`idx_lottery_draws_status\` (\`status\`, \`scheduled_at\`),
      KEY \`idx_lottery_draws_winner\` (\`winner_character_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`lottery_tickets\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`draw_id\` INT UNSIGNED NOT NULL,
      \`character_id\` INT NOT NULL,
      \`price\` INT UNSIGNED NOT NULL COMMENT 'bezahlter Lospreis (ganze Dollar)',
      \`channel\` VARCHAR(8) NOT NULL DEFAULT 'cityhall' COMMENT 'cityhall, phone',
      \`purchased_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_lottery_tickets_draw\` (\`draw_id\`, \`id\`),
      KEY \`idx_lottery_tickets_draw_character\` (\`draw_id\`, \`character_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const DIVORCE_LOTTERY_MIGRATIONS: readonly Migration[] = [v048];
