/**
 * Waffennamen wie im Bestand (RAGE-Enum WeaponHash, so stehen sie in character_weapons und item_list.value_one)
 * ↔ GTA-Hash. Fast alle heißen in GTA „WEAPON_<NAME>“; Abweichungen stehen in SPECIAL.
 */
const SPECIAL: Record<string, string> = { Parachute: 'GADGET_PARACHUTE' };

/** Alle Namen, die als Waffe vorkommen können (für Hash → Name). */
export const WEAPON_NAMES = [
  'Unarmed', 'Dagger', 'Bat', 'Bottle', 'Crowbar', 'Flashlight', 'Golfclub', 'Hammer', 'Hatchet', 'Knuckle', 'Knife',
  'Machete', 'Switchblade', 'Nightstick', 'Wrench', 'Battleaxe', 'Poolcue', 'Stone_hatchet', 'Ball', 'Snowball',
  'Molotov', 'Grenade', 'Stickybomb', 'Proxmine', 'Bzgas', 'Smokegrenade', 'Flare', 'Pipebomb', 'Petrolcan',
  'Fireextinguisher', 'Parachute', 'Pistol', 'Pistol_mk2', 'Combatpistol', 'Appistol', 'Stungun', 'Pistol50',
  'Snspistol', 'Snspistol_mk2', 'Heavypistol', 'Vintagepistol', 'Flaregun', 'Marksmanpistol', 'Revolver',
  'Revolver_mk2', 'Doubleaction', 'Raypistol', 'Ceramicpistol', 'Navyrevolver', 'Gadgetpistol', 'Microsmg', 'Smg',
  'Smg_mk2', 'Assaultsmg', 'Combatpdw', 'Machinepistol', 'Minismg', 'Raycarbine', 'Pumpshotgun', 'Pumpshotgun_mk2',
  'Sawnoffshotgun', 'Assaultshotgun', 'Bullpupshotgun', 'Musket', 'Heavyshotgun', 'Dbshotgun', 'Autoshotgun',
  'Combatshotgun', 'Assaultrifle', 'Assaultrifle_mk2', 'Carbinerifle', 'Carbinerifle_mk2', 'Advancedrifle',
  'Specialcarbine', 'Specialcarbine_mk2', 'Bullpuprifle', 'Bullpuprifle_mk2', 'Compactrifle', 'Militaryrifle',
  'Heavyrifle', 'Tacticalrifle', 'Battlerifle', 'Mg', 'Combatmg', 'Combatmg_mk2', 'Gusenberg', 'Sniperrifle',
  'Heavysniper', 'Heavysniper_mk2', 'Marksmanrifle', 'Marksmanrifle_mk2', 'Precisionrifle', 'Rpg',
  'Grenadelauncher', 'Grenadelauncher_smoke', 'Minigun', 'Firework', 'Railgun', 'Hominglauncher', 'Compactlauncher',
  'Rayminigun', 'Emplauncher',
] as const;

export function weaponHash(name: string): number {
  return GetHashKey(SPECIAL[name] ?? `WEAPON_${name.toUpperCase()}`) | 0;
}

let byHash: Map<number, string> | null = null;
/** GTA-Hash → Bestandsname (undefined = unbekannte Waffe) */
export function weaponName(hash: number): string | undefined {
  if (!byHash) byHash = new Map(WEAPON_NAMES.map((n) => [weaponHash(n), n]));
  return byHash.get(hash | 0);
}

/** PlayerSwitchWeapon: verbotene Waffen (Bann, außer Adminlevel 8 bzw. 7) */
export const FORBIDDEN_WEAPONS: ReadonlySet<string> = new Set([
  'Minigun', 'Rpg', 'Raycarbine', 'Rayminigun', 'Raypistol', 'Mg', 'Combatmg', 'Combatmg_mk2', 'Marksmanrifle_mk2',
  'Hominglauncher', 'Grenadelauncher', 'Grenadelauncher_smoke', 'Compactlauncher', 'Railgun',
]);

/** PlayerSwitchWeapon: Nahkampf/keine Schusswaffe → switch_weapon false */
export const MELEE_WEAPONS: ReadonlySet<string> = new Set([
  'Dagger', 'Ball', 'Bat', 'Bottle', 'Crowbar', 'Unarmed', 'Flashlight', 'Golfclub', 'Hammer', 'Hatchet', 'Knuckle',
  'Knife', 'Machete', 'Switchblade', 'Nightstick', 'Wrench', 'Battleaxe', 'Poolcue', 'Stone_hatchet',
]);
