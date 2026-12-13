import { characters, type Character } from '../character/character';
import { command } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type Vec3 } from '../core/player';
import { defineRights, can } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { HOURS_MS, MINUTES_MS, MINUTES_S, scaledSetting } from '../core/tuning';
import { Fraction, isGang } from '../../shared/fractions';
import { distance3 as dist, round2 } from '../../shared/math';

/**
 * Phase 3 – Heat für Drogen-/Waffenproduktion und Händlerverkauf (Betreiber 12.12.2026: dieses System, nicht nur für
 * Händler; „je höher die Heat, desto mehr zahlt der Händler“; ADR-026).
 * - Preis: Der Händler zahlt dem Verkäufer +PRICE_BONUS_PER_HEAT je Heat-Punkt seiner Gang bzw. seiner eigenen Heat
 *   (bei 100 Heat +40 %) – seit 13.12.2026 (BALANCING.md V8) nur für Drogen/Gold (HEAT_BONUS_ITEMS), Waffen fest.
 * - Razzia des Staats am Händler gewonnen → Heat der Besitzer-Gang auf 0 (resetHeat).
 *
 * - Heat gehört einer Gang (Fraktion 11–40) bzw. bei Zivilisten dem Charakter. Steigt mit Labor-Produktion,
 *   Camper-Küche, Weed-Ernte, Waffen-/Munitionsaufträgen und Dealer-Verkäufen; sinkt alle 10 min um DECAY.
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
};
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
const POLICE: readonly number[] = [Fraction.SAPD, Fraction.FIB];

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
  if (!e) heat.set(subject, (e = { heat: 0, pos, level: 0, lastRelocate: -Infinity, lastBribe: -Infinity }));
  return e;
};

/** Heat erhöhen; pos = Ort der Aktivität in der Welt (Eingang, nicht Innenraum) */
export function addHeat(subject: string, amount: number, pos: Vec3, now = Date.now(), random: () => number = Math.random): void {
  if (amount <= 0) return;
  const e = entry(subject, pos);
  if (e.heat > 0 && dist(e.pos, pos) > S.relocateM.get() && now - e.lastRelocate >= relocateCooldownMs()) {
    e.heat *= 1 - S.relocatePercent.get() / 100; // Standortwechsel: die Spur verliert sich teilweise
    e.lastRelocate = now;
  }
  e.pos = pos;
  e.heat = Math.min(MAX_HEAT, e.heat + amount);
  dirty.add(subject);
  checkThresholds(subject, e, random);
}
export const addHeatFor = (c: Pick<Character, 'fractionId' | 'characterId'>, amount: number, pos: Vec3): void => addHeat(subjectOf(c), amount, pos);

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
  const text =
    kind === 'raid'
      ? 'Razzia-Hinweis: Mehrere Quellen bestätigen illegale Produktion im markierten Gebiet!'
      : 'Anonymer Tipp: Verdächtige Aktivitäten (Drogen/Waffen) im markierten Gebiet.';
  for (const o of characters.values()) {
    if (!o.loaded || !o.duty || !POLICE.includes(o.fractionId) || !isConnected(o.player)) continue;
    notify(o.player, kind === 'raid' ? 'red' : 'yellow', kind === 'raid' ? 'Razzia' : 'Hinweis', text, 15);
    o.player.triggerEvent('heat_hint', id, x, y, e.pos.z, radius, hintSeconds());
  }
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
  const rows = await q.query<{ subject: string; heat: number; x: number; y: number; z: number; level: number }>('SELECT `subject`, `heat`, `x`, `y`, `z`, `level` FROM `crime_heat`');
  heat.clear();
  for (const r of rows) heat.set(String(r.subject), { heat: Number(r.heat), pos: { x: Number(r.x), y: Number(r.y), z: Number(r.z) }, level: Number(r.level), lastRelocate: -Infinity, lastBribe: -Infinity });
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
          'INSERT INTO `crime_heat` (`subject`, `heat`, `x`, `y`, `z`, `level`) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE `heat` = VALUES(`heat`), `x` = VALUES(`x`), `y` = VALUES(`y`), `z` = VALUES(`z`), `level` = VALUES(`level`)',
          [subject, round2(e.heat), e.pos.x, e.pos.y, e.pos.z, e.level],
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
