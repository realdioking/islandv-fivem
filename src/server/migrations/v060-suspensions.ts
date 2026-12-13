import type { Migration } from '../core/migrations';

/**
 * V060 (13.12.2026): Suspendierung von Beamten durch das FIB (fraction/suspension.ts, laptop/fib-suspension.ts).
 *
 * Rein additiv, vorhandene Daten bleiben unverändert:
 * - `characters.suspend` (Bestand, DATETIME „suspendiert bis“) bleibt die maßgebliche Spalte. Neu daneben Grund,
 *   Aussteller (ID + Name zum Zeitpunkt) und Zeitpunkt für die Liste der Suspendierten in der FIB-Verwaltung.
 *   Unbefristet = 9999-12-31 23:59:59 (shared/suspension.ts), keine eigene Spalte nötig.
 * - Index auf `characters.suspend` für die Liste der aktiv Suspendierten (`suspend > jetzt`).
 * - `log_suspension`: jede Suspendierung/Aufhebung (FIB-Verwaltung, Verwalten-Tab der Apps, /unsuspend). Aufbewahrung
 *   90 Tage wie Sanktionen (core/log-retention.ts, Kategorie admin). Indizes (target_character_id, created_at) für den
 *   Verlauf je Beamtem, created_at für „Letzte Vorgänge“ und die Log-Aufbewahrung.
 */
const v060: Migration = {
  version: 60,
  name: 'suspensions',
  async up(ctx) {
    await ctx.addColumnIfMissing('characters', 'suspend_reason', "VARCHAR(255) NULL DEFAULT NULL COMMENT 'Grund der aktiven Suspendierung (V060)'");
    await ctx.addColumnIfMissing('characters', 'suspend_by_id', "INT NULL DEFAULT NULL COMMENT 'characters.id des Ausstellers (V060)'");
    await ctx.addColumnIfMissing('characters', 'suspend_by_name', "VARCHAR(64) NULL DEFAULT NULL COMMENT 'Name des Ausstellers zum Zeitpunkt (V060)'");
    await ctx.addColumnIfMissing('characters', 'suspend_at', "DATETIME NULL DEFAULT NULL COMMENT 'Zeitpunkt der Suspendierung (V060)'");

    const idx = await ctx.db.query(
      'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1',
      ['characters', 'idx_characters_suspend'],
    );
    if (idx.length === 0) {
      await ctx.db.execute('ALTER TABLE `characters` ADD INDEX `idx_characters_suspend` (`suspend`)');
      ctx.log('Index idx_characters_suspend angelegt');
    }

    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`log_suspension\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`action\` VARCHAR(8) NOT NULL COMMENT 'suspend, lift',
      \`target_character_id\` INT NOT NULL,
      \`target_name\` VARCHAR(64) NOT NULL DEFAULT '',
      \`target_fraction_id\` INT NOT NULL DEFAULT 0,
      \`target_rank\` INT NOT NULL DEFAULT 0,
      \`until_at\` DATETIME NULL DEFAULT NULL COMMENT 'Ende (nur suspend)',
      \`unlimited\` TINYINT(1) NOT NULL DEFAULT 0,
      \`reason\` VARCHAR(255) NOT NULL DEFAULT '',
      \`actor_character_id\` INT NOT NULL,
      \`actor_account_id\` INT NOT NULL,
      \`actor_name\` VARCHAR(64) NOT NULL DEFAULT '',
      \`source\` VARCHAR(8) NOT NULL COMMENT 'fib (FIB-Verwaltung), app (Verwalten-Tab), admin (/unsuspend)',
      PRIMARY KEY (\`id\`),
      KEY \`idx_suspension_target_created\` (\`target_character_id\`, \`created_at\`),
      KEY \`idx_suspension_created\` (\`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const SUSPENSION_MIGRATIONS: readonly Migration[] = [v060];
