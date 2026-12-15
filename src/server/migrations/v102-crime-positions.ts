import type { Migration } from '../core/migrations';

/**
 * V102 (Betreiberwunsch 15.12.2026: „für Schmuggel und Hehler gerne Positionen raussuchen fürs Erste“).
 *
 * Schmuggel: vier zusätzliche Routen. Start- und Abgabepunkte stammen aus Bestands-Datenpunkten der Tabelle `garages`
 * (Boots-/Flughafen-/Heli-Garagen, ingame im Bestand genutzt): Bootsgarage Paleto, Bootsgarage Chumash, Vespucci
 * Bootsgarage, Heli-Garage LSIA, Sandy-Flughafen, Sandy-Heli, Island Heli Garage. Angelegt nur, wenn es noch keine
 * Route mit diesem Namen gibt (das Team kann sie mit /schmuggeladmin ändern/entfernen).
 *
 * Hehler „für alle“: vier Standorte mit Ped, nur wenn noch KEIN aktiver Standort existiert (vom Team gesetzte Standorte
 * bleiben unberührt). Lage jeweils einige Meter neben Bestands-Datenpunkten (Ped „Fahrzeug Export“ am Hafen, LKW-Garage
 * Paleto, Sandy Garage, Cypress Flats Garage), damit Höhe und Boden stimmen; ingame noch nicht geprüft – verschieben mit
 * /hehleradmin punkt remove/add. Rein additiv (nur INSERT), kein backupFirst.
 */
export const V102_SMUGGLE_ROUTES: readonly (readonly [string, 'sea' | 'air', number, number, number, number, number, number])[] = [
  ['Paleto Bay → Chumash', 'sea', -1612.3525, 5262.7017, 3.97414, -3427.9001, 952.2282, 8.34668],
  ['Chumash → Vespucci', 'sea', -3427.9001, 952.2282, 8.34668, -1005.7873, -1397.6328, 1.59539],
  ['LSIA → Sandy Shores', 'air', -1120.0154, -2840.3525, 14.3058, 1759.5706, 3298.717, 41.937],
  ['Sandy Shores (Heli) → Cayo Perico', 'air', 1772.3929, 3227.1604, 42.7352, 4436.4824, -4482.7329, 4.3144],
];
/** [Name, x, y, z, heading] */
export const V102_FENCE_POINTS: readonly (readonly [string, number, number, number, number])[] = [
  ['Hafen Terminal', -140.5, -2392.0, 6.0, 176.3],
  ['Paleto Bay Hinterhof', -8.5, 6300.5, 31.38, 31.4],
  ['Sandy Shores Hinterhof', 1745.5, 3714.0, 34.14, 16.9],
  ['Cypress Flats Industrie', 967.5, -2441.0, 31.23, 177.5],
];
export const FENCE_PED_MODEL = 'g_m_m_armlieut_01';

const v102: Migration = {
  version: 102,
  name: 'crime_positions',
  async up(ctx) {
    let routes = 0;
    for (const [name, kind, sx, sy, sz, dx, dy, dz] of V102_SMUGGLE_ROUTES) {
      const [exists] = await ctx.db.query('SELECT `id` FROM `smuggle_route` WHERE `name` = ? LIMIT 1', [name]);
      if (exists) continue;
      await ctx.db.execute('INSERT INTO `smuggle_route` (`name`, `kind`, `start_x`, `start_y`, `start_z`, `drop_x`, `drop_y`, `drop_z`, `enabled`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)', [name, kind, sx, sy, sz, dx, dy, dz]);
      routes++;
    }
    ctx.log(`smuggle_route: ${routes} Route(n) ergänzt`);
    const [active] = await ctx.db.query('SELECT COUNT(*) AS c FROM `fence_point` WHERE `active` = 1');
    if (Number((active as { c?: unknown } | undefined)?.c ?? 0) > 0) {
      ctx.log('fence_point: es gibt bereits aktive Hehler-Standorte – nichts ergänzt');
      return;
    }
    for (const [name, x, y, z, r] of V102_FENCE_POINTS) {
      const ped = await ctx.db.execute('INSERT INTO `ped` (`x`, `y`, `z`, `r`, `pedName`, `description`, `disabled`) VALUES (?, ?, ?, ?, ?, ?, 0)', [x, y, z, r, FENCE_PED_MODEL, `Hehler: ${name}`]);
      await ctx.db.execute('INSERT INTO `fence_point` (`name`, `x`, `y`, `z`, `heading`, `ped_id`, `active`, `created_by`) VALUES (?, ?, ?, ?, ?, ?, 1, 0)', [name, x, y, z, r, Number(ped.insertId)]);
    }
    ctx.log(`fence_point: ${V102_FENCE_POINTS.length} Hehler-Standorte angelegt`);
  },
};

export const CRIME_POSITION_MIGRATIONS: readonly Migration[] = [v102];
