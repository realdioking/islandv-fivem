import { every } from '../core/timers';
import { playAnimation } from './animation';
import { savedWalkingStyle } from './animation-menu';
import { characters, type Character } from './character';

/**
 * Ausnüchtern – Load/SaveThreads.cs checkDrunkPlayers (alle 4 Minuten). Fehlte im Port: der Pegel sank nie.
 * - Ab Pegel 4,0: 30 s Erbrechen (missheistfbi3b_ig8_2/cpr_to_cower_victim, Flag 10, eingefroren, Fortschrittsbalken).
 * - Pegel −0,1 je Durchlauf; fällt er auf 0,6 oder darunter, endet der Rausch (Pegel 0, Effekte aus).
 * Abweichung: danach gilt wieder der gespeicherte Laufstil statt „none“ (Betreiberwunsch, V013).
 */
export const SOBER_INTERVAL_MS = 4 * 60 * 1000;

export function soberUp(c: Character): void {
  if (!(c.drunkLevel > 0)) return;
  const p = c.player;
  if (c.drunkLevel >= 4.0) {
    c.itemUse = true;
    playAnimation(c, 'missheistfbi3b_ig8_2', 'cpr_to_cower_victim', { flag: 10, duration: 30000, freeze: true });
    p.triggerEvent('progress_visible', true);
    p.triggerEvent('progress_value', 30);
  }
  if (c.drunkLevel - 0.1 > 0.6) {
    c.drunkLevel -= 0.1;
    return;
  }
  c.drunkLevel = c.drunkLevel - 0.1 > 0 ? c.drunkLevel - 0.1 : 0;
  if (p.serverShared('drunk') === true) endDrunk(c);
}

/** Rauschende: Pegel 0, Effekte aus, gespeicherter Laufstil (auch Kochsalzlösung, Item 125) */
export function endDrunk(c: Character): void {
  const p = c.player;
  c.drunkLevel = 0;
  p.triggerEvent('player_undrunk');
  p.setShared('drunk', false);
  p.setShared('walkingStyle', savedWalkingStyle(c));
  p.triggerEvent('player_stopEffect', 'MenuMGIn');
  p.triggerEvent('player_stopEffect', 'PPFilter');
  p.triggerEvent('player_stopEffect', 'Rampage');
}

export function registerDrunk(): void {
  every('drunk', SOBER_INTERVAL_MS, () => {
    for (const c of characters.values()) if (c.loaded && c.online) soberUp(c);
  });
}
