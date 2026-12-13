import type { Character } from '../../character/character';
import { rpName } from '../../character/lookup';
import { toDbDateTime } from '../../../shared/datetime';
import { db } from '../../core/db';
import { logItemUse } from '../../core/gamelog';
import { notify } from '../../core/notify';
import { defineSetting } from '../../core/server-settings';
import { players, type IvPlayer } from '../../core/player';
import { fractionBases } from '../../fraction/core';
import { setClothes } from '../../character/skin';
import { canStartUse, startTimedUse } from './common';
import { registerItemUse } from './registry';
import { Fraction } from '../../../shared/fractions';

/**
 * Werkzeug-Items aus Objects/Items/ItemRessource.cs (371, 372, 376, 48, 49, 63, 209) und ItemTools.cs (73, 74, 75, 67,
 * 320, 368).
 *
 * Abweichungen (BUG-138):
 * - Grinder, Papes, Münze, Karten, Würfel setzten `itemUse` und nahmen es nie zurück – danach war jede weitere
 *   Benutzung bis zum Abbruch gesperrt. Hier wird es nach Ablauf zurückgesetzt.
 * - Grinder/Papes: „Du hast nicht die Gegenstände dafür!“ kam grün – jetzt rot; die Zutaten werden beim Abschluss
 *   erneut geprüft (sonst entstand ein Joint auch, wenn das Gras inzwischen weg war).
 * - Münze/Karten/Würfel: Bestand zeigte den Accountnamen (player.Name) allen Umstehenden – jetzt der RP-Name.
 *   Bedingung `!dead || health > 0` war immer wahr – jetzt wie bei anderen Items (nicht tot).
 * - Speed (209), Waffenkiste (67): `itemUse` wurde nie freigegeben – jetzt frei. Waffenkiste: Beutetabelle 1:1
 *   (Zufall 1–99; 60 fällt wie im Bestand auf „Advanced Rifle“, 99 auf „Assault SMG“; „Assault Mags“ 5–9 gab im
 *   Bestand das Gewehr 11 – Daten unverändert, OPEN-E13).
 */
const KNEEL = { dict: 'amb@medic@standing@kneel@base', anim: 'base' };
const TEND = { dict: 'amb@medic@standing@tendtodead@idle_a', anim: 'idle_a' };
/** 13.12.2026: Laufzeit der Bonus-Items (doppelte EXP/Farming/Payday) als Einstellung, Standard 7 Tage */
const S_BONUS_DAYS = defineSetting({ key: 'inventory.bonusItemDays', label: 'Bonus-Items (doppelte EXP/Farming/Payday): Laufzeit (Tage)', category: 'Inventar', type: 'int', default: 7, min: 1, max: 365 });
export const BONUS_ITEMS = { 371: 'doubleXpUntil', 372: 'doubleFarmingUntil', 376: 'doublePaydayUntil' } as const;
const BONUS_TEXT: Record<number, (days: string) => string> = {
  371: (d) => `Du erhältst ${d} lang doppelte EXP bei jedem Payday!`,
  372: (d) => `Du erhältst ${d} lang doppelte Farming-Ausbeute!`,
  376: (d) => `Du erhältst ${d} lang doppelte Payday-Einnahmen!`,
};

/** CharacterHandler.setDoubleBonusAndSave */
export async function useBonus(c: Character, itemId: 371 | 372 | 376, now = new Date()): Promise<void> {
  if (!c.inv.consumeOne(itemId)) return;
  logItemUse(c.characterId, itemId);
  const days = S_BONUS_DAYS.get();
  c[BONUS_ITEMS[itemId]] = new Date(now.getTime() + days * 86_400_000);
  const d = (x: Date | null) => (x ? toDbDateTime(x) : null);
  await db().execute('UPDATE `characters` SET `double_xp_until` = ?, `double_farming_until` = ?, `double_payday_until` = ? WHERE `id` = ?', [
    d(c.doubleXpUntil),
    d(c.doubleFarmingUntil),
    d(c.doublePaydayUntil),
    c.characterId,
  ]);
  notify(c.player, 'green', 'Bonus', BONUS_TEXT[itemId]!(days === 1 ? '1 Tag' : `${days} Tage`));
}

