import type { Migration } from '../core/migrations';

/**
 * V065 (13.12.2026, Betreiberwunsch 13.12.2026 (dynamisches Szenario-Cap)): Ergebnisse der Szenarien
 * (fraction/szenario.ts, fraction/szenario-cap.ts).
 *
 * Rein additiv, keine Bestandsdaten betroffen. Eine Zeile je beendetem Szenario mit Cap (Start durch eine
 * Badfraktion, nicht Asservatenkammer, nicht /rob, nicht der Tresor-Hack):
 * - `winner`: 'bad' = Tresor aufgebrochen, 'state' = Fortschritt abgebrochen (Starter tot/gefesselt/abgebrochen/offline).
 * - `state_peak`/`bad_peak`: höchste gleichzeitige Zählung im Umkreis während des Laufs.
 * - `state_max`/`bad_max`: beim Start festgelegte Obergrenze (dynamisch aus der Bilanz der letzten Läufe).
 * - `over_state`/`over_bad`: Seite lag länger als die Kulanzzeit über ihrer Grenze (Team wurde informiert).
 * - `ignored`: /szenariocap reset (Projektleitung) – zählt nicht mehr zur Bilanz, bleibt aber erhalten.
 * Index (fraction_id, created_at) für die Bilanz je Fraktion.
 */
const v065: Migration = {
  version: 65,
  name: 'szenario_results',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`szenario_result\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`szenario_id\` INT NOT NULL,
      \`fraction_id\` INT NOT NULL COMMENT 'Starterfraktion (Badfraktion)',
      \`winner\` VARCHAR(5) NOT NULL COMMENT 'state oder bad',
      \`state_peak\` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      \`bad_peak\` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      \`state_max\` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      \`bad_max\` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      \`over_state\` TINYINT(1) NOT NULL DEFAULT 0,
      \`over_bad\` TINYINT(1) NOT NULL DEFAULT 0,
      \`ignored\` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = per /szenariocap reset aus der Bilanz genommen',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_szenario_result_fraction_created\` (\`fraction_id\`, \`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const SZENARIO_RESULT_MIGRATIONS: readonly Migration[] = [v065];
