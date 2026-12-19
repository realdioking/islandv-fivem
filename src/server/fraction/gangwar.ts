import { trackEntity } from '../core/entity-registry';
import { characters, type Character } from '../character/character';
import { loadConfig } from '../core/config';
import type { Queryable } from '../core/db';
import { sendWebhook } from '../core/discord';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { every } from '../core/timers';
import { allShops, fracFightAllowed, saveShopLastFight, saveShopOwner, setShopBlipColor, shopById, type Shop } from '../economy/shop';
import { onPressF10 } from '../keypress/press-f10';
import { spawnType } from '../vehicles/model-type';
import { weaponHash } from '../weapons/hashes';
import { allowTemporaryWeapon, gangwar as weaponGangwar } from '../weapons/index';
import { firstInteractionOf, fractionById, isInGangwar, memberAmount, setEnterGangwarAction } from './core';
import { allDealers, dealerById, dealerCountOf, dealerServes, neutralizeDealer, setLastAttack, takeOverDealer, type Dealer } from './drug-dealer';
import { isClosed } from './dealer-closure';
import { logService } from './service-log';
import { Fraction, isGang } from '../../shared/fractions';
import { effectiveMinRank, memberRight } from './member-rights';
import { R_GANG_DEALER, R_GANG_SHOP, R_RAID } from './gameplay-rights';
import { distance3 as d3 } from '../../shared/math';
import { defineSetting } from '../core/server-settings';
import { MINUTES_MS, MINUTES_S, quickTest, scaledSetting, tune, tunedSetting } from '../core/tuning';

/**
 * FRA-02 Paket d: Gangwar – Dealer-Erpressung und Laden-Schutzgeld (RemoteEvent/Keypress/PressF10Event.cs,
 * Handler/Drugs/CocainProtectionMoneyHandler.cs, Handler/Shop/ShopProtectionMoneyHandler.cs,
 * Handler/Shop/ShopFightLocationHandler.cs, Load/LoadShop.loadShopFightLoctaion, Load/SaveThreads.startFractionFight/
 * startDealerFight, NativeUIGeneralEvent.nativeUI_enterGangwar). Spezifikation: docs/specs/FRA-02d-gangwar.md.
 *
 * - F10 als Gangmitglied (Fraktion 11–50, bis 19.12.2026 11–40) ab Rang 10 an einem fremden Dealer bzw. Laden mit Schutzgeld-Fraktion.
 * - Dealer: 26 min, davon 6 min Vorbereitung; ab 2 Anwesenden in 50 m +1 Punkt/s. Kein Beitritt, keine Dimension.
 * - Schutzgeld: Kampf an einem zufälligen Gangwar-Ort in eigener Dimension, 25 min, davon 5 min Vorbereitung
 *   (12.12.2026: bevorzugt Orte, deren Gebiet neutral ist oder einer Kampfpartei gehört – pickFightLocation).
 *   Beitritt über das Fraktionsmenü (nur wer beim Start online war): Teleport, 100 HP, Gusenberg/Advanced Rifle/
 *   Combat Pistol mit je 9000 Schuss, Schafter6 in Fraktionsfarbe. Ab 3 Teilnehmern in der Zone +1 Punkt/s.
 * - Phase 3 (ADR-026): Razzia – SAPD/FIB im Dienst ab RAID_MIN_RANK starten mit F10 an einem Händler mit Besitzer
 *   einen Kampf wie die Erpressung (Beamte beider Behörden zählen zusammen; seit 15.12.2026 auch Army im
 *   Dienst und GOV im Special Duty – Mindestzahl, Wertung, Meldungen; starten dürfen weiterhin nur SAPD/FIB).
 *   Gewinnt der Staat, wird der Händler
 *   neutral, verliert seine Heat und ist einige Stunden geschlossen. Neutrale, offene Händler übernimmt eine Gang
 *   per F10 direkt (Erpressung ohne Kampf, gleiche Grenzen wie beim Angriff).
 * - Ende: Verteidiger behält bei Gleichstand. Beide Fraktionen 3 h ohne Angriff/Verteidigung.
 *   Laden: Blip in Gewinnerfarbe, lastFight, Besitz (nicht auf dem Testserver). Dealer: Besitz und lastFight.
 *
 * Abweichungen (Fehler im Bestand, siehe KNOWN_ISSUES BUG-103 ff.):
 * - Dealer-Ende setzte inGangwar der Angreifer nie zurück; Gleichstand: Texte/Blip passen jetzt zum Besitz (>=).
 * - Kampf-ID = Anzahl+1 kollidierte; Ort `Next(1, Count)` ließ den letzten aus; ohne Ort blieben beide Fraktionen
 *   dauerhaft „im Gangwar“. Port: freie ID, Ort aus allen gültigen (nicht 0/0/0), ohne Ort kein Start.
 * - Kampfende traf alle Online-Mitglieder (Waffen-Reset, Teleport-Ausnahme); jetzt nur die Teilnehmer.
 *   Rückkehrpunkt wie beim Tod der erste Fraktionspunkt (Bestand: Ende letzter, Tod erster).
 * - Zählung nur in der Kampf-Dimension (Dealer: Dimension 0), Beitritt nicht tot/gefesselt/im Admindienst und nur
 *   noch als Mitglied der Fraktion. Sperre 3/5 Tage endet ohne Neustart.
 * - Fahrzeuge in der Zone werden einmal nach 5 s gelöscht (Bestand: jede Sekunde neu geplant).
 */
const log = createLogger('gangwar');

