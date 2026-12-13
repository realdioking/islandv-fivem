import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { db, type Queryable } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer } from '../core/player';
import { onPressE } from '../keypress/press-e';
import { defineSetting } from '../core/server-settings';
import { scaledSetting, SECONDS_MS } from '../core/tuning';

/**
 * ECO-08 Casino: Roulette und Slots mit Item 121 „Casino Token“ (Spezifikation docs/specs/ECO-08-casino.md).
 * Quellen: RemoteEvent/Casino/RouletteEvent.cs, SlotsEvent.cs, Objects/Roulette.cs, Slots.cs, Load/LoadRoulette.cs,
 * SaveThreads.rouletteCountdown/AfterSpin/Cooldown, PressEEvent.cs:1730-1757.
 *
 * Quoten, Takt (35 s setzen / 15 s Kugel / 15 s Pause), 2 Wetten je Runde, ein gemeinsamer Tisch und „nur Haupt-
 * inventar“ wie im Bestand (Betreiberfragen OPEN-E5). Abweichungen (Sicherheit):
 * - CAS-01–05 (SEC-82): Einsatz ganzzahlig, > 0 und ≤ Bestand; Roulette ≤ 50000, Slots 5000–15000 (bisher nur UI).
 *   Vorher entfernte takeItem bei zu hohem Einsatz einfach alles, negative Einsätze erzeugten Token.
 * - CAS-06/07/15: Roulette nur in der Setzphase, Feld 0–48, am Tisch (4 m, Spieler hat das Fenster geöffnet);
 *   Slots nur am Automaten (2 m), ein Spin gleichzeitig, Einsatz sofort abgebucht (vorher nach 5 s).
 * - CAS-08/09/12: Spielerliste als Menge, Aufräumen bei Verbindungsende, Runde läuft robust weiter.
 * - CAS-10: Wette hängt am Charakter; wer beim Ergebnis offline ist, verliert den Einsatz (wie Bestand, OPEN-E5).
 */
const log = createLogger('casino');

export const TOKEN = 121;
export const ROULETTE_MAX = 50000;
export const SLOTS_MIN = 5000;
export const SLOTS_MAX = 15000;
const ROULETTE_RANGE = 4;
const SLOTS_RANGE = 2;
export const BET_MS = 35_000;
export const SPIN_MS = 15_000;
export const PAUSE_MS = 15_000;

/* 13.12.2026 Einstellungen (/settings, Kategorie „Casino“) – Standard = bisherige Werte. Slots-Einsatz 5000–15000
   bleibt fest, weil Slots.vue die Grenzen hart codiert; die Kugellaufzeit (SPIN_MS) gehört zur Roulette-Animation. */
const CATEGORY = 'Casino';
const S_ROULETTE_MAX = defineSetting({ key: 'casino.rouletteMaxBet', label: 'Roulette: höchster Einsatz je Wette (Token)', category: CATEGORY, type: 'int', default: ROULETTE_MAX, min: 1, max: 10_000_000 });
const S_ROULETTE_BETS = defineSetting({ key: 'casino.rouletteBetsPerRound', label: 'Roulette: Wetten je Charakter und Runde (max.)', category: CATEGORY, type: 'int', default: 2, min: 1, max: 20 });
const betMs = scaledSetting('casino.rouletteBetSeconds', 'Roulette: Setzphase', CATEGORY, SECONDS_MS, BET_MS, { min: 10, max: 300 }, 'wirkt ab der nächsten Runde');
const pauseMs = scaledSetting('casino.roulettePauseSeconds', 'Roulette: Pause nach dem Ergebnis', CATEGORY, SECONDS_MS, PAUSE_MS, { min: 5, max: 300 }, 'wirkt ab der nächsten Runde');

type V3 = { x: number; y: number; z: number };
let tables: V3[] = [];
let slotMachines: V3[] = [];

/* ---------- Roulette ---------- */

const RED = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
const BLACK = [2, 4, 6, 8, 10, 11, 13, 15, 17, 20, 22, 24, 26, 28, 29, 31, 33, 35];

/** Objects/Roulette.getPrice – Brutto-Faktor inkl. Einsatz, 0 = verloren */
export function roulettePrice(field: number, number: number): number {
  if (field === number) return number === 0 ? 7 : 5;
  if (number === 0) return 0;
  switch (field) {
    case 37: return number % 3 === 0 ? 3 : 0;
    case 38: return number % 3 === 2 ? 3 : 0;
    case 39: return number % 3 === 1 ? 3 : 0;
    case 40: return number <= 12 ? 3 : 0;
    case 41: return number >= 13 && number <= 24 ? 3 : 0;
    case 42: return number >= 25 ? 3 : 0;
    case 43: return number <= 18 ? 2 : 0;
    case 44: return number % 2 === 0 ? 2 : 0;
    case 45: return BLACK.includes(number) ? 2 : 0;
    case 46: return RED.includes(number) ? 2 : 0;
    case 47: return number % 2 === 1 ? 2 : 0;
    case 48: return number >= 19 ? 2 : 0;
    default: return 0;
  }
}

