import type { Migration } from '../core/migrations';
import { catalogWeapon, civilAmmoId, civilItemId, officerAmmoId, officerItemId } from '../../shared/weapon-catalog';
import { STATE_FRACTIONS } from '../../shared/fractions';

/**
 * V131 WAFFEN2 Ausrüstungsschrank (Betreiber 19.12.2026: „über /settings die ausrüstungsschränke der fraktionen anpassen …
 * Problem im Ausrüstungslager: das einmal bitte beheben ich mochte dieses Funktionsnamen system nicht“).
 *
 * Live (lesend geprüft 19.12.2026): 73 Zeilen, alle mit totem `function` (nativeUI_gun_* …) und ohne itemID – im Spiel
 * war der Schrank leer bzw. ohne Wirkung. Ab jetzt nur noch Item-Einträge:
 * - Sicherung: komplette DB-Sicherung (backupFirst) und Tabellenkopie `backup_fraction_weapon_v131`.
 * - `id` (Primärschlüssel, für den /settings-Editor) und `wf_check` (Haken „gilt für die Waffenfraktions-Prüfung“).
 * - Umstellung: jede alte Funktion → festes Item; Staatsfraktionen (2, 3, 6, 7) bekommen die Beamtenversion. Für jede
 *   umgestellte Schusswaffe kommt die passende Munition als eigener Eintrag dazu (gleicher Rang/Spezialisierung, 0 $),
 *   weil die alten Funktionen die Waffe samt Munition ausgaben.
 * - Ohne passendes Item (nativeUI_gun_mobile_speedcam): Zeile bleibt, wird nicht angezeigt; im Editor als „alt, ohne
 *   Item“ sichtbar und löschbar.
 * Mehrfach ausführbar: nur Zeilen mit itemID NULL werden umgestellt, Munition nur, wenn noch nicht vorhanden.
 */
type Target = { weapon: string } | { item: number; stateItem?: number };
export const LEGACY_FUNCTIONS: Readonly<Record<string, Target>> = {
  nativeUI_gun_pilon: { item: 236 },
  nativeUI_gun_flare: { weapon: 'Flare' },
  nativeUI_addKochsalz: { item: 125 },
  nativeUI_addDefibrilator: { item: 7 },
  nativeUI_gun_light: { item: 237 },
  nativeUI_addAlcoholTest: { item: 126 },
  nativeUI_gun_cevlar: { item: 10, stateItem: 201 },
  nativeUI_gun_barricade: { item: 95 },
  nativeUI_buy_sender: { item: 227 },
  nativeUI_buy_plate: { item: 211 },
  nativeUI_gun_smg: { weapon: 'Smg' },
  nativeUI_gun_stungun: { weapon: 'Stungun' },
  nativeUI_gun_pistol: { weapon: 'Pistol' },
  nativeUI_gun_crowbar: { weapon: 'Crowbar' },
  nativeUI_gun_stick: { weapon: 'Nightstick' },
  nativeUI_gun_carbine_rifle: { weapon: 'Carbinerifle' },
  nativeUI_gun_carbine_rifle_mk2: { weapon: 'Carbinerifle_mk2' },
  nativeUI_gun_knife: { weapon: 'Knife' },
  nativeUI_gun_sniper_rifle: { weapon: 'Sniperrifle' },
  nativeUI_gun_heavyshotgun: { weapon: 'Heavyshotgun' },
  nativeUI_gun_special_carbine: { weapon: 'Specialcarbine' },
  nativeUI_gun_special_carbinemk2: { weapon: 'Specialcarbine_mk2' },
  nativeUI_gun_pumpshotgun: { weapon: 'Pumpshotgun' },
  nativeUI_gun_pumpmk2: { weapon: 'Pumpshotgun_mk2' },
  nativeUI_gun_parachute: { weapon: 'Parachute' },
  nativeUI_gun_maschine: { weapon: 'Machinepistol' },
  nativeUI_gun_bullpup: { weapon: 'Bullpuprifle' },
  nativeUI_gun_bullpup_mk2: { weapon: 'Bullpuprifle_mk2' },
  nativeUI_gun_assault_smg: { weapon: 'Assaultsmg' },
  nativeUI_gun_knuckle: { weapon: 'Knuckle' },
  nativeUI_gun_combatPistol: { weapon: 'Combatpistol' },
  nativeUI_gun_switchblade: { weapon: 'Switchblade' },
  nativeUI_gun_golfclub: { weapon: 'Golfclub' },
  nativeUI_gun_machete: { weapon: 'Machete' },
  nativeUI_gun_battleAxe: { weapon: 'Battleaxe' },
  nativeUI_gun_hatchet: { weapon: 'Hatchet' },
};

