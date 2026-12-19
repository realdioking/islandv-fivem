import { playAnimation, stopAnimationSmooth } from '../character/animation';
import { characterOf, characters, type Character } from '../character/character';
import { trackAchievement } from '../character/achievements';
import { restartMode } from '../admin/restart';
import { loadConfig } from '../core/config';
import { db, type Queryable } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { every } from '../core/timers';
import { PersistentBag } from '../inventory/bag';
import { itemDef } from '../inventory/catalog';
import { registerContainer } from '../inventory/containers';
import { openInventory } from '../inventory/index';
import { Inv, registerInventorySlot } from '../inventory/slots';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { registerItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { roundMoney, distance3 as dist } from '../../shared/math';
import { Fraction, isGang } from '../../shared/fractions';
import { MINUTES_MS, quickOverride, scaledSetting } from '../core/tuning';
import { defineSetting } from '../core/server-settings';
import { clearFarmingBlips, onFieldPresence, registerFarmingWorld, setFieldAreas, setupFarmingWorld, type FieldCluster } from './farming-routes';
import { anticheatLog } from '../anticheat/report';
import type { Field, Processor, Seller } from './farming-types';
import { countHarvest, registerFarmingSkill, skillAmount } from './farming-skill';

/**
 * ECO-06 Farming (Load/LoadFarming.cs, Handler/Farming/*, SaveThreads.startFarming/startFarmingProcess,
 * PressEEvent „FARMING POINT / PROCESS POINT / ITEM SWITCH / SELL POINT“, InventoryEvent Platz 9, Inventory.cs Verarbeiter,
 * ItemRessource Speed 210).
 *
 * - Feld (farming_field): Bestand: E im Radius `distance` startete Dauerarbeit, alle `farmingTime` s min…max Stück,
 *   bis die Taschen voll waren. Phase 3 (Betreiberwunsch 12.12.2026) – Punkt-zu-Punkt: Betritt ein Spieler ein Feld
 *   (farming-routes.ts, Feld = Gruppe von Feldpunkten), wählt der Server einen Sammelpunkt im Feld und schickt nur
 *   diesem Spieler `farming_point` (x, y, z). Dort E (zu Fuß, Werkzeug `needItem`, -1 = keins): Animation für einen Takt,
 *   dann min…max Stück (+1…3 mit Speed, Skill-Bonus), Eisen (45) mit kleiner Chance Gold (204); passt es nicht in die
 *   Tasche, in den Rucksack. Danach kommt ein neuer Punkt an anderer Stelle. Der Server prüft Punktabstand, Laufzeit
 *   zum Punkt (kein Teleport-/Spam-Ernten), Werkzeug und Platz. Verlassen des Feldes: `farming_point_clear`.
 *   Erneut E, Tod oder Verbindungsende bricht den laufenden Takt ohne Ertrag ab. Gilt für legale und illegale Felder.
 *   Betreiberwunsch 12.12.2026 (2): Beim ersten Kontakt mit einem Punkt startet die Ernte automatisch (Client meldet
 *   `farming_reachPoint`, der Server prüft wie bei E); E bricht ab, erneut E startet wieder. Die Punkte liegen als
 *   Runde (routeLoop) im Feld – man läuft im Kreis statt hin und her. Der Takt endet genau nach der angezeigten Dauer
 *   (Zeitstempel statt Sekundenzähler), Start und Ende der Animation werden weich überblendet.
 * - Verarbeiter (farming_processor): E in 5 m öffnet das Inventar; Platz 9 nimmt nur den Rohstoff des Verarbeiters,
 *   höchstens 400 kg. Alle 5 s wird je Charakter (online) `Amount` Rohstoff nach `time` s in `outgoingAmount` Produkt
 *   umgewandelt (doppelt mit Item 372). fractionID 1 = Staat (1–10), 2 = Gangs (Zugang 11–30, Verarbeitung 11–50, bis 19.12.2026 11–40).
 *   13.12.2026 (BALANCING.md V5): je Charakter laufen höchstens `farming.maxParallelProcessors` (Standard 2)
 *   Verarbeiter gleichzeitig; ein weiterer lässt sich nicht befüllen (Meldung), Altbestände warten ohne Verlust.
 *   V6: Gold beim Eisenabbau über Einstellungen (Tasche 3/99 × 1, Rucksack 1/249).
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
  /** Zeitpunkt des Ertrags (ms) – passt genau zur Progressbar */
  endsAt: number;
}

