import { characters } from '../character/character';
import { hooks } from '../core/hooks';
import { isConnected } from '../core/player';
import { every } from '../core/timers';
import { hasPhone } from './data';

/**
 * Phase 3 – Dynamic Island (ROADMAP „Handy: eingesteckt nur Oberteil sichtbar, Anruf-/SMS-Anzeige mit Lauftext“).
 * Der Server meldet nur, ob der Charakter ein Handy dabei hat (smartphone_island) – geprüft alle CHECK_MS, gesendet
 * nur bei Änderung. So braucht es keinen Eingriff an den vielen Stellen, an denen ein Handy ins Inventar kommt.
 * Anruf, SMS und Flugmodus kennt der Client bereits aus den bestehenden Events (Anzeige: hud/PhoneIsland.vue).
 */
export const CHECK_MS = 5000;
const sent = new Map<number, boolean>();

export function syncIslands(): void {
  for (const c of characters.values()) {
    if (!c.loaded || !isConnected(c.player)) continue;
    const has = hasPhone(c);
    if (sent.get(c.player.id) === has) continue;
    sent.set(c.player.id, has);
    c.player.triggerEvent('smartphone_island', has);
  }
}

export function registerPhoneIsland(): void {
  every('phoneIsland', CHECK_MS, syncIslands);
  hooks.playerLeaving.add('phoneIsland', (p) => {
    sent.delete(p.id);
  });
}

/** Für Tests */
export function resetIslands(): void {
  sent.clear();
}
