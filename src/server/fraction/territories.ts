import { logAdmin } from '../admin/log';
import { characters, type Character } from '../character/character';
import { command, tryInt } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { emitAll } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { MINUTES_MS, quickTest, tune, tunedSetting } from '../core/tuning';
import { allShops, type Shop } from '../economy/shop';
import { fractionById, fractionTransaction, memberAmount } from './core';
import { onShopFightEnd, setLocationOwnerLookup, shopFights, usableLocations, type FightLocation } from './gangwar';
import { addHeat, heatOf, subjectOf } from './heat';
import { alertState } from './state-alerts';
import { isGang } from '../../shared/fractions';
import { roundMoney } from '../../shared/math';
import { payCrimeMoney } from '../economy/laundering';
import { logService } from './service-log';

/**
 * Gang-Gebiete mit Schutzgeld (Betreiber 12.12.2026: „fangen wir an“).
 *
 * - Gebiete = die vorhandenen Gangwar-Orte (`gangwar_location` mit Koordinaten und beiden Spawns, siehe
 *   gangwar.usableLocations). Mittelpunkt = Kampfort; der Kartenradius ist eine Einstellung (Standard 400 m), weil die
 *   Kampfzone (75–110 m) nur die Arena ist und für ein Stadtviertel zu klein wäre. Bei 400 m überschneiden sich die
 *   sieben vorhandenen Orte nicht (kleinster Abstand Würfelpark ↔ Mirror Park ≈ 840 m).
 * - Besitzer = Gang, die zuletzt einen Schutzgeld-Kampf an diesem Ort gewonnen hat (auch der Verteidiger, der hält).
 *   Gangwar kannte bisher keinen Gebietsbesitz; der Kampfort wird bei jedem Kampf zufällig gewählt – „wer dort
 *   gewinnt, beherrscht das Viertel“. Gespeichert in `gang_territory` (Tabelle fehlt noch → nur im Speicher, Warnung).
 *   Prüfung 12.12.2026 (Gebiete wechselten durch Kämpfe Unbeteiligter): übertragen wird nur, wenn der Sieger mehr als
 *   0 Punkte hat und das Gebiet neutral ist oder einer der beiden Kampfparteien gehört – sonst bleibt der Besitz. Die
 *   Ortswahl bevorzugt solche Orte (gangwar.pickFightLocation über setLocationOwnerLookup).
 * - Passives Einkommen: je Gebiet Schutzgeld in die Fraktionsbank, sobald die Besitzer-Gang insgesamt ein Intervall
 *   (Standard 60 min) lang mit mindestens N Mitgliedern online war und kein Kampf an diesem Ort mit Beteiligung der
 *   Besitzer-Gang lief (Minuten werden
 *   gesammelt – kurz vor der Auszahlung einloggen reicht nicht). Wert = Grundbetrag + Zuschlag je Laden im Gebiet;
 *   Abschlag nach Gang-Heat (heat.ts, 100 Heat → −50 %). Buchung über fractionTransaction (atomar, log_fraction_money,
 *   Text „Gebietsschutzgeld: <Name>“).
 * - RP-Aktion `/schutzgeld` am Laden im eigenen Gebiet: Bargeld für das Mitglied, Cooldown je Laden (2 h), erhöht die
 *   Heat der Gang, mit Chance eine Meldung samt ungefährem Gebiet an SAPD/FIB im Dienst.
 * - Karte: Radius-Blips in der Fraktionsfarbe für alle Spieler (wie die Laden-Blips des Bestands, die schon in der
 *   Farbe der Schutzgeld-Fraktion für alle sichtbar sind). Neu bei Besitzwechsel per `territory_blips` an alle.
 * - Übersicht: `/gebiete` (alle: Besitzer; Gang-Mitglieder zusätzlich Wert, Status, Einnahmen der letzten 24 h).
 *   Admin: `/gebiet setzen <Gebiet-ID> <Fraktions-ID|0>` (Recht `gebiete.setOwner`, Standard Rang 7, Admin-Log).
 */
const log = createLogger('territories');

