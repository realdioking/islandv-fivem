import { type Character } from '../character/character';
import { command } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { type Vec3 } from '../core/player';
import { defineRights, can } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { HOURS_MS, MINUTES_MS, MINUTES_S, scaledSetting } from '../core/tuning';
import { isGang } from '../../shared/fractions';
import { distance3 as dist, round2 } from '../../shared/math';
import { alertState } from './state-alerts'; // ARMYPAT 14.12.2026

/**
 * Phase 3 – Heat für Drogen-/Waffenproduktion und Händlerverkauf (Betreiber 12.12.2026: dieses System, nicht nur für
 * Händler; „je höher die Heat, desto mehr zahlt der Händler“; ADR-026).
 * - Preis: Der Händler zahlt dem Verkäufer +PRICE_BONUS_PER_HEAT je Heat-Punkt seiner Gang bzw. seiner eigenen Heat
 *   (bei 100 Heat +40 %) – seit 13.12.2026 (BALANCING.md V8) nur für Drogen/Gold (HEAT_BONUS_ITEMS), Waffen fest.
 * - Razzia des Staats am Händler gewonnen → Heat der Besitzer-Gang auf 0 (resetHeat).
 *
 * - Heat gehört einer Gang (Fraktion 11–40) bzw. bei Zivilisten dem Charakter. Steigt mit Labor-Produktion,
 *   Camper-Küche, Weed-Ernte, Waffen-/Munitionsaufträgen und Dealer-Verkäufen; sinkt alle 10 min um DECAY.
 * - HEAT2 (Betreiberauftrag 14.12.2026, docs/specs/HEAT2-alle-illegalen.md): ALLE illegalen Aktivitäten erzeugen Heat –
 *   zusätzlich zu ihrem eigenen Risiko (Alarm, Notruf, Radar, Verdachtsmeldung bleiben unverändert). Bewusst
 *   ausgenommen: das Auftragsbrett (crime/contracts*, enthält auch legale Aufträge). Jede Quelle meldet ihre
 *   Aktivitätsart (HeatActivity); Tipp/Razzia-Hinweis nennen sie („Hinweis auf Hehlerei“, „Einbruchsserie“ …), nie einen
 *   Spieler. Die letzte Aktivitätsart je Subjekt steht in crime_heat.activity (V092).
 *
 *   | Quelle (Datei)                          | Ereignis                          | Standard      | Verdienst → Tipp bei Dauerbetrieb       |
 *   |-----------------------------------------|-----------------------------------|---------------|-----------------------------------------|
 *   | Labor (laboratory.ts)                   | je Produktionsschritt (138 s)     | 0,25          | Bestand                                 |
 *   | Camper (camper.ts)                      | je Kochvorgang / mit Luftfilter   | 1,5 / 0,6     | ≈ 10.450 $/h, 39 Heat/h → ≈ 2 h (V7)    |
 *   | Weed (weed.ts)                          | je geernteter Pflanze             | 1             | ≈ 22.000 $/h, 50 je Ernte → sofort      |
 *   | Waffen/Munition (weapon-crafting.ts)    | je Auftrag                        | 3 / 1         | Bestand                                 |
 *   | Dealer-Verkauf (drug-dealer.ts)         | je Stück                          | 0,1           | Bestand                                 |
 *   | Schutzgeld (territories.ts)             | je Kassieren                      | territories.* | Bestand                                 |
 *   | Hauseinbruch (crime/burglary.ts)        | Aufbrechen + je 1.000 $ Beute     | 12 + 6        | ≈ 2.400 $/h, 2/h ≈ 40–46 Heat/h → ≈ 1,5 h |
 *   | Ladenraub (economy/shoprob.ts)          | je Raubstart                      | 20            | ≈ 12.000 $/h, 2/h = 40 Heat/h → ≈ 1–1,5 h |
 *   | Schmuggel (economy/smuggling.ts)        | je Ablieferung (Ort = Abgabe)     | 30            | 10–15.000 $/h, 1/h → 2. Lieferung ≈ 1 h |
 *   | Geldwäsche (economy/laundering.ts)      | je 10.000 $ gewaschen (anteilig)  | 8             | Tageslimit 50.000 $ = 40 = Tipp         |
 *   | Wilderei (economy/hunting.ts)           | je Tier ohne Jagdschein           | 2             | ≈ 7.200 $/h, 20 Tiere/h → ≈ 1,8 h       |
 *   | Hehler „für alle“ (crime/fence-heat.ts) | je 1.000 $ Verkauf (Verkäufer)    | 2             | Tageslimit 25.000 $ = 50 → Tipp         |
 *   | Hehler-Standort (Subjekt h:<ID>)        | je 1.000 $ Ankauf (alle Verkäufer)| 2             | ab Tipp: SAPD/FIB „hochnehmen“ (F10)    |
 *
 *   Maßstab (BALANCING.md V7): Camper ≈ 39 Heat/h bei Abbau 18/h → Tipp nach ≈ 2 h. Die neuen Quellen liegen bei
 *   dauerhaftem Betreiben bei ≈ 40–60 Heat/h brutto (Tipp nach ≈ 1–2 h); eine Einzeltat bleibt unter der Schwelle.
 *   Ketten addieren sich (Einbruch → Hehler, Schmuggel → Geldwäsche), weil jede Stufe eine eigene Spur legt.
 * - Schwellen: ab TIP_AT ein anonymer Tipp, ab RAID_AT ein Razzia-Hinweis an SAPD/FIB im Dienst – mit einem
 *   ungefähren Gebiet (Kreis um einen verschobenen Punkt der letzten Aktivität) auf der Karte. Jede Schwelle meldet
 *   einmal; erneut erst, wenn die Heat REARM darunter gefallen ist.
 * - Gegenmaßnahmen: Luftfilter im Camper (weniger Heat), Standortwechsel (Aktivität > RELOCATE_M von der letzten
 *   entfernt: Heat −30 %, einmal je RELOCATE_COOLDOWN), Bestechung eines Informanten am Dealer (Geld gegen Heat).
 * - Gespeichert in `crime_heat` (V024), damit ein Neustart die Heat nicht löscht.
 */
