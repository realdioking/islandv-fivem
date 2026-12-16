import { createLogger } from './logger';
import type { IvPlayer } from './player';

/**
 * CHECKAUTO (14.12.2026): zentraler, schlanker Beobachtungspunkt für „Spieler hat etwas ausgelöst“ – genutzt nur von
 * der Ingame-Testcheckliste (devtools/checklist.ts) auf dem Testserver, um Punkte automatisch als „erkannt“ zu markieren.
 *
 * Meldestellen (nur diese drei, keine Fachmodule):
 * - `cmd`:   chat/chat.ts handleChat – Befehl hat die Zugangsprüfung bestanden und der Handler lief ohne Ausnahme.
 * - `event`: core/events.ts onClient – Client-Event wurde angenommen (Ratenlimit, Login, Argumente) und lief ohne Ausnahme.
 *
 * CHECKLIST3 (16.12.2026, Betreiber: „es soll wirklich funktioniert haben“): `cmd` und `event` zählen nur, wenn der
 * Spieler während des Handlers KEINE Fehlermeldung bekommen hat. Fehler, fehlende Rechte, falsche Eingaben und
 * Benutzungshinweise meldet der Bestand mit roter Notification (core/notify.ts → markFailure). Meldestellen merken
 * sich vorher den Fehlerzähler (failureMark) und übergeben ihn an reportActivity. Vorsichtig statt großzügig: eine rote
 * Meldung eines gleichzeitig laufenden anderen Events desselben Spielers verhindert die Erkennung (Punkt bleibt offen).
 * Hooks werden von Fachmodulen erst nach erfolgreichem Ablauf ausgelöst und bleiben unverändert.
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
/** CHECKLIST3: Fehlermeldungen je Spieler (nur mit Beobachter gezählt; WeakMap → kein Aufräumen nötig) */
const failures = new WeakMap<object, number>();

/** CHECKLIST3: Spieler hat eine Fehlermeldung bekommen (core/notify.ts bei roter Notification) */
export function markFailure(player: object): void {
  if (observer === null) return;
  failures.set(player, (failures.get(player) ?? 0) + 1);
}

/** CHECKLIST3: aktueller Fehlerzähler – vor dem Handler merken, an reportActivity übergeben */
export function failureMark(player: object): number {
  return observer === null ? 0 : (failures.get(player) ?? 0);
}

/** Beobachter setzen (null = entfernen). Es gibt genau einen – ein zweiter ersetzt den ersten. */
export function setActivityObserver(fn: ActivityObserver | null): void {
  observer = fn;
}

/**
 * Meldet eine Aktivität an den Beobachter (falls vorhanden). Wirft nie. Mit `sinceMark` (failureMark vor dem Handler)
 * wird nichts gemeldet, wenn der Spieler seitdem eine Fehlermeldung bekommen hat (CHECKLIST3).
 */
export function reportActivity(kind: ActivityKind, name: string, player: IvPlayer, sinceMark?: number): void {
  if (observer === null) return;
  if (sinceMark !== undefined && (failures.get(player) ?? 0) !== sinceMark) return;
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
