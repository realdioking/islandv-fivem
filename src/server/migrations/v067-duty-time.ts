import type { Migration } from '../core/migrations';

/**
 * V067 (13.12.2026): Dienstzeiterfassung der Staatsfraktionen (DUTY, fraction/duty-time.ts, laptop/duty-time.ts).
 *
 * Rein additiv, vorhandene Daten bleiben unverändert. Eine Zeile je Dienstabschnitt:
 * - Beginn/Ende, Fraktion, Rang beim Beginn, Spezialdienst ja/nein.
 * - `active_seconds` (gezählte Zeit) und `afk_seconds` (Zeit ohne Bewegung über der Einstellung dutyTime.afkMinutes,
 *   zählt nicht). `last_seen` = letzter Herzschlag (jede Minute); nach einem Absturz schließt der Start offene Zeilen mit
 *   `ended_at = last_seen` – so entstehen keine Phantomstunden.
 * - Abschnitte werden um Mitternacht geteilt, damit Woche/Monat exakt nach `started_at` summiert werden können.
 * Indizes: (fraction_id, started_at) Übersicht der Leitung, (character_id, started_at) Detail/eigene Stunden,
 * (ended_at) offene Abschnitte beim Start, (started_at) Aufbewahrung (dutyTime.retentionDays).
 */
const v067: Migration = {
  version: 67,
  name: 'duty-time',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`duty_session\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`character_id\` INT NOT NULL,
      \`fraction_id\` INT NOT NULL,
      \`fraction_rank\` INT NOT NULL DEFAULT 0 COMMENT 'Rang beim Beginn',
      \`special\` TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Spezialdienst',
      \`started_at\` DATETIME NOT NULL,
      \`ended_at\` DATETIME NULL DEFAULT NULL COMMENT 'NULL = läuft',
      \`last_seen\` DATETIME NOT NULL COMMENT 'letzter Herzschlag (jede Minute)',
      \`active_seconds\` INT UNSIGNED NOT NULL DEFAULT 0,
      \`afk_seconds\` INT UNSIGNED NOT NULL DEFAULT 0,
      \`end_reason\` VARCHAR(16) NULL DEFAULT NULL COMMENT 'off, switch, leave, midnight, shutdown, restart',
      PRIMARY KEY (\`id\`),
      KEY \`idx_duty_session_fraction_started\` (\`fraction_id\`, \`started_at\`),
      KEY \`idx_duty_session_character_started\` (\`character_id\`, \`started_at\`),
      KEY \`idx_duty_session_ended\` (\`ended_at\`),
      KEY \`idx_duty_session_started\` (\`started_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const DUTY_TIME_MIGRATIONS: readonly Migration[] = [v067];
