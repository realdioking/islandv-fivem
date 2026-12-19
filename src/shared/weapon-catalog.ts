/**
 * WAFFEN2 19.12.2026 (docs/specs/WAFFEN2-waffen-aufsaetze-schrank.md): alle GTA-Waffen als Items – je Waffe eine
 * Zivil- und eine Beamtenversion, je Waffe mit Munition auch Munition in beiden Versionen.
 *
 * Ausgeschlossen (Betreiberauswahl): Werfer & Raketen, Ray-/Alien-Waffen, Sprengstoff (EXCLUDED_WEAPONS).
 *
 * Item-IDs: vorhandene Items behalten ihre ID (Bestand bzw. V032/V052). Neue IDs sind fest aus `n` abgeleitet, damit
 * eine Umsortierung nie IDs verschiebt: Zivilwaffe 1000+n, Beamtenwaffe 1100+n, Zivilmunition 1200+n,
 * Beamtenmunition 1300+n. `n` darf nie neu vergeben werden.
 *
 * Munition je Waffe (wie im Bestand: item_list.value_one = Waffe, value_two = Schuss je Packung).
 * Wurfwaffen (throw): value_two = '1', value_three = Anzahl je Item (weapons/items.ts).
 */
export type WeaponCategory = 'melee' | 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'mg' | 'sniper' | 'throw' | 'tool';

export interface CatalogWeapon {
  /** feste Nummer für neue IDs (nie neu vergeben) */
  n: number;
  /** Bestandsname wie weapons/hashes.ts WEAPON_NAMES */
  name: string;
  label: string;
  cat: WeaponCategory;
  /** Schuss je Munitionspackung; 0 = keine Munition als Item */
  mag: number;
  weight: number;
  /** Icon-Datei unter icons/items/ */
  icon: string;
  /** vorhandene Item-IDs (sonst aus n) */
  civil?: number;
  civilAmmo?: number;
  officer?: number;
  officerAmmo?: number;
}

export const CIVIL_BASE = 1000;
export const OFFICER_BASE = 1100;
export const CIVIL_AMMO_BASE = 1200;
export const OFFICER_AMMO_BASE = 1300;

/** nicht als Item (Betreiberauswahl 19.12.2026) */
export const EXCLUDED_WEAPONS: ReadonlySet<string> = new Set([
  'Rpg', 'Grenadelauncher', 'Grenadelauncher_smoke', 'Minigun', 'Firework', 'Railgun', 'Hominglauncher', 'Compactlauncher',
  'Emplauncher', 'Raypistol', 'Raycarbine', 'Rayminigun', 'Grenade', 'Stickybomb', 'Proxmine', 'Pipebomb',
]);

const W = (n: number, name: string, label: string, cat: WeaponCategory, mag: number, weight: number, icon: string, ids: Partial<Pick<CatalogWeapon, 'civil' | 'civilAmmo' | 'officer' | 'officerAmmo'>> = {}): CatalogWeapon => ({ n, name, label, cat, mag, weight, icon: `weapon/${icon}.svg`, ...ids });

