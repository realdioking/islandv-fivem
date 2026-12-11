import type { Character } from '../character/character';
import { logKeypress } from '../core/gamelog';
import { createLogger } from '../core/logger';
import type { IvPlayer } from '../core/player';

/**
 * E-Taste (RemoteEvent/Keypress/PressEEvent.cs). Der Bestand prüfte in einer langen Kette Tragen, Türen,
 * Shops, Fahrzeuge … – hier hängt sich jedes System mit einem Handler ein; der erste, der true liefert, gewinnt.
 * Gemeinsame Prüfungen wie im Bestand: nicht bei offenem Chat, nicht in Paintball/Fraktionskampf, Keypress-Log.
 */
type PressEHandler = (p: IvPlayer, c: Character) => boolean | Promise<boolean>;
const handlers: { name: string; fn: PressEHandler }[] = [];
const log = createLogger('press_e');

/** first = vor allen bisherigen Handlern (z. B. Tragen beenden, wie am Anfang von PressEEvent) */
export function onPressE(name: string, fn: PressEHandler, first = false): void {
  if (first) handlers.unshift({ name, fn });
  else handlers.push({ name, fn });
}

export async function pressE(p: IvPlayer, c: Character): Promise<void> {
  if (c.chatOpen) return;
  if (c.inPaintball || c.fracFight) return;
  logKeypress(c.characterId, 'E');
  for (const h of handlers) {
    try {
      if (await h.fn(p, c)) return;
    } catch (e) {
      log.error(`E-Handler ${h.name} fehlgeschlagen`, e);
    }
  }
}
