import type { Character } from '../character/character';
import { logKeypress } from '../core/gamelog';
import { createLogger } from '../core/logger';
import type { IvPlayer } from '../core/player';

/**
 * L-Taste (RemoteEvent/Keypress/PressLEvent.cs): Türen, Fraktionsbasis, Interiors, Häuser, Lagertore, Fahrzeuge,
 * Jumppoints – jedes System hängt sich mit einem Handler ein (Reihenfolge wie im Bestand), der erste mit true gewinnt.
 * Vorbedingung wie im Bestand (OPEN-V2): gefesselt/tot/im Gefängnis sperrt nur Fraktionen 1–6; Ped-Modelle nie.
 */
type PressLHandler = (p: IvPlayer, c: Character) => boolean | Promise<boolean>;
const handlers: { name: string; fn: PressLHandler }[] = [];
const log = createLogger('press_l');

export function onPressL(name: string, fn: PressLHandler): void {
  handlers.push({ name, fn });
}

export async function pressL(p: IvPlayer, c: Character): Promise<void> {
  logKeypress(c.characterId, 'L');
  if ((c.cuffed || c.dead || c.inPrison || c.policeCuffed) && c.fractionId >= 1 && c.fractionId <= 6) return;
  if (c.pedId !== 0) return;
  for (const h of handlers) {
    try {
      if (await h.fn(p, c)) return;
    } catch (e) {
      log.error(`L-Handler ${h.name} fehlgeschlagen`, e);
    }
  }
}
