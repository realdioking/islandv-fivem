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

/**
 * Audit 12.12.2026: GTA führt Munition je Munitionstyp (weapons.meta <AmmoInfo>), nicht je Waffe – Waffen eines
 * Typs teilen einen Vorrat. Serverseitig gibt es kein GetPedAmmoTypeFromWeapon, daher statische Zuordnung.
 * Nur sicher belegte Gruppen; nicht aufgeführte Waffen gelten als eigener Typ (Fehlzuordnung wäre ein falscher Abzug).
 */
const AMMO_GROUPS: Readonly<Record<string, readonly string[]>> = {
  AMMO_PISTOL: [
    'Pistol', 'Pistol_mk2', 'Combatpistol', 'Appistol', 'Pistol50', 'Snspistol', 'Snspistol_mk2', 'Heavypistol',
    'Vintagepistol', 'Ceramicpistol', 'Revolver', 'Revolver_mk2', 'Doubleaction', 'Navyrevolver', 'Machinepistol',
  ],
  AMMO_SMG: ['Microsmg', 'Smg', 'Smg_mk2', 'Assaultsmg', 'Combatpdw', 'Minismg'],
  AMMO_RIFLE: [
    'Assaultrifle', 'Assaultrifle_mk2', 'Carbinerifle', 'Carbinerifle_mk2', 'Advancedrifle', 'Specialcarbine',
    'Specialcarbine_mk2', 'Bullpuprifle', 'Bullpuprifle_mk2', 'Compactrifle', 'Militaryrifle', 'Heavyrifle',
    'Tacticalrifle',
  ],
  AMMO_MG: ['Mg', 'Combatmg', 'Combatmg_mk2', 'Gusenberg'],
  AMMO_SHOTGUN: [
    'Pumpshotgun', 'Pumpshotgun_mk2', 'Sawnoffshotgun', 'Assaultshotgun', 'Bullpupshotgun', 'Heavyshotgun',
    'Dbshotgun', 'Autoshotgun', 'Combatshotgun',
  ],
  AMMO_SNIPER: ['Sniperrifle', 'Heavysniper', 'Heavysniper_mk2', 'Marksmanrifle', 'Marksmanrifle_mk2', 'Precisionrifle'],
};
const AMMO_TYPE = new Map<string, string>(Object.entries(AMMO_GROUPS).flatMap(([t, ws]) => ws.map((w) => [w, t] as [string, string])));

/** Munitionstyp einer Waffe (unbekannt → eigener Typ je Waffe) */
export function ammoType(name: string): string {
  return AMMO_TYPE.get(name) ?? `WEAPON:${name}`;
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