const CATEGORY = 'Gebiete';
export const TERRITORY_LOG_PREFIX = 'Gebietsschutzgeld: ';
const TICK_MS = 60_000;
/**
 * Blipfarbe neutraler Gebiete. 15.12.2026 (Betreibermeldung mit Kartenbild: „komische weiße Kreise“): vorher 39 (grau) –
 * bei Deckkraft 80 auf der dunklen Karte wirkte das weiß. Jetzt 1 (rot), passend zu den roten Gebietsmarkern.
 */
export const NEUTRAL_BLIP_COLOR = 1;
const SHOP_RANGE = 3;
// ARMYPAT 14.12.2026: Empfängerliste POLICE entfällt – Empfänger bestimmt fraction/state-alerts.ts (SAPD/FIB im Dienst wie bisher)
/** Meldungsgebiet an die Polizei: Verschiebung/Radius (m), Anzeigedauer (s); ID-Bereich getrennt von heat.ts */
/** Meldung an SAPD/FIB nach /schutzgeld: Verschiebung, Radius (m) und Anzeigedauer – 13.12.2026 live änderbar (Standard 120 m / 200 m / 10 min) */
const REPORT_SHIFT = defineSetting({ key: 'territories.reportShiftMeters', label: '/schutzgeld-Meldung: Verschiebung des Hinweis-Gebiets (m, max.)', category: CATEGORY, type: 'int', default: 120, min: 0, max: 5000 });
const REPORT_RADIUS = defineSetting({ key: 'territories.reportRadiusMeters', label: '/schutzgeld-Meldung: Radius des Hinweis-Gebiets (m)', category: CATEGORY, type: 'int', default: 200, min: 10, max: 5000 });
const REPORT_MINUTES = defineSetting({ key: 'territories.reportMinutes', label: '/schutzgeld-Meldung: Hinweis-Gebiet sichtbar (Minuten)', category: CATEGORY, type: 'int', default: 10, min: 1, max: 240 });
const REPORT_ID_BASE = 500_000;

/* ---------- Einstellungen (/settings, Kategorie „Gebiete“) ---------- */

const RADIUS = defineSetting({ key: 'territories.radius', label: 'Gebietsradius auf der Karte (m)', category: CATEGORY, hint: 'Gilt auch für „Laden liegt im Gebiet“', type: 'int', default: 400, min: 100, max: 1500 });
const INCOME_BASE = defineSetting({ key: 'territories.incomeBase', label: 'Schutzgeld je Gebiet und Intervall – Grundbetrag ($)', category: CATEGORY, type: 'int', default: 1250, min: 0, max: 100_000 });
const INCOME_PER_SHOP = defineSetting({ key: 'territories.incomePerShop', label: 'Zuschlag je Laden im Gebiet ($)', category: CATEGORY, hint: 'Läden ohne Waffenladen, nur raubbare (normale Geschäfte)', type: 'int', default: 250, min: 0, max: 100_000 });
const INCOME_INTERVAL = tunedSetting('territories.incomeInterval', 'Gebiete: Schutzgeld-Intervall (ms)', CATEGORY, MINUTES_MS, 60 * 60_000, 2 * 60_000, { min: 5, max: 1440 });
const MIN_MEMBERS_SETTING = defineSetting({ key: 'territories.minMembers', label: 'Gang-Mitglieder online für Schutzgeld (min.)', category: CATEGORY, type: 'int', default: 2, min: 1, max: 30 });
// im Schnellmodus (islandv_quicktest) entfällt die Mindestzahl – in der Startliste aufführen
tune('Gebiete: Mitglieder online (min.)', 2, 0);
const minMembers = (): number => (quickTest() ? 0 : MIN_MEMBERS_SETTING.get());
const HEAT_MAX_CUT = defineSetting({ key: 'territories.heatMaxCut', label: 'Abschlag bei 100 Heat (%)', category: CATEGORY, hint: 'Linear: 50 Heat = halber Abschlag', type: 'int', default: 50, min: 0, max: 100 });
const COLLECT_AMOUNT = defineSetting({ key: 'territories.collectAmount', label: '/schutzgeld am Laden: Bargeld ($)', category: CATEGORY, type: 'int', default: 750, min: 0, max: 100_000 });
const COLLECT_COOLDOWN = tunedSetting('territories.collectCooldown', 'Gebiete: /schutzgeld Cooldown je Laden (ms)', CATEGORY, MINUTES_MS, 120 * 60_000, 60_000, { min: 5, max: 1440 });
const COLLECT_HEAT = defineSetting({ key: 'territories.collectHeat', label: '/schutzgeld: Heat für die Gang', category: CATEGORY, type: 'number', default: 4, min: 0, max: 100 });
const COLLECT_REPORT = defineSetting({ key: 'territories.collectReportChance', label: '/schutzgeld: Chance auf Meldung an SAPD/FIB (%)', category: CATEGORY, type: 'int', default: 35, min: 0, max: 100 });