export const WEAPON_CATALOG: readonly CatalogWeapon[] = [
  // Nahkampf
  W(0, 'Dagger', 'Dolch', 'melee', 0, 0.5, 'dagger'),
  W(1, 'Bat', 'Baseballschläger', 'melee', 0, 0.5, 'baseballbat', { civil: 12 }),
  W(2, 'Bottle', 'Flasche', 'melee', 0, 0.5, 'flasche', { civil: 216 }),
  W(3, 'Crowbar', 'Brecheisen', 'melee', 0, 0.5, 'brecheisen', { civil: 215 }),
  W(4, 'Flashlight', 'Taschenlampe', 'melee', 0, 0.5, 'taschenlampe', { civil: 213, officer: 357 }),
  W(5, 'Golfclub', 'Golfschläger', 'melee', 0, 0.5, 'golfclub'),
  W(6, 'Hammer', 'Hammer', 'melee', 0, 0.5, 'hammer'),
  W(7, 'Hatchet', 'Beil', 'melee', 0, 0.5, 'hatchet'),
  W(8, 'Knuckle', 'Schlagring', 'melee', 0, 0.2, 'knuckle'),
  W(9, 'Knife', 'M9', 'melee', 0, 0.5, 'm9knife', { civil: 217 }),
  W(10, 'Machete', 'Machete', 'melee', 0, 0.5, 'machete', { civil: 218 }),
  W(11, 'Switchblade', 'Klappmesser', 'melee', 0, 0.3, 'switchblade', { civil: 219 }),
  W(12, 'Nightstick', 'Schlagstock', 'melee', 0, 0.5, 'nightstick', { officer: 356 }),
  W(13, 'Wrench', 'Rohrzange', 'melee', 0, 0.5, 'rohrzange', { civil: 214 }),
  W(14, 'Battleaxe', 'Kampfaxt', 'melee', 0, 0.5, 'battleaxe', { civil: 220 }),
  W(15, 'Poolcue', 'Billardqueue', 'melee', 0, 0.5, 'poolcue'),
  W(16, 'Stone_hatchet', 'Steinbeil', 'melee', 0, 0.5, 'stonehatchet'),
  // Wurf
  W(17, 'Ball', 'Ball', 'throw', 0, 0.2, 'ball'),
  W(18, 'Snowball', 'Schneeball', 'throw', 0, 0.1, 'snowball', { civil: 142 }),
  W(19, 'Molotov', 'Molotov', 'throw', 0, 0.5, 'molotov', { civil: 68 }),
  W(20, 'Bzgas', 'BZ-Gas', 'throw', 0, 0.5, 'bzgas'),
  W(21, 'Smokegrenade', 'Rauchgranate', 'throw', 0, 0.5, 'smokegrenade'),
  W(22, 'Flare', 'Leuchtfackel', 'throw', 0, 0.3, 'flare'),
  // Werkzeug
  W(23, 'Petrolcan', 'Benzinkanister (Waffe)', 'tool', 0, 2, 'petrolcan'),
  W(24, 'Fireextinguisher', 'Feuerlöscher', 'tool', 0, 3, 'fireextinguisher'),
  W(25, 'Parachute', 'Fallschirm', 'tool', 0, 3, 'parachute', { civil: 235 }),
  // Pistolen
  W(26, 'Pistol', 'Pistol', 'pistol', 12, 1.5, 'pistol', { civil: 13, civilAmmo: 21 }),
  W(27, 'Pistol_mk2', 'Pistol MK2', 'pistol', 12, 1.5, 'pistolmk2'),
  W(28, 'Combatpistol', 'Combat Pistol', 'pistol', 12, 1.5, 'combatpistol', { civil: 14, civilAmmo: 18 }),
  W(29, 'Appistol', 'AP Pistol', 'pistol', 18, 1.5, 'appistol'),
  W(30, 'Stungun', 'Tazer', 'pistol', 0, 1, 'tazer'),
  W(31, 'Pistol50', 'Pistol 50', 'pistol', 9, 2, 'pistol50', { civil: 16, civilAmmo: 20 }),
  W(32, 'Snspistol', 'SNS Pistol', 'pistol', 6, 1, 'snspistol'),
  W(33, 'Snspistol_mk2', 'SNS Pistol MK2', 'pistol', 6, 1, 'snspistolmk2'),
  W(34, 'Heavypistol', 'Heavy Pistol', 'pistol', 18, 2, 'heavypistol', { civil: 15, civilAmmo: 19, officer: 354, officerAmmo: 355 }),
  W(35, 'Vintagepistol', 'Vintage Pistol', 'pistol', 7, 1.5, 'vintagePistol', { civil: 256, civilAmmo: 264 }),
  W(36, 'Flaregun', 'Leuchtpistole', 'pistol', 1, 1, 'flaregun'),
  W(37, 'Marksmanpistol', 'Marksman Pistol', 'pistol', 1, 1.5, 'marksmanpistol'),
  W(38, 'Revolver', 'Revolver', 'pistol', 6, 2, 'revolver', { civil: 193, civilAmmo: 197 }),
  W(39, 'Revolver_mk2', 'Revolver MK2', 'pistol', 6, 2, 'revolvermk2'),
  W(40, 'Doubleaction', 'Double-Action Revolver', 'pistol', 6, 2, 'doubleaction'),
  W(41, 'Ceramicpistol', 'Keramikpistole', 'pistol', 12, 1.5, 'ceramicpistol'),
  W(42, 'Navyrevolver', 'Navy Revolver', 'pistol', 6, 2, 'navyrevolver'),
  W(43, 'Gadgetpistol', 'Perico Pistol', 'pistol', 1, 1.5, 'gadgetpistol'),
  // MPs
  W(44, 'Microsmg', 'Micro SMG', 'smg', 16, 3, 'microsmg', { civil: 196, civilAmmo: 200 }),
  W(45, 'Smg', 'SMG', 'smg', 30, 3, 'smg', { civil: 271, civilAmmo: 273, officer: 329, officerAmmo: 345 }),
  W(46, 'Smg_mk2', 'SMG MK2', 'smg', 30, 3, 'smgmk2', { officer: 332, officerAmmo: 348 }),
  W(47, 'Assaultsmg', 'Assault SMG', 'smg', 30, 3, 'assaultsmg', { civil: 272, civilAmmo: 274, officer: 330, officerAmmo: 346 }),
  W(48, 'Combatpdw', 'Combat PDW', 'smg', 30, 3, 'combatpdw', { civil: 34, civilAmmo: 38 }),
  W(49, 'Machinepistol', 'Maschinenpistole', 'smg', 12, 2, 'maschinenpistole'),
  W(50, 'Minismg', 'Mini SMG', 'smg', 20, 3, 'minismg', { civil: 194, civilAmmo: 198 }),
  // Schrotflinten
  W(51, 'Pumpshotgun', 'Pumpshotgun', 'shotgun', 8, 5, 'pumpshotgun', { civil: 32, civilAmmo: 36, officer: 323, officerAmmo: 339 }),
  W(52, 'Pumpshotgun_mk2', 'Pumpshotgun MK2', 'shotgun', 8, 5, 'pumpshotgunmk2', { civil: 262, civilAmmo: 270 }),
  W(53, 'Sawnoffshotgun', 'Sawed-Off Shotgun', 'shotgun', 8, 4, 'sawnoffshotgun'),
  W(54, 'Assaultshotgun', 'Assault Shotgun', 'shotgun', 8, 5, 'assaultshotgun'),
  W(55, 'Bullpupshotgun', 'Bullpup Shotgun', 'shotgun', 14, 5, 'bullpupshotgun'),
  W(56, 'Musket', 'Jagdgewehr', 'shotgun', 10, 5, 'musket', { civil: 377, civilAmmo: 378 }),
  W(57, 'Heavyshotgun', 'Heavy Shotgun', 'shotgun', 6, 3, 'heavyshotgun', { officer: 324, officerAmmo: 340 }),
  W(58, 'Dbshotgun', 'Double Barrel Shotgun', 'shotgun', 2, 4, 'dbshotgun'),
  W(59, 'Autoshotgun', 'Sweeper Shotgun', 'shotgun', 10, 4, 'autoshotgun'),
  W(60, 'Combatshotgun', 'Combat Shotgun', 'shotgun', 6, 5, 'combatshotgun'),
  // Gewehre
  W(61, 'Assaultrifle', 'Assault Rifle', 'rifle', 30, 3, 'assaultrifle', { civil: 11, civilAmmo: 17 }),
  W(62, 'Assaultrifle_mk2', 'Assault Rifle MK2', 'rifle', 30, 3, 'assaultmk2', { civil: 255, civilAmmo: 263 }),
  W(63, 'Carbinerifle', 'Carbine Rifle', 'rifle', 30, 3, 'carbinerifle', { civil: 260, civilAmmo: 268, officer: 322, officerAmmo: 338 }),
  W(64, 'Carbinerifle_mk2', 'Carbine Rifle MK2', 'rifle', 30, 3, 'carbinriflemk2', { civil: 261, civilAmmo: 269, officer: 328, officerAmmo: 344 }),
  W(65, 'Advancedrifle', 'Advanced Rifle', 'rifle', 30, 3, 'advancedrifle', { civil: 33, civilAmmo: 37 }),
  W(66, 'Specialcarbine', 'Special Carbine', 'rifle', 30, 3, 'specialcarbine'),
  W(67, 'Specialcarbine_mk2', 'Special Carbine MK2', 'rifle', 30, 3, 'specialcarbinemk2', { officer: 325, officerAmmo: 341 }),
  W(68, 'Bullpuprifle', 'Bullpup Rifle', 'rifle', 30, 3, 'bullpuprifle', { civil: 259, civilAmmo: 267, officer: 331, officerAmmo: 347 }),
  W(69, 'Bullpuprifle_mk2', 'Bullpup Rifle MK2', 'rifle', 30, 3, 'bullpupriflemk2', { civil: 257, civilAmmo: 265, officer: 327, officerAmmo: 343 }),
  W(70, 'Compactrifle', 'Compact Rifle', 'rifle', 30, 3, 'compactrifle', { civil: 258, civilAmmo: 266 }),
  W(71, 'Militaryrifle', 'Military Rifle', 'rifle', 30, 3, 'militaryrifle', { officer: 333, officerAmmo: 349 }),
  W(72, 'Heavyrifle', 'Heavy Rifle', 'rifle', 30, 3, 'heavyrifle', { officer: 334, officerAmmo: 350 }),
  W(73, 'Tacticalrifle', 'Tactical Rifle', 'rifle', 30, 3, 'tacticalrifle', { officer: 335, officerAmmo: 351 }),
  W(74, 'Battlerifle', 'Battle Rifle', 'rifle', 100, 3, 'battlerifle', { officer: 362, officerAmmo: 363 }),
  // MGs
  W(75, 'Mg', 'MG', 'mg', 54, 6, 'mg'),
  W(76, 'Combatmg', 'Combat MG', 'mg', 100, 6, 'combatmg', { officer: 336, officerAmmo: 352 }),
  W(77, 'Combatmg_mk2', 'Combat MG MK2', 'mg', 100, 6, 'combatmgmk2'),
  W(78, 'Gusenberg', 'Gusenberg', 'mg', 30, 3, 'gusenberg', { civil: 35, civilAmmo: 39 }),
  // Scharfschützen
  W(79, 'Sniperrifle', 'Sniper', 'sniper', 10, 3.25, 'sniper', { civil: 195, civilAmmo: 199, officer: 326, officerAmmo: 342 }),
  W(80, 'Heavysniper', 'Heavy Sniper', 'sniper', 6, 4, 'heavysniper'),
  W(81, 'Heavysniper_mk2', 'Heavy Sniper MK2', 'sniper', 6, 4, 'heavysnipermk2'),
  W(82, 'Marksmanrifle', 'Marksman Rifle', 'sniper', 8, 3.25, 'marksmanrifle', { civil: 337 }),
  W(83, 'Marksmanrifle_mk2', 'Marksman Rifle MK2', 'sniper', 8, 3.25, 'marksmanriflemk2'),
  W(84, 'Precisionrifle', 'Precision Rifle', 'sniper', 5, 3.25, 'precisionrifle'),
];

