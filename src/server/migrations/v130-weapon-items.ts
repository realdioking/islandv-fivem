import type { Migration } from '../core/migrations';
import { ammoIcon, civilAmmoId, civilItemId, officerAmmoId, officerItemId, WEAPON_CATALOG, type CatalogWeapon } from '../../shared/weapon-catalog';

/**
 * V130 WAFFEN2 (Betreiber 19.12.2026: „alle gta 5 vorhandenen waffen … als item … außer OP waffen oder troll waffen …
 * diese waffen will ich alle auch als Beamten waffen haben … (das gilt auch für munition)“).
 *
 * - item_list: jede Waffe des Katalogs (shared/weapon-catalog.ts) als Zivil- und Beamtenversion, je Waffe mit Munition
 *   die Munition in beiden Versionen. INSERT IGNORE – vorhandene Zeilen (Bestand, V032, V052) bleiben unverändert.
 * - Beamten-Items aus V032 hatten teils geschätzte Bilder (z. B. Military Rifle mit Assault-Rifle-Bild): `image` wird auf
 *   das Katalog-Icon gesetzt – nur bei den Beamten-IDs, nur das Bild.
 * Rein additiv bzw. reine Bildkorrektur, mehrfach ausführbar (kein Backup nötig).
 */
export interface WeaponItemRow {
  id: number;
  name: string;
  weight: number;
  type: 3 | 4;
  image: string;
  v1: string;
  v2: string;
  v3: string;
  description: string;
}

const THROW_PER_ITEM = '1';

function weaponRow(w: CatalogWeapon, officer: boolean): WeaponItemRow {
  return {
    id: officer ? officerItemId(w) : civilItemId(w),
    name: officer ? `Beamten ${w.label}` : w.label,
    weight: w.weight,
    type: 3,
    image: w.icon,
    v1: w.name,
    v2: w.cat === 'throw' ? '1' : '0',
    v3: w.cat === 'throw' ? THROW_PER_ITEM : ' ',
    description: officer ? 'Beamtenwaffe – nur Staatsfraktionen im Dienst' : ' ',
  };
}

function ammoRow(w: CatalogWeapon, officer: boolean, id: number): WeaponItemRow {
  return {
    id,
    name: officer ? `Beamten ${w.label} Munition` : `${w.label} Munition`,
    weight: w.cat === 'pistol' ? 0.5 : 0.15,
    type: 4,
    image: ammoIcon(w),
    v1: w.name,
    v2: String(w.mag),
    v3: ' ',
    description: officer ? 'Beamtenmunition – nur Staatsfraktionen im Dienst' : ' ',
  };
}

export function weaponItemRows(): WeaponItemRow[] {
  const rows: WeaponItemRow[] = [];
  for (const w of WEAPON_CATALOG) {
    rows.push(weaponRow(w, false), weaponRow(w, true));
    const ca = civilAmmoId(w);
    const oa = officerAmmoId(w);
    if (ca !== null) rows.push(ammoRow(w, false, ca));
    if (oa !== null) rows.push(ammoRow(w, true, oa));
  }
  return rows;
}

const ITEM_SQL =
  'INSERT IGNORE INTO `item_list` (`itemID`, `name`, `weight`, `type_id`, `image`, `usable`, `value_one`, `value_two`, `value_three`, `description`, `price`) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, 0)';

const v130: Migration = {
  version: 130,
  name: 'weapon_items',
  async up(ctx) {
    if (!(await ctx.tableExists('item_list'))) return;
    let added = 0;
    for (const r of weaponItemRows()) added += (await ctx.db.execute(ITEM_SQL, [r.id, r.name, r.weight, r.type, r.image, r.v1, r.v2, r.v3, r.description])).affectedRows;
    let fixed = 0;
    for (const w of WEAPON_CATALOG) {
      if (w.officer !== undefined) fixed += (await ctx.db.execute('UPDATE `item_list` SET `image` = ? WHERE `itemID` = ? AND `image` <> ?', [w.icon, w.officer, w.icon])).affectedRows;
    }
    ctx.log(`item_list: ${added} Waffen-/Munitions-Items ergänzt, ${fixed} Beamten-Bilder korrigiert`);
  },
};

export const WEAPON_ITEM_MIGRATIONS: readonly Migration[] = [v130];