const R = defineRights('Gebiete', {
  setOwner: { label: 'Gebietsbesitz setzen (/gebiet setzen)', minRank: 7 },
});

/* ---------- Zustand ---------- */

interface Ownership {
  fractionId: number;
  since: Date;
}
const owners = new Map<number, Ownership>();
/** gesammelte berechtigte Zeit seit der letzten Auszahlung (ms) je Gebiet */
const accrued = new Map<number, number>();
/** /schutzgeld: Laden-ID → Zeitpunkt der letzten Abholung (nur im Speicher; ein Neustart gibt die Läden frei) */
const collectedAt = new Map<number, number>();
let tableMissing = false;
let reportId = 0;

export interface Territory {
  id: number;
  name: string;
  pos: Vec3;
  radius: number;
}
const toTerritory = (l: FightLocation): Territory => ({ id: l.id, name: l.name, pos: l.pos, radius: RADIUS.get() });
export const allTerritories = (): Territory[] => usableLocations().map(toTerritory);
export const territoryById = (id: number): Territory | undefined => allTerritories().find((t) => t.id === id);
export const territoryOwner = (id: number): number => owners.get(id)?.fractionId ?? 0;
const dist2 = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y);
export const territoryAt = (pos: Vec3): Territory | undefined => allTerritories().find((t) => dist2(t.pos, pos) <= t.radius);
/** Läden, die als „Geschäft im Gebiet“ zählen: keine Waffenläden, nur normale (raubbare) Geschäfte */
const isProtectable = (s: Shop) => !s.isGunstore && s.shoprobAllowed;
export const shopsIn = (t: Territory): Shop[] => [...allShops()].filter((s) => isProtectable(s) && dist2(t.pos, s) <= t.radius);
/**
 * Läuft an diesem Gangwar-Ort gerade ein Schutzgeld-Kampf, an dem der Besitzer des Gebiets beteiligt ist? (Prüfung
 * 12.12.2026: Kämpfe Unbeteiligter pausieren weder Einkommen noch /schutzgeld des Besitzers.)
 */
export const fightRunning = (t: Territory): boolean => {
  const owner = territoryOwner(t.id);
  return [...shopFights.values()].some((f) => f.loc.id === t.id && (f.ownerId === owner || f.attackerId === owner));
};

/** Wert je Intervall vor Heat-Abschlag */
export const territoryValue = (t: Territory): number => roundMoney(INCOME_BASE.get() + INCOME_PER_SHOP.get() * shopsIn(t).length);
/** Faktor nach Heat der Gang (1 = kein Abschlag) */
export function heatFactor(fractionId: number): number {
  const heat = Math.max(0, Math.min(100, heatOf(`f:${fractionId}`)));
  return Math.max(0, 1 - (heat / 100) * (HEAT_MAX_CUT.get() / 100));
}
export const payoutFor = (t: Territory, fractionId: number): number => roundMoney(territoryValue(t) * heatFactor(fractionId));

const onlineMembers = (fractionId: number) => [...characters.values()].filter((c) => c.fractionId === fractionId && isConnected(c.player));
const fracName = (id: number) => fractionById(id)?.name ?? `Fraktion ${id}`;

/* ---------- Karte ---------- */