/** Aktiver Sammelpunkt eines Spielers (nur der Server legt ihn fest) */
interface Spot {
  area: FieldCluster;
  field: Field;
  point: Vec3;
  /** Stelle des Punkts in der Runde (routeLoop) */
  index: number;
  /** frühestens dann darf am Punkt geerntet werden (Mindestabstand zwischen zwei Ernten) */
  readyAt: number;
  /** früher als das ist nur per Teleport möglich (Laufzeit vom vorigen Ort mit MAX_RUN_SPEED) → Anti-Cheat-Log */
  cheatAt: number;
  /** automatischer Start beim ersten Kontakt schon versucht (danach nur noch per E) */
  autoTried: boolean;
  /** „zu schnell“ je Punkt nur einmal ins Anti-Cheat-Log */
  flagged: boolean;
}

/**
 * Phase 3 Wirtschaft (Betreiber 12.12.2026: „schneller farmen, langsamer verarbeiten, Verarbeiten nur online“):
 * Ernte-Takt 1,5× schneller (Takt = farmingTime + 1 s), Verarbeitung 1,5× länger. Die DB-Werte bleiben unverändert,
 * die Faktoren gelten hier zentral. Rechnung je Route: docs/phase2/ROADMAP.md (Wirtschaft).
 */
export const FARM_SPEED_FACTOR = 1.5;
export const PROCESS_TIME_FACTOR = 1.5;
/** Sekunden-Countdown je Ernte (Takt = Wert + 1 s) */
export const farmCountdown = (f: Pick<Field, 'farmingTime'>): number => Math.max(1, Math.round((f.farmingTime + 1) / S_FARM_SPEED.get()) - 1);
/** Verarbeitungsdauer je Durchlauf in Sekunden */
export const processDuration = (pr: Pick<Processor, 'time'>): number => Math.round(pr.time * S_PROCESS_FACTOR.get());

export const PROCESS_MAX_WEIGHT = 400;
export const PROCESS_TICK_S = 5;
const PROCESS_TEST_S = quickOverride('Farming: Verarbeitungszeit (s)', 'je Verarbeiter (DB)', PROCESS_TICK_S);
const PROCESS_E_RANGE = 5;
const PROCESS_INV_RANGE = 3;
const SELL_RANGE = 3;
const IRON = 45;
const GOLD = 204;

/** 13.12.2026: Balancing-Werte als Ingame-Einstellungen (/settings, ADR-029), Standard = freigegebener Vorschlag */
const SETTINGS_CATEGORY = 'Farming';
/**
 * 13.12.2026 (BALANCING.md V5, Exploit „Parallele Verarbeiter“): je Charakter laufen höchstens so viele Verarbeiter
 * gleichzeitig (vorher alle sechs → ≈ 18.000 $/h passiv; mit 2 ≤ ≈ 8.500 $/h).
 */
export const S_MAX_PROCESSORS = defineSetting({
  key: 'farming.maxParallelProcessors',
  label: 'Verarbeiter gleichzeitig je Charakter',
  category: SETTINGS_CATEGORY,
  hint: 'BALANCING V5: weitere befüllte Verarbeiter warten, Inhalt bleibt erhalten',
  type: 'int',
  default: 2,
  min: 1,
  max: 20,
});
/**
 * 13.12.2026 (BALANCING.md V6, Exploit „Gold-Schleife“): Gold beim Eisenabbau. Bestand: Tasche 13 von 99 Würfen
 * (Next(1, 100)) × 2 Gold, Rucksack 5 von 249 Würfen (Next(1, 250)) × 1 → ≈ 28.500 $/h für Gangs.
 * Neu: Tasche 3/99 × 1, Rucksack 1/249 × 1 (≈ 3.300 $/h). Treffer = Wurf ≤ Einstellung (gleiche Wahrscheinlichkeit
 * wie die frühere Trefferliste).
 */