/** Item (und ggf. Munition) einer alten Funktion für eine Fraktion; null = kein Item vorhanden */
export function legacyTarget(fn: string, fractionId: number): { item: number; ammo: number | null; ammoName: string | null } | null {
  const t = LEGACY_FUNCTIONS[fn];
  if (!t) return null;
  const state = STATE_FRACTIONS.includes(fractionId);
  if ('item' in t) return { item: state && t.stateItem ? t.stateItem : t.item, ammo: null, ammoName: null };
  const w = catalogWeapon(t.weapon);
  if (!w) return null;
  const ammo = w.cat === 'throw' ? null : state ? officerAmmoId(w) : civilAmmoId(w);
  return { item: state ? officerItemId(w) : civilItemId(w), ammo, ammoName: ammo === null ? null : `${state ? 'Beamten ' : ''}${w.label} Munition` };
}

export const BACKUP_TABLE = 'backup_fraction_weapon_v131';

const v131: Migration = {
  version: 131,
  name: 'fraction_locker_items',
  backupFirst: true,
  async up(ctx) {
    if (!(await ctx.tableExists('fraction_weapon'))) return;
    if (!(await ctx.tableExists(BACKUP_TABLE))) {
      await ctx.db.execute(`CREATE TABLE \`${BACKUP_TABLE}\` LIKE \`fraction_weapon\``);
      await ctx.db.execute(`INSERT INTO \`${BACKUP_TABLE}\` SELECT * FROM \`fraction_weapon\``);
      ctx.log(`fraction_weapon gesichert → ${BACKUP_TABLE}`);
    }
    if (!(await ctx.columnExists('fraction_weapon', 'id'))) {
      await ctx.db.execute('ALTER TABLE `fraction_weapon` ADD COLUMN `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY FIRST');
      ctx.log('fraction_weapon.id angelegt');
    }
    await ctx.addColumnIfMissing('fraction_weapon', 'wf_check', "TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Bad-Fraktion: nur solange niemand in einer Waffenfraktion (31-50) ist'");
    const rows = await ctx.db.query<{ id: number; fractionID: number; function: string | null; fractionRank: number; isgtf: number; isfmedic: number; price: number }>(
      'SELECT `id`, `fractionID`, `function`, `fractionRank`, `isgtf`, `isfmedic`, `price` FROM `fraction_weapon` WHERE `itemID` IS NULL',
    );
    let converted = 0;
    let ammoAdded = 0;
    for (const r of rows) {
      const t = legacyTarget(String(r.function ?? ''), Number(r.fractionID));
      if (!t) continue;
      converted += (await ctx.db.execute('UPDATE `fraction_weapon` SET `itemID` = ? WHERE `id` = ? AND `itemID` IS NULL', [t.item, r.id])).affectedRows;
      if (t.ammo === null) continue;
      ammoAdded += (
        await ctx.db.execute(
          'INSERT INTO `fraction_weapon` (`fractionID`, `title`, `description`, `function`, `fractionRank`, `isgtf`, `isfmedic`, `type`, `itemID`, `price`, `wf_check`) ' +
            "SELECT ?, ?, '', '', ?, ?, ?, 2, ?, 0, 0 FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `fraction_weapon` WHERE `fractionID` = ? AND `itemID` = ? AND `isgtf` = ? AND `isfmedic` = ?)",
          [r.fractionID, t.ammoName, r.fractionRank, r.isgtf, r.isfmedic, t.ammo, r.fractionID, t.ammo, r.isgtf, r.isfmedic],
        )
      ).affectedRows;
    }
    ctx.log(`fraction_weapon: ${converted} alte Einträge auf Items umgestellt, ${ammoAdded} Munitions-Einträge ergänzt`);
  },
};

export const FRACTION_LOCKER_MIGRATIONS: readonly Migration[] = [v131];