export function blipPayload(): string {
  return JSON.stringify(
    allTerritories().map((t) => {
      const owner = territoryOwner(t.id);
      const f = owner > 0 ? fractionById(owner) : undefined;
      return { id: t.id, name: t.name, x: t.pos.x, y: t.pos.y, z: t.pos.z, radius: t.radius, color: f ? f.blipColor : NEUTRAL_BLIP_COLOR, owner: f ? f.name : '' };
    }),
  );
}
export const broadcastBlips = (): void => emitAll('territory_blips', blipPayload());

/* ---------- Besitz ---------- */

export async function loadTerritories(q: Queryable = db()): Promise<number> {
  owners.clear();
  accrued.clear();
  try {
    const rows = await q.query<{ location_id: unknown; fraction_id: unknown; since: unknown }>('SELECT `location_id`, `fraction_id`, `since` FROM `gang_territory`');
    for (const r of rows) {
      const id = Number(r.location_id);
      const fid = Number(r.fraction_id);
      if (!Number.isInteger(id) || !isGang(fid)) continue;
      const since = new Date(String(r.since));
      owners.set(id, { fractionId: fid, since: Number.isNaN(since.getTime()) ? new Date() : since });
    }
    tableMissing = false;
  } catch (e) {
    tableMissing = true;
    log.warn(`Tabelle \`gang_territory\` fehlt oder ist nicht lesbar – Gebietsbesitz nur im Speicher (Migration ausstehend): ${e instanceof Error ? e.message : String(e)}`);
  }
  return owners.size;
}

async function persistOwner(id: number, o: Ownership | undefined, q: Queryable = db()): Promise<void> {
  if (tableMissing) return;
  try {
    if (!o) await q.execute('DELETE FROM `gang_territory` WHERE `location_id` = ?', [id]);
    else
      await q.execute(
        'INSERT INTO `gang_territory` (`location_id`, `fraction_id`, `since`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `fraction_id` = VALUES(`fraction_id`), `since` = VALUES(`since`)',
        [id, o.fractionId, o.since],
      );
  } catch (e) {
    log.error(`Gebiet ${id}: Besitz speichern fehlgeschlagen`, e);
  }
}

/** Besitz setzen (0 = neutral); setzt die gesammelte Zeit zurück und aktualisiert die Karte. false = keine Änderung */
export async function setTerritoryOwner(id: number, fractionId: number, now = new Date()): Promise<boolean> {
  if (fractionId !== 0 && !isGang(fractionId)) return false;
  if (territoryOwner(id) === fractionId) return false;
  const o = fractionId > 0 ? { fractionId, since: now } : undefined;
  if (o) owners.set(id, o);
  else owners.delete(id);
  accrued.delete(id);
  await persistOwner(id, o);
  broadcastBlips();
  return true;
}

/** Für handleShopFightEnd benötigte Kampfdaten (Teil von gangwar.ShopFight) */
export interface FightResult {
  ownerId: number;
  attackerId: number;
  ownerPoints: number;
  attackerPoints: number;
}

/**
 * Schutzgeld-Kampf beendet: Gewinner kontrolliert das Gebiet um den Kampfort. Prüfung 12.12.2026: nur wenn der Sieger
 * mehr als 0 Punkte hat (ein Kampf ohne Anwesende überträgt nichts) und das Gebiet neutral ist oder einer der beiden
 * Kampfparteien gehört – das Gebiet einer unbeteiligten Gang bleibt unverändert.
 */
export async function handleShopFightEnd(locationId: number, winnerId: number, fight: FightResult): Promise<void> {
  const t = territoryById(locationId);
  if (!t || !isGang(winnerId)) return;
  const before = territoryOwner(t.id);
  const winnerPoints = winnerId === fight.ownerId ? fight.ownerPoints : winnerId === fight.attackerId ? fight.attackerPoints : 0;
  if (winnerPoints <= 0) return;
  if (before > 0 && before !== fight.ownerId && before !== fight.attackerId) {
    log.info(`Gebiet ${t.id} (${t.name}) gehört ${before} – Kampf ${fight.attackerId} gegen ${fight.ownerId} ändert den Besitz nicht`);
    return;
  }
  if (!(await setTerritoryOwner(t.id, winnerId))) return;
  for (const m of onlineMembers(winnerId)) notify(m.player, 'green', 'Gebiet', `Ihr kontrolliert jetzt das Gebiet ${t.name}!`, 15);
  if (before > 0) for (const m of onlineMembers(before)) notify(m.player, 'red', 'Gebiet', `Ihr habt das Gebiet ${t.name} verloren!`, 15);
  log.info(`Gebiet ${t.id} (${t.name}): ${before} → ${winnerId}`);
}