export const S_GOLD_POCKET_CHANCE = defineSetting({
  key: 'farming.goldPocketChance',
  label: 'Gold bei Eisenernte (Tasche): Treffer je 99 Ernten',
  category: SETTINGS_CATEGORY,
  hint: 'BALANCING V6, vorher 13',
  type: 'int',
  default: 3,
  min: 0,
  max: 99,
});
export const S_GOLD_POCKET_AMOUNT = defineSetting({
  key: 'farming.goldPocketAmount',
  label: 'Gold bei Eisenernte (Tasche): Menge je Treffer',
  category: SETTINGS_CATEGORY,
  hint: 'BALANCING V6, vorher 2',
  type: 'int',
  default: 1,
  min: 0,
  max: 10,
});
export const S_GOLD_BACKPACK_CHANCE = defineSetting({
  key: 'farming.goldBackpackChance',
  label: 'Gold bei Eisenernte (Rucksack): Treffer je 249 Ernten',
  category: SETTINGS_CATEGORY,
  hint: 'BALANCING V6, vorher 5; Menge je Treffer 1',
  type: 'int',
  default: 1,
  min: 0,
  max: 249,
});
/* 13.12.2026 (Betreiberwunsch „alle Caps/Cooldowns live änderbar“) – Standard = bisherige Werte */
const S_FARM_SPEED = defineSetting({ key: 'farming.harvestSpeedFactor', label: 'Ernte-Takt: Beschleunigung (Faktor)', category: SETTINGS_CATEGORY, hint: 'Takt = (farmingTime + 1 s) / Faktor; 1 = wie in der DB', type: 'number', default: FARM_SPEED_FACTOR, min: 0.1, max: 10 });
const S_PROCESS_FACTOR = defineSetting({ key: 'farming.processTimeFactor', label: 'Verarbeitungsdauer: Faktor auf die DB-Zeit', category: SETTINGS_CATEGORY, hint: '1 = wie in der DB; wirkt ab dem nächsten Durchlauf', type: 'number', default: PROCESS_TIME_FACTOR, min: 0.1, max: 10 });
const S_PROCESS_MAX_WEIGHT = defineSetting({ key: 'farming.processMaxWeight', label: 'Verarbeiter: Höchstgewicht je Charakter (kg)', category: SETTINGS_CATEGORY, type: 'int', default: PROCESS_MAX_WEIGHT, min: 10, max: 100_000 });
const S_AIR_FILTER_PRICE = defineSetting({ key: 'farming.airFilterPrice', label: 'Luftfilter herstellen: Kosten ($)', category: SETTINGS_CATEGORY, type: 'int', default: 1500, min: 0, max: 1_000_000 });
const weaponPartsSeconds = scaledSetting('farming.weaponPartsCraftSeconds', 'Waffenteile herstellen: Dauer', SETTINGS_CATEGORY, { name: 'Sekunden', scale: 1 }, 20, { min: 1, max: 3600 });
const airFilterSeconds = scaledSetting('farming.airFilterCraftSeconds', 'Luftfilter herstellen: Dauer', SETTINGS_CATEGORY, { name: 'Sekunden', scale: 1 }, 120, { min: 1, max: 3600 });
export const SPEED_ITEM = 210;
const speedMs = scaledSetting('farming.speedItemMinutes', 'Speed (Item 210): Wirkungsdauer', SETTINGS_CATEGORY, MINUTES_MS, 18 * 60 * 1000, { min: 1, max: 240 });
/** Punkt-zu-Punkt: E wirkt bis zu diesem waagerechten Abstand vom Punkt (m) … */
export const POINT_RANGE = 2.5;
/** … und diesem Höhenunterschied (Punkt-z = Feldpunkt-z, der Boden kann im Feld abweichen) */
export const POINT_HEIGHT = 10;
/** Runde um einen Feldpunkt: Radius höchstens Feldradius × 0,5, maximal so weit (m) */
export const POINT_SPREAD_MAX = 15;
/** Abstand der Punkte auf einer Runde (m), 4–12 Punkte je Runde */
export const RING_SPACING = 6;
export const RING_MIN_POINTS = 4;
export const RING_MAX_POINTS = 12;
/** Ernte-Takt prüft so oft, ob die Zeit um ist (ms) */
export const FARM_TICK_MS = 250;
/** Weiches Einblenden der Ernte-Animation (GTA-Blend; Standard 4.0 = schnell) */
export const FARM_BLEND_IN = 1.5;
/** Schnellste erlaubte Laufgeschwindigkeit zum nächsten Punkt (Sprint ≈ 7 m/s) */
export const MAX_RUN_SPEED = 10;
/** Mindestzeit zwischen zwei Ernten an verschiedenen Punkten (ms) */
export const MIN_POINT_MS = 1000;

