import type { Migration } from '../core/migrations';

/**
 * V126 ELEVATOR (Betreiber 19.12.2026: „bau das in jumppoint mit ein das man jumppoints miteinander koppeln kann“).
 * Rein additiv, keine Bestandsdaten geändert (kein Backup nötig).
 * - `elevator`: Aufzugsnummer; gleiche Nummer = gekoppelt (Stockwerk-Menü). NULL = einzelner Jumppoint (direkt springen).
 * - `floor_a` / `floor_b`: Stockwerkname für Ende A (x/y/z) bzw. B (xx/yy/zz); leer = automatisch „Ebene n“.
 */
const v126: Migration = {
  version: 126,
  name: 'jumppoint_elevator',
  async up(ctx) {
    if (!(await ctx.tableExists('jumppoint'))) return;
    await ctx.addColumnIfMissing('jumppoint', 'elevator', "INT NULL DEFAULT NULL COMMENT 'Aufzugsnummer (gleich = gekoppelt)'");
    await ctx.addColumnIfMissing('jumppoint', 'floor_a', "VARCHAR(40) NOT NULL DEFAULT '' COMMENT 'Stockwerkname Ende A'");
    await ctx.addColumnIfMissing('jumppoint', 'floor_b', "VARCHAR(40) NOT NULL DEFAULT '' COMMENT 'Stockwerkname Ende B'");
  },
};

export const ELEVATOR_MIGRATIONS: readonly Migration[] = [v126];