/** Item 48 Grinder: Gras (9) → gegrindetes Gras (56), im LSMC medizinisches Gras (315) */
export function useGrinder(p: IvPlayer, c: Character): void {
  if (!(c.inv.hasItem(48) && c.inv.hasItem(9))) {
    notify(p, 'red', 'Inventar', 'Du hast nicht die Gegenstände dafür!');
    return;
  }
  if (!canStartUse(c)) return;
  startTimedUse(c, 48, {
    ...TEND,
    flag: 9,
    ms: 3000,
    freeze: true,
    done: () => {
      c.itemUse = false;
      p.triggerEvent('progress_visible', false);
      if (!c.inv.consumeOne(9)) return;
      c.inv.addItem(c.fractionId === Fraction.SAMD ? 315 : 56, 1);
      notify(p, 'green', 'Inventar', 'Gras gegrindet!');
    },
  });
}

/** Item 49 Papes: gegrindetes Gras (56) + Papes → Joint (57) */
export function usePapes(p: IvPlayer, c: Character): void {
  if (!(c.inv.hasItem(56) && c.inv.hasItem(49))) {
    notify(p, 'red', 'Inventar', 'Du hast nicht die Gegenstände dafür!');
    return;
  }
  if (!canStartUse(c)) return;
  startTimedUse(c, 49, {
    ...TEND,
    flag: 9,
    ms: 3000,
    freeze: true,
    done: () => {
      c.itemUse = false;
      p.triggerEvent('progress_visible', false);
      if (!(c.inv.hasItem(56) && c.inv.hasItem(49))) return;
      c.inv.consumeOne(56);
      c.inv.consumeOne(49);
      c.inv.addItem(57, 1);
      notify(p, 'green', 'Inventar', 'Joint gerollt!');
    },
  });
}

/** Item 63 Bolzenschneider (FIB): Fraktionsbasis in 1,5 m nach 15 s aufbrechen (bis zum Neustart, wie im Bestand) */
export function useBoltCutter(p: IvPlayer, c: Character): void {
  if (c.fractionId !== Fraction.FIB) return;
  const base = [...fractionBases()].find((b) => p.distanceTo(b) <= 1.5);
  if (!base || !canStartUse(c)) return;
  startTimedUse(c, 63, {
    ...TEND,
    flag: 9,
    ms: 15000,
    freeze: true,
    done: () => {
      c.itemUse = false;
      p.triggerEvent('progress_visible', false);
      base.locked = false;
      notify(p, 'green', 'Labor', 'Das Labor wurde aufgebrochen!');
    },
  });
}

const SUITS = ['Herz', 'Pik', 'Karo', 'Kreuz'];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'Bube', 'Dame', 'König', 'Ass'];
const pick = (n: number, rand: () => number) => Math.floor(rand() * n);

/** Ergebnis-Text für Münze (73), Karten (74), Würfel (75) */
export function gameResult(itemId: 73 | 74 | 75, name: string, rand: () => number = Math.random): [string, string] {
  if (itemId === 73) return ['Münze', `${name} hat ${pick(2, rand) === 0 ? 'Kopf' : 'Zahl'} geworfen!`];
  if (itemId === 74) {
    const rank = RANKS[pick(13, rand)]!;
    return ['Karte', `${name} hat ${SUITS[pick(4, rand)]!} ${rank} gezogen!`];
  }
  return ['Würfel', `${name} hat eine ${pick(6, rand) + 1} gewürfelt!`];
}

export function useGame(p: IvPlayer, c: Character, itemId: 73 | 74 | 75): void {
  if (!canStartUse(c)) return;
  startTimedUse(c, itemId, {
    ...KNEEL,
    flag: 49,
    ms: itemId === 75 ? 500 : 1500,
    freeze: true,
    progress: false,
    done: () => {
      c.itemUse = false;
      const [title, text] = gameResult(itemId, rpName(c));
      for (const o of players.inRange(p.position, 5, p.dimension)) notify(o, 'orange', title, text);
    },
  });
}