const log = createLogger('heat');

/* ---------- Einstellungen (/settings, Kategorie „Heat“; 13.12.2026 Betreiberwunsch: live änderbar) ---------- */
const CATEGORY = 'Heat';
const heatNum = (key: string, label: string, def: number, max: number) => defineSetting({ key: `heat.${key}`, label, category: CATEGORY, type: 'number', default: def, min: 0, max });
const heatInt = (key: string, label: string, def: number, min: number, max: number, hint?: string) =>
  defineSetting({ key: `heat.${key}`, label, category: CATEGORY, type: 'int', default: def, min, max, ...(hint ? { hint } : {}) });
const S = {
  labStep: heatNum('labStep', 'Heat je Labor-Produktionsschritt eines Mitglieds', 0.25, 100),
  camperCook: heatNum('camperCook', 'Heat je Kochvorgang im Camper', 1.5, 100),
  camperCookFiltered: heatNum('camperCookFiltered', 'Heat je Kochvorgang im Camper mit Luftfilter', 0.6, 100),
  weedHarvest: heatNum('weedHarvest', 'Heat je geernteter Weed-Pflanze', 1, 100),
  weaponOrder: heatNum('weaponOrder', 'Heat je Waffenauftrag', 3, 100),
  ammoOrder: heatNum('ammoOrder', 'Heat je Munitionsauftrag', 1, 100),
  dealerSalePerItem: heatNum('dealerSalePerItem', 'Heat je beim Dealer verkauftem Stück', 0.1, 100),
  // HEAT2 (14.12.2026): alle illegalen Aktivitäten – Herleitung der Standardwerte im Kopfkommentar
  burglaryBreakIn: heatNum('burglaryBreakIn', 'Heat je erfolgreich aufgebrochenem Haus', 12, 100),
  burglaryLootPer1000: heatNum('burglaryLootPer1000', 'Heat je 1.000 $ Einbruchsbeute (Bargeld + Hehlerwert)', 6, 100),
  shopRob: heatNum('shopRob', 'Heat je Ladenraub', 20, 100),
  smugglingDelivery: heatNum('smugglingDelivery', 'Heat je abgelieferter Schmuggelfahrt', 30, 100),
  launderingPer10k: heatNum('launderingPer10k', 'Heat je 10.000 $ gewaschenem Geld (anteilig)', 8, 100),
  poaching: heatNum('poaching', 'Heat je gewildertem Tier (ohne Jagdschein)', 2, 100),
  fenceSalePer1000: heatNum('fenceSalePer1000', 'Heat des Verkäufers je 1.000 $ beim Hehler (anteilig)', 2, 100),
  fencePointPer1000: heatNum('fencePointPer1000', 'Heat des Hehler-Standorts je 1.000 $ Ankauf (anteilig)', 2, 100),
  tipAt: heatInt('tipAt', 'Anonymer Tipp an SAPD/FIB ab Heat', 40, 1, 100),
  raidAt: heatInt('raidAt', 'Razzia-Hinweis an SAPD/FIB ab Heat', 80, 1, 100),
  decay: heatNum('decay', 'Heat-Abbau je 10 Minuten', 3, 100),
  relocateM: heatInt('relocateMeters', 'Standortwechsel: Mindestabstand zur letzten Aktivität (m)', 1000, 50, 20_000),
  relocatePercent: heatInt('relocateCutPercent', 'Standortwechsel: Heat-Abschlag (%)', 30, 0, 100, '0 = aus'),
  bribeCost: heatInt('bribeCost', 'Informant bestechen: Preis ($)', 10_000, 0, 10_000_000),
  bribeHeat: heatInt('bribeHeat', 'Informant bestechen: Heat-Abzug', 25, 0, 100),
  priceBonus: heatNum('priceBonusPercent', 'Händler-Aufschlag je Heat-Punkt (%)', 0.4, 10),
  tipShift: heatInt('tipShiftMeters', 'Tipp: Verschiebung des Hinweis-Gebiets (m, max.)', 300, 0, 5000),
  tipRadius: heatInt('tipRadiusMeters', 'Tipp: Radius des Hinweis-Gebiets (m)', 500, 10, 5000),
  raidShift: heatInt('raidShiftMeters', 'Razzia-Hinweis: Verschiebung des Gebiets (m, max.)', 100, 0, 5000),
  raidRadius: heatInt('raidRadiusMeters', 'Razzia-Hinweis: Radius des Gebiets (m)', 180, 10, 5000),
};
const relocateCooldownMs = scaledSetting('heat.relocateCooldown', 'Standortwechsel: höchstens alle', CATEGORY, HOURS_MS, 6 * 3_600_000, { min: 0, max: 168 });
const bribeCooldownMs = scaledSetting('heat.bribeCooldown', 'Informant bestechen: höchstens alle', CATEGORY, MINUTES_MS, 3_600_000, { min: 0, max: 1440 });
const hintSeconds = scaledSetting('heat.hintDuration', 'Hinweis-Gebiet auf der Karte sichtbar', CATEGORY, MINUTES_S, 15 * 60, { min: 1, max: 240 });