const fields = new Map<number, Field>();
const processors = new Map<number, Processor>();
const sellers = new Map<number, Seller>();
const working = new Map<number, Working>(); // Account → laufender Ernte-Takt
const spots = new Map<number, Spot>(); // Account → aktiver Sammelpunkt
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
const flat = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * 13.12.2026 (Bau-Befehle ohne Neustart): Felder, Verarbeiter und Händler neu laden und Routen/Blips neu aufbauen.
 * Die Abfragen laufen vor dem Austausch – laufende Ernten finden ihr Feld durchgehend; Verarbeiter-Inventare hängen an
 * der ID und bleiben erhalten.
 */
export async function reloadFarming(q: Queryable = db()): Promise<void> {
  await loadFarming(q, true);
}

export async function loadFarming(q: Queryable = db(), reload = false): Promise<void> {
  const test = loadConfig().testServer;
  const [fieldRows, processorRows, sellerRows] = [await q.query('SELECT * FROM `farming_field`'), await q.query('SELECT * FROM `farming_processor`'), await q.query('SELECT * FROM `farming_sell`')];
  if (reload) {
    fields.clear();
    processors.clear();
    sellers.clear();
    clearFarmingBlips();
  }
  for (const r of fieldRows) {
    const f: Field = {
      id: n(r.id), name: s(r.name), pos: { x: n(r.x), y: n(r.y), z: n(r.z) }, itemId: n(r.itemID), min: n(r.minAmount), max: n(r.maxAmount),
      distance: n(r.distance), farmingTime: n(r.farmingTime), needItem: n(r.needItem), animDict: s(r.animDict), animName: s(r.animName), animFlag: n(r.animFlag),
    };
    fields.set(f.id, f);
  }
  for (const r of processorRows) {
    const pr: Processor = {
      id: n(r.id), name: s(r.name), pos: { x: n(r.x), y: n(r.y), z: n(r.z) }, itemId: n(r.itemID), amount: n(r.Amount), outItem: n(r.outgoingItemID),
      outAmount: n(r.outgoingAmount), time: n(r.time), fractionId: n(r.fractionID),
    };
    processors.set(pr.id, pr);
  }
  for (const r of sellerRows) {
    const se: Seller = { id: n(r.id), name: s(r.name), pos: { x: n(r.x), y: n(r.y), z: n(r.z) }, itemId: n(r.itemID), amount: n(r.amount), price: n(r.price), fractionId: n(r.fractionID) };
    sellers.set(se.id, se);
  }
  log.info(`${fields.size} Farmfelder, ${processors.size} Verarbeiter, ${sellers.size} Verkäufer geladen`);
  // Phase 3: Routen-Blips in Produktfarbe, Feld-Gegenwart (Hinweis + Sammelpunkt). Testserver: zusätzlich übrige
  // legale Punkte (Bestand: je Punkt ein Blip 3 – jetzt mit den Farming-Symbolen, ohne doppelte Feld-Blips, ohne Illegales)
  setupFarmingWorld([...fields.values()], [...processors.values()], [...sellers.values()], test);
}

/* ---------- Feld (Punkt-zu-Punkt) ---------- */

export const isFarming = (c: Character) => working.has(c.accountId);
/** Aktiver Sammelpunkt (für Tests und Anzeige) */
export const farmPoint = (c: Character): Vec3 | undefined => spots.get(c.accountId)?.point;

/** Laufenden Ernte-Takt abbrechen (kein Ertrag); Punkt bleibt */
function cancelWork(c: Character, message: boolean): void {
  if (!working.delete(c.accountId)) return;
  const p = c.player;
  p.triggerEvent('player_working', false);
  p.triggerEvent('progress_visible', false);
  stopAnimationSmooth(c);
  p.triggerEvent('player_freeze', false);
  p.setShared('player_freeze', false);
  p.triggerEvent('player_itemUse', false);
  if (message) notify(p, 'red', 'Arbeit', 'Du hast die Arbeit beendet!');
}