/** Standardwerte – live über die Einstellungen unten (13.12.2026, Kategorie „Fraktionen“) */
export const SHOP_FIGHT_SECONDS = 25 * 60;
export const DEALER_FIGHT_SECONDS = 26 * 60;
export const SCORING_FROM = 1200;
export const DEALER_DISTANCE = 50;
const CATEGORY = 'Fraktionen';
const shopFightSeconds = scaledSetting('gangwar.shopFightMinutes', 'Gangwar Schutzgeld: Kampfdauer gesamt', CATEGORY, MINUTES_S, SHOP_FIGHT_SECONDS, { min: 5, max: 120 }, 'inkl. Vorbereitung (Gesamt − Wertungszeit)');
const dealerFightSeconds = scaledSetting('gangwar.dealerFightMinutes', 'Gangwar Dealer/Razzia: Kampfdauer gesamt', CATEGORY, MINUTES_S, DEALER_FIGHT_SECONDS, { min: 5, max: 120 }, 'inkl. Vorbereitung (Gesamt − Wertungszeit)');
const scoringFrom = scaledSetting('gangwar.scoringMinutes', 'Gangwar: Wertungszeit (Punkte) am Kampfende', CATEGORY, MINUTES_S, SCORING_FROM, { min: 1, max: 120 }, 'Punkte erst, wenn die Restzeit darunter liegt');
const S = {
  dealerDistance: defineSetting({ key: 'gangwar.dealerDistance', label: 'Gangwar Dealer/Razzia: Wertungsradius um den Händler (m)', category: CATEGORY, type: 'int', default: DEALER_DISTANCE, min: 10, max: 500 }),
  shopPresence: defineSetting({ key: 'gangwar.shopPresence', label: 'Gangwar Schutzgeld: Anwesende je Seite für einen Punkt (min.)', category: CATEGORY, type: 'int', default: 3, min: 1, max: 30 }),
  dealerPresence: defineSetting({ key: 'gangwar.dealerPresence', label: 'Gangwar Dealer/Razzia: Anwesende je Seite für einen Punkt (min.)', category: CATEGORY, type: 'int', default: 2, min: 1, max: 30 }),
  maxDealers: defineSetting({ key: 'gangwar.maxDealersPerFraction', label: 'Händler im Besitz je Gang (max.)', category: CATEGORY, type: 'int', default: 3, min: 0, max: 50 }),
  dealerProtectionDays: defineSetting({ key: 'gangwar.dealerProtectionDays', label: 'Dealer nach einem Kampf geschützt (Tage)', category: CATEGORY, hint: 'gilt für Kämpfe seit dem Serverstart; ältere aus der DB werden beim Start bewertet', type: 'int', default: 5, min: 0, max: 60 }),
  fightAmmo: defineSetting({ key: 'gangwar.fightAmmo', label: 'Gangwar Schutzgeld: Munition je Kampfwaffe', category: CATEGORY, type: 'int', default: 9000, min: 1, max: 9999 }),
  minDefenders: defineSetting({ key: 'gangwar.minMembersOnline', label: 'Gangwar: Mitglieder beider Seiten online (min.)', category: CATEGORY, type: 'int', default: 1, min: 0, max: 50 }),
  minRaidOfficers: defineSetting({ key: 'gangwar.raidMinOfficers', label: 'Razzia: Beamte (SAPD+FIB) im Dienst (min.)', category: CATEGORY, type: 'int', default: 4, min: 0, max: 50 }),
};
export const COOLDOWN_MS = tunedSetting('gangwar.cooldown', 'Gangwar: Cooldown (ms)', 'Fraktionen', MINUTES_MS, 180 * 60_000, 2 * 60_000, { min: 15, max: 1440 });
// im Schnellmodus (islandv_quicktest) entfallen die Mindestzahlen – in der Startliste aufführen
tune('Gangwar: Mitglieder beider Seiten online (min.)', 1, 0);
tune('Razzia: Beamte im Dienst online (min.)', 4, 0);
const minDefenders = (): number => (quickTest() ? 0 : S.minDefenders.get());
/** HEAT2 (14.12.2026): exportiert – auch für „Hehler hochnehmen“ (crime/fence-heat.ts), keine zweite Regel */
export const minRaidOfficers = (): number => (quickTest() ? 0 : S.minRaidOfficers.get());
export const GANGWAR_BUCKET_BASE = 800_000;
const START_RANGE = 2.5;
const FIGHT_WEAPONS = ['Gusenberg', 'AdvancedRifle', 'CombatPistol'] as const;
const VEHICLE_MODEL = 'schafter6';
const DAY = 86_400_000;
/** Vorgabe der Rangschwelle für Razzia/Hehler-Zugriff; FRAKRECHTE 16.12.2026: geprüft wird das Recht R_RAID (Vorgabe = dieser Wert) */
export const RAID_MIN_RANK = 5;
const POLICE: readonly number[] = [Fraction.SAPD, Fraction.FIB];
export const policeOnDuty = () => [...characters.values()].filter((c) => POLICE.includes(c.fractionId) && c.duty && !c.aduty && isConnected(c.player));
/**
 * RAZZIAARMY 15.12.2026 (Betreiber): Bei Razzia und Hehler-Zugriff zählt die Army wie SAPD/FIB als Mitglied im Dienst,
 * GOV (DOJ) nur im Special Duty – dann gehört sie eindeutig dazu.
 */
const RAID_DUTY_FRACTIONS: readonly number[] = [Fraction.SAPD, Fraction.FIB, Fraction.ARMY];
export const isRaidForce = (c: Pick<Character, 'fractionId' | 'duty' | 'specialduty' | 'aduty'>): boolean =>
  c.duty && !c.aduty && (RAID_DUTY_FRACTIONS.includes(c.fractionId) || (c.fractionId === Fraction.DOJ && c.specialduty));
