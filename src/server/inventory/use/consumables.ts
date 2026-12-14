import type { Character } from '../../character/character';
import { notify } from '../../core/notify';
import { MINUTES_MS, scaledSetting } from '../../core/tuning';
import { canStartUse, startTimedUse } from './common';
import { registerItemUse } from './registry';
import { PUBLIC_SERVICE_FRACTIONS } from '../../../shared/fractions';

/**
 * Verbrauchsmaterial (Typ 5, Objects/Items/ItemConsumable.cs).
 * Hier: Verbandskasten (1, 365), Westen (10, 201), Joints (57, 315), Zigaretten (275).
 * Mit ihren Systemen folgen: Reparaturkasten 2/366 und Kanister 62 (VEH). Weed-Samen 6 und Heckenschere 58: fraction/weed.ts.
 */

/**
 * Nur lebend und ungefesselt. Der Bestand prüfte „duty || !dead || !policeCuffed || cuffed“ – das sperrte fast nie
 * (BUG-34, nach erkennbarer Absicht korrigiert).
 */
const mayUse = (c: Character) => !c.dead && !c.cuffed && !c.policeCuffed;

const STATE_FRACTIONS_VEST = new Set(PUBLIC_SERVICE_FRACTIONS);
/** 13.12.2026: Abklingzeit nach dem Rauchen (sperrt wie im Bestand das Essen) als Einstellung, Standard 5 Minuten */
const smokeCooldownMs = scaledSetting('inventory.smokeCooldownMinutes', 'Zigarette: Abklingzeit danach (sperrt Essen)', 'Inventar', MINUTES_MS, 5 * 60_000, { min: 0, max: 240 }, '0 = keine Abklingzeit');

function bandage(c: Character, itemId: number): void {
  if (!mayUse(c)) return;
  startTimedUse(c, itemId, {
    dict: 'amb@medic@standing@tendtodead@idle_a',
    anim: 'idle_a',
    flag: 9,
    ms: 3000,
    freeze: true,
    done: () => {
      const p = c.player;
      c.inv.consumeOne(itemId);
      p.setHealth(100);
      c.health = 100;
      notify(p, 'green', 'Inventar', 'Du hast ein Verbandskasten genutzt!');
      p.triggerEvent('progress_visible', false);
      p.triggerEvent('player_itemUse', false);
      c.itemUse = false;
    },
  });
}

function vest(c: Character, itemId: number): void {
  if (!mayUse(c)) return;
  startTimedUse(c, itemId, {
    dict: 'anim@heists@narcotics@funding@gang_idle',
    anim: 'gang_chatting_idle01',
    flag: 9,
    ms: 5000,
    freeze: true,
    done: () => {
      c.inv.consumeOne(itemId);
      c.armor = 100;
      c.player.armor = 100;
      notify(c.player, 'green', 'Inventar', 'Du hast eine Weste genutzt!');
    },
  });
}

/** Joint: Weste +30 bis 75; liegt sie danach über 75, setzt der Bestand 80 (so übernommen). */
export function jointArmor(current: number): number {
  if (current >= 75) return current;
  return current + 30 <= 75 ? current + 30 : 80;
}

function joint(c: Character, itemId: number): void {
  notify(c.player, 'green', 'Inventar', 'Du hast einen Joint geraucht!');
  startTimedUse(c, itemId, {
    dict: 'timetable@gardener@smoking_joint',
    anim: 'smoke_idle',
    flag: 9,
    ms: 5000,
    freeze: true,
    done: () => {
      c.inv.consumeOne(itemId);
      const next = jointArmor(c.player.armor);
      c.player.armor = next;
      c.armor = next;
    },
  });
}

function cigarette(c: Character, itemId: number): void {
  if (!c.inv.hasItem(276)) return; // Feuerzeug nötig (Bestand: ohne Meldung)
  startTimedUse(c, itemId, {
    dict: 'mp_player_int_uppersmoke',
    anim: 'mp_player_int_smoke',
    ms: 6000,
    freeze: true,
    progress: false,
    done: () => {
      c.inv.consumeOne(itemId);
      c.startEatCooldown(smokeCooldownMs()); // Gesamtprüfung 13.12.2026: verlängert nur, hebt keine längere Ess-Pause auf
    },
  });
}

export function registerConsumables(): void {
  const guarded = (fn: (c: Character, id: number) => void) => (_p: unknown, c: Character, item: { itemID: number }) => {
    if (canStartUse(c)) fn(c, item.itemID);
  };
  registerItemUse(1, guarded(bandage));
  registerItemUse(365, guarded(bandage));
  registerItemUse(10, guarded(vest));
  registerItemUse(201, guarded((c, id) => STATE_FRACTIONS_VEST.has(c.fractionId) && vest(c, id)));
  registerItemUse(57, guarded(joint));
  registerItemUse(315, guarded(joint));
  registerItemUse(275, guarded(cigarette));
}
