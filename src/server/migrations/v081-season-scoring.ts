import type { Migration } from '../core/migrations';

/** Index für die Saison-Ranglisten der Rennen (auch in tests/migrations.test.ts geprüft) */
export const RACE_SEASON_INDEX = 'idx_race_times_season';

/**
 * V081 (14.12.2026, Betreiberwunsch): Saison-Wertung für Rennen und Wettbewerbe (events/season-scoring.ts,
 * docs/specs/SEASON-wertung.md).
 *
 * - season_settlements: Auswertungsvermerk je Kalender-Saison (calendar_seasons.id). Der Primärschlüssel season_id
 *   macht die Auswertung am Saisonende idempotent – Vermerk, Ergebnisse und Gutschriften stehen in EINER Transaktion
 *   (auch nach einem Neustart oder bei zwei Instanzen nie doppelt). Name und Zeitraum als Schnappschuss (die Saison
 *   kann später gelöscht werden, das Ergebnis bleibt sichtbar).
 * - season_results: dauerhaftes Ergebnis je Tafel (`race` = Renn-Gesamtwertung, `track:<id>` = Strecke,
 *   `comp:<Kategorie>` = Wettbewerb) und Platz (Top 25): Charakter, Name/Tafelname als Schnappschuss, Messwert
 *   (Punkte, ms bzw. Wettbewerbswert), Anzeige, Preis; notified = 0 → Gewinner beim nächsten Einloggen benachrichtigen.
 * - Index idx_race_times_season (created_at, track_id, character_id, time_ms, invalidated_at) auf race_times: deckt die
 *   Saison-Rangliste (Zeitfenster über alle Strecken, beste gültige Zeit je Strecke/Fahrer) vollständig ab.
 * Kein Fremdschlüssel auf `characters` (wie die übrigen Tabellen des Bestands). Rein additiv, wiederholbar.
 */
const v081: Migration = {
  version: 81,
  name: 'season_scoring',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`season_settlements\` (
      \`season_id\` INT UNSIGNED NOT NULL COMMENT 'calendar_seasons.id',
      \`name\` VARCHAR(48) NOT NULL,
      \`starts_at\` DATE NOT NULL,
      \`ends_at\` DATE NOT NULL COMMENT 'letzter Tag (einschließlich)',
      \`settled_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`season_id\`),
      KEY \`idx_season_settled_end\` (\`ends_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`season_results\` (
      \`season_id\` INT UNSIGNED NOT NULL,
      \`board\` VARCHAR(24) NOT NULL COMMENT 'race, track:<id>, comp:<Kategorie>',
      \`place\` SMALLINT UNSIGNED NOT NULL,
      \`character_id\` INT NOT NULL,
      \`name\` VARCHAR(64) NOT NULL DEFAULT '',
      \`label\` VARCHAR(64) NOT NULL DEFAULT '' COMMENT 'Tafelname (z. B. Streckenname) als Schnappschuss',
      \`value\` BIGINT NOT NULL DEFAULT 0 COMMENT 'Punkte, Zeit (ms) bzw. Wettbewerbswert',
      \`display\` VARCHAR(32) NOT NULL DEFAULT '',
      \`amount\` INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Preis ($), 0 = nur Ehre',
      \`notified\` TINYINT(1) NOT NULL DEFAULT 1,
      PRIMARY KEY (\`season_id\`, \`board\`, \`place\`),
      KEY \`idx_season_results_pending\` (\`character_id\`, \`notified\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    if (!(await ctx.tableExists('race_times'))) {
      ctx.log('race_times fehlt – Saison-Index übersprungen');
      return;
    }
    await ctx.db.execute(
      `CREATE INDEX IF NOT EXISTS \`${RACE_SEASON_INDEX}\` ON \`race_times\` (\`created_at\`, \`track_id\`, \`character_id\`, \`time_ms\`, \`invalidated_at\`)`,
    );
  },
};

export const SEASON_SCORING_MIGRATIONS: readonly Migration[] = [v081];
