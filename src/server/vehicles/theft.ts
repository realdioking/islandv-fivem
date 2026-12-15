import { stopAnimation } from '../character/animation';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { quickTest } from '../core/tuning';
import { createWorldPed } from '../core/world-entities';
import { onlineOnDuty } from '../fraction/core';
import { isStateAlertRecipient } from '../fraction/state-alerts';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { interceptItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { addLspdCall, serviceCalls } from '../phone/service';
import { lockpickHasDoorOrCuffTarget } from '../world/doors';
import { Fraction, isGang } from '../../shared/fractions';
import { roundMoney } from '../../shared/math';
import { canUseInside } from './access';
import { impoundVehicle, setStolenCheck, stillSpawned } from './garage';
import { isRentalEntity } from './rental';
import { specialVehicleOf } from './special';
import { vehicleByEntity, vehicleById, type IvVehicle } from './vehicle';

/**
 * Fahrzeugdiebstahl „NPC + Spieler temporär“ (Betreiberentscheidung 12.12.2026, neues System ohne Bestandsvorlage).
 *
 * Ablauf mit dem Dietrich (Item 65, bisher nur Türen/Fesseln – world/doors.ts behält dort Vorrang):
 * 1. Zu Fuß am Fahrzeug benutzen → Aufbrechen (Fortschrittsbalken, Chance auf Abbruch und Verlust des Dietrichs).
 * 2. Auf dem Fahrersitz benutzen → Kurzschließen (Motor läuft über den State Bag `engine`, den der Client durchsetzt).
 *
 * NPC-Fahrzeuge (geparkter/fließender Verkehr) existieren nur als OneSync-Entity: erkannt über den Populationstyp
 * (1–5 = Zufallsbevölkerung), sie stehen in keiner Registry (Spieler-/Sonder-/Mietfahrzeug). Gestohlene NPC-Fahrzeuge
 * kauft der Hehler (nur Badfraks = Gangs 11–40) nach Fahrzeugklasse an; Klasse über den Katalogpreis (`vehicles`),
 * weil der Server die GTA-Fahrzeugklasse nicht kennt. Cooldown und Tageslimit je Charakter, das Fahrzeug wird entfernt.
 *
 * Spielerfahrzeuge: nur mit Mindestanzahl Polizei im Dienst (SAPD/FIB), längere Dauer, sofort Alarm (Hupe/Licht) und
 * automatische Meldung in der LSPD-Leitstelle (addLspdCall wie Ladenraub) mit Ort. Der Besitz bleibt beim Eigentümer,
 * der Hehler kauft sie nicht. Steht ein kurzgeschlossenes Spielerfahrzeug verlassen herum, kommt es über die
 * vorhandene Abschlepplogik in die Verwahrstelle (garage.ts impoundVehicle) und ist dort für den Eigentümer abholbar.
 * Fraktions-/Staatsfahrzeuge (fractionId ≠ 0) und NPC-Einsatzfahrzeuge sind nicht stehlbar.
 *
 * 13.12.2026 (Betreiberwünsche): Aufbrechdauer steigt mit dem Fahrzeugpreis (breakSeconds, Unter-/Obergrenze als
 * Einstellungen); ab Beginn des Aufbrechens Meldung + Wegpunkt an Eigentümer und Schlüsselinhaber sowie ein Notruf
 * „Modell (Kennzeichen)“ in der LSPD-Leitstelle (raiseAlarm); gestohlen verwahrte Fahrzeuge holt der Eigentümer
 * gebührenfrei ab (garage.ts stolenImpound, nur im Speicher).
 *
 * Sicherheit: Der Client liefert nur „Item benutzt“ bzw. „verkaufen“ – Ziel, Entfernung, Item, Dauer, Polizei, Preis,
 * Cooldown und Limit ermittelt und prüft ausschließlich der Server (beim Start und erneut beim Abschluss).
 * Kein DB-Schema nötig: Diebstähle, Cooldowns und Tageszähler leben im Speicher (Neustart setzt sie zurück).
 */
const log = createLogger('vehicle-theft');
const CATEGORY = 'Fahrzeugdiebstahl';
export const ITEM_LOCKPICK = 65;
/** Abstand Spieler → Fahrzeugmitte zum Aufbrechen (m) */
export const BREAK_RANGE = 3.5;
/** Hehler: Abstand Spieler → Hehler bzw. Fahrzeug → Hehler (m) */
const FENCE_RANGE = 2.5;
const FENCE_VEHICLE_RANGE = 20;
/** Spieler in diesem Umkreis bekommen den Alarm (Hupe/Licht) zu sehen/hören */
const TICK_MS = 30_000;
const FENCE_MENU_TTL = 2 * 60_000;

/** Hehler (Schrottplatz Rogers Salvage, Elysian Island) – keine Projektdaten vorhanden: INGAME PRÜFEN */
export const FENCE = { x: -469.6, y: -1718.6, z: 18.69, heading: 270, ped: 's_m_y_xmech_02' } as const;

/* ---------- Einstellungen (/settings, Kategorie „Fahrzeugdiebstahl“) ---------- */
const int = (key: string, label: string, def: number, min: number, max: number, hint?: string) =>
  defineSetting({ key: `theft.${key}`, label, category: CATEGORY, type: 'int', default: def, min, max, ...(hint ? { hint } : {}) });
export const S = {
  // 13.12.2026: Aufbrechdauer nach Fahrzeugpreis – bisherige Dauer = Untergrenze (günstige/unbekannte Fahrzeuge)
  npcBreakSec: int('npcBreakSeconds', 'NPC-Fahrzeug aufbrechen: Dauer günstige Fahrzeuge / Untergrenze (Sekunden)', 20, 3, 600),
  npcBreakMaxSec: int('npcBreakMaxSeconds', 'NPC-Fahrzeug aufbrechen: Dauer teure Fahrzeuge / Obergrenze (Sekunden)', 60, 3, 1200),
  npcHotwireSec: int('npcHotwireSeconds', 'NPC-Fahrzeug kurzschließen: Dauer (Sekunden)', 25, 3, 600),
  playerBreakSec: int('playerBreakSeconds', 'Spielerfahrzeug aufbrechen: Dauer günstige Fahrzeuge / Untergrenze (Sekunden)', 60, 3, 1200),
  playerBreakMaxSec: int('playerBreakMaxSeconds', 'Spielerfahrzeug aufbrechen: Dauer teure Fahrzeuge / Obergrenze (Sekunden)', 180, 3, 3600),
  breakPriceLow: int('breakPriceLow', 'Aufbrechen: bis zu diesem Fahrzeugpreis gilt die Untergrenze ($)', 20_000, 0, 100_000_000),
  breakPriceHigh: int('breakPriceHigh', 'Aufbrechen: ab diesem Fahrzeugpreis gilt die Obergrenze ($)', 500_000, 1, 100_000_000, 'Dazwischen steigt die Dauer linear mit dem Preis.'),
  playerHotwireSec: int('playerHotwireSeconds', 'Spielerfahrzeug kurzschließen: Dauer (Sekunden)', 60, 3, 1200),
  failPercent: int('failPercent', 'Chance auf Abbruch je Versuch (%)', 25, 0, 100),
  lossOnFailPercent: int('lossOnFailPercent', 'Dietrich geht bei Abbruch kaputt (%)', 50, 0, 100),
  lossOnSuccessPercent: int('lossOnSuccessPercent', 'Dietrich geht bei Erfolg kaputt (%)', 10, 0, 100),
  minPolice: int('minPolice', 'Spielerfahrzeuge: Mindestanzahl Polizei im Dienst (SAPD/FIB)', 2, 0, 50),
  abandonMin: int('abandonMinutes', 'Verlassenes gestohlenes Spielerfahrzeug → Verwahrstelle nach (Minuten)', 10, 1, 240),
  npcCleanupMin: int('npcCleanupMinutes', 'Verlassenes gestohlenes NPC-Fahrzeug entfernen nach (Minuten)', 15, 1, 240),
  fenceCooldownMin: int('fenceCooldownMinutes', 'Hehler: Abstand zwischen zwei Verkäufen je Charakter (Minuten)', 30, 0, 1440),
  fenceDailyLimit: int('fenceDailyLimit', 'Hehler: Verkäufe je Charakter und Tag', 3, 1, 100),
  payout1: int('payoutCompact', 'Hehler-Preis Klasse 1 (Katalog < 20.000 $)', 800, 0, 1_000_000),
  payout2: int('payoutMid', 'Hehler-Preis Klasse 2 (Katalog < 75.000 $)', 1500, 0, 1_000_000),
  payout3: int('payoutUpper', 'Hehler-Preis Klasse 3 (Katalog < 250.000 $)', 3000, 0, 1_000_000),
  payout4: int('payoutLuxury', 'Hehler-Preis Klasse 4 (Katalog ab 250.000 $)', 5000, 0, 1_000_000),
  // 13.12.2026 (Betreiberwunsch): Alarm live einstellbar (vorher ALARM_RANGE 150 m / ALARM_MS 30 s)
  alarmRange: int('alarmRange', 'Alarmanlage: hörbar im Umkreis (m)', 150, 10, 1000),
  alarmSec: int('alarmSeconds', 'Alarmanlage: Dauer (Sekunden)', 30, 5, 600),
};

/* ---------- Fahrzeugklassen ---------- */
export type TheftClass = 1 | 2 | 3 | 4;
export const CLASS_NAMES: Record<TheftClass, string> = { 1: 'Kompakt', 2: 'Mittelklasse', 3: 'Oberklasse', 4: 'Luxus/Sport' };
/** Klasse nach Katalogpreis (vehicles.price); null = unbekannt/kein Kaufwagen */
export function classOfPrice(price: number): TheftClass | null {
  if (!Number.isFinite(price) || price <= 1) return null;
  if (price < 20_000) return 1;
  if (price < 75_000) return 2;
  if (price < 250_000) return 3;
  return 4;
}
export function payoutFor(cls: TheftClass): number {
  const s = [S.payout1, S.payout2, S.payout3, S.payout4][cls - 1]!;
  return roundMoney(s.get());
}

/** Modell-Hash → Katalogeintrag (einmal geladen) */
let catalog: Map<number, { price: number; name: string }> | null = null;
let catalogLoading: Promise<Map<number, { price: number; name: string }>> | null = null;
async function loadCatalog(): Promise<Map<number, { price: number; name: string }>> {
  if (catalog) return catalog;
  catalogLoading ??= (async () => {
    const rows = await db().query('SELECT `vehicleName`, `displayName`, `price` FROM `vehicles` WHERE `price` > 1');
    const m = new Map<number, { price: number; name: string }>();
    for (const r of rows) {
      const hash = GetHashKey(String(r.vehicleName ?? '')) >>> 0;
      const price = Number(r.price);
      const prev = m.get(hash);
      // gleiche Modelle mehrfach im Katalog: der günstigste Eintrag zählt (kein Aufwerten über Dubletten)
      if (!prev || price < prev.price) m.set(hash, { price, name: String(r.displayName ?? r.vehicleName ?? '') });
    }
    catalog = m;
    return m;
  })().finally(() => (catalogLoading = null));
  return catalogLoading;
}

/**
 * 13.12.2026: Katalogpreis eines NPC-Modells ohne Warten (Katalog wird beim Start vorgeladen). Noch nicht geladen
 * oder nicht im Katalog → 0 (= Untergrenze der Aufbrechdauer); der Ladevorgang wird dann angestoßen.
 */
function catalogPriceNow(model: number): number {
  if (!catalog) {
    void loadCatalog().catch((e) => log.error('Fahrzeugkatalog laden', e));
    return 0;
  }
  return catalog.get(model >>> 0)?.price ?? 0;
}

/**
 * 13.12.2026 (Betreiberwunsch): Aufbrechdauer nach Fahrzeugpreis – bis „breakPriceLow“ die Untergrenze, ab
 * „breakPriceHigh“ die Obergrenze, dazwischen linear; unbekannter Preis = Untergrenze. Schnellmodus (Testserver):
 * immer die Untergrenze, damit Tests nicht durch teure Fahrzeuge ausgebremst werden.
 */
export function breakSeconds(kind: 'npc' | 'player', price: number): number {
  const min = (kind === 'player' ? S.playerBreakSec : S.npcBreakSec).get();
  const max = Math.max(min, (kind === 'player' ? S.playerBreakMaxSec : S.npcBreakMaxSec).get());
  if (quickTest() || !Number.isFinite(price) || price <= 0) return min;
  const low = S.breakPriceLow.get();
  const high = Math.max(low + 1, S.breakPriceHigh.get());
  const f = Math.min(1, Math.max(0, (price - low) / (high - low)));
  return Math.round(min + (max - min) * f);
}

/** NPC-Einsatz-/Staatsmodelle: nie stehlbar */
const STATE_MODELS = [
  'police', 'police2', 'police3', 'police4', 'policeb', 'policet', 'policeold1', 'policeold2', 'sheriff', 'sheriff2', 'fbi', 'fbi2', 'pranger',
  'riot', 'riot2', 'ambulance', 'firetruk', 'lguard', 'pbus', 'barracks', 'barracks2', 'barracks3', 'crusader', 'rhino', 'apc', 'insurgent',
  'insurgent2', 'insurgent3', 'halftrack', 'stockade', 'stockade3',
];
let stateHashes: Set<number> | null = null;
const isStateModel = (model: number) => (stateHashes ??= new Set(STATE_MODELS.map((m) => GetHashKey(m) >>> 0))).has(model >>> 0);

/* ---------- Zustand ---------- */
export interface TheftRecord {
  entity: number;
  kind: 'npc' | 'player';
  /** Spielerfahrzeug: character_vehicles.id */
  vehId: number;
  thiefCharacterId: number;
  opened: boolean;
  hotwired: boolean;
  /** Alarm + Leitstelle schon ausgelöst (Spielerfahrzeug) */
  alarmed: boolean;
  /** seit wann ohne Fahrer (für „verlassen“) */
  emptySince: number | null;
}
const thefts = new Map<number, TheftRecord>();
/** Fahrzeuge, an denen gerade jemand arbeitet (Doppelaktionen) */
const working = new Set<number>();
/** Hehler: letzter Verkauf und Tageszähler je Charakter */
const lastSale = new Map<number, number>();
const dailySales = new Map<number, { day: string; count: number }>();
const selling = new Set<number>();
const fenceOffers = new Map<number, { entity: number; price: number; expires: number }>();
/** 12.12.2026: Alarm je Fahrzeug getrennt vom Diebstahlseintrag (Eintrag wird bei Fehlschlag entfernt, Alarm nicht erneut) */
const alarmUntil = new Map<number, number>();
/** Eigentümer/Schlüsselinhaber in diesem Umkreis beendet einen Diebstahl (zurückgeholt) */
const RECOVER_RANGE = 4;

export const theftOf = (entity: number) => thefts.get(entity);

/* ---------- Ziele ---------- */
const coordsOf = (ent: number): Vec3 => {
  const [x, y, z] = GetEntityCoords(ent);
  return { x: x!, y: y!, z: z! };
};

/**
 * THEFTSPAWN 15.12.2026: vom Server am Straßenrand abgestellte, herrenlose Diebstahl-Fahrzeuge (vehicles/theft-spawns.ts).
 * Sie sind Server-Entities (Populationstyp 7) und zählen trotzdem als NPC-Fahrzeug.
 */
const spawnedTargets = new Set<number>();
export const markTheftSpawn = (ent: number): void => void spawnedTargets.add(ent);
export const forgetTheftSpawn = (ent: number): void => void spawnedTargets.delete(ent);
export const isTheftSpawn = (ent: number): boolean => spawnedTargets.has(ent);

/** NPC-Fahrzeug: existiert, gehört keinem System des Servers, Populationstyp 1–5 (Zufallsbevölkerung) */
export function isNpcVehicle(ent: number): boolean {
  if (!ent || !DoesEntityExist(ent)) return false;
  if (vehicleByEntity(ent) || specialVehicleOf(ent) || isRentalEntity(ent)) return false;
  if (spawnedTargets.has(ent)) return true;
  const pop = GetEntityPopulationType(ent);
  return pop >= 1 && pop <= 5;
}

export type TargetCheck = { ok: true; kind: 'npc' | 'player'; vehicle?: IvVehicle } | { ok: false; reason: string };

/** Darf dieses Fahrzeug gestohlen werden? (ohne Polizei-/Item-Prüfung) */
export function checkTarget(c: Character, ent: number): TargetCheck {
  if (!ent || !DoesEntityExist(ent)) return { ok: false, reason: 'Hier ist kein Fahrzeug.' };
  if (isRentalEntity(ent) || specialVehicleOf(ent)) return { ok: false, reason: 'Dieses Fahrzeug lässt sich nicht aufbrechen.' };
  const v = vehicleByEntity(ent);
  if (v) {
    if (v.fractionId !== 0) return { ok: false, reason: 'Staats- und Fraktionsfahrzeuge lassen sich nicht aufbrechen.' };
    if (v.ownerCharacterId === 0 && v.businessId === 0) return { ok: false, reason: 'Dieses Fahrzeug lässt sich nicht aufbrechen.' };
    // canUseInside: Eigentümer, Business-Schlüssel, Schlüssel (canStartEngine wäre für Zivilisten bei fractionId 0 immer wahr)
    if (canUseInside(c, v)) return { ok: false, reason: 'Du hast einen Schlüssel für dieses Fahrzeug.' };
    return { ok: true, kind: 'player', vehicle: v };
  }
  if (!isNpcVehicle(ent)) return { ok: false, reason: 'Dieses Fahrzeug lässt sich nicht aufbrechen.' };
  const type = GetVehicleType(ent);
  if (type !== 'automobile' && type !== 'bike') return { ok: false, reason: 'Dieses Fahrzeug lässt sich nicht aufbrechen.' };
  if (isStateModel(GetEntityModel(ent))) return { ok: false, reason: 'Staats- und Fraktionsfahrzeuge lassen sich nicht aufbrechen.' };
  return { ok: true, kind: 'npc' };
}

/** Nächstes Fahrzeug in Reichweite (Server-Position, kein Client-Wert) */
export function nearestVehicle(p: IvPlayer, range = BREAK_RANGE): number {
  let best = 0;
  let dist = range;
  const bucket = p.dimension;
  for (const ent of (GetAllVehicles() as number[]) ?? []) {
    // 12.12.2026: nur Fahrzeuge im eigenen Routing-Bucket (Probefahrt/Instanzen liegen an derselben Position)
    if (GetEntityRoutingBucket(ent) !== bucket) continue;
    const d = p.distanceTo(coordsOf(ent));
    if (d <= dist) {
      best = ent;
      dist = d;
    }
  }
  return best;
}

/** Polizei im Dienst (SAPD + FIB); im Testserver-Schnellmodus entfällt die Mindestanzahl */
export const policeOnDuty = () => onlineOnDuty(Fraction.SAPD) + onlineOnDuty(Fraction.FIB);
export const requiredPolice = () => (quickTest() ? 0 : S.minPolice.get());

/* ---------- Alarm + Leitstelle ---------- */
/** Titel des Notrufs (Betreiberwunsch 13.12.2026): Modellname + Kennzeichen */
export const theftCallTitle = (v: IvVehicle) => `${v.displayName} (${v.plate})`;
/** 13.12.2026: Fahrzeug-ID → ID des Diebstahl-Notrufs in der LSPD-Leitstelle (solange offen kein zweiter) */
const openCalls = new Map<number, { id: number; title: string }>();
// Titel mit vergleichen: Notruf-IDs beginnen nach clearServiceCalls wieder bei 0
const isOpen = (x: { id: number; title: string }) => serviceCalls('lspd').get(x.id)?.name === x.title;
function callStillOpen(v: IvVehicle): boolean {
  const x = openCalls.get(v.id);
  if (!x) return false;
  if (isOpen(x)) return true;
  openCalls.delete(v.id);
  return false;
}
/** ARMYPAT 14.12.2026: Empfänger zentral (fraction/state-alerts.ts) – Bestandskreis SAPD/FIB/DOJ im Dienst oder Spezialdienst,
 *  zusätzlich die Army im Dienst bei Streifendienst-Freigabe (PD-Aufgabe, Spec ARMYPAT) */
const isDispatch = (o: Character) => isStateAlertRecipient('pd', o, 'dispatch');

/**
 * Beginn des Aufbrechens/Kurzschließens eines Spielerfahrzeugs. 13.12.2026 (Betreiberwunsch) zusammengeführt:
 * - Alarm (Hupe/Licht) für Spieler in der Nähe wie bisher,
 * - Eigentümer und alle Schlüsselinhaber (online): Meldung + Wegpunkt zur Fahrzeugposition beim Start
 *   (bisher nur der Eigentümer und nur mit Alarmanlage; die Alarmanlage gibt jetzt zusätzlich einen Warnton),
 * - Exekutive: EIN Notruf in der vorhandenen LSPD-Leitstelle (addLspdCall, Laptop LSPD/FIB mit „Route“-Button),
 *   Titel Modellname + Kennzeichen, Position beim Start; Hinweis an SAPD/FIB/DOJ im Dienst wie beim Handy-Notruf
 *   (die frühere separate „Fahrzeugalarm“-Meldung entfällt dafür – keine Doppelmeldung). Solange der Notruf zum
 *   Fahrzeug noch offen ist, kommt kein zweiter.
 */
function raiseAlarm(rec: TheftRecord, v: IvVehicle, now = Date.now()): void {
  if (rec.alarmed) return;
  rec.alarmed = true;
  // 12.12.2026: erneuter Versuch nach Fehlschlag (neuer Eintrag) löst während eines laufenden Alarms keinen zweiten aus
  if ((alarmUntil.get(v.entity) ?? 0) > now) return;
  const alarmMs = S.alarmSec.get() * 1000;
  const alarmRange = S.alarmRange.get(); // beim Stoppen derselbe Umkreis wie beim Start
  alarmUntil.set(v.entity, now + alarmMs);
  const at = v.position();
  const title = theftCallTitle(v);
  const netId = NetworkGetNetworkIdFromEntity(v.entity);
  if (v.exists()) SetVehicleAlarm(v.entity, true);
  const newCall = !callStillOpen(v);
  for (const o of characters.values()) {
    if (!o.loaded) continue;
    if (o.player.distanceTo(at) <= alarmRange) o.player.triggerEvent('veh_startAlarm', netId);
    if (newCall && isDispatch(o)) {
      notify(o.player, 'yellow', 'Leitstelle', `Neuer Notruf: ${title} wird aufgebrochen!`, 10);
      o.player.triggerEvent('sound_play', 'notification', 30, false);
    }
    // Eigentümer + Schlüsselinhaber: Meldung und Wegpunkt
    if (holdsKey(o, v)) {
      const own = o.characterId === v.ownerCharacterId;
      notify(o.player, 'red', 'Alarm', `${own ? 'Dein' : 'Das'} Fahrzeug ${title} wird aufgebrochen! Wegpunkt gesetzt.`, 60);
      o.player.triggerEvent('player_setwaypoint', at.x, at.y);
      if (v.alarm) o.player.triggerEvent('sound_play', 'notification', 30, false);
    }
  }
  if (newCall) openCalls.set(v.id, { id: addLspdCall(title, 'Fahrzeugaufbruch – Alarm ausgelöst', '', at), title });
  setTimeout(() => {
    if (!v.exists()) return;
    SetVehicleAlarm(v.entity, false);
    const now = v.position();
    for (const o of characters.values()) if (o.loaded && o.player.distanceTo(now) <= alarmRange) o.player.triggerEvent('veh_stopAlarm', NetworkGetNetworkIdFromEntity(v.entity));
  }, alarmMs);
}

/* ---------- Ablauf ---------- */
function finish(c: Character): void {
  c.itemUse = false;
  stopAnimation(c);
  c.player.triggerEvent('progress_visible', false);
}

/** Würfel: Abbruch? Dietrich kaputt? (random injizierbar für Tests) */
export function roll(random: () => number = Math.random): { failed: boolean; lost: boolean } {
  const failed = random() * 100 < S.failPercent.get();
  const lost = random() * 100 < (failed ? S.lossOnFailPercent.get() : S.lossOnSuccessPercent.get());
  return { failed, lost };
}

function policeMissing(p: IvPlayer): boolean {
  if (policeOnDuty() >= requiredPolice()) return false;
  notify(p, 'red', 'Diebstahl', 'Gerade sind zu wenig Polizisten im Dienst – das ist dir zu heiß.');
  return true;
}

/** Zu Fuß: Fahrzeug aufbrechen */
export function startBreakIn(p: IvPlayer, c: Character, random: () => number = Math.random): boolean {
  const ent = nearestVehicle(p);
  if (!ent) return false;
  const t = checkTarget(c, ent);
  if (!t.ok) {
    notify(p, 'red', 'Diebstahl', t.reason);
    return true;
  }
  const rec = thefts.get(ent);
  if (rec?.opened || (t.kind === 'player' && t.vehicle && !t.vehicle.locked)) {
    notify(p, 'yellow', 'Diebstahl', 'Das Fahrzeug ist bereits offen.');
    return true;
  }
  if (working.has(ent)) {
    notify(p, 'red', 'Diebstahl', 'An diesem Fahrzeug macht sich schon jemand zu schaffen.');
    return true;
  }
  if (t.kind === 'npc' && GetPedInVehicleSeat(ent, -1) !== 0) {
    notify(p, 'red', 'Diebstahl', 'Da sitzt jemand drin.');
    return true;
  }
  if (t.kind === 'player' && policeMissing(p)) return true;
  if (!canStartUse(c)) return true;
  const v = t.vehicle;
  const record: TheftRecord = rec ?? { entity: ent, kind: t.kind, vehId: v?.id ?? 0, thiefCharacterId: c.characterId, opened: false, hotwired: false, alarmed: false, emptySince: null };
  if (v) {
    thefts.set(ent, record);
    raiseAlarm(record, v); // Spielerfahrzeug: Alarm und Leitstelle sofort beim Ansetzen
  }
  working.add(ent);
  // 12.12.2026: Abbruch/Fehlschlag ohne geöffnetes Schloss → Eintrag entfernen (Alarm bleibt über alarmUntil erhalten)
  const dropUnopened = () => {
    if (!record.opened && thefts.get(ent) === record) thefts.delete(ent);
  };
  // 13.12.2026: Dauer nach Fahrzeugpreis (Spielerfahrzeug: Katalogpreis aus dem Fahrzeug, NPC: Katalog nach Modell)
  const secs = breakSeconds(t.kind, v ? v.price : catalogPriceNow(GetEntityModel(ent)));
  startTimedUse(c, ITEM_LOCKPICK, {
    dict: 'amb@medic@standing@kneel@base',
    anim: 'base',
    ms: secs * 1000,
    freeze: true,
    done: () => {
      working.delete(ent);
      finish(c);
      // erneut prüfen: Fahrzeug noch da, Spieler noch dran, Dietrich noch im Inventar, Ziel unverändert
      if (!DoesEntityExist(ent) || p.distanceTo(coordsOf(ent)) > BREAK_RANGE + 1.5 || !c.inv.hasItem(ITEM_LOCKPICK)) return dropUnopened();
      if (v && !stillSpawned(v)) return dropUnopened();
      const r = roll(random);
      if (r.lost) c.inv.takeItem(ITEM_LOCKPICK, 1);
      if (r.failed) {
        dropUnopened();
        notify(p, 'red', 'Diebstahl', r.lost ? 'Du bist abgerutscht – der Dietrich ist abgebrochen!' : 'Du bist abgerutscht – versuch es nochmal.');
        return;
      }
      record.opened = true;
      record.thiefCharacterId = c.characterId;
      thefts.set(ent, record);
      if (v) v.setLocked(false, false);
      else {
        SetVehicleDoorsLocked(ent, 1);
        // NPC-Fahrzeug: Motor aus, bis kurzgeschlossen (Client setzt den State Bag durch) und nicht wegräumen lassen
        Entity(ent).state.set('engine', false, true);
        SetEntityOrphanMode(ent, 2);
      }
      notify(p, 'green', 'Diebstahl', `Das Schloss ist offen${r.lost ? ', aber der Dietrich ist dabei abgebrochen' : ''}. Jetzt einsteigen und mit dem Dietrich kurzschließen.`);
    },
    onCancel: () => {
      working.delete(ent);
      finish(c);
      dropUnopened();
    },
  });
  notify(p, 'yellow', 'Diebstahl', 'Du machst dich am Schloss zu schaffen … (E bricht ab)');
  return true;
}

/** Fahrersitz: kurzschließen */
export function startHotwire(p: IvPlayer, c: Character, random: () => number = Math.random): boolean {
  const ent = GetVehiclePedIsIn(p.ped, false);
  if (!ent) return false;
  if (GetPedInVehicleSeat(ent, -1) !== p.ped) {
    notify(p, 'red', 'Diebstahl', 'Dafür musst du auf dem Fahrersitz sitzen.');
    return true;
  }
  const t = checkTarget(c, ent);
  if (!t.ok) {
    notify(p, 'red', 'Diebstahl', t.reason);
    return true;
  }
  const rec = thefts.get(ent);
  if (rec?.hotwired) {
    notify(p, 'yellow', 'Diebstahl', 'Der Motor ist schon kurzgeschlossen.');
    return true;
  }
  if (working.has(ent)) {
    notify(p, 'red', 'Diebstahl', 'An diesem Fahrzeug macht sich schon jemand zu schaffen.');
    return true;
  }
  if (t.kind === 'player' && policeMissing(p)) return true;
  if (!canStartUse(c)) return true;
  const v = t.vehicle;
  // auch ohne Aufbrechen möglich (unverschlossen abgestellt bzw. NPC-Wagen übernommen) – dann zählt es ab jetzt als Diebstahl
  // Gesamtprüfung 13.12.2026: ein hier neu angelegter Eintrag gilt erst nach erfolgreichem Kurzschließen als geöffnet und
  // wird bei Fehlschlag/Abbruch wieder entfernt (wie dropUnopened beim Aufbrechen). Vorher blieb opened = true stehen:
  // isStolenVehicle meldete das Auto als gestohlen (Abschleppgebühr entfiel, Auto wurde nach abandonMin abgeschlossen).
  const fresh = !rec;
  const record: TheftRecord = rec ?? { entity: ent, kind: t.kind, vehId: v?.id ?? 0, thiefCharacterId: c.characterId, opened: false, hotwired: false, alarmed: false, emptySince: null };
  thefts.set(ent, record);
  const dropFresh = () => {
    if (fresh && !record.hotwired && thefts.get(ent) === record) thefts.delete(ent);
  };
  if (v) raiseAlarm(record, v);
  working.add(ent);
  const secs = t.kind === 'player' ? S.playerHotwireSec.get() : S.npcHotwireSec.get();
  startTimedUse(c, ITEM_LOCKPICK, {
    dict: 'veh@std@ds@base',
    anim: 'hotwire',
    ms: secs * 1000,
    freeze: false,
    done: () => {
      working.delete(ent);
      finish(c);
      if (!DoesEntityExist(ent) || GetPedInVehicleSeat(ent, -1) !== p.ped || !c.inv.hasItem(ITEM_LOCKPICK)) return dropFresh();
      if (v && !stillSpawned(v)) return dropFresh();
      const r = roll(random);
      if (r.lost) c.inv.takeItem(ITEM_LOCKPICK, 1);
      if (r.failed) {
        dropFresh();
        notify(p, 'red', 'Diebstahl', r.lost ? 'Ein Funke – der Dietrich ist hin!' : 'Die Kabel wollen nicht – versuch es nochmal.');
        return;
      }
      record.hotwired = true;
      record.opened = true; // Gesamtprüfung 13.12.2026: erst jetzt (neu angelegter Eintrag)
      record.thiefCharacterId = c.characterId;
      record.emptySince = null;
      if (v) v.setEngine(true, false);
      else Entity(ent).state.set('engine', true, true);
      p.triggerEvent('vehicleGui_changeMotor', true);
      notify(p, 'green', 'Diebstahl', `Der Motor läuft${r.lost ? ' – der Dietrich ist dabei kaputtgegangen' : ''}!`);
    },
    onCancel: () => {
      working.delete(ent);
      finish(c);
      dropFresh(); // Gesamtprüfung 13.12.2026
    },
  });
  notify(p, 'yellow', 'Diebstahl', 'Du fummelst an den Kabeln unter dem Lenkrad …');
  return true;
}

/**
 * Dietrich-Benutzung abfangen (inventory/use/registry.ts). Im Fahrzeug immer hier (Kurzschließen), zu Fuß nur ohne Tür-/
 * Fessel-Ziel und mit Fahrzeug in Reichweite – sonst läuft das bisherige Verhalten aus world/doors.ts.
 */
export function interceptLockpick(p: IvPlayer, c: Character): boolean {
  if (GetVehiclePedIsIn(p.ped, false) !== 0) {
    if (!startHotwire(p, c)) notify(p, 'red', 'Inventar', 'Das geht hier nicht.');
    return true;
  }
  if (lockpickHasDoorOrCuffTarget(p, c)) return false;
  return startBreakIn(p, c);
}

/* ---------- Hehler ---------- */
const dayKey = (now: number) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
export function salesToday(characterId: number, now = Date.now()): number {
  const x = dailySales.get(characterId);
  return x && x.day === dayKey(now) ? x.count : 0;
}
/** Restzeit bis zum nächsten Verkauf (ms, 0 = frei) */
export function fenceCooldownLeft(characterId: number, now = Date.now()): number {
  if (quickTest()) return 0;
  const last = lastSale.get(characterId);
  if (last === undefined) return 0;
  return Math.max(0, last + S.fenceCooldownMin.get() * 60_000 - now);
}

type FenceCheck = { ok: true; entity: number; price: number; cls: TheftClass; name: string } | { ok: false; reason: string };

/** Alles, was für einen Verkauf gelten muss – beim Öffnen und erneut beim Bestätigen */
export async function checkFenceSale(p: IvPlayer, c: Character, now = Date.now()): Promise<FenceCheck> {
  if (!isGang(c.fractionId)) return { ok: false, reason: 'Der Typ mustert dich nur und schüttelt den Kopf.' };
  if (p.distanceTo(FENCE) > FENCE_RANGE + 1.5) return { ok: false, reason: 'Du bist zu weit weg.' };
  if (GetVehiclePedIsIn(p.ped, false) !== 0) return { ok: false, reason: 'Steig aus und sprich mit ihm.' };
  const mine = [...thefts.values()].filter((r) => r.thiefCharacterId === c.characterId && DoesEntityExist(r.entity) && Math.hypot(...diff(coordsOf(r.entity), FENCE)) <= FENCE_VEHICLE_RANGE);
  if (mine.some((r) => r.kind === 'player') && !mine.some((r) => r.kind === 'npc' && r.hotwired)) return { ok: false, reason: 'Zugelassene Wagen fasse ich nicht an – viel zu heiß.' };
  const rec = mine.find((r) => r.kind === 'npc' && r.hotwired);
  if (!rec) return { ok: false, reason: 'Bring mir erst einen kurzgeschlossenen Wagen hierher.' };
  if (!isNpcVehicle(rec.entity)) return { ok: false, reason: 'Mit dem Wagen kann ich nichts anfangen.' };
  if (GetPedInVehicleSeat(rec.entity, -1) !== 0 || GetPedInVehicleSeat(rec.entity, 0) !== 0) return { ok: false, reason: 'Erst mal alle raus aus dem Wagen.' };
  const left = fenceCooldownLeft(c.characterId, now);
  if (left > 0) return { ok: false, reason: `Komm in ${Math.ceil(left / 60_000)} Minuten wieder – nicht so auffällig.` };
  if (salesToday(c.characterId, now) >= S.fenceDailyLimit.get()) return { ok: false, reason: 'Für heute reicht es mir mit dir.' };
  const entry = (await loadCatalog()).get(GetEntityModel(rec.entity) >>> 0);
  const cls = entry ? classOfPrice(entry.price) : null;
  if (!entry || !cls) return { ok: false, reason: 'Für so eine Kiste zahle ich nichts.' };
  return { ok: true, entity: rec.entity, price: payoutFor(cls), cls, name: entry.name };
}
const diff = (a: Vec3, b: Vec3): [number, number, number] => [a.x - b.x, a.y - b.y, a.z - b.z];

export async function openFence(p: IvPlayer, c: Character): Promise<void> {
  const chk = await checkFenceSale(p, c);
  if (!chk.ok) {
    notify(p, 'red', 'Hehler', chk.reason);
    return;
  }
  fenceOffers.set(c.characterId, { entity: chk.entity, price: chk.price, expires: Date.now() + FENCE_MENU_TTL });
  expectCallback(p, 'theft_fence_sell', FENCE_MENU_TTL);
  p.triggerEvent(
    'window_show',
    'NativeUI',
    JSON.stringify({
      windowTitle: 'Hehler',
      options: [
        { id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' },
        { id: 1, title: `${chk.name} verkaufen – $${chk.price}`, description: `${CLASS_NAMES[chk.cls]} · der Wagen verschwindet`, function: 'theft_fence_sell' },
      ],
    }),
  );
}

export async function sellToFence(p: IvPlayer, c: Character, now = Date.now()): Promise<boolean> {
  const offer = fenceOffers.get(c.characterId);
  fenceOffers.delete(c.characterId);
  p.triggerEvent('window_close', 'NativeUI');
  if (!offer || offer.expires < now) return false;
  if (selling.has(c.characterId) || selling.has(offer.entity)) return false;
  selling.add(c.characterId);
  selling.add(offer.entity);
  try {
    const chk = await checkFenceSale(p, c, now);
    if (!chk.ok) {
      notify(p, 'red', 'Hehler', chk.reason);
      return false;
    }
    if (chk.entity !== offer.entity || chk.price !== offer.price) {
      notify(p, 'red', 'Hehler', 'Moment – das ist nicht der Wagen, über den wir geredet haben.');
      return false;
    }
    // Fahrzeug zuerst entfernen, dann zahlen (kein zweiter Verkauf desselben Wagens)
    thefts.delete(chk.entity);
    if (DoesEntityExist(chk.entity)) DeleteEntity(chk.entity);
    lastSale.set(c.characterId, now);
    dailySales.set(c.characterId, { day: dayKey(now), count: salesToday(c.characterId, now) + 1 });
    c.handTransaction('Hehler: Fahrzeug verkauft', chk.price);
    notify(p, 'green', 'Hehler', `Gutes Geschäft. Hier sind deine $${chk.price}.`);
    log.info(`Charakter ${c.characterId} verkauft NPC-Fahrzeug (${chk.name}, Klasse ${chk.cls}) für ${chk.price} $`);
    return true;
  } finally {
    selling.delete(c.characterId);
    selling.delete(offer.entity);
  }
}

/**
 * 12.12.2026: echter Zugang (Eigentümer, Schlüssel, Business-Schlüssel) – ohne die Fraktionsregel, die bei Firmenwagen
 * (Besitzer 0, Fraktion 0) jedem Zivilisten Zugriff gäbe.
 */
function holdsKey(o: Character, v: IvVehicle): boolean {
  const a = canUseInside(o, v);
  return a === 'owner' || a === 'key' || a === 'business';
}

/** 12.12.2026: Eigentümer/Schlüsselinhaber schließt per L ab/auf → Diebstahl beendet (vehicles/index.ts lockKey) */
export function theftRecoveredBy(c: Character, v: IvVehicle): void {
  const rec = thefts.get(v.entity);
  if (rec && rec.kind === 'player' && rec.vehId === v.id && holdsKey(c, v)) thefts.delete(v.entity);
}

/** 13.12.2026: Spielerfahrzeug gilt als gestohlen, sobald das Schloss offen bzw. der Motor kurzgeschlossen ist */
export function isStolenVehicle(v: IvVehicle): boolean {
  const rec = thefts.get(v.entity);
  return !!rec && rec.kind === 'player' && rec.vehId === v.id && (rec.opened || rec.hotwired);
}

const seatsEmpty = (ent: number) => [-1, 0, 1, 2].every((seat) => !GetPedInVehicleSeat(ent, seat));

/** 12.12.2026: Hehler-Cooldowns, Tageszähler, Alarm-Sperren und Angebote ohne Wirkung mehr entfernen */
function cleanupMaps(now: number): void {
  const cooldown = S.fenceCooldownMin.get() * 60_000;
  for (const [id, last] of lastSale) if (now - last >= cooldown) lastSale.delete(id);
  const today = dayKey(now);
  for (const [id, x] of dailySales) if (x.day !== today) dailySales.delete(id);
  for (const [ent, until] of alarmUntil) if (until <= now) alarmUntil.delete(ent);
  for (const [id, o] of fenceOffers) if (o.expires < now) fenceOffers.delete(id);
  for (const [id, x] of openCalls) if (!isOpen(x)) openCalls.delete(id); // 13.12.2026: abgeschlossene Notrufe
}

/* ---------- Verlassene Spieler- und NPC-Fahrzeuge ---------- */
export async function theftTick(now = Date.now()): Promise<void> {
  cleanupMaps(now);
  for (const [ent, rec] of thefts) {
    if (!DoesEntityExist(ent)) {
      thefts.delete(ent);
      continue;
    }
    if (working.has(ent)) continue; // gerade jemand am Aufbrechen/Kurzschließen
    if (rec.kind === 'npc') {
      // 12.12.2026: OrphanMode 2 hält den Wagen fest – verlassen nach Einstellung löschen, Eintrag entfernen
      if (!seatsEmpty(ent)) {
        rec.emptySince = null;
        continue;
      }
      rec.emptySince ??= now;
      if (now - rec.emptySince < S.npcCleanupMin.get() * 60_000) continue;
      thefts.delete(ent);
      spawnedTargets.delete(ent);
      if (DoesEntityExist(ent) && seatsEmpty(ent)) DeleteEntity(ent);
      continue;
    }
    const v = vehicleById(rec.vehId);
    if (!v || v.entity !== ent || !stillSpawned(v)) {
      thefts.delete(ent);
      continue;
    }
    const driverPed = GetPedInVehicleSeat(ent, -1);
    if (driverPed) {
      const driver = [...characters.values()].find((o) => o.loaded && o.player.ped === driverPed);
      // Eigentümer/Schlüsselinhaber sitzt wieder drin: zurückgeholt
      if (driver && holdsKey(driver, v)) {
        thefts.delete(ent);
        continue;
      }
      rec.emptySince = null;
      continue;
    }
    // 12.12.2026: Eigentümer/Schlüsselinhaber steht am (leeren) Fahrzeug → zurückgeholt
    const at = coordsOf(ent);
    if ([...characters.values()].some((o) => o.loaded && holdsKey(o, v) && o.player.distanceTo(at) <= RECOVER_RANGE)) {
      thefts.delete(ent);
      continue;
    }
    rec.emptySince ??= now;
    if (now - rec.emptySince < S.abandonMin.get() * 60_000) continue;
    thefts.delete(ent);
    if (!rec.opened) continue; // 12.12.2026: nie geöffnet – nichts zurückzusetzen
    if (!rec.hotwired) {
      // nur aufgebrochen, nicht weggefahren: wieder abschließen statt abschleppen
      v.setLocked(true, false);
      continue;
    }
    if (await impoundVehicle(v, true)) {
      log.info(`Gestohlenes Fahrzeug ${v.id} verlassen – in die Verwahrstelle`);
      for (const o of characters.values()) {
        if (o.loaded && o.characterId === v.ownerCharacterId) notify(o.player, 'yellow', 'Verwahrstelle', `Dein gestohlenes Fahrzeug ${v.displayName} (${v.plate}) wurde sichergestellt und steht in der Verwahrstelle – die Abholung ist für dich kostenlos.`, 30);
      }
    }
  }
}

export function registerVehicleTheft(): void {
  interceptItemUse(ITEM_LOCKPICK, (p, c) => interceptLockpick(p, c));
  // 13.12.2026: Verwahrstelle erkennt gestohlene Spielerfahrzeuge (Abschleppdienst während des Diebstahls → gebührenfrei)
  setStolenCheck(isStolenVehicle);
  // 13.12.2026: Katalog vorladen – die Aufbrechdauer von NPC-Fahrzeugen hängt am Katalogpreis
  void loadCatalog().catch((e) => log.error('Fahrzeugkatalog laden', e));
  createWorldPed(GetHashKey(FENCE.ped), FENCE, FENCE.heading, 'Fahrzeugdiebstahl');
  onPressE('theftFence', async (p, c) => {
    if (p.distanceTo(FENCE) > FENCE_RANGE) return false;
    await openFence(p, c);
    return true;
  });
  onClient(
    'theft_fence_sell',
    [],
    async (p) => {
      const c = characterOf(p);
      if (c) await sellToFence(p, c);
    },
    { requireExpectation: true },
  );
  every('vehicleTheft', TICK_MS, () => theftTick());
  hooks.playerLeaving.add('vehicleTheft', (p) => {
    const c = characterOf(p);
    if (c) fenceOffers.delete(c.characterId);
  });
}

/** Für Tests */
export function resetTheft(): void {
  thefts.clear();
  spawnedTargets.clear();
  working.clear();
  lastSale.clear();
  dailySales.clear();
  selling.clear();
  fenceOffers.clear();
  alarmUntil.clear();
  openCalls.clear();
  catalog = null;
  catalogLoading = null;
  stateHashes = null;
}
