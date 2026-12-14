import { emitAll } from '../core/events';
import { hooks } from '../core/hooks';
import { announceAll } from '../core/notify';
import { every } from '../core/timers';
import { setDefconLevel } from '../fraction/army-patrol';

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

/**
 * DEFCON-Automatik (SaveThreads.startDefconTimer): 23:00 → Stufe 3, 17:00 → Stufe 4, mit Durchsage. Im Bestand nie
 * gestartet; auf Wunsch des Betreibers eingeschaltet (OPEN-W3, 12.12.2026). Höchstens einmal je Uhrzeit und Tag.
 */
let lastDefcon = '';
export function checkDefcon(now = new Date()): void {
  const level = now.getHours() === 23 && now.getMinutes() === 0 ? 3 : now.getHours() === 17 && now.getMinutes() === 0 ? 4 : 0;
  if (level === 0) return;
  const key = `${now.toDateString()} ${now.getHours()}`;
  if (key === lastDefcon) return;
  lastDefcon = key;
  setDefconLevel(level); // ARMYPAT 14.12.2026: Streifendienst-Freigabe der Army folgt der DEFCON-Stufe
  announceAll('DEFCON', `Es wurde DEFCON ${level} ausgerufen!`, '773f3f', 20);
}

export function registerClock(): void {
  every('defcon', 30_000, () => checkDefcon());
  hooks.loginScreen.add('clock', (p) => p.triggerEvent('iv:clock', serverSecondOfDay()));
  every('clockSync', SYNC_MS, () => emitAll('iv:clock', serverSecondOfDay()));
}