/**
 * Heat je Ereignis – 13.12.2026: Werte kommen live aus den Einstellungen (Getter), Standard wie bisher:
 * labStep 0,25 (je Labor-Produktionsschritt, alle 138 s); camperCook 1,5 / mit Luftfilter 0,6 (BALANCING.md V7:
 * ≈ 39 Heat/h, Tipp nach ≈ 2 h Dauerkochen); weedHarvest 1; weaponOrder 3; ammoOrder 1; dealerSalePerItem 0,1.
 */
export const HEAT = {
  get labStep() { return S.labStep.get(); },
  get camperCook() { return S.camperCook.get(); },
  get camperCookFiltered() { return S.camperCookFiltered.get(); },
  get weedHarvest() { return S.weedHarvest.get(); },
  get weaponOrder() { return S.weaponOrder.get(); },
  get ammoOrder() { return S.ammoOrder.get(); },
  get dealerSalePerItem() { return S.dealerSalePerItem.get(); },
  // HEAT2 (14.12.2026)
  get burglaryBreakIn() { return S.burglaryBreakIn.get(); },
  get burglaryLootPer1000() { return S.burglaryLootPer1000.get(); },
  get shopRob() { return S.shopRob.get(); },
  get smugglingDelivery() { return S.smugglingDelivery.get(); },
  get launderingPer10k() { return S.launderingPer10k.get(); },
  get poaching() { return S.poaching.get(); },
  get fenceSalePer1000() { return S.fenceSalePer1000.get(); },
  get fencePointPer1000() { return S.fencePointPer1000.get(); },
};

/**
 * HEAT2 (14.12.2026): Art der Aktivität – der Tipp nennt sie, damit der Staat weiß, worum es geht (nie den Spieler).
 * Gespeichert als letzte Aktivität je Subjekt (crime_heat.activity, V092).
 */