/** PressE: laufenden Takt beenden (Bestand: am Anfang, wenn animation/itemUse) */
export function stopFarmingByKey(_p: IvPlayer, c: Character): boolean {
  if (!working.has(c.accountId) || !(c.animation || c.itemUse)) return false;
  cancelWork(c, true);
  return true;
}

/**
 * Runde der Sammelpunkte eines Feldes (Betreiberwunsch 12.12.2026: „im Kreis laufen, nicht hin und her“).
 * - ab 3 Feldpunkten: die Feldpunkte selbst, nach Winkel um die Feldmitte sortiert (eine Runde durchs Feld)
 * - 1–2 Feldpunkte: je Feldpunkt ein Kreis (Radius min(Feldradius × 0,5, POINT_SPREAD_MAX)), Punkte alle
 *   RING_SPACING m, nacheinander abgelaufen
 * Die Runde ist fest je Feld, gestartet wird am Punkt, der dem Spieler am nächsten ist.
 */
const loops = new WeakMap<FieldCluster, { field: Field; point: Vec3 }[]>();
export function routeLoop(area: FieldCluster): { field: Field; point: Vec3 }[] {
  const cached = loops.get(area);
  if (cached) return cached;
  const angle = (p: Vec3, m: Vec3) => Math.atan2(p.y - m.y, p.x - m.x);
  let out: { field: Field; point: Vec3 }[];
  if (area.fields.length >= 3) {
    out = area.fields.map((field) => ({ field, point: { ...field.pos } })).sort((x, y) => angle(x.point, area.center) - angle(y.point, area.center));
  } else {
    out = [];
    for (const field of area.fields) {
      const r = Math.min(field.distance * 0.5, POINT_SPREAD_MAX) * 0.98;
      const count = Math.max(RING_MIN_POINTS, Math.min(RING_MAX_POINTS, Math.round((2 * Math.PI * r) / RING_SPACING)));
      for (let i = 0; i < count; i++) {
        const a = (i / count) * 2 * Math.PI;
        out.push({ field, point: { x: field.pos.x + r * Math.cos(a), y: field.pos.y + r * Math.sin(a), z: field.pos.z } });
      }
    }
  }
  loops.set(area, out);
  return out;
}

/** Nächster Punkt der Runde; ohne vorigen Punkt der dem Ort `near` nächste */
export function nextLoopPoint(area: FieldCluster, prevIndex: number | null, near: Vec3 | null): { field: Field; point: Vec3; index: number } {
  const loop = routeLoop(area);
  let index = 0;
  if (prevIndex !== null) index = (prevIndex + 1) % loop.length;
  else if (near) {
    let best = Infinity;
    loop.forEach((l, i) => {
      const d = flat(l.point, near);
      if (d < best) {
        best = d;
        index = i;
      }
    });
  }
  return { ...loop[index]!, index };
}

/** Neuen Punkt setzen und nur diesem Spieler schicken; `from` = Ort, von dem aus er losläuft */
function issuePoint(c: Character, area: FieldCluster, prev: Spot | undefined, from: Vec3, now = Date.now()): void {
  const { field, point, index } = nextLoopPoint(area, prev ? prev.index : null, from);
  const travel = (flat(from, point) / MAX_RUN_SPEED) * 1000;
  spots.set(c.accountId, { area, field, point, index, readyAt: now + Math.max(prev ? MIN_POINT_MS : 0, travel), cheatAt: now + travel, autoTried: false, flagged: false });
  c.player.triggerEvent('farming_point', point.x, point.y, point.z);
}

function clearSpot(c: Character): void {
  cancelWork(c, false);
  if (spots.delete(c.accountId) && isConnected(c.player)) c.player.triggerEvent('farming_point_clear');
}