/** Staatskräfte der Razzia: SAPD/FIB/Army im Dienst, GOV im Special Duty (Start bleibt SAPD/FIB vorbehalten) */
export const raidForces = () => [...characters.values()].filter((c) => isRaidForce(c) && isConnected(c.player));

export interface Spawn extends Vec3 {
  r: number;
}
export interface FightLocation {
  id: number;
  name: string;
  pos: Vec3;
  distance: number;
  attacker?: Spawn;
  defender?: Spawn;
  attackerVeh: Spawn[];
  defenderVeh: Spawn[];
}
export interface ShopFight {
  id: number;
  ownerId: number;
  attackerId: number;
  ownerPoints: number;
  attackerPoints: number;
  shopId: number;
  loc: FightLocation;
  restTime: number;
  vehicles: number[];
  /** Bestand: Namen aller online Mitglieder beim Start – hier Charakter-IDs */
  attackers: Set<number>;
  defenders: Set<number>;
}
export interface DealerFight {
  ownerId: number;
  attackerId: number;
  ownerPoints: number;
  attackerPoints: number;
  dealerId: number;
  pos: Vec3;
  restTime: number;
  /** Phase 3: Razzia des Staats (attackerId = Behörde des Startenden; es zählen SAPD und FIB im Dienst) */
  raid?: boolean;
}

const locations = new Map<number, FightLocation>();
export const shopFights = new Map<number, ShopFight>();
export const dealerFights = new Map<string, DealerFight>();
/** Laufzeit-Sperre der Dealer nach einem Kampf (Bestand: allowFight erst nach Neustart neu berechnet) */
const dealerFoughtAt = new Map<number, number>();

const n = (v: unknown, fb = 0) => (Number.isFinite(Number(v)) ? Number(v) : fb);
export const fightBucket = (id: number) => GANGWAR_BUCKET_BASE + id;
const members = (fractionId: number) => [...characters.values()].filter((c) => c.fractionId === fractionId && isConnected(c.player));
const fracName = (id: number) => fractionById(id)?.name ?? String(id);

/* ---------- Laden ---------- */

export async function loadGangwarLocations(q: Queryable): Promise<void> {
  locations.clear();
  const [locs, spawns, vehs] = await Promise.all([
    q.query('SELECT * FROM `gangwar_location`'),
    q.query('SELECT * FROM `gangwar_spawnloc`'),
    q.query('SELECT * FROM `gangwar_vehspawnloc`'),
  ]);
  const sp = (r: Record<string, unknown>): Spawn => ({ x: n(r.x), y: n(r.y), z: n(r.z), r: n(r.r) });
  for (const r of locs) {
    const id = n(r.id);
    const own = (rows: Record<string, unknown>[]) => rows.filter((x) => n(x.gangwarLocID) === id);
    const s = own(spawns);
    const v = own(vehs);
    const a = s.find((x) => n(x.first) === 1);
    const d = s.find((x) => n(x.first) === 0);
    locations.set(id, {
      id,
      name: String(r.name ?? ''),
      pos: { x: n(r.x), y: n(r.y), z: n(r.z) },
      distance: n(r.distance, 50),
      attacker: a ? sp(a) : undefined,
      defender: d ? sp(d) : undefined,
      attackerVeh: v.filter((x) => n(x.first) === 1).map(sp),
      defenderVeh: v.filter((x) => n(x.first) === 0).map(sp),
    });
  }
  log.info(`Gangwar-Orte geladen (${locations.size})`);
}

/** Bestand: Random.Next(1, Count) – hier alle Orte mit Koordinaten und beiden Spawns */
export function usableLocations(): FightLocation[] {
  return [...locations.values()].filter((l) => (l.pos.x !== 0 || l.pos.y !== 0 || l.pos.z !== 0) && l.attacker && l.defender);
}

/* ---------- Gemeinsames ---------- */

function startFlags(ownerId: number, attackerId: number): void {
  const owner = fractionById(ownerId);
  const attacker = fractionById(attackerId);
  if (owner) {
    owner.gangwarDefendCooldown = true;
    owner.inGangwar = true;
  }
  if (attacker) {
    attacker.gangwarAttackCooldown = true;
    attacker.inGangwar = true;
  }
}

function endFlags(ownerId: number, attackerId: number): void {
  const owner = fractionById(ownerId);
  const attacker = fractionById(attackerId);
  if (owner) {
    owner.inGangwar = false;
    setTimeout(() => (owner.gangwarDefendCooldown = false), COOLDOWN_MS());
  }
  if (attacker) {
    attacker.inGangwar = false;
    setTimeout(() => (attacker.gangwarAttackCooldown = false), COOLDOWN_MS());
  }
}

function discord(c: Character, text: string): void {
  const cfg = loadConfig();
  if (cfg.testServer) return;
  sendWebhook(cfg.webhooks.gangwar, `${c.firstname} ${c.lastname}(${c.player.accountName ?? ''})`, { title: 'Information', description: text, color: '14177041' });
}

/** gangwarData – nach den Punkten dieses Ticks (Bestand: vorher, Anzeige 1 s hinterher) */
const pointsJson = (attackerPoints: number, ownerPoints: number, restTime: number) =>
  JSON.stringify({ attackerpoint: attackerPoints, defenderpoint: ownerPoints, restTime });

/** 12:30–12:59 */
const lunchLock = (now: Date) => now.getHours() === 12 && now.getMinutes() >= 30;

export function dealerAllowFight(d: Dealer, now = Date.now()): boolean {
  const at = dealerFoughtAt.get(d.id);
  if (at !== undefined) return now >= at + S.dealerProtectionDays.get() * DAY;
  return d.allowFight;
}

