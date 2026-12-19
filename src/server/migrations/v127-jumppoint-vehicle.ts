import type { Migration } from '../core/migrations';

/**
 * V127 JUMPVEH (Betreiber 19.12.2026: „jumppoints auch mit fahrzeug nutzen … nur wenn bei dem jumppoint ein flag gesetzt
 * wird“). Rein additiv, Standard 0 = wie bisher nur zu Fuß (kein Backup nötig).
 * - `vehicle`: 1 = der Jumppoint ist mit Fahrzeug nutzbar.
 * - `vehicle_r_a` / `vehicle_r_b`: Blickrichtung (Grad), in der Fahrzeuge an Ende A (x/y/z) bzw. B (xx/yy/zz) ankommen;
 *   NULL = Fahrtrichtung beibehalten.
 *
 * JUMPBREAK (Betreiber 19.12.2026: „jumppoints sollen auch aufgebrochen werden können sowie die türen“):
 * - `break_item`: 65 = Dietrich (Vorgabe), 66 = Schweißbrenner, 0 = nicht aufbrechbar.
 * - `break_seconds`: Dauer des Aufbrechens.
 */
const v127: Migration = {
  version: 127,
  name: 'jumppoint_vehicle_break',
  async up(ctx) {
    if (!(await ctx.tableExists('jumppoint'))) return;
    await ctx.addColumnIfMissing('jumppoint', 'vehicle', "TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = mit Fahrzeug nutzbar'");
    await ctx.addColumnIfMissing('jumppoint', 'vehicle_r_a', "FLOAT NULL DEFAULT NULL COMMENT 'Ankunftsrichtung Fahrzeug Ende A'");
    await ctx.addColumnIfMissing('jumppoint', 'vehicle_r_b', "FLOAT NULL DEFAULT NULL COMMENT 'Ankunftsrichtung Fahrzeug Ende B'");
    await ctx.addColumnIfMissing('jumppoint', 'break_item', "INT NOT NULL DEFAULT 65 COMMENT 'Aufbrechen mit Item (65 Dietrich, 66 Schweißbrenner, 0 = nie)'");
    await ctx.addColumnIfMissing('jumppoint', 'break_seconds', "INT NOT NULL DEFAULT 60 COMMENT 'Dauer des Aufbrechens in Sekunden'");
  },
};

export const JUMPPOINT_VEHICLE_MIGRATIONS: readonly Migration[] = [v127];