/** Platz für mindestens die Mindestmenge in Tasche oder Rucksack */
function hasRoom(c: Character, f: Field): boolean {
  const w = (itemDef(f.itemId)?.weight ?? 0) * Math.max(1, f.min);
  if (w + c.inv.getInventoryWeight() <= c.inv.getMaxInventoryWeight()) return true;
  return c.inv.hasBackpack() && w + c.inv.getBackpackWeight() <= c.inv.getBackPackSize();
}

/** E am Sammelpunkt: Takt starten. false = nicht am Punkt (andere E-Handler sind dran). auto = erster Kontakt */
export function pressEField(p: IvPlayer, c: Character, now = Date.now(), auto = false): boolean {
  if (inVehicle(p)) return false;
  const spot = spots.get(c.accountId);
  if (!spot) return false;
  const pos = p.position;
  if (flat(pos, spot.point) > POINT_RANGE || Math.abs(pos.z - spot.point.z) > POINT_HEIGHT) return false;
  if (working.has(c.accountId) || c.dead) return true;
  const f = spot.field;
  if (f.needItem !== -1 && !c.inv.hasItem(f.needItem)) {
    notify(p, 'red', 'Arbeit', 'Du hast nicht das richtige Werkzeug!');
    return true;
  }
  if (now < spot.readyAt) {
    // schneller am Punkt, als man laufen kann → Teleport-Verdacht; sonst nur Mindestabstand zwischen zwei Ernten
    if (now < spot.cheatAt && !spot.flagged) {
      spot.flagged = true;
      anticheatLog(c, `Farming: Sammelpunkt zu schnell erreicht (Feld ${f.id}, ${Math.round(spot.cheatAt - now)} ms zu früh)`);
    }
    if (auto && now >= spot.cheatAt) {
      // automatischer Start: kurz warten statt abweisen (Sprint über kurze Strecken)
      const wait = spot.readyAt - now;
      setTimeout(() => {
        if (spots.get(c.accountId) === spot && !working.has(c.accountId) && isConnected(p)) pressEField(p, c, Date.now(), true);
      }, wait);
      return true;
    }
    notify(p, 'red', 'Arbeit', 'Nicht so schnell!');
    return true;
  }
  if (!canStartUse(c)) return true;
  if (!hasRoom(c, f)) {
    notify(p, 'red', 'Inventar', 'Dein Inventar ist voll!');
    return true;
  }
  const seconds = farmCountdown(f) + 1;
  working.set(c.accountId, { fieldId: f.id, endsAt: now + seconds * 1000 });
  playAnimation(c, f.animDict, f.animName, { flag: f.animFlag, duration: -1, freeze: true, blendIn: FARM_BLEND_IN });
  p.triggerEvent('player_working', true);
  p.triggerEvent('progress_visible', true);
  p.triggerEvent('progress_value', seconds);
  return true;
}

/** Erster Kontakt mit dem Sammelpunkt (Client-Meldung): einmal je Punkt automatisch starten, Prüfung wie bei E */
export function reachPoint(p: IvPlayer, c: Character, now = Date.now()): void {
  const spot = spots.get(c.accountId);
  if (!spot || spot.autoTried || working.has(c.accountId)) return;
  const pos = p.position;
  if (flat(pos, spot.point) > POINT_RANGE || Math.abs(pos.z - spot.point.z) > POINT_HEIGHT) return;
  spot.autoTried = true;
  pressEField(p, c, now, true);
}