/* ---------- Passives Einkommen ---------- */

export interface PayoutResult {
  territoryId: number;
  fractionId: number;
  amount: number;
}

/** Ein Takt (jede Minute): Zeit sammeln, fällige Gebiete auszahlen */
export async function incomeTick(stepMs = TICK_MS): Promise<PayoutResult[]> {
  const paid: PayoutResult[] = [];
  const interval = INCOME_INTERVAL();
  for (const t of allTerritories()) {
    const owner = territoryOwner(t.id);
    if (owner <= 0) continue;
    // Pause während eines Kampfes um dieses Gebiet und ohne genug Mitglieder online
    if (fightRunning(t) || memberAmount(owner) < minMembers()) continue;
    const total = (accrued.get(t.id) ?? 0) + stepMs;
    if (total < interval) {
      accrued.set(t.id, total);
      continue;
    }
    const f = fractionById(owner);
    if (!f) {
      log.warn(`Gebiet ${t.id}: Besitzer-Fraktion ${owner} unbekannt – Schutzgeld nicht gebucht`);
      accrued.set(t.id, 0);
      continue;
    }
    const amount = payoutFor(t, owner);
    if (amount <= 0) {
      // nichts zu buchen (Wert 0 oder voller Heat-Abschlag): Intervall ist trotzdem verbraucht
      accrued.set(t.id, 0);
      continue;
    }
    // Prüfung 12.12.2026: die gesammelte Zeit erst nach erfolgreicher Buchung zurücksetzen – schlägt die Buchung fehl,
    // bleibt das Intervall voll und der nächste Takt versucht es erneut (kein verlorenes Schutzgeld)
    accrued.set(t.id, total);
    const moneyBefore = f.money;
    try {
      await fractionTransaction(f, `${TERRITORY_LOG_PREFIX}${t.name}`, amount);
      accrued.set(t.id, 0);
      paid.push({ territoryId: t.id, fractionId: owner, amount });
    } catch (e) {
      // fractionTransaction bucht zuerst und schreibt danach den Log-Eintrag. Hat sich der Kontostand bewegt, ist das
      // Geld gebucht und nur der Log-Eintrag fehlgeschlagen → nicht erneut buchen (keine Doppelzahlung)
      if (f.money !== moneyBefore) {
        accrued.set(t.id, 0);
        paid.push({ territoryId: t.id, fractionId: owner, amount });
        log.error(`Gebiet ${t.id} (${t.name}): Schutzgeld $ ${amount} an Fraktion ${owner} gebucht, Log-Eintrag fehlgeschlagen`, e);
      } else log.error(`Gebiet ${t.id} (${t.name}): Schutzgeld $ ${amount} an Fraktion ${owner} nicht gebucht – neuer Versuch im nächsten Takt`, e);
    }
  }
  // eine Meldung je Gang statt je Gebiet
  const byGang = new Map<number, PayoutResult[]>();
  for (const r of paid) byGang.set(r.fractionId, [...(byGang.get(r.fractionId) ?? []), r]);
  for (const [fid, list] of byGang) {
    const sum = list.reduce((s, r) => s + r.amount, 0);
    const cut = Math.round((1 - heatFactor(fid)) * 100);
    const text = `Schutzgeld aus ${list.length} Gebiet${list.length === 1 ? '' : 'en'}: $ ${sum} in die Fraktionskasse${cut > 0 ? ` (Heat-Abschlag ${cut} %)` : ''}.`;
    for (const m of onlineMembers(fid)) notify(m.player, 'green', 'Gebiete', text, 10);
  }
  return paid;
}

