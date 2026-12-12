import type { Character } from '../character/character';
import { detect } from './strikes';

/**
 * Phase 1b Teil 2 – Wirtschaft: auffällige Geld-/Item-Zugänge in kurzer Zeit.
 * Nur ein Hinweis ans Team (Stufe „info“, zählt nie zur automatischen Strafe): große Zugänge gibt es auch legal
 * (Hausverkauf, Admin-Auszahlung, Lager leeren). Das Team prüft mit /acinfo und den Geld-Logs.
 * Geld: Summe aller Buchungen über `bankTransaction`/`handTransaction` im Fenster (netto) – Ein-/Auszahlen am ATM
 * hebt sich auf, Ausgaben verringern den Wert. Items: jeder Zugang ins Charakterinventar (auch aus Lagern).
 */
export const ECONOMY_RULES = { windowMs: 10 * 60_000, moneyNotice: 250_000, itemNotice: 1_000 };

interface Flow {
  entries: { amount: number; at: number }[];
  noticedAt: number;
}
const money = new Map<number, Flow>();
const items = new Map<number, Flow>();

function add(map: Map<number, Flow>, key: number, amount: number, now: number): number {
  let f = map.get(key);
  if (!f) map.set(key, (f = { entries: [], noticedAt: 0 }));
  f.entries = f.entries.filter((e) => now - e.at <= ECONOMY_RULES.windowMs);
  f.entries.push({ amount, at: now });
  return f.entries.reduce((s, e) => s + e.amount, 0);
}

function notice(map: Map<number, Flow>, key: number, now: number): boolean {
  const f = map.get(key)!;
  // je Fenster höchstens ein Hinweis
  if (now - f.noticedAt < ECONOMY_RULES.windowMs) return false;
  f.noticedAt = now;
  return true;
}

export function trackMoneyChange(c: Character, amount: number, title: string, now = Date.now()): void {
  if (!Number.isFinite(amount) || amount === 0 || !c.loaded) return;
  const total = add(money, c.characterId, amount, now);
  if (amount > 0 && total >= ECONOMY_RULES.moneyNotice && notice(money, c.characterId, now)) {
    void detect(c, 'economy_money', 'info', `$${Math.round(total)} in ${ECONOMY_RULES.windowMs / 60_000} min (zuletzt „${title}“ +$${Math.round(amount)})`, now);
  }
}

export function trackItemGain(c: Character, itemId: number, amount: number, now = Date.now()): void {
  if (!(amount > 0) || !c.loaded) return;
  const total = add(items, c.characterId, amount, now);
  if (total >= ECONOMY_RULES.itemNotice && notice(items, c.characterId, now)) {
    void detect(c, 'economy_items', 'info', `${total} Items in ${ECONOMY_RULES.windowMs / 60_000} min (zuletzt Item ${itemId} ×${amount})`, now);
  }
}

export function forgetEconomy(characterId: number): void {
  money.delete(characterId);
  items.delete(characterId);
}