/** Ertrag eines Takts; false = kein Platz (Punkt bleibt, damit der Spieler nach dem Ausräumen weitermachen kann) */
function harvest(c: Character, f: Field, random: () => number): boolean {
  const p = c.player;
  let amount = next(f.min, f.max + 1, random);
  if (tookSpeed.has(c.characterId)) amount += next(1, 4, random);
  amount = skillAmount(c, f.itemId, amount, random);
  const def = itemDef(f.itemId);
  if (!def) return false;
  if (def.weight * amount + c.inv.getInventoryWeight() > c.inv.getMaxInventoryWeight()) {
    if (!c.inv.hasBackpack() || def.weight * amount + c.inv.getBackpackWeight() > c.inv.getBackPackSize()) {
      notify(p, 'red', 'Inventar', 'Dein Inventar ist voll!');
      return false;
    }
    // 13.12.2026 (V6): 5/249 → Einstellung (Standard 1/249)
    if (f.itemId === IRON && next(1, 250, random) <= S_GOLD_BACKPACK_CHANCE.get()) c.inv.addBackpackItem(GOLD, 1);
    c.inv.addBackpackItem(f.itemId, amount);
    countHarvest(c, f.itemId);
  } else {
    // 13.12.2026 (V6): 13/99 × 2 → Einstellung (Standard 3/99 × 1)
    if (f.itemId === IRON && next(1, 100, random) <= S_GOLD_POCKET_CHANCE.get() && S_GOLD_POCKET_AMOUNT.get() > 0) c.inv.addItem(GOLD, S_GOLD_POCKET_AMOUNT.get());
    c.inv.addItem(f.itemId, amount);
    countHarvest(c, f.itemId);
  }
  trackAchievement(c, 'harvests'); // Erfolge: erfolgreiche Ernte (13.12.2026)
  notify(p, 'red', 'Inventar', `Du hast ${amount}x${def.name} bekommen!`, 2);
  return true;
}

/** Ernte-Takte (alle FARM_TICK_MS): nach Ablauf Ertrag und nächster Punkt */
export function tickFarming(random: () => number = Math.random, now = Date.now()): void {
  for (const [accountId, w] of [...working]) {
    const c = characters.get(accountId);
    if (!c || !isConnected(c.player)) {
      working.delete(accountId);
      spots.delete(accountId);
      continue;
    }
    if (now < w.endsAt) continue;
    const p = c.player;
    working.delete(accountId);
    p.triggerEvent('player_working', false);
    p.triggerEvent('progress_visible', false);
    stopAnimationSmooth(c);
    const spot = spots.get(accountId);
    const f = fields.get(w.fieldId);
    if (!spot || !f || spot.field.id !== f.id) continue;
    // weggezogen/teleportiert während des Takts: kein Ertrag
    if (flat(p.position, spot.point) > POINT_RANGE || Math.abs(p.position.z - spot.point.z) > POINT_HEIGHT) continue;
    if (harvest(c, f, random)) issuePoint(c, spot.area, spot, spot.point, now);
  }
}

/* ---------- Verarbeiter ---------- */

const fractionMayOpen = (pr: Processor, fid: number) => (pr.fractionId === Fraction.SAMD ? fid >= 1 && fid <= 10 : pr.fractionId === Fraction.SAPD ? fid >= 11 && fid <= 30 : true);
const fractionMayProcess = (pr: Processor, fid: number) => (pr.fractionId === Fraction.SAMD ? fid >= 1 && fid <= 10 : pr.fractionId === Fraction.SAPD ? isGang(fid) : pr.fractionId === 0);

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

/** Läuft dieser Verarbeiter für den Charakter (genug Rohstoff, Fraktionsrecht, Gewicht)? Bedingungen wie im Bestand */
function processorReady(c: Character, pr: Processor | undefined, bag: PersistentBag): pr is Processor {
  return !!pr && fractionMayProcess(pr, c.fractionId) && processWeight(c, pr) <= S_PROCESS_MAX_WEIGHT.get() && bag.amount(pr.itemId) >= pr.amount;
}

/**
 * 13.12.2026 (BALANCING.md V5): Verarbeiter, die in diesem Takt laufen dürfen – höchstens S_MAX_PROCESSORS.
 * Bereits angefangene Durchläufe (Fortschritt > 0) haben Vorrang, sonst Reihenfolge der Befüllung. Weitere befüllte
 * Verarbeiter (z. B. Bestand von vor der Begrenzung) warten nur – Inhalt und Fortschritt bleiben erhalten.
 */
export function activeProcessors(c: Character): number[] {
  const bags = processBags.get(c.characterId);
  if (!bags) return [];
  const times = processTime.get(c.characterId);
  const ready = [...bags].filter(([prId, bag]) => processorReady(c, processors.get(prId), bag)).map(([prId]) => prId);
  const running = ready.filter((id) => (times?.get(id) ?? 0) > 0);
  return [...running, ...ready.filter((id) => !running.includes(id))].slice(0, Math.max(1, S_MAX_PROCESSORS.get()));
}

