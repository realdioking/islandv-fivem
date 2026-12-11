import type { Character } from '../character/character';
import { characterOf } from '../character/character';
import { onClient } from '../core/events';
import { logKeypress } from '../core/gamelog';
import { createLogger } from '../core/logger';
import type { IvPlayer } from '../core/player';

/**
 * F10 (RemoteEvent/Keypress/PressF10Event.cs): Tuning (Mechaniker, VEH-04), danach Dealer-Erpressung und Schutzgeld
 * (FRA). Jedes System hängt sich in Bestandsreihenfolge ein, der erste Handler mit true gewinnt.
 */
type PressF10Handler = (p: IvPlayer, c: Character) => boolean | Promise<boolean>;
const handlers: { name: string; fn: PressF10Handler }[] = [];
const log = createLogger('press_f10');

export function onPressF10(name: string, fn: PressF10Handler): void {
  handlers.push({ name, fn });
}

export async function pressF10(p: IvPlayer, c: Character): Promise<void> {
  logKeypress(c.characterId, 'F10');
  for (const h of handlers) {
    try {
      if (await h.fn(p, c)) return;
    } catch (e) {
      log.error(`F10-Handler ${h.name} fehlgeschlagen`, e);
    }
  }
}

let registered = false;
export function registerPressF10(): void {
  if (registered) return;
  registered = true;
  onClient('press_f10', [], async (p) => {
    const c = characterOf(p);
    if (c) await pressF10(p, c);
  });
}