/* ---------- F10 Dealer ---------- */

export function pressF10Dealer(p: IvPlayer, c: Character, now = new Date()): boolean {
  // FRAKRECHTE 16.12.2026: Rang 10 → Recht „Dealer erpressen/angreifen“ (Vorgabe Rang 10)
  if (!isGang(c.fractionId) || !memberRight(c, R_GANG_DEALER)) return false;
  for (const d of allDealers()) {
    if (d.owningFractionId === -1) continue;
    if (d3(p.position, d.pos) >= START_RANGE) continue;
    const red = (t: string) => notify(p, 'red', 'Erpressung', t);
    if (d.owningFractionId === 0) {
      extortNeutral(c, d, now);
      return true;
    }
    // 19.12.2026 (Betreiber): Bad-Fraktionen (11–30) kämpfen nur um Drogen-Dealer, Waffenfraktionen (31–50) nur um den
    // Waffendealer – vorher konnten Bad-Fraktionen auch den Waffendealer angreifen
    if (!dealerServes(d, c.fractionId)) {
      red('Um diesen Dealer kämpft ihr nicht – Bad-Fraktionen um Drogen-Dealer, Waffenfraktionen um den Waffendealer.');
      return true;
    }
    if (dealerCountOf(c.fractionId) >= S.maxDealers.get()) red('Du kannst nicht mehr besitzen!');
    else if (lunchLock(now)) red('Der Dealer kann derzeit nicht erpresst werden!');
    else if (d.owningFractionId === c.fractionId) red('Der Dealer gehört euch bereits!');
    else if (!dealerAllowFight(d, now.getTime())) red('Der Dealer kann noch nicht erpresst werden!');
    else if (fractionById(d.owningFractionId)?.gangwarDefendCooldown) red('Die Gegenpartei kann derzeit nicht angegriffen werden!');
    else if (fractionById(c.fractionId)?.gangwarAttackCooldown) red('Ihr könnt gerade nicht angreifen!');
    else if (memberAmount(d.owningFractionId) < minDefenders() || memberAmount(c.fractionId) < minDefenders()) red('Nicht genügend Verteidiger vor Ort!');
    else if (isInGangwar(d.owningFractionId) || isInGangwar(c.fractionId)) red('Es wird bereits um den Dealer gekämpft!');
    else startDealerFight(c, d, now);
    return true;
  }
  return false;
}

/** Phase 3: neutralen Händler erpressen – ohne Kampf, gehört danach direkt der Fraktion */
export function extortNeutral(c: Character, d: Dealer, now = new Date()): boolean {
  const red = (t: string) => {
    notify(c.player, 'red', 'Erpressung', t);
    return false;
  };
  if (d.owningFractionId !== 0) return red('Der Dealer gehört schon jemandem!');
  // gleiche Gruppen wie beim Zugang: Waffenhändler nur Fraktionen ab 31, alle anderen nur 11–30
  if (!dealerServes(d, c.fractionId)) return red('Mit euch macht dieser Dealer keine Geschäfte!');
  if (isClosed(d.id, now.getTime())) return red('Der Dealer hat nach einer Razzia dicht gemacht!');
  if (dealerCountOf(c.fractionId) >= S.maxDealers.get()) return red('Du kannst nicht mehr besitzen!');
  if (lunchLock(now)) return red('Der Dealer kann derzeit nicht erpresst werden!');
  if (isInGangwar(c.fractionId)) return red('Ihr seid gerade in einem Kampf!');
  void takeOverDealer(d, c.fractionId, now).catch((e) => log.error(`Dealer ${d.id} übernehmen`, e));
  dealerFoughtAt.set(d.id, now.getTime());
  for (const m of members(c.fractionId)) notify(m.player, 'green', 'Erpressung', 'Der Dealer zahlt ab jetzt Schutzgeld an euch!', 15);
  discord(c, ` Erpressung: ${fracName(c.fractionId)} übernimmt den neutralen Dealer ${d.id}`);
  logService(c, 'territory_dealer', 'neutraler Dealer, ohne Kampf', `Dealer ${d.id}`); // ORGACT 14.12.2026: Protokoll der Gang-Leitung
  log.info(`Dealer ${d.id}: neutral → ${c.fractionId}`);
  return true;
}

/* ---------- F10 Razzia (Staat) ---------- */

export function pressF10Raid(p: IvPlayer, c: Character, now = new Date()): boolean {
  if (!POLICE.includes(c.fractionId) || !c.duty) return false;
  for (const d of allDealers()) {
    if (d3(p.position, d.pos) >= START_RANGE) continue;
    const red = (t: string) => notify(p, 'red', 'Razzia', t);
    // FRAKRECHTE 16.12.2026: Rangschwelle → Recht „Razzia/Zugriff anordnen“ (Vorgabe RAID_MIN_RANK)
    if (!memberRight(c, R_RAID)) red(`Eine Razzia darf erst ab Rang ${effectiveMinRank(c.fractionId, R_RAID)} angeordnet werden!`);
    else if (d.owningFractionId <= 0) red('Dieser Dealer arbeitet für niemanden – hier gibt es nichts zu zerschlagen.');
    else if ([...dealerFights.values()].some((f) => f.dealerId === d.id)) red('Um diesen Dealer wird bereits gekämpft!');
    else if (isInGangwar(d.owningFractionId)) red('Die Besitzer sind gerade in einem anderen Kampf!');
    else if (raidForces().length < minRaidOfficers()) red(`Für eine Razzia müssen mindestens ${minRaidOfficers()} Beamte im Dienst sein (SAPD/FIB/Army, GOV im Special Duty)!`);
    else if (memberAmount(d.owningFractionId) < minDefenders()) red('Von den Besitzern ist niemand da!');
    else startRaid(c, d, now);
    return true;
  }
  return false;
}

