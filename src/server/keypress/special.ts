import { playAnimation, stopAnimationInstant } from '../character/animation';
import { characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import { logItemUse } from '../core/gamelog';
import { isConnected } from '../core/player';

/**
 * Schnelltasten `,` (Erste Hilfe) und `.` (Weste) – RemoteEvent/Keypress/PressSpecialEvent.cs.
 * In Paintball und Fraktionskampf ohne Item (wie im Bestand), sonst wird ein Item aus Taschen oder Rucksack verbraucht.
 *
 * Abweichungen (BUG-130):
 * - Der Bestand verbrauchte den Erste-Hilfe-Kasten im Dienst doppelt (beim Start und am Ende); außerhalb des Dienstes
 *   wählte er Item 365 (existiert nicht) – die Heilung lief dann ohne Verbrauch, wenn nur Kasten 1 im Rucksack lag.
 *   Bei der Weste genauso: im Dienst ohne Dienstweste 201 gab es die Weste umsonst. Jetzt wird genau ein vorhandenes
 *   Item verbraucht (bevorzugt die Dienst- bzw. Zivilvariante, sonst die andere), und zwar erst bei Erfolg.
 * - Nicht tot oder gefesselt (der Bestand heilte auch Tote auf 100).
 */
const FIRST_AID = [1, 365] as const;
const VESTS = [201, 10] as const;

function pickItem(c: Character, preferred: number, other: number): number | undefined {
  for (const id of [preferred, other]) if (c.inv.hasItem(id) || c.inv.hasBackpackItem(id)) return id;
  return undefined;
}
function consume(c: Character, id: number): boolean {
  if (c.inv.hasItem(id)) c.inv.consumeOne(id);
  else if (c.inv.hasBackpackItem(id)) c.inv.takeBackpackItem(id, 1);
  else return false;
  logItemUse(c.characterId, id);
  return true;
}

function quickUse(c: Character, kind: 'heal' | 'vest'): void {
  if (c.itemUse || c.dead || c.cuffed || c.policeCuffed) return;
  const free = c.inPaintball || c.fracFight;
  const [duty, civil] = kind === 'heal' ? [FIRST_AID[0], FIRST_AID[1]] : [VESTS[0], VESTS[1]];
  const item = free ? undefined : pickItem(c, c.duty ? duty : civil, c.duty ? civil : duty);
  if (!free && item === undefined) return;
  const p = c.player;
  c.task += 1;
  const task = c.task;
  c.itemUse = true;
  const ms = kind === 'heal' ? 3000 : 5000;
  if (kind === 'heal') playAnimation(c, 'amb@medic@standing@tendtodead@idle_a', 'idle_a', { flag: 9, duration: ms, freeze: true });
  else playAnimation(c, 'anim@heists@narcotics@funding@gang_idle', 'gang_chatting_idle01', { flag: 1, duration: -1, freeze: true });
  p.triggerEvent('progress_visible', true);
  p.triggerEvent('progress_value', ms / 1000);
  setTimeout(() => {
    if (!isConnected(p)) return;
    const ok = c.task === task && !c.dead && (item === undefined || consume(c, item));
    if (ok && kind === 'heal') {
      p.setHealth(100);
      c.health = 100;
    } else if (ok) {
      p.armor = 100;
      c.armor = 100;
    }
    if (kind === 'vest') {
      c.itemUse = false;
      stopAnimationInstant(c);
      p.triggerEvent('progress_visible', false);
    }
  }, ms);
}

export function registerQuickKeys(): void {
  onClient('press_comma', [], (p) => {
    const c = characterOf(p);
    if (c) quickUse(c, 'heal');
  });
  onClient('press_dot', [], (p) => {
    const c = characterOf(p);
    if (c) quickUse(c, 'vest');
  });
}

export { quickUse as quickUseForTests };