export const civilItemId = (w: CatalogWeapon): number => w.civil ?? CIVIL_BASE + w.n;
export const officerItemId = (w: CatalogWeapon): number => w.officer ?? OFFICER_BASE + w.n;
export const civilAmmoId = (w: CatalogWeapon): number | null => (w.mag > 0 ? (w.civilAmmo ?? CIVIL_AMMO_BASE + w.n) : null);
export const officerAmmoId = (w: CatalogWeapon): number | null => (w.mag > 0 ? (w.officerAmmo ?? OFFICER_AMMO_BASE + w.n) : null);

/** Munitions-Icon nach Kategorie (vorhandene Munitions-Icons) */
export function ammoIcon(w: CatalogWeapon): string {
  if (w.cat === 'shotgun') return 'ammunation/pumpshotgunmunition.svg';
  if (w.cat === 'smg') return 'ammunation/smgmunition.svg';
  if (w.cat === 'sniper') return 'ammunation/snipermunition.svg';
  if (w.cat === 'rifle' || w.cat === 'mg') return 'ammunation/assaultriflemunition.svg';
  return 'ammunation/pistolmunition.svg';
}

let officerIds: Set<number> | null = null;
/** alle Beamten-Items (Waffen + Munition) – nur Staatsfraktionen im Dienst (WAFFEN2) */
export function isOfficerWeaponItem(itemId: number): boolean {
  if (!officerIds) {
    officerIds = new Set<number>();
    for (const w of WEAPON_CATALOG) {
      officerIds.add(officerItemId(w));
      const a = officerAmmoId(w);
      if (a !== null) officerIds.add(a);
    }
  }
  return officerIds.has(itemId);
}

export const catalogWeapon = (name: string): CatalogWeapon | undefined => WEAPON_CATALOG.find((w) => w.name === name);
