import type { Migration } from '../core/migrations';

/**
 * V080 (13.12.2026, Betreiberwunsch CRIMEX): Wertsachen als Einbruchsbeute und Hehler „für alle“
 * (crime/burglary.ts, crime/fence.ts, docs/specs/CRIMEX-wertsachen-hehler.md). Rein additiv, mehrfach ausführbar.
 *
 * - item_list 720–723 (Halskette, Ring, Armbanduhr, Luxusuhr) per INSERT IGNORE. Eigene ID-Spanne 720+ (wie CRIME2 710+),
 *   damit parallel angelegte Items anderer Systeme nicht kollidieren. Typ 0 (Rohstoff/Wertsache wie Goldbarren 71),
 *   nicht benutzbar, Preis 0; stapelbar wie alle Items (begrenzt nur über das Gewicht).
 * - dealer_items: Der Gang-Hehler „Goldhandel“ (Dealer 7, Bestand: kauft Goldbarren) kauft zusätzlich Schmuck und Uhren –
 *   mit höheren Preisen als der neue Hehler „für alle“. INSERT IGNORE über den Bestands-Schlüssel (dealerID, itemID):
 *   vorhandene Zeilen bleiben unverändert; leere `function` = Verkauf über dealer_sell_item (Serverpreis, SEC-68).
 * - fence_point: Standorte des Hehlers „für alle“ (Ped-Zeile in `ped`, per /hehleradmin gesetzt – keine Vorbelegung).
 * - fence_sale: Verkäufe (Protokoll und Grundlage des Tageslimits je Charakter), Index (character_id, created_at).
 */
const ITEM_SQL =
  'INSERT IGNORE INTO `item_list` (`itemID`, `name`, `weight`, `type_id`, `image`, `usable`, `value_one`, `value_two`, `value_three`, `description`, `price`) VALUES (?, ?, ?, 0, ?, 0, \' \', \' \', \' \', ?, 0)';
export const CRIMEX_ITEMS: readonly (readonly [id: number, name: string, weight: number, image: string, description: string])[] = [
  [720, 'Halskette', 0.05, 'valuables/necklace.svg', 'Goldene Halskette – beim Hehler zu Geld machen'],
  [721, 'Ring', 0.02, 'valuables/ring.svg', 'Ring mit Stein – beim Hehler zu Geld machen'],
  [722, 'Armbanduhr', 0.1, 'valuables/watch.svg', 'Gebrauchte Armbanduhr – beim Hehler zu Geld machen'],
  [723, 'Luxusuhr', 0.15, 'valuables/luxurywatch.svg', 'Teure Luxusuhr – beim Hehler zu Geld machen'],
];

/** [Dealer, Item, min, max] – Gang-Hehler „Goldhandel“ (Dealer 7); Mittelwert jeweils über dem Hehler „für alle“ */
export const CRIMEX_DEALER_ITEMS: readonly (readonly [dealer: number, item: number, min: number, max: number])[] = [
  [7, 720, 900, 1300],
  [7, 721, 600, 900],
  [7, 722, 700, 1000],
  [7, 723, 2800, 3800],
];

const TABLE = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci';

const v080: Migration = {
  version: 80,
  name: 'crimex-valuables-fence',
  async up(ctx) {
    if (await ctx.tableExists('item_list')) {
      let added = 0;
      for (const [id, name, weight, image, description] of CRIMEX_ITEMS) added += (await ctx.db.execute(ITEM_SQL, [id, name, weight, image, description])).affectedRows;
      ctx.log(`item_list: ${added} CRIMEX-Items (720–723) ergänzt`);
    }
    if (await ctx.tableExists('dealer_items')) {
      let added = 0;
      for (const [dealer, item, min, max] of CRIMEX_DEALER_ITEMS) {
        added += (await ctx.db.execute("INSERT IGNORE INTO `dealer_items` (`dealerID`, `itemID`, `min`, `max`, `function`) VALUES (?, ?, ?, ?, '')", [dealer, item, min, max])).affectedRows;
      }
      ctx.log(`dealer_items: ${added} Schmuck/Uhren beim Goldhandel (Dealer 7) ergänzt`);
    }
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`fence_point\` (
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
      PRIMARY KEY (\`id\`),
      KEY \`idx_fence_point_active\` (\`active\`)
    ) ${TABLE}`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`fence_sale\` (
      \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`character_id\` INT NOT NULL,
      \`point_id\` INT UNSIGNED NOT NULL,
      \`item_id\` INT NOT NULL,
      \`amount\` INT UNSIGNED NOT NULL,
      \`payout\` INT UNSIGNED NOT NULL COMMENT 'Gesamtbetrag in $',
      \`dirty\` INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'davon Schwarzgeld in $',
      \`cash\` INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'davon Bargeld in $',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_fence_sale_character\` (\`character_id\`, \`created_at\`),
      KEY \`idx_fence_sale_created\` (\`created_at\`)
    ) ${TABLE}`);
  },
};

export const CRIMEX_MIGRATIONS: readonly Migration[] = [v080];