function startRaid(c: Character, d: Dealer, now: Date): void {
  const ownerId = d.owningFractionId;
  const owner = fractionById(ownerId);
  if (owner) owner.inGangwar = true;
  const key = `${ownerId}-raid-${d.id}`;
  dealerFights.set(key, { ownerId, attackerId: c.fractionId, ownerPoints: 0, attackerPoints: 0, dealerId: d.id, pos: d.pos, restTime: dealerFightSeconds(), raid: true });
  for (const m of [...members(ownerId), ...raidForces()]) {
    m.player.triggerEvent('player_blips', d.pos.x, d.pos.y, 'Razzia', 0);
    notify(m.player, 'red', 'Razzia', isRaidForce(m) ? 'Eine Razzia am Dealer wurde angeordnet!' : 'Der Staat führt eine Razzia an eurem Dealer durch – verteidigt ihn!', 15);
  }
  discord(c, ` Razzia: ${fracName(c.fractionId)} stürmt den Dealer von ${fracName(ownerId)}`);
  log.info(`Razzia Dealer ${d.id}: ${c.fractionId} gegen ${ownerId} (${now.toISOString()})`);
}

function startDealerFight(c: Character, d: Dealer, now: Date): void {
  const ownerId = d.owningFractionId;
  const attackerId = c.fractionId;
  startFlags(ownerId, attackerId);
  // Bestand: Schlüssel int("{owner}{attacker}") – hier als Text (kein Überlauf)
  const key = `${ownerId}-${attackerId}-${d.id}`;
  dealerFights.set(key, { ownerId, attackerId, ownerPoints: 0, attackerPoints: 0, dealerId: d.id, pos: d.pos, restTime: dealerFightSeconds() });
  notify(c.player, 'yellow', 'Erpressung', 'Du hast den Dealer gestartet!');
  for (const m of [...members(ownerId), ...members(attackerId)]) {
    m.player.triggerEvent('player_blips', d.pos.x, d.pos.y, 'Dealer Erpressung', 0);
    notify(m.player, 'green', 'Erpressung', 'Der Kampf um den Dealer wurde gestartet!');
  }
  dealerFoughtAt.set(d.id, now.getTime());
  discord(c, ` Gangwar: ${fracName(attackerId)} greift den Dealer von ${fracName(ownerId)} an`);
  logService(c, 'gangwar_start', `Dealer-Kampf gegen ${fracName(ownerId)}`, `Dealer ${d.id}`); // ORGACT 14.12.2026
  log.info(`Dealer-Erpressung ${d.id}: ${attackerId} greift ${ownerId} an`);
}

/* ---------- F10 Laden ---------- */

export async function pressF10Shop(p: IvPlayer, c: Character, now = new Date(), random: () => number = Math.random, delayMs = 1000): Promise<boolean> {
  // FRAKRECHTE 16.12.2026: Rang 10 → Recht „Schutzgeld von Läden fordern“ (Vorgabe Rang 10)
  if (!isGang(c.fractionId) || !memberRight(c, R_GANG_SHOP)) return false;
  for (const s of allShops()) {
    if (s.owningFrac === 0) continue;
    if (d3(p.position, s) >= START_RANGE) continue;
    const red = (t: string) => notify(p, 'red', 'Schutzgeld', t);
    const owner = fractionById(s.owningFrac);
    const mine = fractionById(c.fractionId);
    if (!loadConfig().testServer && lunchLock(now)) red('Der Ladenbesitzer macht gerade zu!');
    else if (s.owningFrac === c.fractionId) red('Du kannst bei deinem eigenen Laden kein Schutzgeld einfordern!');
    else if (!fracFightAllowed(s, now)) red('Du kannst derzeit kein Schutzgeld einfordern!');
    else if (!owner) return true;
    else if (owner.gangwarDefendCooldown) red('Der Ladenbesitzer der Partei kann nicht angegriffen werden!');
    else if (mine?.gangwarAttackCooldown) red('Ihr könnt derzeit keinen Laden angreifen!');
    else {
      await new Promise((r) => setTimeout(r, delayMs));
      if (!isConnected(p)) return true;
      if (memberAmount(s.owningFrac) < minDefenders() || memberAmount(c.fractionId) < minDefenders()) red('Nicht genügend Verteidiger vor Ort!');
      else if (isInGangwar(s.owningFrac) || isInGangwar(c.fractionId)) red('Es wird derzeit schon Schutzgeld erpresst!');
      else startShopFight(c, s, now, random);
    }
    return true;
  }
  return false;
}

function freeFightId(): number {
  let id = 1;
  while (shopFights.has(id)) id++;
  return id;
}

/**
 * Gebietsbesitz je Gangwar-Ort (0 = neutral). Wird von fraction/territories.ts gesetzt (Setter statt Import, damit
 * gangwar.ts nicht von territories.ts abhängt – kein Zyklus). Ohne Gebietsmodul sind alle Orte neutral.
 */
let locationOwner: (locationId: number) => number = () => 0;
export function setLocationOwnerLookup(fn: (locationId: number) => number): void {
  locationOwner = fn;
}

/**
 * Kampfort zufällig wählen (Prüfung 12.12.2026): bevorzugt Orte, die neutral sind oder einer der beiden Kampfparteien
 * gehören – sonst würde ein Kampf Unbeteiligter das Gebiet einer dritten Gang berühren. Fallback: alle Orte.
 */
export function pickFightLocation(locs: FightLocation[], parties: readonly number[], random: () => number): FightLocation {
  const preferred = locs.filter((l) => {
    const owner = locationOwner(l.id);
    return owner <= 0 || parties.includes(owner);
  });
  const pool = preferred.length ? preferred : locs;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]!;
}

