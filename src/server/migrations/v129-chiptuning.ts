import type { Migration } from '../core/migrations';

/**
 * V129 CHIPTUNE (Betreiber 19.12.2026: „item Chip Tuning … illegal … beim händler nur mit schwarzgeld kaufen … nur ein
 * mechaniker einbauen … der staat soll ein OBD Scanner item bekommen … chiptuning +5 höchstgeschwindigkeit“).
 * Rein additiv, mehrfach ausführbar (kein Backup nötig).
 * - item_list 740 Chip Tuning, 741 OBD Scanner (eigene ID-Spanne 740+, benutzbar, Typ 6 Werkzeug).
 * - character_vehicles.chip_tuning: 1 = Chip eingebaut.
 * - chiptuning_point: Standorte des Chip-Tuning-Händlers (Ped-Zeile in `ped`, per /chiphaendler gesetzt – keine Vorbelegung).
 * - fraction_weapon: OBD Scanner im Ausrüstungslager von SAPD (2), FIB (3), GOV (6) und Army (7), ab Rang 0, kostenlos.
 */
const ITEM_SQL =
  'INSERT IGNORE INTO `item_list` (`itemID`, `name`, `weight`, `type_id`, `image`, `usable`, `value_one`, `value_two`, `value_three`, `description`, `price`) VALUES (?, ?, ?, 6, ?, 1, \' \', \' \', \' \', ?, 0)';
export const CHIPTUNE_ITEMS: readonly (readonly [id: number, name: string, weight: number, image: string, description: string])[] = [
  [740, 'Chip Tuning', 0.2, 'tools/chiptuning.svg', 'Illegales Steuergerät – ein Mechaniker baut es ein (mehr Höchstgeschwindigkeit)'],
  [741, 'OBD Scanner', 0.5, 'tools/obdscanner.svg', 'Diagnosegerät des Staates – prüft Fahrzeuge auf Chip-Tuning'],
];
/** Staatsfraktionen mit OBD Scanner im Ausrüstungslager (shared/fractions.ts STATE_FRACTIONS) */
export const OBD_FRACTIONS: readonly number[] = [2, 3, 6, 7];

const TABLE = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci';

const v129: Migration = {
  version: 129,
  name: 'chiptuning_obd',
  async up(ctx) {
    if (await ctx.tableExists('item_list')) {
      let added = 0;
      for (const [id, name, weight, image, description] of CHIPTUNE_ITEMS) added += (await ctx.db.execute(ITEM_SQL, [id, name, weight, image, description])).affectedRows;
      ctx.log(`item_list: ${added} Items (740–741) ergänzt`);
    }
    if (await ctx.tableExists('character_vehicles')) {
      await ctx.addColumnIfMissing('character_vehicles', 'chip_tuning', "TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = Chip-Tuning eingebaut'");
    }
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`chiptuning_point\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`name\` VARCHAR(48) NOT NULL,
      \`x\` DOUBLE NOT NULL,
      \`y\` DOUBLE NOT NULL,
      \`z\` DOUBLE NOT NULL,
      \`heading\` DOUBLE NOT NULL DEFAULT 0,
      \`ped_id\` INT UNSIGNED NULL DEFAULT NULL COMMENT 'Zeile in ped',
      \`active\` TINYINT(1) NOT NULL DEFAULT 1,
      \`created_by\` INT NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`)
    ) ${TABLE}`);
    if (await ctx.tableExists('fraction_weapon')) {
      let added = 0;
      for (const f of OBD_FRACTIONS) {
        // Kein UNIQUE-Schlüssel auf itemID verlassen: nur einfügen, wenn die Fraktion den Scanner noch nicht hat
        added += (
          await ctx.db.execute(
            "INSERT INTO `fraction_weapon` (`fractionID`, `title`, `description`, `function`, `fractionRank`, `isgtf`, `isfmedic`, `type`, `itemID`, `price`) " +
              "SELECT ?, 'OBD Scanner', '1x OBD Scanner', '', 0, 0, 0, 0, 741, 0 FROM DUAL " +
              'WHERE EXISTS (SELECT 1 FROM `fraction` WHERE `id` = ?) AND NOT EXISTS (SELECT 1 FROM `fraction_weapon` WHERE `fractionID` = ? AND `itemID` = 741)',
            [f, f, f],
          )
        ).affectedRows;
      }
      ctx.log(`fraction_weapon: OBD Scanner bei ${added} Staatsfraktionen ergänzt`);
    }
  },
};

export const CHIPTUNE_MIGRATIONS: readonly Migration[] = [v129];
