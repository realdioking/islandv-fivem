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

/**
 * ECANCEL 15.12.2026 (Betreiber: „E bricht ab, aber es wird trotzdem durchgezogen“): Der Client schickt beim Loslassen
 * von E zuerst press_eWeste (Abbruch) und direkt danach press_e. Ohne Sperre startete das zweite Ereignis dieselbe
 * Aktion am selben Ort sofort neu (Verkauf, Labor, Sammeln …). Nach einem Abbruch wird E für kurze Zeit ignoriert.
 */
export const E_AFTER_CANCEL_MS = 800;

export async function pressE(p: IvPlayer, c: Character, now = Date.now()): Promise<void> {
  if (c.chatOpen) return;
  if (now - c.eCancelAt < E_AFTER_CANCEL_MS) return;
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

/** Nur für Tests: einen Handler wieder entfernen */
export function removePressEHandlerForTests(name: string): void {
  const i = handlers.findIndex((h) => h.name === name);
  if (i >= 0) handlers.splice(i, 1);
}
