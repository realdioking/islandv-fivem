import type { Migration } from '../core/migrations';

/**
 * Standard-Pool (V089): [Art, Messgröße, Zielmenge, Titel ('' = Standardtext der Messgröße), Erfahrung, Gewicht].
 * Nur Aktivitäten, die es im Bestand gibt (character/goals-core.ts GOAL_METRICS). Der Betreiber passt den Pool direkt in
 * der Tabelle an (ADR-022: Balancing über die Datenbank); INSERT IGNORE überschreibt geänderte Zeilen nie.
 */
export const GOAL_POOL_SEED: readonly (readonly ['daily' | 'weekly' | 'community', string, number, string, number, number])[] = [
  ['daily', 'fishCaught', 3, '', 1, 10],
  ['daily', 'routeStops', 5, '', 1, 10],
  ['daily', 'harvests', 20, '', 1, 10],
  ['daily', 'racesFinished', 1, '', 1, 8],
  ['daily', 'huntKills', 2, '', 1, 6],
  ['daily', 'paintballKills', 5, '', 1, 4],
  ['daily', 'socialPosts', 1, '', 1, 4],
  ['weekly', 'fishCaught', 25, '', 2, 10],
  ['weekly', 'routeStops', 40, '', 2, 10],
  ['weekly', 'harvests', 150, '', 2, 10],
  ['weekly', 'racesFinished', 5, '', 2, 8],
  ['weekly', 'huntKills', 15, '', 2, 6],
  ['weekly', 'paintballKills', 30, '', 2, 4],
  ['weekly', 'socialPosts', 5, '', 2, 4],
  ['community', 'fishKg', 5000, '', 0, 10],
  ['community', 'routeStops', 500, '', 0, 10],
  ['community', 'harvests', 5000, '', 0, 6],
  ['community', 'racesFinished', 300, '', 0, 6],
];

/**
 * V089 (14.12.2026, Betreiberwunsch „Tages-/Wochenziele, Gemeinschaftsziel“; docs/specs/GOALS-tages-wochenziele.md).
 *
 * - goal_pool: konfigurierbarer Zielpool (daily/weekly/community) mit Zielmenge, Titel, Erfahrung (Sozialstufe) und
 *   Gewicht für die Zufallsauswahl; enabled = 0 nimmt einen Eintrag aus der Auswahl (laufende Ziele bleiben).
 *   Eindeutig je (Art, Messgröße, Zielmenge) → INSERT IGNORE des Standard-Pools ist wiederholbar.
 * - character_goals: zugeteilte Ziele je Charakter und Zeitraum (Primärschlüssel Charakter + Zeitraum + Platz →
 *   doppelte Zuteilung unmöglich, auch nach einem Neustart oder bei gleichzeitigem Laden). Titel/Ziel/Erfahrung als
 *   Kopie, damit eine spätere Pool-Änderung laufende Ziele nicht verändert. completed_at wird genau einmal gesetzt
 *   (UPDATE … WHERE completed_at IS NULL) – nur dann gibt es die Belohnung.
 * - community_goals: ein Gemeinschaftsziel je Woche (period_key eindeutig); reached_at genau einmal, calendar_entry_id =
 *   ausgelöster Kalender-Effekt (calendar_entries, V069).
 * - community_goal_contrib: Beiträge je Woche, Messgröße und Charakter (alle Messgrößen werden mitgezählt, damit ein
 *   Wechsel der Messgröße durch das Team nichts verliert).
 * Kein Fremdschlüssel auf `characters` (wie die übrigen character_*-Tabellen). Rein additiv, kein Backup nötig.
 */
const v089: Migration = {
  version: 89,
  name: 'goals',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`goal_pool\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`kind\` ENUM('daily','weekly','community') NOT NULL,
      \`metric\` VARCHAR(24) NOT NULL COMMENT 'character/goals-core.ts GOAL_METRICS',
      \`target\` INT UNSIGNED NOT NULL,
      \`title\` VARCHAR(64) NOT NULL DEFAULT '' COMMENT 'leer = Standardtext der Messgröße',
      \`xp\` TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Erfahrung (Sozialstufe) bei Abschluss; Gemeinschaftsziel: ungenutzt',
      \`weight\` SMALLINT UNSIGNED NOT NULL DEFAULT 10 COMMENT 'Gewicht der Zufallsauswahl',
      \`enabled\` TINYINT(1) NOT NULL DEFAULT 1,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_goal_pool\` (\`kind\`, \`metric\`, \`target\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`character_goals\` (
      \`character_id\` INT NOT NULL,
      \`period_key\` VARCHAR(20) NOT NULL COMMENT 'D<Tag> bzw. W<Montag>, Schnellmodus mit Uhrzeit',
      \`slot\` TINYINT UNSIGNED NOT NULL,
      \`pool_id\` INT UNSIGNED NOT NULL,
      \`metric\` VARCHAR(24) NOT NULL,
      \`target\` INT UNSIGNED NOT NULL,
      \`title\` VARCHAR(64) NOT NULL,
      \`xp\` TINYINT UNSIGNED NOT NULL DEFAULT 0,
      \`progress\` INT UNSIGNED NOT NULL DEFAULT 0,
      \`rerolled\` TINYINT(1) NOT NULL DEFAULT 0,
      \`completed_at\` DATETIME NULL DEFAULT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`character_id\`, \`period_key\`, \`slot\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`community_goals\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`period_key\` VARCHAR(20) NOT NULL,
      \`metric\` VARCHAR(24) NOT NULL,
      \`target\` INT UNSIGNED NOT NULL,
      \`title\` VARCHAR(64) NOT NULL,
      \`effect\` VARCHAR(16) NOT NULL DEFAULT 'none' COMMENT 'none, double_payday, job_bonus (events/calendar-core.ts)',
      \`effect_factor\` DECIMAL(4,2) NULL DEFAULT NULL,
      \`effect_hours\` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      \`reached_at\` DATETIME NULL DEFAULT NULL,
      \`calendar_entry_id\` INT UNSIGNED NULL DEFAULT NULL,
      \`created_by\` INT NULL DEFAULT NULL COMMENT 'Charakter-ID bei Festlegung durch das Team, NULL = automatisch',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` DATETIME NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_community_goal_period\` (\`period_key\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`community_goal_contrib\` (
      \`period_key\` VARCHAR(20) NOT NULL,
      \`metric\` VARCHAR(24) NOT NULL,
      \`character_id\` INT NOT NULL,
      \`amount\` INT UNSIGNED NOT NULL DEFAULT 0,
      PRIMARY KEY (\`period_key\`, \`metric\`, \`character_id\`),
      KEY \`idx_community_contrib_top\` (\`period_key\`, \`metric\`, \`amount\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    for (const [kind, metric, target, title, xp, weight] of GOAL_POOL_SEED) {
      await ctx.db.execute('INSERT IGNORE INTO `goal_pool` (`kind`, `metric`, `target`, `title`, `xp`, `weight`) VALUES (?, ?, ?, ?, ?, ?)', [kind, metric, target, title, xp, weight]);
    }
  },
};

export const GOALS_MIGRATIONS: readonly Migration[] = [v089];