interface Bet { characterId: number; field: number; amount: number }
export const roulette = {
  allowBet: true,
  phase: 'bet' as 'bet' | 'spin' | 'pause',
  bets: [] as Bet[],
  players: new Set<IvPlayer>(),
};

const nearAny = (p: IvPlayer, list: V3[], range: number) => {
  const [x, y, z] = GetEntityCoords(p.ped) as number[];
  return list.some((t) => Math.hypot(t.x - x!, t.y - y!, t.z - z!) <= range);
};

function toTable(text: string, color = 'yellow'): void {
  for (const p of [...roulette.players]) {
    if (!isConnected(p)) {
      roulette.players.delete(p);
      continue;
    }
    notify(p, color, 'Roulette', text);
  }
}
function eventToTable(name: string): void {
  for (const p of roulette.players) if (isConnected(p)) p.triggerEvent(name);
}

export function pressERoulette(p: IvPlayer, c: Character): boolean {
  if (!nearAny(p, tables, ROULETTE_RANGE)) return false;
  roulette.players.add(p);
  p.triggerEvent('window_show', 'Roulette', JSON.stringify({ token: c.inv.getItemAmount(TOKEN), maximalToken: S_ROULETTE_MAX.get(), placeBetAllowed: roulette.allowBet }));
  p.triggerEvent('mouse_set', true);
  return true;
}

export function setBet(p: IvPlayer, c: Character, field: number, amount: number): void {
  if (!roulette.players.has(p) || !nearAny(p, tables, ROULETTE_RANGE)) return;
  if (!roulette.allowBet) return;
  if (amount <= 0 || amount > S_ROULETTE_MAX.get() || amount > c.inv.getItemAmount(TOKEN)) return;
  if (roulette.bets.filter((b) => b.characterId === c.characterId).length >= S_ROULETTE_BETS.get()) {
    notify(p, 'red', 'Roulette', 'Du kannst keine Wette mehr platzieren!');
    return;
  }
  c.inv.takeItem(TOKEN, amount);
  roulette.bets.push({ characterId: c.characterId, field, amount });
  notify(p, 'green', 'Roulette', `Du hast ${amount} Token gesetzt!`);
}

export function closeBet(): void {
  roulette.allowBet = false;
  roulette.phase = 'spin';
  eventToTable('roulette_stopBet');
  toTable('Es können keine Wetten mehr platziert werden!');
  toTable('Die Kugel rollt!');
}

export function resolveRoulette(number: number): void {
  eventToTable('roulette_reset');
  toTable(`Gewonnen hat die Zahl: ${number}`);
  for (const b of roulette.bets) {
    const price = roulettePrice(b.field, number);
    const win = price > 0 ? b.amount * price : -b.amount;
    const c = [...characters.values()].find((x) => x.characterId === b.characterId);
    if (!c || !isConnected(c.player)) continue;
    if (win >= 0) c.inv.addItem(TOKEN, win);
    c.player.triggerEvent('roulette_setResult', win);
    c.player.triggerEvent('roulette_setCurrentToken', c.inv.getItemAmount(TOKEN));
  }
  roulette.bets = [];
  roulette.phase = 'pause';
}

export function openBet(): void {
  roulette.phase = 'bet';
  roulette.allowBet = true;
  eventToTable('roulette_allowBet');
  toTable('Die neue Runde hat begonnen!');
}

/** 65-s-Zyklus; Fehler in einer Phase halten die Runde nicht an (CAS-09) */
function startRouletteLoop(random: () => number = Math.random): void {
  const safe = (fn: () => void) => () => {
    try {
      fn();
    } catch (e) {
      log.error('Roulette-Runde', e);
    }
  };
  const cycle = () => {
    setTimeout(() => {
      safe(closeBet)();
      setTimeout(() => {
        safe(() => resolveRoulette(Math.floor(random() * 37)))();
        setTimeout(() => {
          safe(openBet)();
          cycle();
        }, pauseMs());
      }, SPIN_MS);
    }, betMs());
  };
  cycle();
}

/* ---------- Slots ---------- */

/** Objects/Slots.getNumber (Slots.cs:44-93) – [von, bis, Symbol]; 0 Diamant, 1 Jackpot, 2 Sieben, 3 Glocke, 4 Melone, 5 Pflaume, 6 Kirsche, 7 leer, 8 Orange, 9 Pfirsich */
const SYMBOL_RANGES: [number, number, number][] = [
  [1, 1, 0], [2, 2, 1], [3, 3, 2], [4, 4, 3], [5, 5, 4], [6, 6, 5], [7, 7, 6], [8, 8, 7], [9, 9, 8], [10, 10, 9],
  [11, 13, 0], [14, 16, 5], [17, 23, 7], [24, 25, 4], [26, 35, 9], [36, 40, 8], [41, 41, 3], [42, 46, 9], [47, 47, 2],
  [48, 53, 0], [54, 60, 8], [61, 65, 6], [66, 69, 5], [70, 74, 8], [75, 77, 6], [78, 84, 9], [85, 88, 0], [89, 90, 8],
  [91, 93, 4], [94, 94, 3], [95, 99, 7], [100, 100, 6],
];
export function slotSymbol(v: number): number {
  return SYMBOL_RANGES.find(([a, b]) => v >= a && v <= b)?.[2] ?? 9;
}

