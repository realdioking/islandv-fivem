import type { Character } from '../character/character';
import { civilAmmoId, civilItemId, officerAmmoId, officerItemId, WEAPON_CATALOG, type CatalogWeapon } from '../../shared/weapon-catalog';

/**
 * inventory_packgun: Waffe → Item, Munition → Magazine (Item, Schuss je Magazin).
 * Im Bestand ~550 Zeilen aufeinanderfolgender if-Blöcke. Dabei standen Zivil- und Staatsversion derselben Waffe
 * ohne „else“ hintereinander (Carbine Rifle, Pumpshotgun, Sniper, SMG …): Da RAGE `CurrentWeapon` erst mit dem
 * nächsten Sync aktualisiert, konnte ein Einpacken beide Items samt Magazinen erzeugen (SEC-29).
 * Hier: im Dienst die Staatsversion, sonst die zivile; Waffen ohne zivile Version immer die Staatsversion.
 */
export interface PackEntry {
  item: number;
  mag?: { item: number; size: number };
  /** Molotov: Munition = Anzahl Items */
  ammoAsItems?: boolean;
  /** Bestand: Combat Pistol nur für Charaktere ohne Fraktion */
  onlyWithoutFraction?: boolean;
}

const m = (item: number, magItem?: number, size?: number): PackEntry => (magItem && size ? { item, mag: { item: magItem, size } } : { item });

export const PACK_CIVIL: Readonly<Record<string, PackEntry>> = {
  Assaultrifle: m(11, 17, 30),
  Gusenberg: m(35, 39, 30),
  Combatpdw: m(34, 38, 30),
  Advancedrifle: m(33, 37, 30),
  Pumpshotgun: m(32, 36, 8), // Bestand prüfte „/ 8 >= 1“, rechnete dann aber „/ 30“ (BUG-36)
  Pistol: m(13, 21, 12),
  Combatpistol: { ...m(14, 18, 12), onlyWithoutFraction: true },
  Heavypistol: m(15, 19, 18),
  Pistol50: m(16, 20, 9),
  Revolver: m(193, 197, 6),
  Minismg: m(194, 198, 20),
  Sniperrifle: m(195, 199, 10),
  Microsmg: m(196, 200, 16),
  Flashlight: m(213),
  Crowbar: m(215),
  Wrench: m(214),
  Molotov: { item: 68, ammoAsItems: true },
  Pumpshotgun_mk2: m(262, 270, 8),
  Compactrifle: m(258, 266, 30),
  Vintagepistol: m(256, 264, 7),
  Assaultrifle_mk2: m(255, 263, 30),
  Bullpuprifle: m(259, 267, 30),
  Bullpuprifle_mk2: m(257, 265, 30),
  Carbinerifle: m(260, 268, 30),
  Carbinerifle_mk2: m(261, 269, 30),
  Smg: m(271, 273, 30),
  Assaultsmg: m(272, 274, 30),
  // 13.12.2026 Jagdgewehr/Jagdmunition (V052, shared/hunting.ts HUNTING_ITEMS)
  Musket: m(377, 378, 10),
};

/** Bestand „//staat“ */
export const PACK_STATE: Readonly<Record<string, PackEntry>> = {
  Carbinerifle: m(322, 338, 30),
  Pumpshotgun: m(323, 339, 8),
  Heavyshotgun: m(324, 340, 6),
  Specialcarbine_mk2: m(325, 341, 30),
  Sniperrifle: m(326, 342, 10),
  Bullpuprifle_mk2: m(327, 343, 30), // Bestand prüfte „Bullpup_mk2“ – den Namen gibt es nicht, der Zweig griff nie
  Carbinerifle_mk2: m(328, 344, 30),
  Smg: m(329, 345, 30),
  Assaultsmg: m(330, 346, 30),
  Bullpuprifle: m(331, 347, 30),
  Smg_mk2: m(332, 348, 30),
  Militaryrifle: m(333, 349, 30),
  Heavyrifle: m(334, 350, 30),
  Tacticalrifle: m(335, 351, 30),
  Combatmg: m(336, 352, 100),
  Battlerifle: m(362, 363, 100),
  Heavypistol: m(354, 355, 18),
  Nightstick: m(356),
  Flashlight: m(357),
};

/**
 * WAFFEN2 19.12.2026: alle Waffen des Katalogs (shared/weapon-catalog.ts) lassen sich zerlegen – Einträge oben gehen vor
 * (gleiche IDs), sonst Zivil-/Beamtenversion aus dem Katalog; Wurfwaffen kommen als Anzahl Items zurück.
 */
function fromCatalog(w: CatalogWeapon, officer: boolean): PackEntry {
  const item = officer ? officerItemId(w) : civilItemId(w);
  if (w.cat === 'throw') return { item, ammoAsItems: true };
  const ammo = officer ? officerAmmoId(w) : civilAmmoId(w);
  return ammo !== null ? m(item, ammo, w.mag) : m(item);
}
const CATALOG_CIVIL = new Map(WEAPON_CATALOG.map((w) => [w.name, fromCatalog(w, false)]));
const CATALOG_STATE = new Map(WEAPON_CATALOG.map((w) => [w.name, fromCatalog(w, true)]));

export function packEntry(c: Character, weapon: string): PackEntry | undefined {
  const civil = PACK_CIVIL[weapon] ?? CATALOG_CIVIL.get(weapon);
  const state = PACK_STATE[weapon] ?? CATALOG_STATE.get(weapon);
  const onDuty = c.duty || c.specialduty;
  const e = onDuty ? (state ?? civil) : (civil ?? state);
  if (e?.onlyWithoutFraction && c.fractionId !== 0) return undefined;
  return e;
}