/** startFarmingProcess – alle 5 s, je Charakter höchstens ein Durchlauf je Verarbeiter, höchstens S_MAX_PROCESSORS (V5) */
export function tickProcessing(now = new Date(), random: () => number = Math.random): void {
  for (const c of characters.values()) {
    if (!c.loaded) continue;
    const bags = processBags.get(c.characterId);
    if (!bags) continue;
    for (const prId of activeProcessors(c)) {
      const pr = processors.get(prId)!;
      const bag = bags.get(prId)!;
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

function craft(c: Character, seconds: number, has: () => boolean, done: () => void, at?: { pos: Vec3; range: number }): void {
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
    // Audit 12.12.2026: am Ende noch an der Werkbank sein (Einfrieren macht nur der Client)
    if (at && dist(p.position, at.pos) > at.range) return notify(p, 'red', 'Herstellung', 'Du bist zu weit weg!');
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
        craft(c, weaponPartsSeconds(), has, () => {
          c.inv.takeItem(28, 2);
          c.inv.takeItem(29, 4);
          c.inv.takeItem(30, 2);
          c.inv.addItem(192, 2);
        }, { pos: WEAPON_PARTS_POS, range: 4 });
    }
    return true;
  }
  if (dist(p.position, AIR_FILTER_POS) <= 6) {
    if (restartMode()) notify(p, 'red', 'Arbeit', 'Das ist mir zu Spät. Komm später wieder!');
    else if (crafting.has(c.characterId)) return true;
    else {
      const price = S_AIR_FILTER_PRICE.get();
      const has = () => c.inv.getItemAmount(30) >= 4 && c.inv.getItemAmount(51) >= 48 && c.moneyHand >= price;
      if (!has()) notify(p, 'red', 'Herstellung', `Benötigt: 4x Plastik, 48x Holzkohlepulver und ${price}$`);
      else
        craft(c, airFilterSeconds(), has, () => {
          c.inv.takeItem(30, 4);
          c.inv.takeItem(51, 48);
          c.handTransaction('Luftfilter herstellen', -price);
          c.inv.addItem(228, 1);
        }, { pos: AIR_FILTER_POS, range: 6 });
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
      }, speedMs());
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
    if (c) cancelWork(c, true);
  });
  hooks.playerLeaving.add('farming', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    working.delete(c.accountId);
    spots.delete(c.accountId);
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
      return { items, maxWeight: S_PROCESS_MAX_WEIGHT.get(), type: pr.id, workingName: pr.name, bag };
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
      if (processWeight(c, pr) + weight >= S_PROCESS_MAX_WEIGHT.get()) {
        notify(p, 'red', 'Inventar', 'So viel platz hast du nicht mehr!');
        return false;
      }
      // 13.12.2026 (BALANCING.md V5): keinen weiteren Verarbeiter starten, wenn schon die erlaubte Zahl läuft
      const max = Math.max(1, S_MAX_PROCESSORS.get());
      const busy = activeProcessors(c).filter((id) => id !== pr.id);
      if (busy.length >= max) {
        const names = busy.map((id) => processors.get(id)?.name ?? `#${id}`).join(', ');
        notify(p, 'red', 'Verarbeiter', `Du kannst höchstens ${max} Verarbeiter gleichzeitig nutzen (${names}). Warte, bis einer fertig ist.`, 8);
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

  // Punkt-zu-Punkt: Feld betreten → Sammelpunkt, verlassen → Punkt weg (Gegenwart prüft farming-routes.ts)
  onFieldPresence({
    enter: (c, area) => {
      if (!spots.has(c.accountId)) issuePoint(c, area, undefined, c.player.position);
    },
    leave: (c) => clearSpot(c),
  });
  every('farming', FARM_TICK_MS, () => tickFarming());
  onClient('farming_reachPoint', [] as const, (p) => {
    const c = characterOf(p);
    if (c) reachPoint(p, c);
  }, { cost: 1 });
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
  setFieldAreas(f);
}
export function resetFarmingState(): void {
  working.clear();
  spots.clear();
  processBags.clear();
  processTime.clear();
  crafting.clear();
  tookSpeed.clear();
}
export async function loadProcessBagsForTests(c: Character, q: Queryable): Promise<void> {
  await loadProcessBags(c, q);
}