const TRIPLE = [3, 50, 40, 30, 20, 15, 10, 0, 0, 0];
/** Objects/Slots.winAmount */
export function slotMultiplier(a: number, b: number, c: number): number {
  if (a === b && b === c) return TRIPLE[a] ?? 0;
  if (b === c) return b === 0 ? 2 : 0;
  return c === 0 ? 1 : 0;
}

const spinning = new Set<number>();
export const SLOT_RESULT_MS = 6375;

export function pressESlots(p: IvPlayer, c: Character): boolean {
  if (!nearAny(p, slotMachines, SLOTS_RANGE)) return false;
  const amount = c.inv.getItemAmount(TOKEN);
  if (amount >= SLOTS_MIN) {
    p.triggerEvent('window_show', 'Slots', String(amount));
  } else {
    notify(p, 'red', 'Casino', 'Du hast nicht genug Token!');
  }
  return true;
}

/** Walzenwerte 1…99 (C# Next(1, 100)) */
const reel = (random: () => number) => 1 + Math.floor(random() * 99);

export function startSlots(p: IvPlayer, c: Character, bet: number, random: () => number = Math.random): void {
  // Audit 12.12.2026: Ablehnung melden, sonst drehten die Walzen in der Oberfläche endlos und sie blieb gesperrt
  const reject = (text: string) => {
    notify(p, 'red', 'Casino', text);
    p.triggerEvent('slots_rejected');
  };
  if (spinning.has(c.characterId)) return; // laufende Runde: deren Ergebnis entsperrt die Oberfläche
  if (!nearAny(p, slotMachines, SLOTS_RANGE)) return reject('Du bist zu weit vom Automaten entfernt!');
  if (bet < SLOTS_MIN || bet > SLOTS_MAX || bet > c.inv.getItemAmount(TOKEN)) return reject('Ungültiger Einsatz oder nicht genug Token!');
  c.inv.takeItem(TOKEN, bet);
  spinning.add(c.characterId);
  const s = [slotSymbol(reel(random)), slotSymbol(reel(random)), slotSymbol(reel(random))] as const;
  setTimeout(() => {
    spinning.delete(c.characterId);
    const win = slotMultiplier(s[0], s[1], s[2]) * bet;
    // Gewinn auch bei Verbindungsende gutschreiben (Inventar wird gespeichert)
    if (win > 0) c.inv.addItem(TOKEN, win);
    if (isConnected(p)) p.triggerEvent('slots_setresult', s[0], s[1], s[2], win);
  }, SLOT_RESULT_MS);
}

/* ---------- Laden / Registrieren ---------- */

export async function loadCasino(q: Queryable = db()): Promise<void> {
  const n = (v: unknown) => Number(v ?? 0);
  tables = (await q.query('SELECT * FROM `roulette_position`')).map((r) => ({ x: n(r.x), y: n(r.y), z: n(r.z) }));
  slotMachines = (await q.query('SELECT * FROM `slots_position`')).map((r) => ({ x: n(r.x), y: n(r.y), z: n(r.z) }));
  log.info(`${tables.length} Roulette-Plätze, ${slotMachines.length} Automaten geladen`);
}

export function registerCasino(): void {
  onPressE('roulette', pressERoulette);
  onPressE('slots', pressESlots);
  const withChar = <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => void) => (p: IvPlayer, ...a: A) => {
    const c = characterOf(p);
    if (c) fn(p, c, ...a);
  };
  onClient('roulette_setBet', [arg.int(0, 48), arg.int(-2_147_483_648, 2_147_483_647)] as const, withChar(setBet));
  onClient('roulette_close', [], (p) => {
    roulette.players.delete(p);
  });
  onClient('slots_start', [arg.int(-2_147_483_648, 2_147_483_647)] as const, withChar((p, c, bet) => startSlots(p, c, bet)));
  hooks.playerLeaving.add('casino', (p) => {
    roulette.players.delete(p);
  });
  startRouletteLoop();
}

/** Für Tests */
export function setCasinoData(t: V3[], s: V3[]): void {
  tables = t;
  slotMachines = s;
}
export function resetCasino(): void {
  roulette.allowBet = true;
  roulette.phase = 'bet';
  roulette.bets = [];
  roulette.players.clear();
  spinning.clear();
}