/** Item 209: Speed (209) + Tüte (61) → Baggy (210) */
export function useSpeedPack(p: IvPlayer, c: Character): void {
  if (!(c.inv.hasItem(61) && c.inv.hasItem(209))) {
    notify(p, 'red', 'Inventar', 'Dir fehlt noch etwas!');
    return;
  }
  if (!canStartUse(c)) return;
  startTimedUse(c, 209, {
    ...TEND,
    flag: 9,
    ms: 2000,
    freeze: true,
    done: () => {
      c.itemUse = false;
      p.triggerEvent('progress_visible', false);
      if (!(c.inv.hasItem(61) && c.inv.hasItem(209))) return;
      c.inv.consumeOne(209);
      c.inv.consumeOne(61);
      c.inv.addItem(210, 1);
      notify(p, 'green', 'Inventar', 'Baggy abgepackt!');
    },
  });
}

/** Waffenkiste (67): [bis Zufallswert, Waffe/Gegenstand, Magazin-Item oder 0, Menge des ersten Items: 1 oder Magazinzahl] */
type Loot = readonly [upTo: number, first: number, mags: number, firstIsMagStack: boolean];
export const CRATE_LOOT: readonly Loot[] = [
  [4, 11, 17, false],
  [9, 11, 0, false],
  [11, 68, 0, false],
  [14, 35, 39, false],
  [19, 39, 0, false],
  [27, 34, 38, false],
  [31, 34, 0, false],
  [40, 16, 20, false],
  [44, 32, 36, false],
  [48, 36, 0, true],
  [53, 33, 37, false],
  [60, 33, 0, false],
  [62, 262, 270, false],
  [66, 262, 0, false],
  [68, 260, 266, false],
  [70, 261, 269, false],
  [72, 259, 267, false],
  [74, 257, 265, false],
  [76, 255, 263, false],
  [88, 256, 264, false],
  [90, 260, 268, false],
  [98, 271, 273, false],
  [100, 272, 274, false],
];
/** Ergebnis der Waffenkiste: Liste [ItemID, Menge] */
export function crateLoot(rand: () => number = Math.random): [number, number][] {
  const roll = 1 + Math.floor(rand() * 99); // Random.Next(1, 100)
  const mags = () => 8 + Math.floor(rand() * 7); // Random.Next(8, 15)
  const row = CRATE_LOOT.find((l) => roll <= l[0])!;
  const out: [number, number][] = [[row[1], row[3] ? mags() : 1]];
  if (row[2]) out.push([row[2], mags()]);
  return out;
}
export function useWeaponCrate(p: IvPlayer, c: Character): void {
  if (!canStartUse(c)) return;
  startTimedUse(c, 67, {
    ...KNEEL,
    flag: 49,
    ms: 30000,
    freeze: true,
    done: () => {
      c.itemUse = false;
      p.triggerEvent('progress_visible', false);
      if (!c.inv.consumeOne(67)) return;
      for (const [id, n] of crateLoot()) c.inv.addItem(id, n);
    },
  });
}

/** Item 320: Tüte über den Kopf ziehen (Maske 49) */
export function useHeadBag(p: IvPlayer, c: Character): void {
  if (GetVehiclePedIsIn(p.ped, false) !== 0 || !canStartUse(c)) return;
  startTimedUse(c, 320, {
    ...KNEEL,
    flag: 49,
    ms: 5000,
    freeze: true,
    done: () => {
      c.itemUse = false;
      p.triggerEvent('progress_visible', false);
      if (!c.inv.consumeOne(320)) return;
      notify(p, 'green', 'Gegenstand', 'Du hast die Tüte aufgezogen!');
      setClothes(p, 1, 49, 0);
    },
  });
}

export function registerToolItems(): void {
  registerItemUse(209, useSpeedPack);
  registerItemUse(67, useWeaponCrate);
  registerItemUse(320, useHeadBag);
  registerItemUse(368, (p) => notify(p, 'info', 'Notizblock', 'Nutze /note [Text], um eine Notiz am Fahrzeug zu hinterlassen (1-10 Zeichen).'));
  for (const id of [371, 372, 376] as const) registerItemUse(id, (_p, c) => useBonus(c, id));
  registerItemUse(48, useGrinder);
  registerItemUse(49, usePapes);
  registerItemUse(63, useBoltCutter);
  for (const id of [73, 74, 75] as const) registerItemUse(id, (p, c) => useGame(p, c, id));
}