export type HeatActivity = 'drugs' | 'weapons' | 'protection' | 'burglary' | 'shoprob' | 'smuggling' | 'laundering' | 'poaching' | 'fence';
export const HEAT_ACTIVITY_TEXT: Readonly<Record<HeatActivity, string>> = {
  drugs: 'Drogenproduktion bzw. Drogenhandel',
  weapons: 'illegale Waffenherstellung',
  protection: 'Schutzgelderpressung',
  burglary: 'eine Einbruchsserie',
  shoprob: 'eine Serie von Ladenüberfällen',
  smuggling: 'Schmuggel',
  laundering: 'Geldwäsche',
  poaching: 'Wilderei',
  fence: 'Hehlerei',
};
const isActivity = (v: unknown): v is HeatActivity => typeof v === 'string' && Object.prototype.hasOwnProperty.call(HEAT_ACTIVITY_TEXT, v);

/** HEAT2: Tipp-/Razzia-Text nach Aktivitätsart; ohne Art (Altbestand) der bisherige allgemeine Text */
export function heatAlertText(kind: 'tip' | 'raid', activity: HeatActivity | null): string {
  if (!activity)
    return kind === 'raid'
      ? 'Razzia-Hinweis: Mehrere Quellen bestätigen illegale Produktion im markierten Gebiet!'
      : 'Anonymer Tipp: Verdächtige Aktivitäten (Drogen/Waffen) im markierten Gebiet.';
  const what = HEAT_ACTIVITY_TEXT[activity];
  return kind === 'raid' ? `Razzia-Hinweis: Mehrere Quellen bestätigen ${what} im markierten Gebiet!` : `Anonymer Tipp: Hinweis auf ${what} im markierten Gebiet.`;
}

/** HEAT2: Betrag → Heat anteilig je Einheit (z. B. 8 Heat je 10.000 $ → 2.500 $ = 2 Heat); ungültig/≤ 0 → 0 */
export const heatPer = (amount: number, unit: number, perUnit: number): number => (Number.isFinite(amount) && amount > 0 && unit > 0 ? (amount / unit) * perUnit : 0);
export const MAX_HEAT = 100;
/** Standardwerte (live: tipAt()/raidAt()/… aus den Einstellungen) */
export const TIP_AT = 40;
export const RAID_AT = 80;
const REARM = 10;
/** Abbau je 10 min (≈ 18 je Stunde) – Standard; live über decayAmount() */
export const DECAY = 3;
const DECAY_MS = 10 * 60_000;
const SAVE_MS = 60_000;
export const RELOCATE_M = 1000;
export const BRIBE_COST = 10_000;
export const BRIBE_HEAT = 25;
export const tipAt = (): number => S.tipAt.get();
export const raidAt = (): number => S.raidAt.get();
export const decayAmount = (): number => S.decay.get();
export const bribeCost = (): number => S.bribeCost.get();
export const bribeHeat = (): number => S.bribeHeat.get();
/** Hinweis-Gebiet: Verschiebung und Radius in m (Tipp / Razzia) */
const area = (kind: 'tip' | 'raid') => (kind === 'tip' ? { shift: S.tipShift.get(), radius: S.tipRadius.get() } : { shift: S.raidShift.get(), radius: S.raidRadius.get() });
/** ARMYPAT 14.12.2026: PD-Aufgaben; Rest (drugs, weapons, smuggling, laundering, fence) = FIB-Aufgabe (FIB zuerst, bei zu wenig FIB auch SAPD/Army) */
const PD_ACTIVITIES: ReadonlySet<HeatActivity> = new Set<HeatActivity>(['burglary', 'shoprob', 'poaching', 'protection']);

const R = defineRights('Heat', {
  view: { label: 'Heat-Werte ansehen (/heat)', minRank: 5 },
});

export interface HeatEntry {
  heat: number;
  pos: Vec3;
  /** 0 = kein Hinweis gemeldet, 1 = Tipp, 2 = Razzia */
  level: number;
  lastRelocate: number;
  lastBribe: number;
  /** HEAT2: letzte Aktivitätsart (null = unbekannt/Altbestand → allgemeiner Tipp-Text) */
  activity: HeatActivity | null;
}
const heat = new Map<string, HeatEntry>();
const dirty = new Set<string>();
let hintId = 0;

/** Gang → `f:<id>`, sonst `c:<Charakter-ID>` */
export const subjectOf = (c: Pick<Character, 'fractionId' | 'characterId'>): string => (isGang(c.fractionId) ? `f:${c.fractionId}` : `c:${c.characterId}`);
export const heatOf = (subject: string): number => heat.get(subject)?.heat ?? 0;

