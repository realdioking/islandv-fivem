import { playAnimation, stopAnimation } from '../character/animation';
import { characterOf, characters, type Character } from '../character/character';
import { trackAchievement } from '../character/achievements';
import { recordFishCatch } from './competitions';
import { onClient } from '../core/events';
import { db, type Queryable } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { every } from '../core/timers';
import { itemDef } from '../inventory/catalog';
import { onPressE } from '../keypress/press-e';
import { distance3 as dist } from '../../shared/math';
import { defineSetting } from '../core/server-settings';
import { scaledSetting, SECONDS_MS } from '../core/tuning';

/**
 * ECO-06 Angeln (FishingEvent.cs, PressEEvent „Fischen“, SaveThreads.startFisingTimer, LoadFishingPositions.cs).
 * Spezifikation: docs/specs/ECO-06-angeln.md (Bug-Nummern B1–B26 dort).
 *
 * - Ufer: E in 2,5 m an einem fishing_position-Punkt. Boot: fishing_on_boat_event (Client: steht auf einem Fahrzeug,
 *   nicht im Wasser, Schlepper „tug“ im Wasser in 15 m); Server: Schlepper in 15 m.
 * - Start mit Angel 106 und Köder 107 (Tasche), 1,2 kg Platz. Erster Biss Ufer 21–40 s, Boot 15–44 s, danach 21–40 s.
 *   Biss: „Du hast etwas am Haken!“, 8 s Zeit für E, sonst „Du warst zu langsam!“. E beendet das Angeln immer;
 *   mit Biss gibt es einen Fang (Müll 1/5 bzw. 1/7 in der Boot-Zone X ≤ 106,55 oder X ≥ 2057,8, sonst Art und Größe).
 *
 * Abweichungen (Bug-Nummern der Spezifikation, KNOWN_ISSUES BUG-120):
 * - B2/B10: Platz mit echtem Item-Gewicht und Taschenbonus. B5: Fang ohne Platz → Köder bleibt, „Du hast nicht genug
 *   Platz!“. B6/B7: Kleiner Blobfisch/Delfin geben ihre eigenen Items (278/281), große Blobfische 280. B11: Ohne Köder
 *   beim Einholen kein Fang. B12: Animation läuft bis zum Einholen. B13/B14/B22: Austragen bei Tod, Verbindungsende,
 *   Fahrzeug; nicht im Fahrzeug, nicht tot/gefesselt starten. B15: Biss-Zeitfenster mit Kennung. B21: Farbe „yellow“.
 * - Unverändert (OPEN-E14, vormals doppelt als OPEN-E1 geführt): B1 Boot nur „Schlepper in 15 m“, B4 Wurf 0 = nichts gefangen (Köder weg), B8 Größen 1/6–3/6–2/6.
 */
const log = createLogger('fishing');

export const ROD = 106;
export const BAIT = 107;
const SPOT_RANGE = 2.5;
const BOAT_RANGE = 15;
const START_SPACE = 1.2;
const REACT_MS = 8000;
const TUG = 'tug';
const ROD_PROP = 1338703913;

/* 13.12.2026 Einstellungen (/settings, Kategorie „Angeln“) – Standard = bisherige Werte (Sekunden) */
const CATEGORY = 'Angeln';
const reactMs = scaledSetting('fishing.reactSeconds', 'Angeln: Zeit zum Einholen nach dem Biss', CATEGORY, SECONDS_MS, REACT_MS, { min: 2, max: 60 });
const sec = (key: string, label: string, def: number) => defineSetting({ key: `fishing.${key}`, label: `Angeln: ${label} (Sekunden)`, category: CATEGORY, type: 'int', default: def, min: 1, max: 600 });
const S_BITE_MIN = sec('biteMinSeconds', 'Wartezeit bis zum Biss mindestens', 21);
const S_BITE_MAX = sec('biteMaxSeconds', 'Wartezeit bis zum Biss höchstens', 40);
const S_BOAT_BITE_MIN = sec('boatFirstBiteMinSeconds', 'Boot: erster Biss frühestens', 15);
const S_BOAT_BITE_MAX = sec('boatFirstBiteMaxSeconds', 'Boot: erster Biss spätestens', 44);
/** zufällige Wartezeit von–bis (Sekunden, beide inklusive; bis < von → von) */
const waitSeconds = (min: { get(): number }, max: { get(): number }, random: () => number) => {
  const a = min.get();
  return next(a, Math.max(a, max.get()) + 1, random);
};

interface FishState {
  boat: boolean;
  rest: number;
  found: boolean;
  bite: number;
}

const spots: Vec3[] = [];
const fishing = new Map<number, FishState>(); // Account
let biteSeq = 0;