function startShopFight(c: Character, s: Shop, now: Date, random: () => number): void {
  const locs = usableLocations();
  if (locs.length === 0) {
    log.error('Kein gültiger Gangwar-Ort (gangwar_location/gangwar_spawnloc) – Schutzgeld-Kampf nicht gestartet');
    notify(c.player, 'red', 'Schutzgeld', 'Du kannst derzeit kein Schutzgeld einfordern!');
    return;
  }
  const ownerId = s.owningFrac;
  const attackerId = c.fractionId;
  const loc = pickFightLocation(locs, [ownerId, attackerId], random);
  startFlags(ownerId, attackerId);
  const id = freeFightId();
  const fight: ShopFight = {
    id,
    ownerId,
    attackerId,
    ownerPoints: 0,
    attackerPoints: 0,
    shopId: s.id,
    loc,
    restTime: shopFightSeconds(),
    vehicles: [],
    attackers: new Set(members(attackerId).map((m) => m.characterId)),
    defenders: new Set(members(ownerId).map((m) => m.characterId)),
  };
  shopFights.set(id, fight);
  notify(c.player, 'yellow', 'Schutzgeld', 'Du hast den Kampf um das Schutzgeld gestartet!');
  for (const m of [...members(ownerId), ...members(attackerId)]) {
    m.player.triggerEvent('player_blips', loc.pos.x, loc.pos.y, 'Schutzgeld', id);
    notify(m.player, 'green', 'Schutzgeld', 'Der Kampf um das Schutzgeld wurde gestartet!');
  }
  // fracFightAllowed = false bis 3 Tage nach Kampfende; während des Kampfes über lastFight = jetzt gesperrt
  s.lastFight = now;
  setShopBlipColor(s, 85);
  discord(c, ` Schutzgeld: ${fracName(attackerId)} greift den Shop von ${fracName(ownerId)} an`);
  logService(c, 'gangwar_start', `Schutzgeld-Kampf gegen ${fracName(ownerId)}`, `Laden ${s.id}`); // ORGACT 14.12.2026
  log.info(`Schutzgeld-Kampf ${id} um Laden ${s.id} am Ort ${loc.id}: ${attackerId} greift ${ownerId} an`);
}

/* ---------- Beitritt (nativeUI_enterGangwar) ---------- */

export function fightOf(c: Character): { fight: ShopFight; attacker: boolean } | undefined {
  for (const fight of shopFights.values()) {
    if (c.fractionId === fight.attackerId && fight.attackers.has(c.characterId)) return { fight, attacker: true };
    if (c.fractionId === fight.ownerId && fight.defenders.has(c.characterId)) return { fight, attacker: false };
  }
  return undefined;
}

export function enterGangwar(p: IvPlayer, c: Character): void {
  const found = c.fractionId >= 11 ? fightOf(c) : undefined;
  if (!found || c.dead || c.cuffed || c.aduty) {
    notify(p, 'red', 'Schutzgeld', 'Du kannst nicht beitreten!');
    return;
  }
  const { fight, attacker } = found;
  const spawn = attacker ? fight.loc.attacker! : fight.loc.defender!;
  p.position = spawn;
  p.heading = spawn.r;
  p.setHealth(100);
  p.triggerEvent('player_freeze', false);
  p.triggerEvent('window_close', 'NativeUI');
  p.dimension = fightBucket(fight.id);
  c.fracFight = true;
  notify(p, 'green', 'Schutzgeld!', 'Du verteidigst nun den Laden!');
  RemoveAllPedWeapons(p.ped, true);
  for (const w of FIGHT_WEAPONS) GiveWeaponToPed(p.ped, weaponHash(w), S.fightAmmo.get(), false, false);
  p.triggerEvent('gangwar_zone', fight.loc.pos.x, fight.loc.pos.y, fight.loc.pos.z, fight.loc.distance);
  spawnFightVehicles(fight, attacker);
}

function spawnFightVehicles(fight: ShopFight, attacker: boolean): void {
  const color = fractionById(attacker ? fight.attackerId : fight.ownerId)?.vehColor ?? 0;
  for (const sp of attacker ? fight.loc.attackerVeh : fight.loc.defenderVeh) {
    fight.vehicles = fight.vehicles.filter((v) => DoesEntityExist(v));
    const blocked = fight.vehicles.some((v) => {
      const [x, y, z] = GetEntityCoords(v);
      return d3({ x: x!, y: y!, z: z! }, sp) <= 3;
    });
    if (blocked) continue;
    const veh = trackEntity(CreateVehicleServerSetter(GetHashKey(VEHICLE_MODEL), spawnType(VEHICLE_MODEL, 0), sp.x, sp.y, sp.z, sp.r), 'vehicle', 'Gangwar');
    if (!veh) continue;
    SetEntityRoutingBucket(veh, fightBucket(fight.id));
    SetVehicleColours(veh, color, color);
    SetVehicleNumberPlateText(veh, '');
    fight.vehicles.push(veh);
  }
}

/* ---------- Takt ---------- */

const scheduledDelete = new Set<number>();

function sweepVehicles(fight: ShopFight): void {
  for (const v of fight.vehicles) {
    if (scheduledDelete.has(v) || !DoesEntityExist(v)) continue;
    const [x, y, z] = GetEntityCoords(v);
    if (d3({ x: x!, y: y!, z: z! }, fight.loc.pos) > fight.loc.distance + 5) continue;
    scheduledDelete.add(v);
    setTimeout(() => {
      scheduledDelete.delete(v);
      if (DoesEntityExist(v)) DeleteEntity(v);
    }, 5000);
  }
  fight.vehicles = fight.vehicles.filter((v) => !scheduledDelete.has(v));
}

