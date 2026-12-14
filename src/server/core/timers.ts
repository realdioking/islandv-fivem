import { createLogger } from './logger';

/**
 * Wiederkehrende Aufgaben (Ersatz für das rekursive NAPI.Task.Run(..., delay) in SaveThreads.cs).
 * Die nächste Ausführung startet erst nach Ende der vorherigen (keine Überlappung, wie im Bestand).
 */
const log = createLogger('timer');
const active = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Gesamtprüfung 13.12.2026 (Perf., Fund 14): Takte ab einer Minute liefen gleichphasig – alle starteten beim Boot
 * gleichzeitig (dutyTimeTick, contracts, season, ops, achievementsSave, heatSave …) und erzeugten jede Minute einen
 * DB-Burst. Ab STAGGER_FROM_MS bekommt der erste Lauf deshalb einen festen Versatz aus dem Timernamen
 * (0–59 s in ganzen Sekunden, höchstens kürzer als das Intervall), der zum Intervall HINZUKOMMT: kein Takt läuft früher
 * als bisher, nur bis zu 59 s später zum ersten Mal; danach im gewohnten Abstand. Fest statt zufällig, damit das
 * Verhalten über Neustarts nachvollziehbar bleibt. Kürzere Takte (Sekundentakte, 10-s-Speicherlauf) bleiben unverändert.
 */
export const STAGGER_FROM_MS = 60_000;
const STAGGER_MAX_S = 60;

/** fester Startversatz (ms) eines Timers; 0 für Takte unter STAGGER_FROM_MS */
export function startOffsetFor(name: string, intervalMs: number): number {
  if (intervalMs < STAGGER_FROM_MS) return 0;
  // FNV-1a über den Namen → gleichmäßig verteilte Sekunde 0–59
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const maxS = Math.min(STAGGER_MAX_S, Math.floor(intervalMs / 1000));
  return (h % maxS) * 1000;
}

export interface EveryOptions {
  /** Zusätzliche Verzögerung des ersten Laufs (ms); Standard: startOffsetFor(name, intervalMs). 0 = ohne Versatz. */
  startOffsetMs?: number;
}

export function every(name: string, intervalMs: number, fn: () => void | Promise<void>, opts: EveryOptions = {}): void {
  if (active.has(name)) throw new Error(`Timer "${name}" läuft bereits`);
  const run = async () => {
    try {
      await fn();
    } catch (e) {
      log.error(`Timer "${name}" fehlgeschlagen`, e);
    }
    if (active.has(name)) active.set(name, setTimeout(run, intervalMs));
  };
  const offset = Math.max(0, opts.startOffsetMs ?? startOffsetFor(name, intervalMs));
  active.set(name, setTimeout(run, intervalMs + offset));
}

export function after(ms: number, fn: () => void | Promise<void>): void {
  setTimeout(() => {
    Promise.resolve()
      .then(fn)
      .catch((e) => log.error('Verzögerte Aufgabe fehlgeschlagen', e));
  }, ms);
}

export function stop(name: string): void {
  const t = active.get(name);
  if (t) clearTimeout(t);
  active.delete(name);
}

export function activeTimers(): string[] {
  return [...active.keys()];
}
