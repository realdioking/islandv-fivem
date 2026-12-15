import type { Migration } from '../core/migrations';

/**
 * V103 CRASH (Betreiberauftrag 15.12.2026, docs/specs/CRASH-absturz-asservaten.md) – rein additiv, kein backupFirst.
 * - item_list 730 Militärkiste (Badfrak öffnet sie mit der Brechstange; Staat lagert sie in der Asservatenkammer),
 *   731 Beweismittelbox (Asservaten-Transport im Staats-LKW). INSERT IGNORE – vorhandene IDs werden nie überschrieben.
 * - crash_site: mögliche Absturzorte (maz/heli/both); vorbelegt, verwaltbar mit /absturzadmin.
 * - evidence_pool: Inhalt der unterwegs befindlichen Beweismittelboxen (Item → Menge) und evidence_state (Anzahl Boxen).
 */
const ITEM_SQL =
  'INSERT IGNORE INTO `item_list` (`itemID`, `name`, `weight`, `type_id`, `image`, `usable`, `value_one`, `value_two`, `value_three`, `description`, `price`) VALUES (?, ?, ?, 0, ?, 1, \' \', \' \', \' \', ?, 0)';
export const CRASH_ITEMS: readonly (readonly [id: number, name: string, weight: number, image: string, description: string])[] = [
  [730, 'Militärkiste', 8, 'case/militarycrate.png', 'Versiegelte Militärkiste aus einem Flugzeugwrack – mit einer Brechstange aufbrechen'],
  [731, 'Beweismittelbox', 5, 'case/evidencebox.png', 'Versiegelte Box aus der Asservatenkammer – zur Vernichtung bestimmt'],
];
/** [Art, Name, x, y, z] – Höhe ungefähr; das Wrack setzt der Client auf den Boden */
export const CRASH_SITES: readonly (readonly ['maz' | 'heli' | 'both', string, number, number, number])[] = [
  ['maz', 'Sandy Shores Flugfeld West', 1600.0, 3200.0, 40.5],
  ['maz', 'Paleto Forst', -650.0, 5450.0, 55.0],
  ['maz', 'Grapeseed Felder', 2300.0, 4900.0, 38.0],
  ['maz', 'Harmony Hügel', 750.0, 2600.0, 60.0],
  ['maz', 'Tongva Weinberge', -1800.0, 1900.0, 140.0],
  ['heli', 'Mount Chiliad Hang', 450.0, 5550.0, 700.0],
  ['heli', 'Vinewood Hills', 300.0, 1350.0, 240.0],
  ['heli', 'Great Chaparral', 100.0, 2900.0, 50.0],
  ['heli', 'Raton Canyon', -500.0, 4400.0, 50.0],
  ['heli', 'Sandy Shores Ost', 2100.0, 3600.0, 40.0],
  ['heli', 'San Chianski', 2950.0, 4550.0, 55.0],
];
const TABLE = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci';

const v103: Migration = {
  version: 103,
  name: 'crash_evidence',
  async up(ctx) {
    if (await ctx.tableExists('item_list')) {
      let added = 0;
      for (const [id, name, weight, image, description] of CRASH_ITEMS) added += (await ctx.db.execute(ITEM_SQL, [id, name, weight, image, description])).affectedRows;
      ctx.log(`item_list: ${added} CRASH-Items (730–731) ergänzt`);
    }
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`crash_site\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`kind\` ENUM('maz','heli','both') NOT NULL,
      \`name\` VARCHAR(48) NOT NULL,
      \`x\` DOUBLE NOT NULL,
      \`y\` DOUBLE NOT NULL,
      \`z\` DOUBLE NOT NULL,
      \`active\` TINYINT(1) NOT NULL DEFAULT 1,
      \`created_by\` INT NOT NULL DEFAULT 0,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`)
    ) ${TABLE}`);
    const [have] = await ctx.db.query('SELECT COUNT(*) AS c FROM `crash_site`');
    if (Number((have as { c?: unknown } | undefined)?.c ?? 0) === 0) {
      for (const [kind, name, x, y, z] of CRASH_SITES) await ctx.db.execute('INSERT INTO `crash_site` (`kind`, `name`, `x`, `y`, `z`) VALUES (?, ?, ?, ?, ?)', [kind, name, x, y, z]);
      ctx.log(`crash_site: ${CRASH_SITES.length} Absturzorte angelegt`);
    }
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`evidence_pool\` (
      \`item_id\` INT NOT NULL,
      \`amount\` INT UNSIGNED NOT NULL,
      PRIMARY KEY (\`item_id\`)
    ) ${TABLE} COMMENT='CRASH: Inhalt der Beweismittelboxen unterwegs'`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`evidence_state\` (
      \`id\` TINYINT UNSIGNED NOT NULL,
      \`boxes_out\` INT UNSIGNED NOT NULL DEFAULT 0,
      PRIMARY KEY (\`id\`)
    ) ${TABLE} COMMENT='CRASH: Anzahl Beweismittelboxen unterwegs'`);
    await ctx.db.execute('INSERT IGNORE INTO `evidence_state` (`id`, `boxes_out`) VALUES (1, 0)');
  },
};

export const CRASH_MIGRATIONS: readonly Migration[] = [v103];