const n = (v: unknown) => Number(v ?? 0);
const inVehicle = (p: IvPlayer) => GetVehiclePedIsIn(p.ped, false) !== 0;
/** Random.Next(a, b) – b exklusiv */
const next = (a: number, b: number, random: () => number) => a + Math.floor(random() * (b - a));

export async function loadFishingSpots(q: Queryable = db()): Promise<void> {
  spots.length = 0;
  for (const r of await q.query('SELECT `x`, `y`, `z` FROM `fishing_position`')) spots.push({ x: n(r.x), y: n(r.y), z: n(r.z) });
  log.info(`${spots.length} Angelplätze geladen`);
}
export const spotNear = (p: IvPlayer) => spots.some((s) => dist(p.position, s) <= SPOT_RANGE);
export function tugNear(p: IvPlayer): boolean {
  const tug = GetHashKey(TUG) >>> 0;
  for (const v of GetAllVehicles() as number[]) {
    if (GetEntityModel(v) >>> 0 !== tug) continue;
    const [x, y, z] = GetEntityCoords(v);
    if (dist(p.position, { x: x!, y: y!, z: z! }) <= BOAT_RANGE) return true;
  }
  return false;
}
export const isFishingNow = (c: Character) => fishing.has(c.accountId);

/* ---------- Fangtabellen ---------- */

/** [bis einschließlich Wurf, klein, normal, groß] */
/** exportiert für die Wettbewerbe (Test: shared/competitions.ts deckt jede Fangart ab) */
export const LEGAL: [number, number, number, number][] = [
  [12, 130, 108, 136], // Aal
  [16, 131, 111, 137], // Lachs
  [24, 132, 112, 138], // Kugelfisch
  [44, 133, 113, 139], // Karpfen
  [64, 134, 114, 140], // Brassen
  [80, 135, 115, 141], // Hecht
];
export const ILLEGAL_EXTRA: [number, number, number, number][] = [
  [87, 278, 279, 280], // Blobfisch (B6/B7)
  [89, 281, 282, 283], // Delfin (B6)
  [101, 284, 285, 286], // Forellenbarsch
  [109, 287, 288, 289], // Laternenfisch
  [123, 290, 291, 292], // Tilapia
  [130, 293, 294, 295], // Oktopus
  [142, 296, 297, 298], // Rochen
  [148, 299, 300, 301], // Seeteufel
  [152, 302, 303, 304], // Seepferd
  [154, 305, 306, 307], // Hai
  [169, 309, 310, 311], // Thunfisch
  [171, 312, 313, 314], // Schildkröte
];

function size(row: [number, number, number, number], random: () => number): number {
  const s = next(0, 6, random);
  return s === 0 ? row[1] : s >= 2 && s <= 4 ? row[2] : row[3];
}

/** Fang würfeln; 0 = nichts. shore = Ufer-Müll (Algen/Schuh), sonst Boot-Müll mit Schrott. */
export function rollCatch(mode: 'shore' | 'legal' | 'illegal', random: () => number = Math.random): number {
  const junk = mode === 'illegal' ? next(0, 7, random) === 3 : next(0, 5, random) === 2;
  if (junk) {
    if (mode === 'shore') return next(0, 40, random) <= 24 ? 109 : 110;
    const j = next(0, 50, random);
    return j <= 24 ? 109 : j <= 46 ? 110 : 308;
  }
  const roll = next(0, mode === 'illegal' ? 171 : 80, random);
  if (roll === 0) return 0;
  const table = mode === 'illegal' ? [...LEGAL, ...ILLEGAL_EXTRA] : LEGAL;
  let low = 1;
  for (const row of table) {
    if (roll >= low && roll <= row[0]) return size(row, random);
    low = row[0] + 1;
  }
  return 0;
}
/** FE:38-58 – wirksam nur die X-Grenzen (Y-Zweige identisch, B3) */
export const illegalZone = (pos: Vec3) => pos.x <= 106.548454 || pos.x >= 2057.8;

/* ---------- Ablauf ---------- */

function hasSpace(c: Character, weight: number): boolean {
  if (c.inv.getInventoryWeight() + weight <= c.inv.getMaxInventoryWeight()) return true;
  return c.inv.hasBackpack() && c.inv.getBackpackWeight() + weight <= c.inv.getBackPackSize();
}

function stopFishing(c: Character): void {
  fishing.delete(c.accountId);
  c.isFishing = false;
  const p = c.player;
  if (!isConnected(p)) return;
  stopAnimation(c);
  p.setShared('anim', false);
  p.triggerEvent('player_freeze', false);
  p.triggerEvent('player_unfreezePosition');
  p.triggerEvent('attatchment_remove');
}

