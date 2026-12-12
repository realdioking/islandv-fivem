import { characters, type Character } from '../character/character';
import { command } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type Vec3 } from '../core/player';
import { defineRights, can } from '../core/rights';
import { every } from '../core/timers';
import { toDbDateTime, parseDbDate } from '../../shared/datetime';
import { Fraction } from '../../shared/fractions';
import { round2 } from '../../shared/math';

/**
 * Phase 3 – Heat der illegalen Händler (Betreiber 12.12.2026: „Heat für die illegalen Dealer; je höher, desto mehr
 * zahlt der Händler“; ADR-026).
 *
 * - Jeder Händler hat eigene Heat. Sie steigt mit dem Umsatz (1 Heat je HEAT_PER_DOLLAR $, Waffenhändler je
 *   WEAPON_HEAT_PER_DOLLAR $) und sinkt alle 10 min um DECAY; höchstens MAX_HEAT.
 * - Preis: +PRICE_BONUS_PER_HEAT je Heat-Punkt (bei 100 Heat +40 %).
 * - Schwellen: ab TIP_AT ein anonymer Tipp, ab RAID_AT ein Razzia-Hinweis an SAPD/FIB im Dienst mit einem
 *   ungefähren Gebiet um den Händler. Jede Schwelle meldet einmal; erneut erst REARM darunter.
 * - Razzia des Staats (fraction/gangwar.ts) gewonnen → Händler neutral, Heat 0, CLOSED_MS geschlossen.
 * - Informant bestechen am Händler: Geld gegen Heat (weniger Risiko, aber auch weniger Preisbonus).
 * - Gespeichert in `dealer_heat` (V022).
 */
const log = createLogger('heat');

export const HEAT_PER_DOLLAR = 5_000;
export const WEAPON_HEAT_PER_DOLLAR = 25_000;
export const MAX_HEAT = 100;
export const PRICE_BONUS_PER_HEAT = 0.004;
export const TIP_AT = 40;
export const RAID_AT = 80;
const REARM = 10;
/** Abbau je 10 min (12 je Stunde) */
export const DECAY = 2;
const DECAY_MS = 10 * 60_000;
const SAVE_MS = 60_000;
export const CLOSED_MS = 3 * 3_600_000;
export const BRIBE_COST = 10_000;
export const BRIBE_HEAT = 25;
const BRIBE_COOLDOWN_MS = 3_600_000;
/** Hinweis-Gebiet: Verschiebung und Radius in m (Tipp / Razzia) */
const AREA = { tip: { shift: 300, radius: 500 }, raid: { shift: 100, radius: 180 } } as const;
const HINT_SECONDS = 15 * 60;
const POLICE: readonly number[] = [Fraction.SAPD, Fraction.FIB];

const R = defineRights('Heat', {
  view: { label: 'Heat der Händler ansehen (/heat)', minRank: 5 },
});

export interface DealerHeat {
  heat: number;
  /** 0 = kein Hinweis gemeldet, 1 = Tipp, 2 = Razzia */
  level: number;
  lastBribe: number;
  /** geschlossen bis (ms), 0 = offen */
  closedUntil: number;
}
const heat = new Map<number, DealerHeat>();
const dirty = new Set<number>();
let hintId = 0;

const entry = (dealerId: number): DealerHeat => {
  let e = heat.get(dealerId);
  if (!e) heat.set(dealerId, (e = { heat: 0, level: 0, lastBribe: -Infinity, closedUntil: 0 }));
  return e;
};
export const heatOf = (dealerId: number): number => heat.get(dealerId)?.heat ?? 0;
/** Preisfaktor durch Heat (1,0 … 1,4) */
export const heatPriceFactor = (dealerId: number): number => 1 + heatOf(dealerId) * PRICE_BONUS_PER_HEAT;
export const closedUntil = (dealerId: number): number => heat.get(dealerId)?.closedUntil ?? 0;
export const isClosed = (dealerId: number, now = Date.now()): boolean => closedUntil(dealerId) > now;

/** Heat aus Umsatz ($) */
export function addSaleHeat(dealerId: number, pos: Vec3, revenue: number, weaponDealer: boolean, random: () => number = Math.random): void {
  const amount = revenue / (weaponDealer ? WEAPON_HEAT_PER_DOLLAR : HEAT_PER_DOLLAR);
  if (!(amount > 0)) return;
  const e = entry(dealerId);
  e.heat = Math.min(MAX_HEAT, e.heat + amount);
  dirty.add(dealerId);
  checkThresholds(dealerId, pos, e, random);
}

function checkThresholds(dealerId: number, pos: Vec3 | null, e: DealerHeat, random: () => number): void {
  const level = e.heat >= RAID_AT ? 2 : e.heat >= TIP_AT ? 1 : 0;
  if (level > e.level && pos) {
    e.level = level;
    alertPolice(pos, level === 2 ? 'raid' : 'tip', random);
    log.info(`Händler ${dealerId}: Heat ${e.heat.toFixed(1)} → ${level === 2 ? 'Razzia-Hinweis' : 'Tipp'}`);
  }
  // erneut scharf erst deutlich unter der Schwelle
  if (e.level === 2 && e.heat < RAID_AT - REARM) e.level = 1;
  if (e.level === 1 && e.heat < TIP_AT - REARM) e.level = 0;
}

