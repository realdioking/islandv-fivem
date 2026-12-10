import { createLogger } from './logger';

/**
 * Wiederkehrende Aufgaben (Ersatz für das rekursive NAPI.Task.Run(..., delay) in SaveThreads.cs).
 * Die nächste Ausführung startet erst nach Ende der vorherigen (keine Überlappung, wie im Bestand).
 */
const log = createLogger('timer');
const active = new Map<string, ReturnType<typeof setTimeout>>();

export function every(name: string, intervalMs: number, fn: () => void | Promise<void>): void {
  if (active.has(name)) throw new Error(`Timer "${name}" läuft bereits`);
  const run = async () => {
    try {
      await fn();
    } catch (e) {
      log.error(`Timer "${name}" fehlgeschlagen`, e);
    }
    if (active.has(name)) active.set(name, setTimeout(run, intervalMs));
  };
  active.set(name, setTimeout(run, intervalMs));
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
