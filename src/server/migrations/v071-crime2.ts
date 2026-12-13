import type { Migration } from '../core/migrations';

/**
 * V071 (13.12.2026, Betreiberwunsch CRIME2): Schwarzgeld, Geldwäsche, Schmuggel mit Army-Radar
 * (economy/laundering.ts, economy/smuggling.ts, docs/specs/CRIME2-schmuggel-geldwaesche.md). Rein additiv, mehrfach ausführbar.
 *
 * - item_list 710 „Schwarzgeld“ (Bündel à 100 $, 0,01 kg) und 711 „Schmuggelkiste“ (5 kg) per INSERT IGNORE. Eigene ID-Spanne
 *   (710+) statt der nächsten freien Nummer, damit parallel angelegte Items anderer Systeme nicht kollidieren.
 * - business.launders: Firma darf Geld waschen (Admin-Kennzeichen, Standard 0).
 * - laundering_point: NPC-Wäscher (mit Ped-Zeile in `ped`), per /waschadmin gesetzt – keine Vorbelegung.
 * - laundering_order: Wasch-Aufträge (zugleich Protokoll), Indizes für Tageslimit je Charakter/Firma und fällige Aufträge.
 * - smuggle_route / smuggle_radar_zone: Routen und Radarzonen, vorbelegt aus vorhandenen Datenpunkten (Garagen-Koordinaten
 *   aus `garages`: Vespucci-/Paleto-/Chumash-Bootsgarage, BOOT_ISLAND, Grapeseed-/Sandy-Flughafen, Island Heli Garage,
 *   Heli-Garage LSIA; Fort Zancudo aus ped 142). Feste IDs 1–4 – Tabellen sind neu, INSERT IGNORE hält es idempotent.
 * - log_smuggling, log_dirty_money: Protokolle.
 */
const ITEM_SQL =
  'INSERT IGNORE INTO `item_list` (`itemID`, `name`, `weight`, `type_id`, `image`, `usable`, `value_one`, `value_two`, `value_three`, `description`, `price`) VALUES (?, ?, ?, ?, ?, 0, \' \', \' \', \' \', ?, 0)';
export const CRIME2_ITEMS: readonly (readonly [id: number, name: string, weight: number, type: number, image: string, description: string])[] = [
  [710, 'Schwarzgeld', 0.01, 0, 'other/dirtymoney.png', 'Bündel à 100 $ – nur beim Geldwäscher oder über eine Firma nutzbar'],
  [711, 'Schmuggelkiste', 5, 0, 'case/chest.png', 'Schmuggelware – mit Boot bzw. Heli/Flugzeug zum Abgabepunkt bringen'],
];

/** [id, Name, Art, Start x/y/z, Ziel x/y/z] – Koordinaten aus `garages` */
export const CRIME2_ROUTES: readonly (readonly [number, string, 'sea' | 'air', number, number, number, number, number, number])[] = [
  [1, 'Vespucci → Paleto Bay', 'sea', -1005.7873, -1397.6328, 1.59539, -1612.3525, 5262.7017, 3.97414],
  [2, 'Chumash → Cayo Perico', 'sea', -3427.9001, 952.2282, 8.34668, 4764.4541, -4781.9834, 3.8015],
  [3, 'Grapeseed → Cayo Perico', 'air', 2138.6335, 4795.2212, 41.0509, 4436.4824, -4482.7329, 4.3144],
  [4, 'Sandy Shores → LSIA', 'air', 1759.5706, 3298.717, 41.937, -1120.0154, -2840.3525, 14.3058],
];
/** [id, Name, x, y, Radius, Art] – Mittelpunkte aus Datenpunkten (ped 142 Fort Zancudo, `garages`) */
export const CRIME2_ZONES: readonly (readonly [number, string, number, number, number, 'sea' | 'air' | 'both'])[] = [
  [1, 'Luftraum Fort Zancudo', -2347.6702, 3268.9075, 1500, 'air'],
  [2, 'Küste Paleto Bay', -1612.3525, 5262.7017, 700, 'sea'],
  [3, 'Cayo Perico', 4764.4541, -4781.9834, 1500, 'both'],
  [4, 'Luftraum LSIA', -1120.0154, -2840.3525, 1200, 'air'],
];

const TABLE = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci';

