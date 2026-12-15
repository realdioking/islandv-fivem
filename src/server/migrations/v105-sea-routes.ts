import type { Migration } from '../core/migrations';

/**
 * V105 SEAROUTE (Betreiber 15.12.2026: „die Boot-Touren müssen mehr auf dem offenen Meer sein und nicht an den Garagen“).
 * Seerouten starten und enden jetzt an Übergabepunkten auf offener See (Frachter-Treffpunkte, 1–2 km vor der Küste) statt
 * an den Bootsgaragen. Geändert wird je Route nur ein Punkt, der noch genau auf der alten Garagen-Koordinate liegt (per
 * /schmuggeladmin oder /settings verschobene Punkte bleiben unangetastet). Dazu zwei Radarzonen auf den Seewegen, damit
 * die Army auch auf offener See etwas sieht (nur wenn der Name noch nicht existiert). Keine Daten werden gelöscht.
 */
type P = readonly [number, number, number];
const VESPUCCI_GARAGE: P = [-1005.7873, -1397.6328, 1.59539];
const PALETO_GARAGE: P = [-1612.3525, 5262.7017, 3.97414];
const CHUMASH_GARAGE: P = [-3427.9001, 952.2282, 8.34668];
const CAYO_GARAGE: P = [4764.4541, -4781.9834, 3.8015];
/** Übergabepunkte auf offener See (z = Wasseroberfläche) */
export const SEA_POINTS = {
  vespucci: [-2700, -1700, 0] as P,
  paleto: [-2400, 6900, 0] as P,
  chumash: [-4100, 1800, 0] as P,
  cayo: [4300, -4000, 0] as P,
};
/** [Routenname, alter Start, neuer Start, altes Ziel, neues Ziel] */
export const SEA_ROUTE_MOVES: readonly (readonly [string, P, P, P, P])[] = [
  ['Vespucci → Paleto Bay', VESPUCCI_GARAGE, SEA_POINTS.vespucci, PALETO_GARAGE, SEA_POINTS.paleto],
  ['Chumash → Cayo Perico', CHUMASH_GARAGE, SEA_POINTS.chumash, CAYO_GARAGE, SEA_POINTS.cayo],
  ['Paleto Bay → Chumash', PALETO_GARAGE, SEA_POINTS.paleto, CHUMASH_GARAGE, SEA_POINTS.chumash],
  ['Chumash → Vespucci', CHUMASH_GARAGE, SEA_POINTS.chumash, VESPUCCI_GARAGE, SEA_POINTS.vespucci],
];
/** [Name, x, y, Radius] – Seewege zwischen den Übergabepunkten (Art „see“) */
export const SEA_ZONES: readonly (readonly [string, number, number, number])[] = [
  ['Seeweg Pacific Bluffs', -3400, 50, 1000],
  ['Seeweg Paleto-Küste', -3250, 4350, 1200],
];

const v105: Migration = {
  version: 105,
  name: 'sea_routes_open_water',
  async up(ctx) {
    if (!(await ctx.tableExists('smuggle_route'))) return;
    let moved = 0;
    for (const [name, oldStart, newStart, oldDrop, newDrop] of SEA_ROUTE_MOVES) {
      moved += (
        await ctx.db.execute(
          "UPDATE `smuggle_route` SET `start_x` = ?, `start_y` = ?, `start_z` = ? WHERE `name` = ? AND `kind` = 'sea' AND ABS(`start_x` - ?) < 1 AND ABS(`start_y` - ?) < 1",
          [...newStart, name, oldStart[0], oldStart[1]],
        )
      ).affectedRows;
      moved += (
        await ctx.db.execute(
          "UPDATE `smuggle_route` SET `drop_x` = ?, `drop_y` = ?, `drop_z` = ? WHERE `name` = ? AND `kind` = 'sea' AND ABS(`drop_x` - ?) < 1 AND ABS(`drop_y` - ?) < 1",
          [...newDrop, name, oldDrop[0], oldDrop[1]],
        )
      ).affectedRows;
    }
    ctx.log(`smuggle_route: ${moved} Start-/Zielpunkt(e) auf offene See verlegt`);
    if (!(await ctx.tableExists('smuggle_radar_zone'))) return;
    let zones = 0;
    for (const [name, x, y, radius] of SEA_ZONES) {
      zones += (
        await ctx.db.execute(
          "INSERT INTO `smuggle_radar_zone` (`name`, `x`, `y`, `radius`, `kind`) SELECT ?, ?, ?, ?, 'sea' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `smuggle_radar_zone` WHERE `name` = ?)",
          [name, x, y, radius, name],
        )
      ).affectedRows;
    }
    ctx.log(`smuggle_radar_zone: ${zones} Seeweg-Zone(n) ergänzt`);
  },
};

export const SEA_ROUTE_MIGRATIONS: readonly Migration[] = [v105];
