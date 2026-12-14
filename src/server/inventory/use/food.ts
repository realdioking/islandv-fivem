import type { Character } from '../../character/character';
import { notify } from '../../core/notify';
import { MINUTES_MS, scaledSetting } from '../../core/tuning';
import { ItemType, type ItemDef } from '../catalog';
import { canStartUse, startTimedUse } from './common';
import { registerItemType } from './registry';

/**
 * Essen (Typ 1, Objects/Items/ItemEat.cs) und Trinken (Typ 2, ItemDrink.cs).
 * value_one = Sättigung/Durst (+), value_two = Alkohol (nur Trinken), jeweils mit den Rückfallwerten des Bestands.
 */
/** 13.12.2026: Abklingzeit nach Essen bzw. Trinken (je getrennt, gleicher Wert) als Einstellung, Standard 15 Minuten */
const eatCooldownMs = scaledSetting('inventory.eatDrinkCooldownMinutes', 'Essen/Trinken: Abklingzeit danach', 'Inventar', MINUTES_MS, 15 * 60_000, { min: 0, max: 240 }, '0 = keine Abklingzeit');
const MAX_DRUNK = 5;
const DRUNK_EFFECT_FROM = 1.3;

/** Convert.ToInt32(value) – nur ganze Zahlen, sonst Rückfallwert */
export function parseIntValue(v: string, fallback: number): number {
  return /^\s*[-+]?\d+\s*$/.test(v) ? parseInt(v, 10) : fallback;
}
/** Convert.ToDouble(value.Replace('.', ',')) unter de-DE – Komma und Punkt als Dezimaltrenner */
export function parseDecimalValue(v: string, fallback: number): number {
  const s = v.trim().replace(',', '.');
  return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? parseFloat(s) : fallback;
}

function sendLevels(c: Character): void {
  c.player.triggerEvent('stats_setHealthLevel', c.foodLevel, c.thirstLevel);
}

export function eat(c: Character, item: ItemDef): void {
  if (!canStartUse(c) || !c.inv.hasItem(item.itemID)) return;
  startTimedUse(c, item.itemID, {
    dict: 'mp_player_inteat@burger',
    anim: 'mp_player_int_eat_burger',
    ms: 4000,
    done: () => {
      c.player.triggerEvent('progress_visible', false);
      c.inv.consumeOne(item.itemID);
      c.foodLevel = Math.min(100, c.foodLevel + parseIntValue(item.value_one, 25));
      c.startEatCooldown(eatCooldownMs()); // Gesamtprüfung 13.12.2026: Zeitstempel statt Timer – längere Pause bleibt
      sendLevels(c);
      notify(c.player, 'green', 'Inventar', 'Du hast was gegessen!');
    },
  });
}

export function drink(c: Character, item: ItemDef, random: () => number = Math.random): void {
  if (!canStartUse(c) || !c.inv.hasItem(item.itemID)) return;
  startTimedUse(c, item.itemID, {
    dict: 'mp_player_intdrink',
    anim: 'loop',
    ms: 4000,
    done: () => {
      const p = c.player;
      const alcohol = item.value_two === ' ' ? 0 : parseDecimalValue(item.value_two, 0);
      c.drunkLevel = Math.min(MAX_DRUNK, c.drunkLevel + alcohol);
      // Bestand: rand.Next(1, 60) >= 15 → 45 von 59 Fällen
      if (c.drunkLevel >= DRUNK_EFFECT_FROM && Math.floor(random() * 59) + 1 >= 15) {
        p.triggerEvent('player_drunk');
        p.setShared('drunk', true);
        p.setShared('walkingStyle', 'move_m@drunk@verydrunk');
        p.triggerEvent('player_startEffect', 'MenuMGIn');
        p.triggerEvent('player_startEffect', 'PPFilter');
        p.triggerEvent('player_startEffect', 'Rampage');
      }
      c.thirstLevel = Math.min(100, c.thirstLevel + parseIntValue(item.value_one, 25));
      p.triggerEvent('progress_visible', false);
      c.inv.consumeOne(item.itemID);
      c.startDrinkCooldown(eatCooldownMs()); // Gesamtprüfung 13.12.2026: Zeitstempel statt Timer – längere Pause bleibt
      sendLevels(c);
      notify(p, 'green', 'Inventar', 'Du hast was getrunken!');
    },
  });
}

export function registerFood(): void {
  registerItemType(ItemType.Food, (_p, c, item) => eat(c, item));
  registerItemType(ItemType.Drink, (_p, c, item) => drink(c, item));
}