function startFishing(c: Character, boat: boolean, random: () => number): void {
  const p = c.player;
  if (!c.inv.hasItem(ROD) || !c.inv.hasItem(BAIT)) return; // Bestand: ohne Meldung
  if (!hasSpace(c, START_SPACE)) {
    notify(p, 'red', 'Inventar', 'Du hast nicht genug Platz!');
    return;
  }
  if (!fishing.has(c.accountId)) fishing.set(c.accountId, { boat, rest: boat ? waitSeconds(S_BOAT_BITE_MIN, S_BOAT_BITE_MAX, random) : waitSeconds(S_BITE_MIN, S_BITE_MAX, random), found: false, bite: 0 });
  c.isFishing = true;
  playAnimation(c, 'amb@world_human_stand_fishing@idle_a', 'idle_a', { flag: 31, duration: -1 });
  p.triggerEvent('player_freeze', true);
  p.triggerEvent('player_freezePosition');
  p.setShared('anim', true);
  p.triggerEvent('attatchment_add', 36029, ROD_PROP, [-0.05, 0.368, 0.22], [0, 30.0, 90]);
}

function reelIn(c: Character, st: FishState, random: () => number): void {
  const p = c.player;
  if (st.found) {
    st.found = false;
    if (c.inv.hasItem(BAIT)) {
      const mode = st.boat ? (illegalZone(p.position) ? 'illegal' : 'legal') : 'shore';
      const item = rollCatch(mode, random);
      const w = item ? itemDef(item)?.weight ?? 0 : 0;
      if (item && !hasSpace(c, w)) {
        notify(p, 'red', 'Inventar', 'Du hast nicht genug Platz!');
      } else {
        if (item) {
          if (c.inv.getInventoryWeight() + w <= c.inv.getMaxInventoryWeight()) c.inv.addItem(item, 1);
          else c.inv.addBackpackItem(item, 1);
          trackAchievement(c, 'fishCaught'); // Erfolge: Fang (13.12.2026)
          recordFishCatch(c, item); // Wettbewerbe: Messwert nur für die Wertung (13.12.2026, economy/competitions.ts)
        }
        notify(p, 'green', 'Angeln', 'Du hast etwas gefangen!', 5);
        c.inv.takeItem(BAIT, 1);
      }
    }
  }
  stopFishing(c);
}

/** E am Ufer bzw. fishing_on_boat_event */
export function fishKey(p: IvPlayer, c: Character, boat: boolean, random: () => number = Math.random): boolean {
  if (inVehicle(p)) return false;
  if (boat ? !tugNear(p) : !spotNear(p)) return false;
  if (c.dead || c.cuffed || c.policeCuffed) return true;
  const st = fishing.get(c.accountId);
  if (st) reelIn(c, st, random);
  else startFishing(c, boat, random);
  return true;
}

/** startFisingTimer – jede Sekunde */
export function tickFishing(random: () => number = Math.random): void {
  for (const [accountId, st] of [...fishing]) {
    const c = characters.get(accountId);
    if (!c || !isConnected(c.player)) {
      fishing.delete(accountId);
      continue;
    }
    if (inVehicle(c.player)) {
      stopFishing(c);
      continue;
    }
    if (st.rest - 1 <= 0) {
      st.rest = waitSeconds(S_BITE_MIN, S_BITE_MAX, random);
      notify(c.player, 'yellow', 'Angeln', 'Du hast etwas am Haken!', 7);
      st.found = true;
      const bite = ++biteSeq;
      st.bite = bite;
      setTimeout(() => {
        if (fishing.get(accountId) !== st || st.bite !== bite || !st.found) return;
        notify(c.player, 'red', 'Angeln', 'Du warst zu langsam!', 5);
        st.found = false;
      }, reactMs());
    } else {
      st.rest -= 1;
    }
  }
}

export function registerFishing(): void {
  onPressE('fishing', (p, c) => fishKey(p, c, false));
  onClient('fishing_on_boat_event', [], (p) => {
    const c = characterOf(p);
    if (c && !c.chatOpen) fishKey(p, c, true);
  });
  hooks.characterDied.add('fishing', (p) => {
    const c = characterOf(p);
    if (c && fishing.has(c.accountId)) stopFishing(c);
  });
  hooks.playerLeaving.add('fishing', (p) => {
    const c = characterOf(p);
    if (c) fishing.delete(c.accountId);
  });
  every('fishing', 1000, () => tickFishing());
}

/** Für Tests */
export function setFishingSpots(list: Vec3[]): void {
  spots.length = 0;
  spots.push(...list);
}
export function resetFishing(): void {
  fishing.clear();
}
export const fishingStateOf = (c: Character) => fishing.get(c.accountId);
