import { playAnimation } from '../character/animation';
import type { Character } from '../character/character';
import { logItemUse } from '../core/gamelog';
import { notify } from '../core/notify';
import { isConnected } from '../core/player';
import { ItemType, type ItemDef } from '../inventory/catalog';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { parseIntValue } from '../inventory/use/food';
import { registerItemType } from '../inventory/use/registry';
import { WEAPON_NAMES } from './hashes';
import { defineSetting } from '../core/server-settings';
import { canUseOfficerItems, isOfficerItem } from './officer-items';
import { variantOf } from './variants';

/** WAFFEN2: Werkzeug-Waffen ohne Munitions-Item kommen voll befüllt (GTA-Vorrat) */
const TOOL_FILL: Readonly<Record<string, number>> = { Petrolcan: 4500, Fireextinguisher: 2000 };

/** Waffen (Typ 3, ItemWeapon.cs) und Munition (Typ 4, ItemAmmunation.cs). */
/** 13.12.2026 (Betreiberwunsch): Mindest-Visum zum Ausrüsten von Waffen live über /settings */
const MIN_LEVEL = defineSetting({ key: 'weapons.minLevel', label: 'Waffen ausrüsten ab Visum', category: 'Waffen & Beweise', type: 'int', default: 3, min: 0, max: 100 });
const KNOWN = new Set<string>(WEAPON_NAMES);

/** Enum.Parse(WeaponHash, value_one); ungültig → null (Bestand: Ausnahme in der Konsole) */
function weaponOf(item: ItemDef): string | null {
  const name = item.value_one.trim();
  return KNOWN.has(name) ? name : null;
}

const alive = (c: Character) => !c.dead || c.player.health > 0; // Bestand: „!dead || Health > 0“

export function useWeaponItem(c: Character, item: ItemDef): void {
  const p = c.player;
  if (!canStartUse(c) || !c.inv.hasItem(item.itemID)) return;
  if (isOfficerItem(item.itemID) && !canUseOfficerItems(c)) {
    notify(p, 'red', 'Inventar', 'Diese Waffe dürfen nur SAPD, FIB, GOV und Army im Dienst benutzen!');
    return;
  }
  const weapon = weaponOf(item);
  if (weapon === null) return;
  // WAFFEN2 19.12.2026: Bestand sperrte den Schlagring mit „Fehlercode #4-<ItemID>“ (es gab kein Schlagring-Item). Jetzt
  // gibt es ihn als Item (Katalog, Ausrüstungsschrank der Gangs) – er wird wie jede Nahkampfwaffe ausgerüstet.
  const has = c.weapons.has(weapon);
  if (item.value_two === '1') {
    // Wurfwaffen (Molotov, Schneeball): Menge = value_three, bei vorhandener Waffe dazu
    if (c.level < MIN_LEVEL.get()) return;
    logItemUse(c.characterId, item.itemID);
    c.itemUse = true;
    const ms = has ? 6 : 10_000; // Bestand: Animation 6 ms bzw. 10 s, Abschluss immer nach 5 s
    playAnimation(c, 'amb@medic@standing@kneel@base', 'base', { flag: 49, duration: ms, freeze: true });
    p.triggerEvent('progress_visible', true);
    p.triggerEvent('progress_value', has ? 6 : 10);
    setTimeout(() => {
      if (!isConnected(p) || !alive(c)) return;
      // Audit 12.12.2026: Item inzwischen abgelegt/weitergegeben/doppelt benutzt → keine Waffe ohne Verbrauch
      if (!c.inv.consumeOne(item.itemID)) {
        c.itemUse = false;
        p.triggerEvent('progress_visible', false);
        return;
      }
      c.weapons.giveGun(weapon, parseIntValue(item.value_three, 0), has);
      notify(p, 'green', 'Inventar', 'Gegenstand benutzt!');
      c.itemUse = false;
      p.triggerEvent('progress_visible', false);
    }, 5000);
    return;
  }
  if (has) {
    notify(p, 'red', 'Inventar', 'Du hast die Waffe bereits ausgerüstet!');
    return;
  }
  if (c.level < MIN_LEVEL.get()) return;
  logItemUse(c.characterId, item.itemID);
  if (!alive(c)) return;
  if (!c.inv.consumeOne(item.itemID)) return;
  c.weapons.giveGun(weapon, TOOL_FILL[weapon] ?? 0, false);
  // WAFFEN2 Etappe 4: Waffen-Item mit Aufsätzen → Aufsätze an der Waffe
  const v = variantOf(item.itemID);
  if (v) c.weapons.setAttachments(weapon, v.att);
  notify(p, 'green', 'Inventar', 'Gegenstand benutzt!');
}

export function useAmmoItem(c: Character, item: ItemDef): void {
  const p = c.player;
  if (!canStartUse(c) || !c.inv.hasItem(item.itemID)) return;
  if (isOfficerItem(item.itemID) && !canUseOfficerItems(c)) {
    notify(p, 'red', 'Inventar', 'Diese Munition dürfen nur SAPD, FIB, GOV und Army im Dienst benutzen!');
    return;
  }
  const weapon = weaponOf(item);
  if (weapon === null || weapon === 'Knuckle') return;
  if (!c.weapons.has(weapon)) {
    notify(p, 'red', 'Inventar', 'Du hast die Waffe nicht!');
    return;
  }
  // WAFFEN2 19.12.2026: Munition ginge beim Abnehmen der Admin-Waffe verloren
  if (c.weapons.isAdminWeapon(weapon)) {
    notify(p, 'red', 'Inventar', 'Auf Admin-Waffen kann keine Munition geladen werden!');
    return;
  }
  // Ganzer Stapel auf einmal, 1 s je Packung (Bestand)
  const packs = c.inv.getItemAmount(item.itemID);
  startTimedUse(c, item.itemID, {
    dict: 'weapons@pistol_1h@gang_str',
    anim: 'reload_aim',
    flag: 9,
    ms: packs * 1000,
    freeze: true,
    keepWeapon: true,
    done: () => {
      // Gesamtprüfung 13.12.2026: Waffe inzwischen weg (abgenommen, beschlagnahmt …) → Packungen behalten
      if (!c.weapons.has(weapon)) {
        notify(p, 'red', 'Inventar', 'Du hast die Waffe nicht mehr!');
        c.itemUse = false;
        p.triggerEvent('progress_visible', false);
        return;
      }
      const n = c.inv.getItemAmount(item.itemID);
      c.weapons.giveAmmo(weapon, n * parseIntValue(item.value_two, 0));
      c.inv.removeItem(item.itemID);
      notify(p, 'green', 'Inventar', 'Munition benutzt!');
      c.itemUse = false;
      p.triggerEvent('progress_visible', false);
    },
  });
}

export function registerWeaponItems(): void {
  registerItemType(ItemType.Weapon, (_p, c, item) => useWeaponItem(c, item));
  registerItemType(ItemType.Ammunition, (_p, c, item) => useAmmoItem(c, item));
}