/** Preisaufschlag je Heat-Punkt beim Händler (100 Heat → +40 %) – Standard; live über heat.priceBonusPercent */
export const PRICE_BONUS_PER_HEAT = 0.004;
const priceBonusPerHeat = (): number => S.priceBonus.get() / 100;
/**
 * 13.12.2026 (BALANCING.md V8): Der Heat-Aufschlag gilt nur noch für Drogen und Gold – Kokain 27, Joints 57,
 * Goldbarren 71 (Verkaufswege nativeUI_sellDrugs/-Joints/-Gold in drug-dealer.ts). Waffen und alle übrigen Waren
 * haben einen festen Preis: +40 % auf 50.000–90.000 $ machte aus ≈ 4.000 $ Marge bis zu 34.500 $.
 */
export const HEAT_BONUS_ITEMS: ReadonlySet<number> = new Set([27, 57, 71]);
/** Preisfaktor nach der (Gang-)Heat des Verkäufers – gilt für HEAT_BONUS_ITEMS (Anzeige im Dealer-Menü) */
export const heatPriceFactor = (c: Pick<Character, 'fractionId' | 'characterId'>): number => 1 + heatOf(subjectOf(c)) * priceBonusPerHeat();
/** 13.12.2026 (V8): Preisfaktor für ein bestimmtes Item – Heat-Aufschlag nur für HEAT_BONUS_ITEMS, sonst fest 1 */
export const heatPriceFactorFor = (c: Pick<Character, 'fractionId' | 'characterId'>, itemId: number): number => (HEAT_BONUS_ITEMS.has(itemId) ? heatPriceFactor(c) : 1);

/** Razzia gewonnen: Heat des Subjekts auf 0 */
export function resetHeat(subject: string): void {
  const e = heat.get(subject);
  if (!e) return;
  e.heat = 0;
  e.level = 0;
  dirty.add(subject);
}

const entry = (subject: string, pos: Vec3): HeatEntry => {
  let e = heat.get(subject);
  if (!e) heat.set(subject, (e = { heat: 0, pos, level: 0, lastRelocate: -Infinity, lastBribe: -Infinity, activity: null }));
  return e;
};

/**
 * Heat erhöhen; pos = Ort der Aktivität in der Welt (Eingang, nicht Innenraum).
 * HEAT2 (14.12.2026): activity = Art der Aktivität für den Tipp-Text; ohne Angabe bleibt die gespeicherte Art.
 */
export function addHeat(subject: string, amount: number, pos: Vec3, now = Date.now(), random: () => number = Math.random, activity?: HeatActivity): void {
  if (!(amount > 0)) return; // HEAT2: auch NaN abweisen (Beträge/Einstellungen)
  const e = entry(subject, pos);
  if (activity) e.activity = activity;
  if (e.heat > 0 && dist(e.pos, pos) > S.relocateM.get() && now - e.lastRelocate >= relocateCooldownMs()) {
    e.heat *= 1 - S.relocatePercent.get() / 100; // Standortwechsel: die Spur verliert sich teilweise
    e.lastRelocate = now;
  }
  e.pos = pos;
  e.heat = Math.min(MAX_HEAT, e.heat + amount);
  dirty.add(subject);
  checkThresholds(subject, e, random);
}
export const addHeatFor = (c: Pick<Character, 'fractionId' | 'characterId'>, amount: number, pos: Vec3, activity?: HeatActivity): void =>
  addHeat(subjectOf(c), amount, pos, Date.now(), Math.random, activity);

function checkThresholds(subject: string, e: HeatEntry, random: () => number): void {
  const tip = tipAt();
  const raid = raidAt();
  const level = e.heat >= raid ? 2 : e.heat >= tip ? 1 : 0;
  if (level > e.level) {
    e.level = level;
    alertPolice(e, level === 2 ? 'raid' : 'tip', random);
    log.info(`${subject}: Heat ${e.heat.toFixed(1)} → ${level === 2 ? 'Razzia-Hinweis' : 'Tipp'}`);
  }
  // erneut scharf erst deutlich unter der Schwelle
  if (e.level === 2 && e.heat < raid - REARM) e.level = 1;
  if (e.level === 1 && e.heat < tip - REARM) e.level = 0;
}

function alertPolice(e: HeatEntry, kind: 'tip' | 'raid', random: () => number): void {
  const { shift, radius } = area(kind);
  const angle = random() * Math.PI * 2;
  const d = random() * shift;
  const x = Math.round(e.pos.x + Math.cos(angle) * d);
  const y = Math.round(e.pos.y + Math.sin(angle) * d);
  const id = ++hintId;
  const text = heatAlertText(kind, e.activity); // HEAT2: Art der Aktivität, nie der Spieler
  alertState(e.activity && !PD_ACTIVITIES.has(e.activity) ? 'fib' : 'pd', {
    color: kind === 'raid' ? 'red' : 'yellow', header: kind === 'raid' ? 'Razzia' : 'Hinweis', text,
    each: (o) => o.player.triggerEvent('heat_hint', id, x, y, e.pos.z, radius, hintSeconds()),
  });
}