/** Einnahmen der letzten 24 h aus Gebieten (log_fraction_money) */
export async function incomeLast24h(fractionId: number, q: Queryable = db()): Promise<number> {
  const rows = await q.query<{ total: unknown }>(
    'SELECT COALESCE(SUM(`amount`), 0) AS `total` FROM `log_fraction_money` WHERE `fractionID` = ? AND `text` LIKE ? AND `date` >= NOW() - INTERVAL 1 DAY',
    [fractionId, `${TERRITORY_LOG_PREFIX}%`],
  );
  const total = Number(rows[0]?.total ?? 0);
  return Number.isFinite(total) ? roundMoney(total) : 0;
}

/* ---------- RP: Schutzgeld am Laden kassieren ---------- */

function reportToPolice(pos: Vec3, shop: Shop, random: () => number): void {
  const angle = random() * Math.PI * 2;
  const d = random() * REPORT_SHIFT.get();
  const x = Math.round(pos.x + Math.cos(angle) * d);
  const y = Math.round(pos.y + Math.sin(angle) * d);
  const id = REPORT_ID_BASE + ++reportId;
  // ARMYPAT 14.12.2026: zentral über alertState – PD-Aufgabe (Anzeige eines Ladenbesitzers): SAPD/FIB im Dienst wie bisher,
  // zusätzlich Army im Dienst bei Streifendienst-Freigabe (Spec ARMYPAT)
  alertState('pd', {
    header: 'Hinweis',
    text: `Ein Ladenbesitzer (${shop.name}) meldet Schutzgelderpressung im markierten Gebiet.`,
    // gleicher Client-Empfänger wie die Heat-Hinweise (Kreis, verschwindet nach Ablauf)
    each: (o) => o.player.triggerEvent('heat_hint', id, x, y, pos.z, REPORT_RADIUS.get(), REPORT_MINUTES.get() * 60),
  });
}

/** Liefert null bei Erfolg, sonst den Grund (wird dem Spieler angezeigt) */
export function collectProtection(c: Character, now = Date.now(), random: () => number = Math.random): string | null {
  const p = c.player;
  if (!isGang(c.fractionId)) return 'Nur Gangs kassieren Schutzgeld.';
  if (c.dead || c.cuffed || c.aduty) return 'Das geht gerade nicht.';
  if (p.dimension !== 0) return 'Hier gibt es kein Schutzgeld zu holen.';
  const shop = [...allShops()].find((s) => isProtectable(s) && p.distanceTo(s) <= SHOP_RANGE);
  if (!shop) return 'Du stehst an keinem Laden, der Schutzgeld zahlt.';
  const t = territoryAt(shop);
  if (!t || territoryOwner(t.id) !== c.fractionId) return 'Dieser Laden liegt nicht in eurem Gebiet.';
  if (fightRunning(t)) return 'Um dieses Gebiet wird gerade gekämpft!';
  const last = collectedAt.get(shop.id);
  const cooldown = COLLECT_COOLDOWN();
  if (last !== undefined && now - last < cooldown) return `Der Laden hat erst gezahlt. Komm in ${Math.ceil((cooldown - (now - last)) / 60_000)} min wieder.`;
  const amount = roundMoney(COLLECT_AMOUNT.get());
  if (amount <= 0) return 'Hier gibt es gerade nichts zu holen.';
  collectedAt.set(shop.id, now);
  // CRIME2 (13.12.2026): per Einstellung laundering.dirtyProtection als Schwarzgeld (Standard: Bargeld wie bisher)
  payCrimeMoney(c, 'protection', amount, `Schutzgeld ${shop.name} (${t.name})`);
  logService(c, 'protection_collect', `${amount.toLocaleString('de-DE')}$`, `${shop.name} (${t.name})`); // ORGACT 14.12.2026: Protokoll der Gang-Leitung
  addHeat(subjectOf(c), COLLECT_HEAT.get(), { x: shop.x, y: shop.y, z: shop.z }, now, random, 'protection'); // HEAT2: Aktivitätsart
  if (random() * 100 < COLLECT_REPORT.get()) reportToPolice(shop, shop, random);
  log.info(`Schutzgeld: ${c.characterId} (${c.fractionId}) kassiert $ ${amount} an Laden ${shop.id} im Gebiet ${t.id}`);
  return null;
}

/* ---------- Befehle ---------- */

