import { createLogger } from './logger';
import type { IvPlayer } from './player';

/**
 * CHECKAUTO (14.12.2026): zentraler, schlanker Beobachtungspunkt für „Spieler hat etwas ausgelöst“ – genutzt nur von
 * der Ingame-Testcheckliste (devtools/checklist.ts) auf dem Testserver, um Punkte automatisch als „erkannt“ zu markieren.
 *
 * Meldestellen (nur diese drei, keine Fachmodule):
 * - `cmd`:   chat/chat.ts handleChat – Befehl hat die Zugangsprüfung bestanden und der Handler lief ohne Ausnahme.
 * - `event`: core/events.ts onClient – Client-Event wurde angenommen (Ratenlimit, Login, Argumente) und lief ohne Ausnahme.
 * - `hook`:  core/hooks.ts HookList.run – Server-Hook wurde ausgelöst (erstes Argument ist der Spieler, sonst keine Meldung).
 *
 * Ohne registrierten Beobachter (Normalbetrieb, kein Testserver) kostet ein Aufruf genau einen Null-Vergleich. Der
 * Beobachter selbst muss synchron und billig sein (Set-Lookup) – er läuft bei jedem Event, Befehl und Hook. Fehler des
 * Beobachters werden gefangen und brechen nie den eigentlichen Ablauf ab.
 */
export type ActivityKind = 'cmd' | 'event' | 'hook';
export type ActivityObserver = (kind: ActivityKind, name: string, player: IvPlayer) => void;

const log = createLogger('activity');
let observer: ActivityObserver | null = null;

/** Beobachter setzen (null = entfernen). Es gibt genau einen – ein zweiter ersetzt den ersten. */
export function setActivityObserver(fn: ActivityObserver | null): void {
  observer = fn;
}

/** Meldet eine Aktivität an den Beobachter (falls vorhanden). Wirft nie. */
export function reportActivity(kind: ActivityKind, name: string, player: IvPlayer): void {
  if (observer === null) return;
  try {
    observer(kind, name, player);
  } catch (e) {
    log.error(`Beobachter für ${kind}:${name} fehlgeschlagen`, e);
  }
}

/** Ist das ein Spielerobjekt (für Hooks mit beliebigem ersten Argument)? */
export function isPlayerLike(value: unknown): value is IvPlayer {
  return typeof value === 'object' && value !== null && typeof (value as { id?: unknown }).id === 'number' && typeof (value as { triggerEvent?: unknown }).triggerEvent === 'function';
}
