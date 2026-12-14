import type { Migration } from '../core/migrations';

/**
 * V092 HEAT2 (Betreiberauftrag 14.12.2026, docs/specs/HEAT2-alle-illegalen.md) – rein additiv, wiederholbar, keine
 * Bestandsdaten geändert (kein Backup nötig).
 *
 * - crime_heat.activity: letzte Aktivitätsart je Subjekt (fraction/heat.ts HeatActivity, z. B. „fence“, „burglary“),
 *   damit der Tipp an SAPD/FIB auch nach einem Neustart sagt, worum es geht. NULL = Altbestand (allgemeiner Text).
 * - fence_closure: Schließung/Umzug des Hehlers „für alle“ nach „Hehler hochnehmen“ (crime/fence-heat.ts) je Standort
 *   (fence_point.id): gesperrt bis, verbrannt (Hehler arbeitet woanders), Zeitpunkt und Charakter des Zugriffs.
 */
const v092: Migration = {
  version: 92,
  name: 'heat2_activity_fence_closure',
  async up(ctx) {
    if ((await ctx.tableExists('crime_heat')) && !(await ctx.columnExists('crime_heat', 'activity'))) {
      await ctx.db.execute("ALTER TABLE `crime_heat` ADD COLUMN `activity` VARCHAR(16) NULL DEFAULT NULL COMMENT 'letzte Aktivitätsart (HEAT2)' AFTER `level`");
    }
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`fence_closure\` (
      \`point_id\` INT UNSIGNED NOT NULL COMMENT 'fence_point.id',
      \`closed_until\` DATETIME NOT NULL,
      \`burned\` TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1 = Hehler arbeitet an einem anderen Standort, sobald einer offen ist',
      \`busted_at\` DATETIME NOT NULL,
      \`busted_by\` INT NULL DEFAULT NULL COMMENT 'Charakter-ID des Beamten',
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`point_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const HEAT2_MIGRATIONS: readonly Migration[] = [v092];