function minutesLeft(id: number): number {
  return Math.max(0, Math.ceil((INCOME_INTERVAL() - (accrued.get(id) ?? 0)) / 60_000));
}

async function showOverview(p: IvPlayer, c: Character): Promise<void> {
  const list = allTerritories();
  if (!list.length) return notify(p, 'yellow', 'Gebiete', 'Es gibt keine Gebiete.');
  const all = list.map((t) => `${t.id} ${t.name}: ${territoryOwner(t.id) > 0 ? fracName(territoryOwner(t.id)) : 'neutral'}`).join(' · ');
  notify(p, 'yellow', 'Gebiete', all, 20);
  if (!isGang(c.fractionId)) return;
  const mine = list.filter((t) => territoryOwner(t.id) === c.fractionId);
  if (!mine.length) return notify(p, 'yellow', 'Eure Gebiete', 'Ihr kontrolliert kein Gebiet. Gewinnt einen Schutzgeld-Kampf!', 20);
  const enough = memberAmount(c.fractionId) >= minMembers();
  const lines = mine.map((t) => {
    const state = fightRunning(t) ? 'Kampf läuft – pausiert' : !enough ? `pausiert (mind. ${minMembers()} online)` : `nächste Zahlung in ${minutesLeft(t.id)} min`;
    return `${t.name}: $ ${payoutFor(t, c.fractionId)} (${state})`;
  });
  let last24 = '';
  try {
    last24 = ` · Einnahmen 24 h: $ ${await incomeLast24h(c.fractionId)}`;
  } catch (e) {
    log.error('Gebietseinnahmen 24 h lesen', e);
  }
  const cut = Math.round((1 - heatFactor(c.fractionId)) * 100);
  notify(p, 'green', 'Eure Gebiete', `${lines.join(' · ')}${cut > 0 ? ` · Heat-Abschlag ${cut} %` : ''}${last24}`, 20);
}

export function registerTerritories(): void {
  onShopFightEnd((fight, winner) => handleShopFightEnd(fight.loc.id, winner, fight));
  // Ortswahl der Schutzgeld-Kämpfe bevorzugt Gebiete, die neutral sind oder einer Kampfpartei gehören
  setLocationOwnerLookup(territoryOwner);
  every('territoryIncome', TICK_MS, async () => {
    await incomeTick();
  });
  hooks.characterLoaded.add('territories', (p) => p.triggerEvent('territory_blips', blipPayload()));
  command('/gebiete', async ({ p, c }) => showOverview(p, c));
  command('/schutzgeld', ({ p, c }) => {
    const err = collectProtection(c);
    if (err) notify(p, 'red', 'Schutzgeld', err);
    else notify(p, 'green', 'Schutzgeld', `Der Ladenbesitzer zahlt dir $ ${roundMoney(COLLECT_AMOUNT.get())}.`);
  });
  command('/gebiet', async ({ p, check }) => {
    if (!can(p, R.setOwner)) return;
    if (check[1] !== 'setzen') return notify(p, 'yellow', 'Gebiet', 'Nutzung: /gebiet setzen <Gebiet-ID> <Fraktions-ID|0>');
    const id = tryInt(check[2]);
    const fid = tryInt(check[3]);
    const t = id === null ? undefined : territoryById(id);
    if (!t || fid === null || (fid !== 0 && (!isGang(fid) || !fractionById(fid)))) return notify(p, 'red', 'Gebiet', 'Ungültiges Gebiet oder keine Gang (Fraktion 11–40, 0 = neutral).');
    const before = territoryOwner(t.id);
    if (!(await setTerritoryOwner(t.id, fid))) return notify(p, 'yellow', 'Gebiet', 'Keine Änderung.');
    logAdmin(p, 'Gebiet', `Gebiet ${t.id} (${t.name}) Besitzer gesetzt`, true, { before, after: fid });
    notify(p, 'green', 'Gebiet', `${t.name}: ${fid > 0 ? fracName(fid) : 'neutral'}`);
  });
}

/** Für Tests */
export function resetTerritories(): void {
  owners.clear();
  accrued.clear();
  collectedAt.clear();
  tableMissing = false;
  reportId = 0;
}
export const accruedMs = (id: number) => accrued.get(id) ?? 0;