/** Anwesende einer Seite: Abstand, lebend, nicht im Admindienst; Schutzgeld zusätzlich im Kampf und in der Dimension */
/** Phase 3 Razzia: Staatskräfte (SAPD/FIB/Army im Dienst, GOV im Special Duty) in Dimension 0 am Händler */
const presentPolice = (center: Vec3) => raidForces().filter((m) => !m.dead && m.player.dimension === 0 && d3(m.player.position, center) <= S.dealerDistance.get()).length;

function present(fractionId: number, center: Vec3, distance: number, bucket: number, needFight: boolean): number {
  return members(fractionId).filter(
    (m) => !m.dead && !m.aduty && (!needFight || m.fracFight) && m.player.dimension === bucket && d3(m.player.position, center) <= distance,
  ).length;
}

export async function tickShopFight(fight: ShopFight): Promise<void> {
  sweepVehicles(fight);
  if (fight.restTime > 0 && fight.restTime < scoringFrom()) {
    const bucket = fightBucket(fight.id);
    if (present(fight.ownerId, fight.loc.pos, fight.loc.distance, bucket, true) >= S.shopPresence.get()) fight.ownerPoints++;
    if (present(fight.attackerId, fight.loc.pos, fight.loc.distance, bucket, true) >= S.shopPresence.get()) fight.attackerPoints++;
  }
  if (fight.restTime <= 0) return endShopFight(fight);
  fight.restTime--;
  const json = pointsJson(fight.attackerPoints, fight.ownerPoints, fight.restTime);
  for (const m of [...members(fight.ownerId), ...members(fight.attackerId)]) m.player.triggerEvent('gangwar_setpoints', json);
}

export async function tickDealerFight(key: string, fight: DealerFight): Promise<void> {
  if (fight.restTime > 0 && fight.restTime < scoringFrom()) {
    if (present(fight.ownerId, fight.pos, S.dealerDistance.get(), 0, false) >= S.dealerPresence.get()) fight.ownerPoints++;
    const attackers = fight.raid ? presentPolice(fight.pos) : present(fight.attackerId, fight.pos, S.dealerDistance.get(), 0, false);
    if (attackers >= S.dealerPresence.get()) fight.attackerPoints++;
  }
  if (fight.restTime <= 0) return endDealerFight(key, fight);
  fight.restTime--;
  const json = pointsJson(fight.attackerPoints, fight.ownerPoints, fight.restTime);
  for (const m of [...members(fight.ownerId), ...(fight.raid ? raidForces() : members(fight.attackerId))]) m.player.triggerEvent('gangwar_setpoints', json);
}

/** Kampfende für alle Mitglieder: HUD und Blip weg, Teilnehmer zurück an den Fraktionspunkt mit eigenen Waffen */
function releaseMembers(ownerId: number, attackerId: number): void {
  for (const m of [...members(ownerId), ...members(attackerId)]) {
    const p = m.player;
    if (m.fracFight) {
      const back = firstInteractionOf(m.fractionId);
      if (back) p.position = back;
      p.dimension = 0;
      RemoveAllPedWeapons(p.ped, true);
      m.weapons.giveAll();
      void hooks.leaveInteriors.run(p);
    }
    p.triggerEvent('gangwar_invisible');
    p.triggerEvent('gangwar_zoneRemove');
    p.triggerEvent('player_destroyblips');
    m.fracFight = false;
  }
}

/**
 * Gang-Gebiete (fraction/territories.ts, 12.12.2026): Wer einen Schutzgeld-Kampf gewinnt, kontrolliert danach das
 * Gebiet um den Kampfort – nur mit Punkten und nur, wenn das Gebiet neutral ist oder einer Kampfpartei gehört (Regeln
 * in territories.handleShopFightEnd). Listener statt Import, damit gangwar.ts nicht von territories.ts abhängt (kein
 * Zyklus). Aufruf nach releaseMembers, nicht abgewartet (Fehler werden geloggt).
 */
type ShopFightEndListener = (fight: ShopFight, winnerId: number) => void | Promise<void>;
const shopFightEndListeners: ShopFightEndListener[] = [];
export function onShopFightEnd(fn: ShopFightEndListener): void {
  shopFightEndListeners.push(fn);
}

async function endShopFight(fight: ShopFight): Promise<void> {
  shopFights.delete(fight.id);
  const s = shopById(fight.shopId);
  endFlags(fight.ownerId, fight.attackerId);
  const defended = fight.ownerPoints >= fight.attackerPoints;
  const winner = defended ? fight.ownerId : fight.attackerId;
  for (const m of members(fight.ownerId))
    notify(m.player, defended ? 'green' : 'red', 'Schutzgeld', defended ? 'Ihr habt den Laden verteidigt!' : 'Ihr habt den Laden nicht verteidigen können!', 15);
  for (const m of members(fight.attackerId))
    notify(m.player, defended ? 'red' : 'green', 'Schutzgeld', defended ? 'Ihr habt den Laden nicht übernehmen können!!' : 'Ihr bekommt nun das Schutzgeld für den Laden!', 15);
  releaseMembers(fight.ownerId, fight.attackerId);
  for (const v of fight.vehicles) if (DoesEntityExist(v)) DeleteEntity(v);
  fight.vehicles = [];
  // Prüfung 12.12.2026: Folgeaktionen (Gebiet, DB) erst nach Freigabe der Teilnehmer und ohne Warten – eine langsame
  // oder fehlerhafte Datenbank hält die Spieler nicht mehr in der Kampf-Dimension fest
  for (const fn of shopFightEndListeners) {
    void Promise.resolve()
      .then(() => fn(fight, winner))
      .catch((e) => log.error(`Schutzgeld-Kampf ${fight.id}: Folgeaktion fehlgeschlagen`, e));
  }
  if (!s) return;
  const wf = fractionById(winner);
  try {
    if (wf) {
      setShopBlipColor(s, wf.blipColor);
      await saveShopLastFight(s);
    }
    if (!loadConfig().testServer) {
      s.owningFrac = winner;
      await saveShopOwner(s);
    }
  } catch (e) {
    log.error(`Schutzgeld-Kampf ${fight.id}: Speichern fehlgeschlagen`, e);
  }
  log.info(`Schutzgeld-Kampf ${fight.id} beendet: ${fight.ownerPoints}:${fight.attackerPoints} (Laden ${s.id} → ${winner})`);
}

