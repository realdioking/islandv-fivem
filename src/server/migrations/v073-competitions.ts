import type { Migration } from '../core/migrations';

/**
 * V073 (13.12.2026, Betreiberwunsch): Wettbewerbe Angeln und Jagd (economy/competitions.ts, docs/specs/COMP-angeln-jagd.md).
 *
 * - competition_catches: ein Wertungseintrag je Fang (Fisch: Art + Gewicht in Gramm) bzw. ausgenommenem Tier (Jagd:
 *   Art + Punkte). Geschrieben nur vom Server im bestehenden Fang-/Ausnehm-Ablauf. period_key = Wertungswoche
 *   (Montag "YYYY-MM-DD"; Testserver-Schnellmodus "YYYY-MM-DD HH:MM"), tournament_id = laufendes Turnier passender Art.
 * - competition_tournaments: vom Team gestartete, zeitlich begrenzte Turniere (Status running/finished/cancelled).
 * - competition_settlements: abgerechnete Zeiträume (Woche "YYYY-MM-DD…" bzw. Turnier "t:<id>"). Primärschlüssel
 *   verhindert eine doppelte Auszahlung (auch nach einem Neustart oder bei zwei Instanzen).
 * - competition_prizes: ausgezahlte Preise je Zeitraum/Kategorie/Platz; notified = 0 → Gewinner beim nächsten
 *   Einloggen persönlich benachrichtigen (wie lottery_draws.winner_notified, V061).
 * Kein Fremdschlüssel auf `characters` (wie die übrigen character_*-Tabellen des Bestands). Rein additiv.
 */
const v073: Migration = {
  version: 73,
  name: 'competitions',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`competition_catches\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`character_id\` INT NOT NULL,
      \`kind\` ENUM('fish','hunt') NOT NULL,
      \`species\` VARCHAR(24) NOT NULL COMMENT 'shared/competitions.ts FISH_SPECIES.key bzw. Tierart (deer, boar, coyote)',
      \`item_id\` INT NULL DEFAULT NULL COMMENT 'Fisch: gefangenes Item',
      \`measure\` INT UNSIGNED NOT NULL COMMENT 'Fisch: Gewicht in Gramm; Jagd: Punkte',
      \`period_key\` VARCHAR(16) NOT NULL COMMENT 'Wertungswoche (Montag) bzw. Schnellmodus-Takt',
      \`tournament_id\` INT UNSIGNED NULL DEFAULT NULL,
      \`caught_at\` DATETIME NOT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_comp_period\` (\`period_key\`, \`kind\`, \`character_id\`),
      KEY \`idx_comp_tournament\` (\`tournament_id\`, \`kind\`, \`character_id\`),
      KEY \`idx_comp_kind_time\` (\`kind\`, \`caught_at\`),
      KEY \`idx_comp_character\` (\`character_id\`, \`kind\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`competition_tournaments\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`title\` VARCHAR(48) NOT NULL,
      \`category\` VARCHAR(16) NOT NULL COMMENT 'fishBiggest, fishCount, huntPoints',
      \`starts_at\` DATETIME NOT NULL,
      \`ends_at\` DATETIME NOT NULL,
      \`status\` ENUM('running','finished','cancelled') NOT NULL DEFAULT 'running',
      \`created_by\` INT NOT NULL COMMENT 'Charakter-ID',
      \`ended_by\` INT NULL DEFAULT NULL COMMENT 'Charakter-ID bei vorzeitigem Ende/Abbruch',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_comp_tournament_status\` (\`status\`, \`ends_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`competition_settlements\` (
      \`period_key\` VARCHAR(20) NOT NULL,
      \`label\` VARCHAR(64) NOT NULL DEFAULT '',
      \`settled_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`period_key\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`competition_prizes\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`period_key\` VARCHAR(20) NOT NULL,
      \`category\` VARCHAR(16) NOT NULL,
      \`place\` TINYINT UNSIGNED NOT NULL,
      \`character_id\` INT NOT NULL,
      \`amount\` INT UNSIGNED NOT NULL,
      \`measure\` INT UNSIGNED NOT NULL DEFAULT 0,
      \`notified\` TINYINT(1) NOT NULL DEFAULT 0,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_comp_prize\` (\`period_key\`, \`category\`, \`place\`),
      KEY \`idx_comp_prize_pending\` (\`character_id\`, \`notified\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const COMPETITION_MIGRATIONS: readonly Migration[] = [v073];