/** Abbau über Zeit */
export function decayHeat(): void {
  for (const [subject, e] of heat) {
    e.heat = Math.max(0, e.heat - decayAmount());
    checkThresholds(subject, e, Math.random);
    dirty.add(subject);
    if (e.heat === 0 && e.level === 0) heat.delete(subject);
  }
}

/** Informant bestechen (am Dealer): Geld gegen Heat */
export function bribe(c: Character, now = Date.now()): string | null {
  const subject = subjectOf(c);
  const e = heat.get(subject);
  if (!e || e.heat < 1) return 'Hier gibt es nichts zu vertuschen.';
  if (now - e.lastBribe < bribeCooldownMs()) return 'Der Informant will dich gerade nicht sehen. Komm später wieder.';
  const cost = bribeCost();
  if (c.moneyHand < cost) return `Du brauchst $ ${cost} Bargeld.`;
  if (cost > 0) c.handTransaction('Informant bestochen', -cost);
  e.heat = Math.max(0, e.heat - bribeHeat());
  e.lastBribe = now;
  dirty.add(subject);
  checkThresholds(subject, e, Math.random);
  return null;
}

/* ---------- Speicherung ---------- */

export async function loadHeat(q: Queryable = db()): Promise<number> {
  // HEAT2: activity (V092) – SELECT *, damit ein Stand ohne die Spalte weiter lädt (Art dann unbekannt)
  const rows = await q.query<{ subject: string; heat: number; x: number; y: number; z: number; level: number; activity?: unknown }>('SELECT * FROM `crime_heat`');
  heat.clear();
  for (const r of rows)
    heat.set(String(r.subject), {
      heat: Number(r.heat),
      pos: { x: Number(r.x), y: Number(r.y), z: Number(r.z) },
      level: Number(r.level),
      lastRelocate: -Infinity,
      lastBribe: -Infinity,
      activity: isActivity(r.activity) ? r.activity : null,
    });
  return rows.length;
}

/** 12.12.2026: Heat auf 2 Nachkommastellen speichern (roundMoney rundete auf ganze Zahlen – Abbau ging verloren) */
export async function saveHeat(q: Queryable = db()): Promise<void> {
  for (const subject of [...dirty]) {
    dirty.delete(subject);
    const e = heat.get(subject);
    try {
      if (!e) await q.execute('DELETE FROM `crime_heat` WHERE `subject` = ?', [subject]);
      else
        await q.execute(
          // HEAT2: letzte Aktivitätsart (Spalte activity, V092)
          'INSERT INTO `crime_heat` (`subject`, `heat`, `x`, `y`, `z`, `level`, `activity`) VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE `heat` = VALUES(`heat`), `x` = VALUES(`x`), `y` = VALUES(`y`), `z` = VALUES(`z`), `level` = VALUES(`level`), `activity` = VALUES(`activity`)',
          [subject, round2(e.heat), e.pos.x, e.pos.y, e.pos.z, e.level, e.activity],
        );
    } catch (err) {
      // Gesamtprüfung 13.12.2026: bei Fehler wieder als geändert markieren – dirty wurde oben schon entfernt, sonst
      // ginge der Stand bis zur nächsten Heat-Änderung verloren; der nächste heatSave versucht es erneut.
      dirty.add(subject);
      log.error(`Heat ${subject} speichern`, err);
    }
  }
}

export function registerHeat(): void {
  every('heatDecay', DECAY_MS, decayHeat);
  every('heatSave', SAVE_MS, () => void saveHeat());
  command('/heat', ({ p }) => {
    if (!can(p, R.view)) return;
    const list = [...heat.entries()].sort((a, b) => b[1].heat - a[1].heat).slice(0, 10);
    if (!list.length) return notify(p, 'yellow', 'Heat', 'Niemand hat gerade Heat.');
    notify(p, 'yellow', 'Heat', list.map(([s, e]) => `${s}: ${e.heat.toFixed(0)}`).join(' · '), 15);
  });
}

/** Für Tests */
export function resetHeatForTests(): void {
  heat.clear();
  dirty.clear();
}
export const heatEntry = (subject: string) => heat.get(subject);
