import { trackAchievement } from '../character/achievements';
import { stopAnimation } from '../character/animation';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { after, every } from '../core/timers';
import { MINUTES_MS, quickTest, scaledSetting, SECONDS_MS, tune, tunedSetting } from '../core/tuning';
import { onlineOnDuty } from '../fraction/core';
import { addHeatFor, HEAT, heatPer } from '../fraction/heat';
import { allHouses, enterHouse, hasHouseKey, HOUSE_BUCKET_BASE, houseById, interiorById, isOwner, isRenter, setHouseBurglaryHooks, type House } from '../housing/houses';
import { itemDef } from '../inventory/catalog';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { interceptItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { addLspdCall } from '../phone/service';
import { insertMail } from '../records/index';
import { payDirtyExact } from '../economy/laundering';
import { remainingText } from '../economy/shoprob';
import { ITEM_LOCKPICK, nearestVehicle } from '../vehicles/theft';
import { lockpickHasDoorOrCuffTarget } from '../world/doors';
import { fencePrice, registerFence } from './fence';
import { ITEM_LUXURY_WATCH, ITEM_NECKLACE, ITEM_RING, ITEM_WATCH } from './valuables';
import { Fraction, isBadFraction } from '../../shared/fractions';
import { roundMoney } from '../../shared/math';
import { alertState } from '../fraction/state-alerts'; // ARMYPAT 14.12.2026

/**
 * CRIME1 Hauseinbruch (Betreiberwunsch 13.12.2026, „kein Hardcore“, docs/specs/CRIME1-auftraege-einbruch.md).
 *
 * Ablauf:
 * 1. Dietrich (Item 65) an der Haustür (1,5 m, Dimension 0, zu Fuß) benutzen → Aufbrechen mit Fortschrittsbalken
 *    (E bricht ab), Erfolgschance; der Dietrich kann wie beim Fahrzeugdiebstahl kaputtgehen.
 * 2. Beim Ansetzen: stiller Alarm nach kurzer Verzögerung an die LSPD-Leitstelle (Notruf mit Hausnummer und Ort,
 *    Hinweis an SAPD/FIB im Dienst) – je Haus höchstens einmal in ALARM_DEDUP.
 * 3. Erfolg: Einbrecher kommt ins Haus (nur Wohnbereich – Keller/Hauslager bleiben gesperrt, openHouseStorage
 *    unverändert). Mit E an verschiedenen Stellen durchsuchen (Anzahl, Dauer, Mindestabstand, Zeitfenster als
 *    Einstellungen). Beute kommt aus einer festen NPC-Beute-Tabelle (Rohstoffe für den Rohstoff-Ankauf, selten
 *    Goldbarren/Wertpapiere für die Hehler; CRIMEX: Schmuck/Uhren für den Hehler „für alle“ in crime/fence.ts; mit Chance Schwarzgeld aus CRIME2/Geldwäsche) – NIE aus dem Besitz
 *    des Spielers.
 * 4. Eigentümer bekommt eine Mail „Bei dir wurde eingebrochen“ (ohne Verlust). Protokoll in crime_burglaries.
 *
 * Sperren: Haus-Cooldown, Spieler-Cooldown (beide ab erfolgreichem Aufbrechen), Mindestanzahl SAPD im Dienst
 * (Schnellmodus 0), nur Häuser mit Eigentümer offline bzw. unbewohnte Häuser (Einstellungen), kein Bewohner online
 * und niemand im Haus, keine Firmensitze (Fraktionsbasen sind keine Häuser), nicht das eigene Zuhause. Nur Zivilisten
 * und Bad-Fraktionen (Fraktion ≥ 11).
 *
 * Polizei: SAPD/FIB im Dienst dürfen während eines laufenden Einbruchs das Haus betreten und wieder verlassen
 * (Festlegung, sonst säße der Einbrecher unerreichbar hinter der abgeschlossenen Tür).
 *
 * Sicherheit: Der Client liefert nur „Item benutzt“ bzw. „E gedrückt“ – Haus, Entfernung, Dimension, Zustand, Beute
 * und Sperren ermittelt ausschließlich der Server (beim Start und erneut beim Abschluss).
 */
const log = createLogger('burglary');
const HEADER = 'Einbruch';
const CATEGORY = 'Hauseinbruch';
const DOOR_RANGE = 1.5;
const DOOR_FINISH_RANGE = 2.5;
/** Durchsuchen nur in diesem Umkreis um den Interior-Eingang (Plausibilität) */
const SEARCH_RADIUS = 40;
const ALARM_DEDUP_MS = 10 * 60_000;
const TICK_MS = 5_000;

/* ---------- Einstellungen (/settings, Kategorie „Hauseinbruch“) ---------- */
const int = (key: string, label: string, def: number, min: number, max: number, hint?: string) =>
  defineSetting({ key: `burglary.${key}`, label, category: CATEGORY, type: 'int', default: def, min, max, ...(hint ? { hint } : {}) });
export const BS = {
  allowOwnedOffline: defineSetting({ key: 'burglary.allowOwnedOffline', label: 'Einbruch in bewohnte Häuser, deren Bewohner offline sind', category: CATEGORY, type: 'bool', default: true }),
  allowUnowned: defineSetting({ key: 'burglary.allowUnowned', label: 'Einbruch in unbewohnte (unverkaufte) Häuser', category: CATEGORY, type: 'bool', default: true }),
  minSapd: int('minSapdOnDuty', 'SAPD im Dienst (min.)', 2, 0, 50, 'Schnellmodus: 0'),
  successPercent: int('successPercent', 'Erfolgschance beim Aufbrechen (%)', 70, 0, 100),
  lossOnFailPercent: int('lossOnFailPercent', 'Dietrich geht bei Fehlschlag kaputt (%)', 50, 0, 100),
  lossOnSuccessPercent: int('lossOnSuccessPercent', 'Dietrich geht bei Erfolg kaputt (%)', 10, 0, 100),
  searches: int('searches', 'Durchsuchungen je Einbruch', 4, 1, 20),
  spacing: int('searchSpacing', 'Mindestabstand zwischen zwei Durchsuchungen (m)', 2, 0, 20),
  nothingPercent: int('nothingPercent', 'Chance „nichts gefunden“ je Durchsuchung (%)', 20, 0, 100),
  rarePercent: int('rarePercent', 'Chance auf Wertsache (Goldbarren/Wertpapiere) je Durchsuchung (%)', 3, 0, 100),
  // CRIMEX 13.12.2026: Schmuck/Uhren (Items 720–723) für den Hehler – gewürfelt, wenn weder „nichts“, Schwarzgeld noch Goldbarren/Wertpapiere
  valuablesPercent: int('valuablesPercent', 'Chance auf Schmuck/Uhr je Durchsuchung (%)', 15, 0, 100, 'nur wenn keine Goldbarren/Wertpapiere gewürfelt wurden'),
  weightNecklace: int('lootWeightNecklace', 'Schmuck/Uhren: Gewichtung Halskette', 30, 0, 1000),
  weightRing: int('lootWeightRing', 'Schmuck/Uhren: Gewichtung Ring', 35, 0, 1000),
  weightWatch: int('lootWeightWatch', 'Schmuck/Uhren: Gewichtung Armbanduhr', 30, 0, 1000),
  weightLuxuryWatch: int('lootWeightLuxuryWatch', 'Schmuck/Uhren: Gewichtung Luxusuhr', 5, 0, 1000),
  cashPercent: int('dirtyCashPercent', 'Chance auf Schwarzgeld je Durchsuchung (%)', 25, 0, 100, 'nur wirksam, wenn das Schwarzgeld-System (Geldwäsche) vorhanden ist'),
  cashMin: int('dirtyCashMin', 'Schwarzgeld je Fund mindestens ($)', 100, 0, 1_000_000),
  cashMax: int('dirtyCashMax', 'Schwarzgeld je Fund höchstens ($)', 500, 0, 1_000_000),
};
tune('Hauseinbruch: SAPD im Dienst (min.)', 2, 0);
const minSapd = () => (quickTest() ? 0 : BS.minSapd.get());
const breakMs = tunedSetting('burglary.breakTime', 'Hauseinbruch: Dauer Aufbrechen (ms)', CATEGORY, SECONDS_MS, 40_000, 10_000, { min: 3, max: 600 });
const searchMs = tunedSetting('burglary.searchTime', 'Hauseinbruch: Dauer je Durchsuchung (ms)', CATEGORY, SECONDS_MS, 8_000, 3_000, { min: 1, max: 120 });
const alarmDelayMs = tunedSetting('burglary.alarmDelay', 'Hauseinbruch: stiller Alarm nach (ms)', CATEGORY, SECONDS_MS, 30_000, 5_000, { min: 0, max: 600 });
const houseCooldownMs = tunedSetting('burglary.houseCooldown', 'Hauseinbruch: Sperre je Haus (ms)', CATEGORY, MINUTES_MS, 120 * 60_000, 60_000, { min: 0, max: 10_080 });
const playerCooldownMs = tunedSetting('burglary.playerCooldown', 'Hauseinbruch: Sperre je Spieler (ms)', CATEGORY, MINUTES_MS, 30 * 60_000, 30_000, { min: 0, max: 1440 });
const lootWindowMs = scaledSetting('burglary.lootMinutes', 'Hauseinbruch: Zeit zum Durchsuchen nach dem Aufbrechen', CATEGORY, MINUTES_MS, 10 * 60_000, { min: 1, max: 120 });

/* ---------- Beute-Tabelle (fest, NPC-Beute – nie Spielerbesitz) ---------- */
export interface LootEntry {
  itemId: number;
  min: number;
  max: number;
  weight: number;
}
/** Alltägliches (verkäuflich beim „Rohstoff Ankauf“ bzw. „Munitionskäufer“, item_seller 2/3) */
export const COMMON_LOOT: readonly LootEntry[] = [
  { itemId: 31, min: 1, max: 3, weight: 25 }, // Glas
  { itemId: 30, min: 2, max: 5, weight: 25 }, // Plastik
  { itemId: 29, min: 1, max: 3, weight: 20 }, // Eisen
  { itemId: 28, min: 1, max: 2, weight: 15 }, // Stahl
  { itemId: 40, min: 1, max: 3, weight: 15 }, // Schwarzpulver
];
/** Wertsachen (Hehler: Goldhandel Dealer 7, Papierhandel Dealer 8) */
export const RARE_LOOT: readonly LootEntry[] = [
  { itemId: 71, min: 1, max: 1, weight: 1 }, // Goldbarren
  { itemId: 72, min: 1, max: 1, weight: 1 }, // Wertpapiere
];

/**
 * CRIMEX 13.12.2026: Schmuck und Uhren (Items 720–723, Migration V080) – Verkauf beim Hehler „für alle“ (crime/fence.ts)
 * und bei den Gang-Hehlern (Dealer 7). Gewichtung live über burglary.lootWeight*; eine Gewichtung 0 nimmt das Item heraus.
 */
export function valuableLoot(): LootEntry[] {
  return [
    { itemId: ITEM_NECKLACE, min: 1, max: 1, weight: BS.weightNecklace.get() },
    { itemId: ITEM_RING, min: 1, max: 2, weight: BS.weightRing.get() },
    { itemId: ITEM_WATCH, min: 1, max: 1, weight: BS.weightWatch.get() },
    { itemId: ITEM_LUXURY_WATCH, min: 1, max: 1, weight: BS.weightLuxuryWatch.get() },
  ].filter((e) => e.weight > 0);
}

export type LootRoll = { kind: 'nothing' } | { kind: 'item'; itemId: number; amount: number } | { kind: 'cash'; amount: number };

/**
 * Schwarzgeld-Gutschrift (CRIME2, economy/laundering.ts, Item 710 in 100-$-Bündeln) – per Setter angemeldet
 * (registerBurglary), damit die Beute-Logik ohne Geldwäsche-Modul testbar bleibt. Ohne Anmeldung gibt es kein Geld als
 * Beute, nur Items. Liefert die tatsächliche Aufteilung in $ (Schwarzgeld / Bargeld).
 * Gesamtprüfung 13.12.2026: vorher `giveDirtyMoney` mit kaufmännischer Rundung auf 100 $ (Fund 250 $ → 300 $
 * Schwarzgeld) – jetzt betragsgenau über `payDirtyExact`: volle Bündel als Schwarzgeld, der Rest unter 100 $ bar.
 */
export type BurglaryCash = { dirty: number; cash: number };
let dirtyMoney: ((c: Character, amount: number) => BurglaryCash) | null = null;
export function setBurglaryDirtyMoney(fn: ((c: Character, amount: number) => BurglaryCash) | null): void {
  dirtyMoney = fn;
}

function pickWeighted(list: readonly LootEntry[], random: () => number): LootEntry {
  const total = list.reduce((s, e) => s + e.weight, 0);
  let r = random() * total;
  for (const e of list) {
    r -= e.weight;
    if (r < 0) return e;
  }
  return list[list.length - 1]!;
}
const between = (min: number, max: number, random: () => number) => min + Math.floor(random() * (Math.max(min, max) - min + 1));

/** Eine Durchsuchung würfeln (Zufallsquelle injizierbar) */
export function rollLoot(random: () => number = Math.random, withCash = dirtyMoney !== null): LootRoll {
  if (random() * 100 < BS.nothingPercent.get()) return { kind: 'nothing' };
  if (withCash && random() * 100 < BS.cashPercent.get()) {
    const amount = roundMoney(between(BS.cashMin.get(), BS.cashMax.get(), random));
    if (amount > 0) return { kind: 'cash', amount };
  }
  const rare = random() * 100 < BS.rarePercent.get();
  // CRIMEX 13.12.2026: Schmuck/Uhren – eigener Wurf nur ohne Goldbarren/Wertpapiere (Reihenfolge der Würfe sonst unverändert)
  if (!rare) {
    const valuables = valuableLoot();
    if (valuables.length > 0 && random() * 100 < BS.valuablesPercent.get()) {
      const v = pickWeighted(valuables, random);
      return { kind: 'item', itemId: v.itemId, amount: between(v.min, v.max, random) };
    }
  }
  const e = pickWeighted(rare ? RARE_LOOT : COMMON_LOOT, random);
  return { kind: 'item', itemId: e.itemId, amount: between(e.min, e.max, random) };
}

/* ---------- Zustand (nur im Speicher; Neustart setzt Sperren zurück) ---------- */
interface Session {
  houseId: number;
  characterId: number;
  logId: number;
  lootUntil: number;
  searchesLeft: number;
  spots: Vec3[];
  loot: string[];
  /** laufende Durchsuchung (Task-Nummer) – E bricht über press_eWeste ab und darf dann keine neue starten */
  searchTask?: number;
}
const sessions = new Map<number, Session>();
const houseLock = new Map<number, number>();
const playerLock = new Map<number, number>();
const working = new Set<number>();
const alarmedUntil = new Map<number, number>();
/** Polizei, die während eines Einbruchs ins Haus kam (darf wieder hinaus): Charakter-ID → Haus-ID */
const policeInside = new Map<number, number>();

export function resetBurglary(): void {
  sessions.clear();
  houseLock.clear();
  playerLock.clear();
  working.clear();
  alarmedUntil.clear();
  policeInside.clear();
}
export const burglarySession = (characterId: number) => sessions.get(characterId);
const sessionAt = (houseId: number) => [...sessions.values()].some((s) => s.houseId === houseId);
const left = (m: Map<number, number>, key: number, now: number) => {
  const until = m.get(key) ?? 0;
  if (until <= now) {
    m.delete(key);
    return 0;
  }
  return until - now;
};

const isPoliceOnDuty = (c: Character) => (c.fractionId === Fraction.SAPD || c.fractionId === Fraction.FIB) && c.duty;
const onlineCharacter = (characterId: number) => [...characters.values()].find((o) => o.loaded && o.characterId === characterId);

/** Hook für housing/houses.ts: darf diese Person das abgeschlossene Haus betreten/verlassen? */
export function burglaryMayPass(c: Character, houseId: number): boolean {
  const s = sessions.get(c.characterId);
  if (s && s.houseId === houseId) return true;
  if (!isPoliceOnDuty(c)) return false;
  if (sessionAt(houseId)) {
    policeInside.set(c.characterId, houseId);
    return true;
  }
  // nach Ende des Einbruchs: hineingegangene Polizei kommt wieder hinaus
  return policeInside.get(c.characterId) === houseId && c.inHouseId === houseId;
}

/* ---------- Prüfungen ---------- */
/** Haus an der Tür des Spielers (zu Fuß, Dimension 0) */
export function houseAtDoor(p: IvPlayer): House | undefined {
  if (p.dimension !== 0 || GetVehiclePedIsIn(p.ped, false) !== 0) return undefined;
  let best: House | undefined;
  let bestDist = DOOR_RANGE;
  for (const h of allHouses()) {
    const d = p.distanceTo({ x: h.x, y: h.y, z: h.z });
    if (d <= bestDist) {
      best = h;
      bestDist = d;
    }
  }
  return best;
}

/** Fehlertext oder null – alle Sperren außer dem Werkzeug (beim Start und erneut beim Abschluss) */
export function burglaryBlocked(c: Character, h: House, now = Date.now()): string | null {
  if (c.fractionId !== 0 && !isBadFraction(c.fractionId)) return 'Das passt nicht zu deinem Job.';
  if (c.dead || c.cuffed || c.policeCuffed) return 'Das geht gerade nicht.';
  if (h.ownerBusinessId > 0) return 'Ein Firmensitz – viel zu gut gesichert.';
  if (isOwner(c, h) || isRenter(c, h) || hasHouseKey(c, h) || c.ownHouse === h.id) return 'Das ist dein eigenes Zuhause.';
  const owned = h.sold && h.ownerCharacterId > 0;
  if (owned && !BS.allowOwnedOffline.get()) return 'In bewohnte Häuser wird nicht eingebrochen.';
  if (!owned && !BS.allowUnowned.get()) return 'Hier gibt es nichts zu holen.';
  if (!interiorById(h.interior)) return 'Hier kommst du nicht rein.';
  const residents = [h.ownerCharacterId, ...h.renters.keys()].filter((id) => id > 0);
  if (residents.some((id) => onlineCharacter(id))) return 'Hier ist gerade jemand zu Hause – zu riskant.';
  if ([...characters.values()].some((o) => o !== c && o.loaded && o.inHouseId === h.id)) return 'Im Haus ist jemand – zu riskant.';
  if (working.has(h.id) || sessionAt(h.id)) return 'Hier macht sich schon jemand zu schaffen.';
  const hl = left(houseLock, h.id, now);
  if (hl > 0) return `In dieses Haus wurde erst eingebrochen – wieder möglich in ${remainingText(hl)}.`;
  const pl = left(playerLock, c.characterId, now);
  if (pl > 0) return `Lass es ruhig angehen – dein nächster Einbruch ist in ${remainingText(pl)} möglich.`;
  if (onlineOnDuty(Fraction.SAPD) < minSapd()) return 'Gerade sind zu wenig Polizisten im Dienst – das ist dir zu heiß.';
  return null;
}

/* ---------- Alarm, Mail, Protokoll ---------- */
function scheduleAlarm(h: House, now = Date.now()): void {
  if ((alarmedUntil.get(h.id) ?? 0) > now) return;
  alarmedUntil.set(h.id, now + ALARM_DEDUP_MS);
  after(alarmDelayMs(), () => {
    addLspdCall('Stiller Alarm', `Einbruch in Haus Nr. ${h.id}`, '', { x: h.x, y: h.y, z: h.z });
    alertState('pd', { header: 'Leitstelle', text: `Stiller Alarm: Einbruch in Haus Nr. ${h.id}!`, seconds: 12, sound: true }); // ARMYPAT: PD-Aufgabe
    log.info(`Stiller Alarm Haus ${h.id}`);
  });
}

async function mailOwner(h: House): Promise<void> {
  if (!(h.sold && h.ownerCharacterId > 0)) return;
  const body = `
<p>Hallo,</p>
<p>bei dir (Haus Nr. ${h.id}) wurde eingebrochen. Die Polizei wurde über den stillen Alarm informiert.</p>
<p>Gute Nachricht: Dein Hauslager und dein Besitz sind unberührt – dir ist kein Schaden entstanden.</p>
<p>Deine Nachbarschaftswache</p>`;
  await insertMail(h.ownerCharacterId, 'Nachbarschaftswache Los Santos', 'Bei dir wurde eingebrochen', body, 0, 0, 0);
}

async function logAttempt(c: Character, h: House, result: 'success' | 'failed'): Promise<number> {
  try {
    const res = await db().execute('INSERT INTO `crime_burglaries` (`house_id`, `character_id`, `account_id`, `owner_character_id`, `result`) VALUES (?, ?, ?, ?, ?)', [
      h.id,
      c.characterId,
      c.accountId,
      h.sold && h.ownerCharacterId > 0 ? h.ownerCharacterId : null,
      result,
    ]);
    return res.insertId;
  } catch (e) {
    log.error(`Einbruch-Protokoll Haus ${h.id}`, e);
    return 0;
  }
}
function logLoot(s: Session): void {
  if (!s.logId) return;
  db()
    .execute('UPDATE `crime_burglaries` SET `loot` = ? WHERE `id` = ?', [s.loot.join(', ').slice(0, 500), s.logId])
    .catch((e) => log.error(`Einbruch-Beute ${s.logId}`, e));
}

/* ---------- Ablauf ---------- */
function finish(c: Character): void {
  c.itemUse = false;
  stopAnimation(c);
  c.player.triggerEvent('progress_visible', false);
}

/**
 * Dietrich an der Haustür; true = erledigt (auch bei Ablehnung), false = kein Haus → andere Abfänger.
 * Gesamtprüfung 13.12.2026: Würde der Einbruch abgelehnt (Sperre, Fraktion, bewohnt …) und steht ein Fahrzeug in
 * Aufbruch-Reichweite (dieselbe Ermittlung wie der Fahrzeugdiebstahl: vehicles/theft.ts `nearestVehicle`, 3,5 m,
 * eigener Routing-Bucket), geht der Dietrich an den Fahrzeugdiebstahl weiter – sonst war Fahrzeugdiebstahl vor
 * Haustüren unmöglich. Ohne Fahrzeug bleibt die Fehlermeldung des Einbruchs wie bisher.
 */
export function interceptHouseLockpick(p: IvPlayer, c: Character, random: () => number = Math.random): boolean {
  if (lockpickHasDoorOrCuffTarget(p, c)) return false; // Türen/Fesseln haben Vorrang (wie beim Fahrzeugdiebstahl)
  const h = houseAtDoor(p);
  if (!h) return false;
  if (burglaryBlocked(c, h) && nearestVehicle(p) !== 0) return false;
  startBurglary(p, c, h, random);
  return true;
}

export function startBurglary(p: IvPlayer, c: Character, h: House, random: () => number = Math.random): void {
  const blocked = burglaryBlocked(c, h);
  if (blocked) return notify(p, 'red', HEADER, blocked);
  if (!canStartUse(c)) return;
  working.add(h.id);
  scheduleAlarm(h);
  startTimedUse(c, ITEM_LOCKPICK, {
    dict: 'amb@medic@standing@kneel@base',
    anim: 'base',
    ms: breakMs(),
    freeze: true,
    done: async () => {
      working.delete(h.id);
      finish(c);
      if (p.dimension !== 0 || p.distanceTo({ x: h.x, y: h.y, z: h.z }) > DOOR_FINISH_RANGE || !c.inv.hasItem(ITEM_LOCKPICK)) {
        return notify(p, 'red', HEADER, 'Du hast vom Schloss abgelassen.');
      }
      const again = burglaryBlocked(c, h);
      if (again) return notify(p, 'red', HEADER, again);
      const success = random() * 100 < BS.successPercent.get();
      const lost = random() * 100 < (success ? BS.lossOnSuccessPercent.get() : BS.lossOnFailPercent.get());
      if (lost) c.inv.takeItem(ITEM_LOCKPICK, 1);
      if (!success) {
        void logAttempt(c, h, 'failed');
        return notify(p, 'red', HEADER, lost ? 'Abgerutscht – der Dietrich ist abgebrochen!' : 'Das Schloss hält – versuch es nochmal.');
      }
      const now = Date.now();
      houseLock.set(h.id, now + houseCooldownMs());
      playerLock.set(c.characterId, now + playerCooldownMs());
      const s: Session = { houseId: h.id, characterId: c.characterId, logId: 0, lootUntil: now + lootWindowMs(), searchesLeft: BS.searches.get(), spots: [], loot: [] };
      sessions.set(c.characterId, s);
      enterHouse(p, c, h.id);
      if (c.inHouseId !== h.id) {
        sessions.delete(c.characterId);
        return notify(p, 'red', HEADER, 'Die Tür klemmt – du kommst nicht hinein.');
      }
      // CRIMEX 13.12.2026: Erfolg „Einbruch“ – genau einmal je erfolgreich aufgebrochenem und betretenem Haus
      trackAchievement(c, 'burglaries');
      // HEAT2 (14.12.2026): Spur beim erfolgreichen Aufbrechen (Ort = Haustür), zusätzlich zum stillen Alarm
      addHeatFor(c, HEAT.burglaryBreakIn, { x: h.x, y: h.y, z: h.z }, 'burglary');
      notify(
        p,
        'green',
        HEADER,
        `Du bist drin${lost ? ' (der Dietrich ist dabei kaputtgegangen)' : ''}. Durchsuche mit E bis zu ${s.searchesLeft} Stellen – du hast ${remainingText(lootWindowMs())}. Hauslager und Keller sind tabu.`,
        15,
      );
      log.info(`Einbruch Haus ${h.id} durch Charakter #${c.characterId}`);
      s.logId = await logAttempt(c, h, 'success');
      try {
        await mailOwner(h);
      } catch (e) {
        log.error(`Einbruch-Mail Haus ${h.id}`, e);
      }
    },
    onCancel: () => {
      working.delete(h.id);
      finish(c);
    },
  });
  notify(p, 'yellow', HEADER, 'Du machst dich am Türschloss zu schaffen … (E bricht ab)');
}

const inHouse = (p: IvPlayer, c: Character, s: Session) => c.inHouseId === s.houseId && !c.inBasement && p.dimension === HOUSE_BUCKET_BASE + s.houseId;

/** E im Haus während eines Einbruchs: Stelle durchsuchen */
export function searchSpot(p: IvPlayer, c: Character, random: () => number = Math.random): boolean {
  const s = sessions.get(c.characterId);
  if (!s || !inHouse(p, c, s)) return false;
  if (s.searchTask !== undefined) {
    // dieselbe E-Taste hat die laufende Durchsuchung gerade abgebrochen (press_eWeste) → nicht neu starten
    if (!c.itemUse || c.task !== s.searchTask) {
      s.searchTask = undefined;
      notify(p, 'yellow', HEADER, 'Durchsuchen abgebrochen.');
    }
    return true;
  }
  const h = houseById(s.houseId);
  const interior = h ? interiorById(h.interior) : undefined;
  if (!h || !interior || p.distanceTo(interior) > SEARCH_RADIUS) return false;
  if (s.searchesLeft <= 0) {
    notify(p, 'yellow', HEADER, 'Hier gibt es nichts mehr zu holen – verschwinde lieber.');
    return true;
  }
  if (Date.now() > s.lootUntil) {
    notify(p, 'yellow', HEADER, 'Du hast zu lange gebraucht – verschwinde lieber.');
    return true;
  }
  const here = p.position;
  const spacing = BS.spacing.get();
  if (s.spots.some((x) => Math.hypot(x.x - here.x, x.y - here.y, x.z - here.z) < spacing)) {
    notify(p, 'yellow', HEADER, 'Hier hast du schon gesucht – probier eine andere Stelle.');
    return true;
  }
  if (!canStartUse(c)) return true;
  startTimedUse(c, 0, {
    dict: 'amb@medic@standing@kneel@base',
    anim: 'base',
    ms: searchMs(),
    done: () => {
      s.searchTask = undefined;
      finish(c);
      if (sessions.get(c.characterId) !== s || !inHouse(p, c, s) || s.searchesLeft <= 0) return;
      const r = rollLoot(random);
      // Schwarzgeld in vollen 100-$-Bündeln, Rest bar (Gesamtprüfung 13.12.2026) – gemeldet wird die tatsächliche Aufteilung
      const cash = r.kind === 'cash' && dirtyMoney ? dirtyMoney(c, r.amount) : { dirty: 0, cash: 0 };
      const cashParts = [cash.dirty > 0 ? `${cash.dirty} $ Schwarzgeld` : '', cash.cash > 0 ? `${cash.cash} $ Bargeld` : ''].filter((x) => x !== '');
      if (r.kind === 'item') {
        const def = itemDef(r.itemId);
        if (!def) return notify(p, 'red', HEADER, 'Nichts Brauchbares gefunden.');
        if (!c.inv.addItemSelfSelect(r.itemId, r.amount)) return notify(p, 'red', HEADER, `Du findest ${r.amount}× ${def.name}, aber deine Taschen sind voll.`);
        s.loot.push(`${r.amount}x ${def.name}`);
        notify(p, 'green', HEADER, `Gefunden: ${r.amount}× ${def.name}`);
      } else if (cashParts.length > 0) {
        s.loot.push(cashParts.join(' + '));
        notify(p, 'green', HEADER, `Gefunden: ${cashParts.join(' und ')}`);
      } else {
        s.loot.push('nichts');
        notify(p, 'yellow', HEADER, 'Nichts Brauchbares gefunden.');
      }
      // HEAT2 (14.12.2026): Heat je Beutewert (Bargeld/Schwarzgeld + Hehlerwert der Items; Rohstoffe 0), Ort = Haustür
      const lootValue = r.kind === 'item' ? fencePrice(r.itemId) * r.amount : cash.dirty + cash.cash; // Item-Zweig kommt nur bei Erfolg hierher
      if (h && lootValue > 0) addHeatFor(c, heatPer(lootValue, 1000, HEAT.burglaryLootPer1000), { x: h.x, y: h.y, z: h.z }, 'burglary');
      s.spots.push(here);
      s.searchesLeft -= 1;
      logLoot(s);
      if (s.searchesLeft === 0) notify(p, 'yellow', HEADER, 'Mehr ist hier nicht zu holen – nichts wie raus!');
    },
    onCancel: () => {
      s.searchTask = undefined;
      finish(c);
    },
  });
  s.searchTask = c.task;
  return true;
}

/** Aufräumen: Einbruch endet, sobald der Einbrecher das Haus verlassen hat; Sperren laufen ab */
export function burglaryTick(now = Date.now()): void {
  for (const [cid, s] of sessions) {
    const c = onlineCharacter(cid);
    if (!c || c.inHouseId !== s.houseId) sessions.delete(cid);
  }
  for (const [cid, houseId] of policeInside) {
    const c = onlineCharacter(cid);
    if (!c || (c.inHouseId !== houseId && !sessionAt(houseId))) policeInside.delete(cid);
  }
  for (const m of [houseLock, playerLock, alarmedUntil]) for (const [k, until] of m) if (until <= now) m.delete(k);
}

/* ---------- Registrierung ---------- */
export function registerBurglary(): void {
  // vor dem Fahrzeugdiebstahl: an der Haustür hat der Einbruch Vorrang
  interceptItemUse(ITEM_LOCKPICK, (p, c) => interceptHouseLockpick(p, c), true);
  setHouseBurglaryHooks({ can: burglaryMayPass });
  // CRIME2 vorhanden: Schwarzgeld als seltene Beute (Bündel à 100 $, Einstellung burglary.dirtyCashPercent)
  setBurglaryDirtyMoney((c, amount) => payDirtyExact(c, amount, 'Hauseinbruch')); // Gesamtprüfung 13.12.2026: betragsgenau statt auf 100 $ gerundet
  onPressE('burglarySearch', (p, c) => searchSpot(p, c));
  every('burglary', TICK_MS, () => burglaryTick());
  // CRIMEX 13.12.2026: Hehler „für alle“ (Schmuck/Uhren/Gold/Wertpapiere, crime/fence.ts) – Abnehmer der Einbruchsbeute
  registerFence();
  hooks.playerLeaving.add('burglary', (p) => {
    const c = characterOf(p);
    if (!c) return;
    sessions.delete(c.characterId);
    policeInside.delete(c.characterId);
  });
}
