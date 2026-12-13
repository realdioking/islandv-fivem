import type { Migration } from '../core/migrations';

/**
 * V066 (13.12.2026, Betreiberwunsch „Betriebs-Paket“, docs/specs/OPS-betrieb.md) – rein additiv, keine Bestandsdaten.
 * - log_client_error: Client-/Oberflächen-Fehler je Fehlerart (Fingerabdruck) und Stunde mit Zähler
 *   (ops/client-errors.ts). Aufbewahrung über core/log-retention (Kategorie „feature“, Datumsspalte `hour`).
 * - economy_snapshot: Tagesbericht Wirtschaft (ops/economy-report.ts), je Tag und Art (daily/manual) eine Zeile.
 * - support_ticket_context: Spielerzustand bei der letzten /support-Anfrage je Ticket (ops/support-context.ts).
 * - Datumsindizes für die Zeitfenster des Tagesberichts auf Bestandstabellen (nur falls Tabelle/Spalte vorhanden):
 *   log_fraction_money(date), log_business_money(dateTime), log_login(time). log_money(date) besteht seit V047.
 */
const v066: Migration = {
  version: 66,
  name: 'ops_client_errors_economy_support_context',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`log_client_error\` (
      \`fingerprint\` CHAR(16) NOT NULL COMMENT 'Fehlerart (shared/error-telemetry errorFingerprint)',
      \`hour\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Stundenbeginn (Serverzeit)',
      \`source\` VARCHAR(8) NOT NULL COMMENT 'client oder nui',
      \`origin\` VARCHAR(80) NOT NULL DEFAULT '' COMMENT 'Event, Vue-Hinweis, window.onerror …',
      \`message\` VARCHAR(300) NOT NULL,
      \`stack\` VARCHAR(1500) NOT NULL DEFAULT '',
      \`window_name\` VARCHAR(40) NOT NULL DEFAULT '' COMMENT 'offenes Fenster beim Fehler',
      \`version\` VARCHAR(32) NOT NULL DEFAULT '' COMMENT 'Ressourcen-Version des Clients',
      \`count\` INT UNSIGNED NOT NULL DEFAULT 0,
      \`last_seen\` DATETIME NOT NULL,
      \`last_account_id\` INT NULL DEFAULT NULL,
      \`last_character_id\` INT NULL DEFAULT NULL,
      PRIMARY KEY (\`fingerprint\`, \`hour\`),
      KEY \`idx_client_error_hour\` (\`hour\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`economy_snapshot\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`day\` DATE NOT NULL,
      \`kind\` VARCHAR(8) NOT NULL COMMENT 'daily (Planer) oder manual (/wirtschaft neu)',
      \`money_hand\` DECIMAL(20,2) NOT NULL DEFAULT 0,
      \`money_bank\` DECIMAL(20,2) NOT NULL DEFAULT 0,
      \`money_fraction\` DECIMAL(20,2) NOT NULL DEFAULT 0,
      \`money_business\` DECIMAL(20,2) NOT NULL DEFAULT 0,
      \`money_total\` DECIMAL(20,2) NOT NULL DEFAULT 0,
      \`characters\` INT UNSIGNED NOT NULL DEFAULT 0,
      \`players_online\` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      \`players_peak\` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      \`unique_logins\` INT UNSIGNED NOT NULL DEFAULT 0,
      \`log_in\` DECIMAL(20,2) NOT NULL DEFAULT 0 COMMENT 'Summe Zugänge log_money 24 h',
      \`log_out\` DECIMAL(20,2) NOT NULL DEFAULT 0 COMMENT 'Summe Abgänge log_money 24 h',
      \`anomalies\` INT UNSIGNED NOT NULL DEFAULT 0,
      \`report\` MEDIUMTEXT NOT NULL COMMENT 'vollständiger Bericht (JSON)',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_economy_snapshot_day_kind\` (\`day\`, \`kind\`),
      KEY \`idx_economy_snapshot_created\` (\`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`support_ticket_context\` (
      \`ticket_id\` INT UNSIGNED NOT NULL COMMENT 'support_tickets.id',
      \`context\` TEXT NOT NULL COMMENT 'JSON: Position, Dimension, Fahrzeug, Gesundheit, Geld, letzte Fehler, Spieler in der Nähe …',
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`ticket_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    const dateIndexes: [table: string, column: string, index: string][] = [
      ['log_fraction_money', 'date', 'idx_lfm_date'],
      ['log_business_money', 'dateTime', 'idx_lbm_datetime'],
      ['log_login', 'time', 'idx_ll_time'],
    ];
    for (const [table, column, index] of dateIndexes) {
      if ((await ctx.tableExists(table)) && (await ctx.columnExists(table, column))) {
        await ctx.db.execute(`CREATE INDEX IF NOT EXISTS \`${index}\` ON \`${table}\` (\`${column}\`)`);
      }
    }
  },
};

export const OPS_MIGRATIONS: readonly Migration[] = [v066];
