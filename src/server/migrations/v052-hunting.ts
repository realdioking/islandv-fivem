import type { Migration } from '../core/migrations';
import { HUNTING_AMMO_PER_PACK, HUNTING_DEALER, HUNTING_ITEMS, HUNTING_PRICES, HUNTING_WEAPON } from '../../shared/hunting';

/**
 * V052 (13.12.2026): Jagd mit Jagdschein (economy/hunting.ts). Rein additiv, mehrfach ausführbar:
 * - characters.hunting (Jagdschein 0/1) und characters.licenseSperreHunting (Sperre wie die anderen Lizenzen),
 * - item_list 377–383 (Jagdgewehr, Jagdmunition, Fleisch/Fell je Tierart) per INSERT IGNORE – vorhandene Zeilen bleiben,
 * - Jagdgewehr und Munition im Sortiment aller Waffenläden (shop_item shop_id = -1, wie die übrigen Waffen),
 * - Wildhändler als Item-Händler (item_seller + item_seller_items). Der Händler wird über den Namen erkannt, nicht über
 *   eine feste ID – so kollidiert er nicht mit Händlern, die das Team inzwischen angelegt hat.
 * Bilder: es gibt keine eigenen Fleisch-/Fell-Bilder in der UI → nächstliegende vorhandene Dateien (GESCHÄTZT, ersetzbar).
 */
export interface HuntingItemRow {
  id: number;
  name: string;
  weight: number;
  type: number;
  image: string;
  usable: 0 | 1;
  v1: string;
  v2: string;
  description: string;
  price: number;
}

const MEAT_IMAGE = 'eat/chickenwings.png'; // GESCHÄTZT
const HIDE_IMAGE = 'ressources/kevlar.png'; // GESCHÄTZT
const res = (id: number, name: string, weight: number, image: string, description: string): HuntingItemRow => ({ id, name, weight, type: 0, image, usable: 0, v1: ' ', v2: ' ', description, price: 0 });

export const HUNTING_ITEM_ROWS: readonly HuntingItemRow[] = [
  // Typ 3 Waffe / Typ 4 Munition wie die übrigen Waffen-Items (value_one = Waffenname, value_two = Schuss je Packung)
  { id: HUNTING_ITEMS.rifle, name: 'Jagdgewehr', weight: 3.5, type: 3, image: 'weapon/sniper.png', usable: 1, v1: HUNTING_WEAPON, v2: '0', description: 'Nur mit gültigem Jagdschein', price: 4500 },
  { id: HUNTING_ITEMS.ammo, name: 'Jagdmunition', weight: 0.3, type: 4, image: 'ammunation/snipermunition.png', usable: 1, v1: HUNTING_WEAPON, v2: String(HUNTING_AMMO_PER_PACK), description: `${HUNTING_AMMO_PER_PACK} Schuss für das Jagdgewehr`, price: 150 },
  res(HUNTING_ITEMS.deerMeat, 'Hirschfleisch', 1.5, MEAT_IMAGE, 'Wildbret – beim Wildhändler verkaufen'),
  res(HUNTING_ITEMS.deerHide, 'Hirschfell', 2, HIDE_IMAGE, 'Beim Wildhändler verkaufen'),
  res(HUNTING_ITEMS.boarMeat, 'Wildschweinfleisch', 1.5, MEAT_IMAGE, 'Wildbret – beim Wildhändler verkaufen'),
  res(HUNTING_ITEMS.boarHide, 'Wildschweinfell', 2, HIDE_IMAGE, 'Beim Wildhändler verkaufen'),
  res(HUNTING_ITEMS.coyoteHide, 'Kojotenfell', 1.5, HIDE_IMAGE, 'Beim Wildhändler verkaufen'),
];

const ITEM_SQL =
  'INSERT IGNORE INTO `item_list` (`itemID`, `name`, `weight`, `type_id`, `image`, `usable`, `value_one`, `value_two`, `value_three`, `description`, `price`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
/** Waffenladen-Sortiment (shop_id -1 = alle Waffenläden); Lager wie die vorhandenen Waffen, Preis aus item_list */
const SHOP_SQL = 'INSERT IGNORE INTO `shop_item` (`shop_id`, `item_id`, `amount`, `storage`, `customPrice`) VALUES (-1, ?, 1, 5, -1)';
const SELLER_ITEM_SQL = 'INSERT IGNORE INTO `item_seller_items` (`item_seller_id`, `itemID`, `price`, `text`, `description`, `function`) VALUES (?, ?, ?, ?, ?, ?)';

const v052: Migration = {
  version: 52,
  name: 'hunting',
  async up(ctx) {
    if (await ctx.tableExists('characters')) {
      await ctx.addColumnIfMissing('characters', 'hunting', "TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Jagdschein (DMV)'");
      await ctx.addColumnIfMissing('characters', 'licenseSperreHunting', "DATETIME NULL DEFAULT NULL COMMENT 'Jagdschein-Sperre bis'");
    }
    if (await ctx.tableExists('item_list')) {
      let added = 0;
      for (const it of HUNTING_ITEM_ROWS) {
        const r = await ctx.db.execute(ITEM_SQL, [it.id, it.name, it.weight, it.type, it.image, it.usable, it.v1, it.v2, ' ', it.description, it.price]);
        added += r.affectedRows;
      }
      ctx.log(`item_list: ${added} Jagd-Items (377–383) ergänzt`);
    }
    if (await ctx.tableExists('shop_item')) {
      for (const id of [HUNTING_ITEMS.rifle, HUNTING_ITEMS.ammo]) await ctx.db.execute(SHOP_SQL, [id]);
    }
    if ((await ctx.tableExists('item_seller')) && (await ctx.tableExists('item_seller_items'))) {
      const d = HUNTING_DEALER;
      const [existing] = await ctx.db.query('SELECT `id` FROM `item_seller` WHERE `name` = ? ORDER BY `id` LIMIT 1', [d.name]);
      let sellerId = existing ? Number(existing.id) : 0;
      if (!sellerId) {
        const r = await ctx.db.execute('INSERT INTO `item_seller` (`x`, `y`, `z`, `r`, `name`, `ped`, `fractionID`) VALUES (?, ?, ?, ?, ?, ?, -1)', [d.x, d.y, d.z, d.r, d.name, d.ped]);
        sellerId = r.insertId;
        ctx.log(`item_seller: ${d.name} angelegt (ID ${sellerId})`);
      }
      for (const [itemId, price, text] of HUNTING_PRICES) {
        await ctx.db.execute(SELLER_ITEM_SQL, [sellerId, itemId, price, text, `Verkaufe für ${price}$ je Stück`, '']);
      }
    }
  },
};

export const HUNTING_MIGRATIONS: readonly Migration[] = [v052];