function alertPolice(pos: Vec3, kind: 'tip' | 'raid', random: () => number): void {
  const { shift, radius } = AREA[kind];
  const angle = random() * Math.PI * 2;
  const d = random() * shift;
  const x = Math.round(pos.x + Math.cos(angle) * d);
  const y = Math.round(pos.y + Math.sin(angle) * d);
  const id = ++hintId;
  const text =
    kind === 'raid'
      ? 'Razzia-Hinweis: Ein illegaler Händler macht im markierten Gebiet große Geschäfte!'
      : 'Anonymer Tipp: Auffälliger Drogen-/Waffenhandel im markierten Gebiet.';
  for (const o of characters.values()) {
    if (!o.loaded || !o.duty || !POLICE.includes(o.fractionId) || !isConnected(o.player)) continue;
    notify(o.player, kind === 'raid' ? 'red' : 'yellow', kind === 'raid' ? 'Razzia' : 'Hinweis', text, 15);
    o.player.triggerEvent('heat_hint', id, x, y, pos.z, radius, HINT_SECONDS);
  }
}

/** Abbau über Zeit */
export function decayHeat(): void {
  for (const [id, e] of heat) {
    if (e.heat <= 0) continue;
    e.heat = Math.max(0, e.heat - DECAY);
    checkThresholds(id, null, e, Math.random);
    dirty.add(id);
  }
}

/** Razzia gewonnen: Heat weg, CLOSED_MS geschlossen */
export function closeDealer(dealerId: number, now = Date.now()): void {
  const e = entry(dealerId);
  e.heat = 0;
  e.level = 0;
  e.closedUntil = now + CLOSED_MS;
  dirty.add(dealerId);
}

/** Informant bestechen (am Händler): Geld gegen Heat */
export function bribe(c: Character, dealerId: number, now = Date.now()): string | null {
  const e = heat.get(dealerId);
  if (!e || e.heat < 1) return 'Hier gibt es nichts zu vertuschen.';
  if (now - e.lastBribe < BRIBE_COOLDOWN_MS) return 'Der Informant will dich gerade nicht sehen. Komm später wieder.';
  if (c.moneyHand < BRIBE_COST) return `Du brauchst $ ${BRIBE_COST} Bargeld.`;
  c.handTransaction(`Informant bestochen (Händler ${dealerId})`, -BRIBE_COST);
  e.heat = Math.max(0, e.heat - BRIBE_HEAT);
  e.lastBribe = now;
  dirty.add(dealerId);
  checkThresholds(dealerId, null, e, Math.random);
  return null;
}

/* ---------- Speicherung ---------- */

export async function loadHeat(q: Queryable = db()): Promise<number> {
  const rows = await q.query<{ dealer_id: number; heat: number; level: number; closed_until: unknown }>('SELECT `dealer_id`, `heat`, `level`, `closed_until` FROM `dealer_heat`');
  heat.clear();
  for (const r of rows) {
    const closed = parseDbDate(r.closed_until);
    heat.set(Number(r.dealer_id), { heat: Number(r.heat), level: Number(r.level), lastBribe: -Infinity, closedUntil: closed ? closed.getTime() : 0 });
  }
  return rows.length;
}

export async function saveHeat(q: Queryable = db()): Promise<void> {
  for (const id of [...dirty]) {
    dirty.delete(id);
    const e = heat.get(id);
    if (!e) continue;
    try {
      await q.execute(
        'INSERT INTO `dealer_heat` (`dealer_id`, `heat`, `level`, `closed_until`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `heat` = VALUES(`heat`), `level` = VALUES(`level`), `closed_until` = VALUES(`closed_until`)',
        [id, round2(e.heat), e.level, e.closedUntil > 0 ? toDbDateTime(new Date(e.closedUntil)) : null],
      );
    } catch (err) {
      log.error(`Heat Händler ${id} speichern`, err);
    }
  }
}

export function registerHeat(): void {
  every('heatDecay', DECAY_MS, decayHeat);
  every('heatSave', SAVE_MS, () => void saveHeat());
  command('/heat', ({ p }) => {
    if (!can(p, R.view)) return;
    const now = Date.now();
    const list = [...heat.entries()].filter(([, e]) => e.heat > 0 || e.closedUntil > now).sort((a, b) => b[1].heat - a[1].heat);
    if (!list.length) return notify(p, 'yellow', 'Heat', 'Kein Händler hat gerade Heat.');
    notify(p, 'yellow', 'Heat', list.map(([id, e]) => `Händler ${id}: ${e.heat.toFixed(0)}${e.closedUntil > now ? ' (geschlossen)' : ''}`).join(' · '), 15);
  });
}

/** Für Tests */
export function resetHeatForTests(): void {
  heat.clear();
  dirty.clear();
}
export const heatEntry = (dealerId: number) => heat.get(dealerId);
