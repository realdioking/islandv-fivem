import type { Character } from '../character/character';

/**
 * Nebenwirkungen, wenn bestimmte Items die Tasche verlassen (Ablegen, Geben, Verschieben).
 * Im Bestand stand derselbe Code mehrfach in InventoryEvent.cs; hier einmal, und Systeme können sich anhängen.
 */
export const ITEM_PHONE = 4;
export const ITEM_RADIO = 22;

type LeaveHook = (c: Character) => void;
const leaveHooks = new Map<number, LeaveHook[]>();

/**
 * Handy (4): laufenden Anruf beenden – hängt am Smartphone-System (phoneNumber/inCall), das sich hier anmeldet.
 * Bis dahin kann es keinen Anruf geben, der zu beenden wäre.
 */
export function onItemLeavesPocket(itemId: number, hook: LeaveHook): void {
  leaveHooks.set(itemId, [...(leaveHooks.get(itemId) ?? []), hook]);
}
export function itemLeftPocket(c: Character, itemId: number): void {
  for (const h of leaveHooks.get(itemId) ?? []) h(c);
}

/** Funk aus (inventory_giveItem, Quelle Tasche in inventory_moveItem): nur beim letzten Funkgerät. */
export function radioOffIfLast(c: Character): void {
  if (c.inv.getItemAmount(ITEM_RADIO) === 1) radioOff(c);
}

/** Funk aus beim Wegwerfen (inventory_dropItems) – dort im Bestand ohne Mengenprüfung. */
export function radioOff(c: Character): void {
  const p = c.player;
  p.setShared('funkKanal', -1);
  p.setShared('funkStayOnline', false);
  p.setShared('funkPushToTalk', false);
  p.triggerEvent('funk_setdata', -1);
  p.triggerEvent('stats_setFunk', false);
}

/** Funk aus nach dem Verschieben aus der Tasche (inventory_moveItem, Block „if (possible) … oldInv == 0“) – unabhängig von der Menge. */
export function radioOffAfterMove(c: Character): void {
  const p = c.player;
  p.setShared('funkKanal', -1);
  p.triggerEvent('hud_setFunk', false);
  p.triggerEvent('funk_setdata', -1);
  p.setShared('funkPushToTalk', false);
  p.setShared('funkStayOnline', false);
}
