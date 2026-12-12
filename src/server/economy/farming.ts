import { playAnimation, stopAnimation } from '../character/animation';
import { characterOf, characters, type Character } from '../character/character';
import { restartMode } from '../admin/restart';
import { loadConfig } from '../core/config';
import { db, type Queryable } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { every } from '../core/timers';
import { addBlip } from '../core/world-entities';
import { PersistentBag } from '../inventory/bag';
import { itemDef } from '../inventory/catalog';
import { registerContainer } from '../inventory/containers';
import { openInventory } from '../inventory/index';
import { Inv, registerInventorySlot } from '../inventory/slots';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { registerItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { roundMoney, distance3 as dist } from '../../shared/math';
import { Fraction } from '../../shared/fractions';
import { quickOverride } from '../core/tuning';
import { registerFarmingWorld, setupFarmingWorld } from './farming-routes';
import type { Field, Processor, Seller } from './farming-types';
import { countHarvest, registerFarmingSkill, skillAmount } from './farming-skill';

/**
 * ECO-06 Farming (Load/LoadFarming.cs, Handler/Farming/*, SaveThreads.startFarming/startFarmingProcess,
 * PressEEvent „FARMING POINT / PROCESS POINT / ITEM SWITCH / SELL POINT“, InventoryEvent Platz 9, Inventory.cs Verarbeiter,
 * ItemRessource Speed 210).
 *
 * - Feld (farming_field): E im Radius `distance`, zu Fuß, mit Werkzeug `needItem` (-1 = keins). Animation läuft dauerhaft,
 *   alle `farmingTime` s gibt es min…max Stück (+1…3 mit Speed). Eisen (45) gibt mit kleiner Chance Gold (204).
 *   Passt es nicht in die Tasche, geht es in den Rucksack; passt es nirgends, endet die Arbeit. Erneut E, Tod oder
 *   Verbindungsende beendet sie.
 * - Verarbeiter (farming_processor): E in 5 m öffnet das Inventar; Platz 9 nimmt nur den Rohstoff des Verarbeiters,
 *   höchstens 400 kg. Alle 5 s wird je Charakter (online) `Amount` Rohstoff nach `time` s in `outgoingAmount` Produkt
 *   umgewandelt (doppelt mit Item 372). fractionID 1 = Staat (1–10), 2 = Gangs (Zugang 11–30, Verarbeitung 11–40).
 * - Verkäufer (farming_sell): E in 3 m verkauft alles aus Tasche und Rucksack in Paketen zu `amount` Stück.
 * - Herstellung: Waffenteile (Fraktion ≥ 31) und Luftfilter an festen Punkten.
 *
 * Abweichungen (docs/phase1/KNOWN_ISSUES.md):
 * - BUG-113: Felder rechneten immer mit 10 kg Tasche (Gewichtstaschen 23–26 zählten nicht).
 * - BUG-114: Verarbeiter-Gewicht: Bestand zählte nur das letzte Item (= statt +=) bzw. alle Items mit dem Gewicht
 *   des gerade verschobenen Items. Port: echtes Gesamtgewicht.
 * - SEC-99 (vormals doppelt als SEC-73 geführt): Platz 9 nahm die Verarbeiter-ID vom Client ohne Nähe- und Fraktionsprüfung (überall verarbeiten). Port: nur
 *   am Verarbeiter in 3 m (wie die Anzeige) mit Fraktionsrecht.
 * - BUG-115: Verkauf mit Paketgröße > 1 zog eine falsche Menge ab. Port: genau Pakete × Größe.
 * - BUG-116: Herstellung: E mehrfach startete parallele Läufe (schneller herstellen); fehlten danach Teile, blieb der
 *   Spieler „working“ mit Balken hängen. Port: ein Lauf zur Zeit, Zustand wird immer zurückgesetzt.
 * - BUG-117: Arbeitseinträge eines ausgeloggten Spielers blieben für immer in der Liste. Port: Austragen beim Verlassen.
 */
const log = createLogger('farming');

export type { Field, Processor, Seller } from './farming-types';

interface Working {
  fieldId: number;
  restTime: number;
  quit: boolean;
  animation: boolean;
  started: boolean;
}

/**
 * Phase 3 Wirtschaft (Betreiber 12.12.2026: „schneller farmen, langsamer verarbeiten, Verarbeiten nur online“):
 * Ernte-Takt 1,5× schneller (Takt = farmingTime + 1 s), Verarbeitung 1,5× länger. Die DB-Werte bleiben unverändert,
 * die Faktoren gelten hier zentral. Rechnung je Route: docs/phase2/ROADMAP.md (Wirtschaft).
 */
export const FARM_SPEED_FACTOR = 1.5;
export const PROCESS_TIME_FACTOR = 1.5;
/** Sekunden-Countdown je Ernte (Takt = Wert + 1 s) */
export const farmCountdown = (f: Pick<Field, 'farmingTime'>): number => Math.max(1, Math.round((f.farmingTime + 1) / FARM_SPEED_FACTOR) - 1);
/** Verarbeitungsdauer je Durchlauf in Sekunden */
export const processDuration = (pr: Pick<Processor, 'time'>): number => Math.round(pr.time * PROCESS_TIME_FACTOR);

export const PROCESS_MAX_WEIGHT = 400;
export const PROCESS_TICK_S = 5;
const PROCESS_TEST_S = quickOverride('Farming: Verarbeitungszeit (s)', 'je Verarbeiter (DB)', PROCESS_TICK_S);
const PROCESS_E_RANGE = 5;
const PROCESS_INV_RANGE = 3;
const SELL_RANGE = 3;
const IRON = 45;
const GOLD = 204;
export const SPEED_ITEM = 210;
const SPEED_MS = 18 * 60 * 1000;

const fields = new Map<number, Field>();
const processors = new Map<number, Processor>();
const sellers = new Map<number, Seller>();
const working = new Map<number, Working>(); // Account → Feldarbeit
/** Charakter → Verarbeiter → Inventar */
const processBags = new Map<number, Map<number, PersistentBag>>();
/** Charakter → Verarbeiter → Sekunden seit dem letzten Durchlauf */
const processTime = new Map<number, Map<number, number>>();
const crafting = new Set<number>();
export const tookSpeed = new Set<number>(); // Charakter-IDs

const n = (v: unknown) => Number(v ?? 0);
const s = (v: unknown) => String(v ?? '');
const inVehicle = (p: IvPlayer) => GetVehiclePedIsIn(p.ped, false) !== 0;
const itemName = (id: number) => itemDef(id)?.name ?? '';
/** new Random().Next(a, b) – b exklusiv */
const next = (a: number, b: number, random: () => number) => a + Math.floor(random() * (b - a));

export async function loadFarming(q: Queryable = db()): Promise<void> {
  const test = loadConfig().testServer;
  for (const r of await q.query('SELECT * FROM `farming_field`')) {
    const f: Field = {
      id: n(r.id), name: s(r.name), pos: { x: n(r.x), y: n(r.y), z: n(r.z) }, itemId: n(r.itemID), min: n(r.minAmount), max: n(r.maxAmount),
      distance: n(r.distance), farmingTime: n(r.farmingTime), needItem: n(r.needItem), animDict: s(r.animDict), animName: s(r.animName), animFlag: n(r.animFlag),
    };
    fields.set(f.id, f);
    if (test) addBlip(3, f.pos, 1, 44, f.name, 255, true);
  }
  for (const r of await q.query('SELECT * FROM `farming_processor`')) {
    const pr: Processor = {
      id: n(r.id), name: s(r.name), pos: { x: n(r.x), y: n(r.y), z: n(r.z) }, itemId: n(r.itemID), amount: n(r.Amount), outItem: n(r.outgoingItemID),
      outAmount: n(r.outgoingAmount), time: n(r.time), fractionId: n(r.fractionID),
    };
    processors.set(pr.id, pr);
    if (test) addBlip(3, pr.pos, 1, 44, pr.name, 255, true);
  }
  for (const r of await q.query('SELECT * FROM `farming_sell`')) {
    const se: Seller = { id: n(r.id), name: s(r.name), pos: { x: n(r.x), y: n(r.y), z: n(r.z) }, itemId: n(r.itemID), amount: n(r.amount), price: n(r.price), fractionId: n(r.fractionID) };
    sellers.set(se.id, se);
    if (test) addBlip(3, se.pos, 1, 44, se.name, 255, true);
  }
  log.info(`${fields.size} Farmfelder, ${processors.size} Verarbeiter, ${sellers.size} Verkäufer geladen`);
  // Phase 3: sichtbare Punkte, Routen-Blips, Hinweis an illegalen Feldern (Testserver zeigt oben ohnehin alle Punkte)
  if (!test) setupFarmingWorld([...fields.values()], [...processors.values()], [...sellers.values()]);
}

/* ---------- Feld ---------- */

export const isFarming = (c: Character) => working.has(c.accountId);

/** PressE: laufende Arbeit beenden (Bestand: am Anfang, wenn animation/itemUse) */
export function stopFarmingByKey(p: IvPlayer, c: Character): boolean {
  if (!working.has(c.accountId) || !(c.animation || c.itemUse)) return false;
  working.delete(c.accountId);
  p.triggerEvent('player_working', false);
  p.triggerEvent('progress_visible', false);
  stopAnimation(c);
  p.triggerEvent('player_freeze', false);
  p.setShared('player_freeze', false);
  p.triggerEvent('player_itemUse', false);
  notify(p, 'red', 'Arbeit', 'Du hast die Arbeit beendet!');
  return true;
}

export function pressEField(p: IvPlayer, c: Character): boolean {
  if (inVehicle(p)) return false;
  for (const f of fields.values()) {
    if (dist(p.position, f.pos) > f.distance) continue;
    if (f.needItem === -1 || c.inv.hasItem(f.needItem)) {
      if (!working.has(c.accountId)) working.set(c.accountId, { fieldId: f.id, restTime: farmCountdown(f), quit: false, animation: false, started: false });
      p.triggerEvent('player_working', true);
      notify(p, 'green', 'Arbeit', 'Du hast die Arbeit gestartet!');
    } else {
      notify(p, 'red', 'Arbeit', 'Du hast nicht das richtige Werkzeug!');
    }
    return true;
  }
  return false;
}

function harvest(c: Character, f: Field, w: Working, random: () => number): void {
  const p = c.player;
  let amount = next(f.min, f.max + 1, random);
  if (tookSpeed.has(c.characterId)) amount += next(1, 4, random);
  amount = skillAmount(c, f.itemId, amount, random);
  const def = itemDef(f.itemId);
  if (!def) return;
  const full = () => {
    w.quit = true;
    notify(p, 'red', 'Inventar', 'Dein Inventar ist voll!');
    p.triggerEvent('progress_visible', false);
  };
  if (def.weight * amount + c.inv.getInventoryWeight() > c.inv.getMaxInventoryWeight()) {
    if (!c.inv.hasBackpack() || def.weight * amount + c.inv.getBackpackWeight() > c.inv.getBackPackSize()) return full();
    if (f.itemId === IRON && [3, 62, 91, 150, 190].includes(next(1, 250, random))) c.inv.addBackpackItem(GOLD, 1);
    c.inv.addBackpackItem(f.itemId, amount);
    countHarvest(c, f.itemId);
  } else {
    if (f.itemId === IRON && [3, 6, 7, 13, 15, 31, 33, 56, 45, 76, 62, 80, 91].includes(next(1, 100, random))) c.inv.addItem(GOLD, 2);
    c.inv.addItem(f.itemId, amount);
    countHarvest(c, f.itemId);
  }
  notify(p, 'red', 'Inventar', `Du hast ${amount}x${def.name} bekommen!`, 2);
}

/** SaveThreads.startFarming – jede Sekunde */
export function tickFarming(random: () => number = Math.random): void {
  for (const [accountId, w] of [...working]) {
    const c = characters.get(accountId);
    if (!c || !isConnected(c.player)) {
      working.delete(accountId);
      continue;
    }
    const f = fields.get(w.fieldId);
    if (f) {
      const p = c.player;
      if (!w.started) {
        p.triggerEvent('progress_visible', true);
        p.triggerEvent('progress_value', farmCountdown(f));
        w.started = true;
      }
      if (w.animation && w.restTime === 0) {
        harvest(c, f, w, random);
        w.restTime = farmCountdown(f);
      } else if (w.animation && w.restTime > 0) {
        w.restTime--;
      }
      if (!w.quit) {
        p.triggerEvent('player_working', true);
        if (!w.animation) {
          playAnimation(c, f.animDict, f.animName, { flag: f.animFlag, duration: -1, freeze: true });
          w.animation = true;
        }
      }
    }
    if (w.quit) {
      c.player.triggerEvent('player_working', false);
      stopAnimation(c);
      working.delete(accountId);
    }
  }
}

/* ---------- Verarbeiter ---------- */

const fractionMayOpen = (pr: Processor, fid: number) => (pr.fractionId === Fraction.SAMD ? fid >= 1 && fid <= 10 : pr.fractionId === Fraction.SAPD ? fid >= 11 && fid <= 30 : true);
const fractionMayProcess = (pr: Processor, fid: number) => (pr.fractionId === Fraction.SAMD ? fid >= 1 && fid <= 10 : pr.fractionId === Fraction.SAPD ? fid >= 11 && fid <= 40 : pr.fractionId === 0);

export function processBag(c: Character, processorId: number): PersistentBag | undefined {
  return processBags.get(c.characterId)?.get(processorId);
}
function bagFor(c: Character, processorId: number): PersistentBag {
  let m = processBags.get(c.characterId);
  if (!m) processBags.set(c.characterId, (m = new Map()));
  let b = m.get(processorId);
  if (!b) m.set(processorId, (b = new PersistentBag('farmingProcess', c.characterId, processorId)));
  return b;
}

/** Bestand zeigte nur Rohstoff und Produkt des Verarbeiters; Gewicht aller angezeigten Items */
export function processWeight(c: Character, pr: Processor): number {
  const b = processBag(c, pr.id);
  if (!b) return 0;
  return [pr.itemId, pr.outItem].filter((id, i, a) => a.indexOf(id) === i).reduce((w, id) => w + b.amount(id) * (itemDef(id)?.weight ?? 0), 0);
}

export function processorNear(p: IvPlayer, range: number): Processor | undefined {
  for (const pr of processors.values()) if (dist(p.position, pr.pos) <= range) return pr;
  return undefined;
}

export async function pressEProcessor(p: IvPlayer, c: Character): Promise<boolean> {
  if (inVehicle(p)) return false;
  const pr = processorNear(p, PROCESS_E_RANGE);
  if (!pr) return false;
  if (!fractionMayOpen(pr, c.fractionId)) return true;
  if (restartMode()) notify(p, 'red', 'Arbeit', 'Das ist mir zu Spät. Komm später wieder!');
  else await openInventory(p, c);
  return true;
}

/** startFarmingProcess – alle 5 s, je Charakter höchstens ein Durchlauf je Verarbeiter */
export function tickProcessing(now = new Date(), random: () => number = Math.random): void {
  for (const c of characters.values()) {
    if (!c.loaded) continue;
    const bags = processBags.get(c.characterId);
    if (!bags) continue;
    for (const [prId, bag] of bags) {
      const pr = processors.get(prId);
      if (!pr || !fractionMayProcess(pr, c.fractionId) || processWeight(c, pr) > PROCESS_MAX_WEIGHT) continue;
      if (bag.amount(pr.itemId) < pr.amount) continue;
      let times = processTime.get(c.characterId);
      if (!times) processTime.set(c.characterId, (times = new Map()));
      const t = times.get(prId) ?? 0;
      if (t + PROCESS_TICK_S >= (PROCESS_TEST_S ?? processDuration(pr))) {
        bag.take(pr.itemId, pr.amount);
        const base = c.doubleFarmingUntil && c.doubleFarmingUntil > now ? pr.outAmount * 2 : pr.outAmount;
        // Phase 3: Skill-Bonus auch beim Verarbeiten des eigenen Skill-Rohstoffs (sonst wirkt er auf Verarbeitungsrouten kaum)
        const out = skillAmount(c, pr.itemId, base, random);
        bag.add(pr.outItem, out);
        times.set(prId, 0);
      } else {
        times.set(prId, t + PROCESS_TICK_S);
      }
    }
  }
}

async function loadProcessBags(c: Character, q: Queryable = db()): Promise<void> {
  const rows = await q.query('SELECT `farmingProcessID` AS pr, `itemID` AS id, `amount` AS a FROM `farming_process_inventory` WHERE `characterID` = ?', [c.characterId]);
  const m = new Map<number, PersistentBag>();
  for (const r of rows) {
    const prId = n(r.pr);
    let b = m.get(prId);
    if (!b) m.set(prId, (b = new PersistentBag('farmingProcess', c.characterId, prId)));
    b.load(n(r.id), n(r.a));
  }
  processBags.set(c.characterId, m);
}

/* ---------- Verkäufer ---------- */

export function pressESeller(p: IvPlayer, c: Character): boolean {
  if (inVehicle(p)) return false;
  for (const se of sellers.values()) {
    if (dist(p.position, se.pos) > SELL_RANGE) continue;
    if (c.fractionId !== se.fractionId && se.fractionId !== -1) {
      notify(p, 'red', 'Arbeit', 'Du kannst hier nichts verkaufen!');
      return true;
    }
    if (!c.inv.hasItem(se.itemId) && !c.inv.hasBackpackItem(se.itemId)) {
      notify(p, 'red', 'Arbeit', 'Du hast nichts zum verkaufen!');
      return true;
    }
    const size = Math.max(1, se.amount);
    const lotsMain = Math.floor(c.inv.getItemAmount(se.itemId) / size);
    const lotsBack = Math.floor(c.inv.getBackpackItemAmount(se.itemId) / size);
    if (lotsMain > 0) c.inv.takeItem(se.itemId, lotsMain * size);
    if (lotsBack > 0) c.inv.takeBackpackItem(se.itemId, lotsBack * size);
    const lots = lotsMain + lotsBack;
    const money = roundMoney(lots * se.price);
    if (money > 0) c.handTransaction(`Verkauf von ${itemName(se.itemId)} bei Händler ${se.id}`, money);
    notify(p, 'green', 'Verkäufer', `Du hast ${lots}x${itemName(se.itemId)} für $ ${money} verkauft!`);
    return true;
  }
  return false;
}

/* ---------- Herstellung ---------- */

export const WEAPON_PARTS_POS: Vec3 = { x: 2461.4988, y: 1574.8317, z: 33.112602 };
export const AIR_FILTER_POS: Vec3 = { x: 892.3714, y: -2171.9978, z: 32.28629 };

function craft(c: Character, seconds: number, has: () => boolean, done: () => void): void {
  const p = c.player;
  crafting.add(c.characterId);
  p.triggerEvent('player_working', true);
  p.triggerEvent('progress_visible', true);
  p.triggerEvent('progress_value', seconds);
  notify(p, 'green', 'Herstellung', 'Du stellt etwas her!');
  setTimeout(() => {
    crafting.delete(c.characterId);
    if (!isConnected(p)) return;
    p.triggerEvent('player_working', false);
    p.triggerEvent('progress_visible', false);
    if (!has()) return;
    done();
    notify(p, 'green', 'Herstellung', 'Du bist fertig mit der Herstellung!');
  }, seconds * 1000);
}

export function pressECraft(p: IvPlayer, c: Character): boolean {
  if (inVehicle(p)) return false;
  if (dist(p.position, WEAPON_PARTS_POS) <= 4) {
    if (c.fractionId < 31) notify(p, 'red', 'Arbeit', 'Du kannst hier nichts herstellen!');
    else if (restartMode()) notify(p, 'red', 'Arbeit', 'Das ist mir zu Spät. Komm später wieder!');
    else if (crafting.has(c.characterId)) return true;
    else {
      const has = () => c.inv.getItemAmount(28) >= 2 && c.inv.getItemAmount(29) >= 4 && c.inv.getItemAmount(30) >= 2;
      if (!has()) notify(p, 'red', 'Waffenherstellung', 'Benötigt: 2x Plastik 2x Stahl 4x Eisen!');
      else
        craft(c, 20, has, () => {
          c.inv.takeItem(28, 2);
          c.inv.takeItem(29, 4);
          c.inv.takeItem(30, 2);
          c.inv.addItem(192, 2);
        });
    }
    return true;
  }
  if (dist(p.position, AIR_FILTER_POS) <= 6) {
    if (restartMode()) notify(p, 'red', 'Arbeit', 'Das ist mir zu Spät. Komm später wieder!');
    else if (crafting.has(c.characterId)) return true;
    else {
      const has = () => c.inv.getItemAmount(30) >= 4 && c.inv.getItemAmount(51) >= 48 && c.moneyHand >= 1500;
      if (!has()) notify(p, 'red', 'Herstellung', 'Benötigt: 4x Plastik, 48x Holzkohlepulver und 1500$');
      else
        craft(c, 120, has, () => {
          c.inv.takeItem(30, 4);
          c.inv.takeItem(51, 48);
          c.handTransaction('Luftfilter herstellen', -1500);
          c.inv.addItem(228, 1);
        });
    }
    return true;
  }
  return false;
}

/* ---------- Speed (210) ---------- */

function useSpeed(c: Character): void {
  if (tookSpeed.has(c.characterId)) {
    notify(c.player, 'red', 'Inventar', 'Du bist bereits drauf!');
    return;
  }
  c.player.triggerEvent('player_startEffect', 'DrugsDrivingIn');
  startTimedUse(c, SPEED_ITEM, {
    dict: 'amb@medic@standing@tendtodead@idle_a',
    anim: 'idle_a',
    flag: 9,
    ms: 5000,
    freeze: true,
    done: () => {
      if (!c.inv.hasItem(SPEED_ITEM)) return;
      c.inv.takeItem(SPEED_ITEM, 1);
      const id = c.characterId;
      tookSpeed.add(id);
      setTimeout(() => {
        tookSpeed.delete(id);
        if (isConnected(c.player)) c.player.triggerEvent('player_stopEffect', 'DrugsDrivingIn');
      }, SPEED_MS);
    },
  });
}

/* ---------- Anmeldung ---------- */

export function registerFarming(): void {
  onPressE('farmingStop', stopFarmingByKey, true);
  onPressE('farmingField', pressEField);
  onPressE('farmingProcessor', pressEProcessor);
  onPressE('crafting', pressECraft);
  onPressE('farmingSeller', pressESeller);
  registerItemUse(SPEED_ITEM, (_p, c) => {
    if (canStartUse(c)) useSpeed(c);
  });

  hooks.characterLoaded.add('farming', async (p) => {
    const c = characterOf(p);
    if (c) await loadProcessBags(c);
  });
  hooks.characterDied.add('farming', (p) => {
    const c = characterOf(p);
    const w = c && working.get(c.accountId);
    if (!w) return;
    w.quit = true;
    notify(p, 'red', 'Arbeit', 'Du hast die Arbeit beendet!');
    p.triggerEvent('player_working', false);
    p.triggerEvent('progress_visible', false);
  });
  hooks.playerLeaving.add('farming', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    working.delete(c.accountId);
    const bags = processBags.get(c.characterId);
    if (bags) await Promise.all([...bags.values()].map((b) => b.flush()));
    if (![...characters.values()].some((o) => o !== c && o.characterId === c.characterId)) {
      processBags.delete(c.characterId);
      processTime.delete(c.characterId);
    }
  });

  registerContainer({
    key: 'working',
    source: 'Inventory.cs: Verarbeiter',
    find(p, c, found) {
      if (found.has('frac') || found.has('humanLab') || found.has('stateBank') || found.has('storage') || found.has('trunk') || found.has('camper')) return null;
      if (inVehicle(p) || c.camperId !== -1) return null;
      const pr = processorNear(p, PROCESS_INV_RANGE);
      if (!pr) return null;
      const bag = bagFor(c, pr.id);
      const items = bag.list().filter(([id]) => id === pr.itemId || id === pr.outItem);
      return { items, maxWeight: PROCESS_MAX_WEIGHT, type: pr.id, workingName: pr.name, bag };
    },
  });

  registerInventorySlot({
    code: Inv.FarmingProcess,
    name: 'Verarbeiter',
    accept({ p, c, itemId, weight }) {
      const pr = processorNear(p, PROCESS_INV_RANGE);
      if (!pr || inVehicle(p) || !fractionMayOpen(pr, c.fractionId)) return false;
      if (itemId !== pr.itemId) {
        notify(p, 'red', 'Inventar', 'Das kannst du hier nicht verarbeiten!');
        return false;
      }
      if (processWeight(c, pr) + weight >= PROCESS_MAX_WEIGHT) {
        notify(p, 'red', 'Inventar', 'So viel platz hast du nicht mehr!');
        return false;
      }
      return true;
    },
    release({ p, c, itemId, amount }) {
      const pr = processorNear(p, PROCESS_INV_RANGE);
      const bag = pr && processBag(c, pr.id);
      if (!pr || !bag || (itemId !== pr.itemId && itemId !== pr.outItem)) return 'abort';
      const have = bag.amount(itemId);
      if (have <= 0 || have - amount < 0) return 'fail';
      bag.take(itemId, amount);
      return 'ok';
    },
    put({ p, c, itemId, amount }) {
      const pr = processorNear(p, PROCESS_INV_RANGE);
      if (pr) bagFor(c, pr.id).add(itemId, amount);
    },
  });

  every('farming', 1000, () => tickFarming());
  registerFarmingWorld();
  registerFarmingSkill();
  every('farmingProcess', PROCESS_TICK_S * 1000, () => tickProcessing());
}

/** Für Tests */
export function setFarmingData(f: Field[], pr: Processor[], se: Seller[]): void {
  fields.clear();
  processors.clear();
  sellers.clear();
  for (const x of f) fields.set(x.id, x);
  for (const x of pr) processors.set(x.id, x);
  for (const x of se) sellers.set(x.id, x);
}
export function resetFarmingState(): void {
  working.clear();
  processBags.clear();
  processTime.clear();
  crafting.clear();
  tookSpeed.clear();
}
export async function loadProcessBagsForTests(c: Character, q: Queryable): Promise<void> {
  await loadProcessBags(c, q);
}