async function endRaid(key: string, fight: DealerFight): Promise<void> {
  dealerFights.delete(key);
  const owner = fractionById(fight.ownerId);
  if (owner) {
    owner.inGangwar = false;
    owner.gangwarDefendCooldown = true;
    setTimeout(() => (owner.gangwarDefendCooldown = false), COOLDOWN_MS());
  }
  const defended = fight.ownerPoints >= fight.attackerPoints;
  const police = raidForces();
  for (const m of members(fight.ownerId))
    notify(m.player, defended ? 'green' : 'red', 'Razzia', defended ? 'Ihr habt die Razzia abgewehrt!' : 'Die Razzia war erfolgreich – euer Dealer ist weg!', 15);
  for (const m of police) notify(m.player, defended ? 'red' : 'green', 'Razzia', defended ? 'Die Razzia ist gescheitert.' : 'Razzia erfolgreich: Der Dealer ist zerschlagen und vorerst geschlossen!', 15);
  for (const m of [...members(fight.ownerId), ...police]) {
    m.player.triggerEvent('gangwar_invisible');
    m.player.triggerEvent('player_destroyblips');
  }
  const d = dealerById(fight.dealerId);
  if (!d || defended) return;
  dealerFoughtAt.set(d.id, Date.now());
  try {
    await neutralizeDealer(d);
  } catch (e) {
    log.error(`Razzia ${fight.dealerId}: Speichern fehlgeschlagen`, e);
  }
  log.info(`Razzia Dealer ${fight.dealerId} beendet: ${fight.ownerPoints}:${fight.attackerPoints} → neutral`);
}

async function endDealerFight(key: string, fight: DealerFight): Promise<void> {
  if (fight.raid) return endRaid(key, fight);
  dealerFights.delete(key);
  endFlags(fight.ownerId, fight.attackerId);
  const defended = fight.ownerPoints >= fight.attackerPoints;
  for (const m of members(fight.ownerId))
    notify(m.player, defended ? 'green' : 'red', 'Erpressung', defended ? 'Ihr habt den Dealer verteidigt!' : 'Ihr habt den Dealer nicht verteidigen können!', 15);
  for (const m of members(fight.attackerId))
    notify(m.player, defended ? 'red' : 'green', 'Erpressung', defended ? 'Ihr habt den Dealer nicht übernehmen können!!' : 'Ihr bekommt nun das Schutzgeld für den Dealer!', 15);
  for (const m of [...members(fight.ownerId), ...members(fight.attackerId)]) {
    m.player.triggerEvent('gangwar_invisible');
    m.player.triggerEvent('player_destroyblips');
    m.fracFight = false;
  }
  const d = dealerById(fight.dealerId);
  if (!d) return;
  d.owningFractionId = defended ? fight.ownerId : fight.attackerId;
  d.allowFight = false;
  dealerFoughtAt.set(d.id, Date.now());
  try {
    await setLastAttack(d);
  } catch (e) {
    log.error(`Dealer-Erpressung ${fight.dealerId}: Speichern fehlgeschlagen`, e);
  }
  log.info(`Dealer-Erpressung ${fight.dealerId} beendet: ${fight.ownerPoints}:${fight.attackerPoints} → ${d.owningFractionId}`);
}

export async function gangwarTick(): Promise<void> {
  for (const f of [...shopFights.values()]) await tickShopFight(f);
  for (const [k, f] of [...dealerFights.entries()]) await tickDealerFight(k, f);
}

export function registerGangwar(): void {
  onPressF10('dealerExtortion', (p, c) => pressF10Dealer(p, c));
  onPressF10('dealerRaid', (p, c) => pressF10Raid(p, c));
  onPressF10('shopProtection', (p, c) => pressF10Shop(p, c));
  setEnterGangwarAction(enterGangwar);
  weaponGangwar.isParticipant = (c) => fightOf(c) !== undefined;
  // Audit 12.12.2026: Kampfwaffen kommen nur per GiveWeaponToPed – ohne Freigabe nahm checkWeapons sie nach 2 s weg
  // und jeder Treffer war ein Anti-Cheat-Verdacht (weapon_hit)
  allowTemporaryWeapon((c, name) => c.fracFight && FIGHT_WEAPONS.some((w) => w.toLowerCase() === name.toLowerCase()));
  hooks.characterDied.add('gangwar', (p, kind) => {
    if (kind === 'fracFight') p.triggerEvent('gangwar_zoneRemove');
  });
  every('gangwarTick', 1000, () => gangwarTick());
}

/** Für Tests */
export function setGangwarLocations(list: FightLocation[]): void {
  locations.clear();
  for (const l of list) locations.set(l.id, l);
}
export function resetGangwar(): void {
  shopFights.clear();
  dealerFights.clear();
  dealerFoughtAt.clear();
}
