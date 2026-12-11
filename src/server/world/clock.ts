import { emitAll } from '../core/events';
import { hooks } from '../core/hooks';
import { every } from '../core/timers';

/**
 * WRL-04 Uhrzeit. Bestand (player/index.js syncTime): jeder Client setzte jeden Frame die Uhrzeit seines eigenen
 * Rechners (an Halloween fest 23:00). Abweichung mit Grund: Die Uhrzeit kommt jetzt vom Server, damit alle Spieler
 * dieselbe Tageszeit sehen (Spieler in anderen Zeitzonen oder mit falsch gestellter Uhr sahen sonst Tag statt Nacht).
 * Der Client zählt zwischen den Meldungen selbst weiter; Halloween bleibt clientseitig.
 */
const SYNC_MS = 10 * 60_000;

/** Sekunden seit Mitternacht (Serverzeit) */
export function serverSecondOfDay(now = new Date()): number {
  return now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
}

export function registerClock(): void {
  hooks.loginScreen.add('clock', (p) => p.triggerEvent('iv:clock', serverSecondOfDay()));
  every('clockSync', SYNC_MS, () => emitAll('iv:clock', serverSecondOfDay()));
}