const v071: Migration = {
  version: 71,
  name: 'crime2-smuggling-laundering',
  async up(ctx) {
    if (await ctx.tableExists('item_list')) {
      let added = 0;
      for (const [id, name, weight, type, image, description] of CRIME2_ITEMS) added += (await ctx.db.execute(ITEM_SQL, [id, name, weight, type, image, description])).affectedRows;
      ctx.log(`item_list: ${added} CRIME2-Items (710–711) ergänzt`);
    }
    if (await ctx.tableExists('business')) {
      await ctx.addColumnIfMissing('business', 'launders', "TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'CRIME2: Firma wäscht Geld (Admin)'");
    }
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`laundering_point\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`name\` VARCHAR(48) NOT NULL,
      \`x\` DOUBLE NOT NULL,
      \`y\` DOUBLE NOT NULL,
      \`z\` DOUBLE NOT NULL,
      \`ped_id\` INT UNSIGNED NULL DEFAULT NULL COMMENT 'Zeile in ped',
      \`active\` TINYINT(1) NOT NULL DEFAULT 1,
      \`created_by\` INT NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`)
    ) ${TABLE}`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`laundering_order\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`character_id\` INT NOT NULL,
      \`business_id\` INT NULL DEFAULT NULL COMMENT 'Wäsche über eine Firma (Gutschrift aufs Firmenkonto)',
      \`point_id\` INT UNSIGNED NULL DEFAULT NULL COMMENT 'Wäsche beim NPC-Wäscher (Bar-Abholung)',
      \`dirty_amount\` INT UNSIGNED NOT NULL,
      \`fee_amount\` INT UNSIGNED NOT NULL,
      \`clean_amount\` INT UNSIGNED NOT NULL,
      \`ready_at\` DATETIME NOT NULL,
      \`status\` ENUM('pending','ready','credited','collected') NOT NULL DEFAULT 'pending',
      \`reported\` TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Verdachtsmeldung ans FIB',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`done_at\` DATETIME NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      KEY \`idx_laundering_character\` (\`character_id\`, \`created_at\`),
      KEY \`idx_laundering_business\` (\`business_id\`, \`created_at\`),
      KEY \`idx_laundering_due\` (\`status\`, \`ready_at\`)
    ) ${TABLE}`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`smuggle_route\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`name\` VARCHAR(48) NOT NULL,
      \`kind\` ENUM('sea','air') NOT NULL,
      \`start_x\` DOUBLE NOT NULL,
      \`start_y\` DOUBLE NOT NULL,
      \`start_z\` DOUBLE NOT NULL,
      \`drop_x\` DOUBLE NULL DEFAULT NULL,
      \`drop_y\` DOUBLE NULL DEFAULT NULL,
      \`drop_z\` DOUBLE NULL DEFAULT NULL,
      \`enabled\` TINYINT(1) NOT NULL DEFAULT 1,
      \`created_by\` INT NOT NULL DEFAULT 0,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`)
    ) ${TABLE}`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`smuggle_radar_zone\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`name\` VARCHAR(48) NOT NULL,
      \`x\` DOUBLE NOT NULL,
      \`y\` DOUBLE NOT NULL,
      \`radius\` INT UNSIGNED NOT NULL,
      \`kind\` ENUM('sea','air','both') NOT NULL DEFAULT 'both',
      \`created_by\` INT NOT NULL DEFAULT 0,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`)
    ) ${TABLE}`);
    for (const r of CRIME2_ROUTES) {
      await ctx.db.execute('INSERT IGNORE INTO `smuggle_route` (`id`, `name`, `kind`, `start_x`, `start_y`, `start_z`, `drop_x`, `drop_y`, `drop_z`, `enabled`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)', [...r]);
    }
    for (const z of CRIME2_ZONES) {
      await ctx.db.execute('INSERT IGNORE INTO `smuggle_radar_zone` (`id`, `name`, `x`, `y`, `radius`, `kind`) VALUES (?, ?, ?, ?, ?, ?)', [...z]);
    }
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`log_smuggling\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`character_id\` INT NOT NULL,
      \`fraction_id\` INT NOT NULL DEFAULT 0,
      \`route_id\` INT UNSIGNED NOT NULL,
      \`result\` ENUM('started','delivered','dead','left','timeout','lost','cancelled') NOT NULL,
      \`reward\` INT UNSIGNED NOT NULL DEFAULT 0,
      \`dirty\` TINYINT(1) NOT NULL DEFAULT 0,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_smuggling_character\` (\`character_id\`, \`created_at\`),
      KEY \`idx_smuggling_created\` (\`created_at\`)
    ) ${TABLE}`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`log_dirty_money\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`character_id\` INT NOT NULL,
      \`amount\` INT NOT NULL COMMENT 'positiv = erhalten, negativ = zur Wäsche gegeben',
      \`source\` VARCHAR(64) NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_dirty_character\` (\`character_id\`, \`created_at\`),
      KEY \`idx_dirty_created\` (\`created_at\`)
    ) ${TABLE}`);
  },
};

export const CRIME2_MIGRATIONS: readonly Migration[] = [v071];
