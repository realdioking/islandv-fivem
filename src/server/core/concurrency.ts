/**
 * Gesamtprüfung 13.12.2026 (Performance, Fund 1–3): begrenzt parallele Abarbeitung von Listen.
 *
 * Mehrere Systeme haben bisher je Element streng nacheinander auf die Datenbank gewartet (Neustart-Speicherung,
 * 10-s-Speicherlauf, Fahrzeug-Shutdown, Fahrzeugladen). Der DB-Pool hat 10 Verbindungen (core/db.ts); mit einer
 * Grenze unterhalb der Poolgröße bleiben Verbindungen für übrige Abfragen frei, die Gesamtdauer sinkt aber um etwa
 * den Faktor der Grenze. Reihenfolge innerhalb eines Elements bleibt unverändert (fn läuft je Element seriell);
 * zwischen Elementen gibt es keine Reihenfolgegarantie mehr.
 */

import { db } from './db';
import { createLogger } from './logger';

const log = createLogger('shutdown');

/**
 * Gesamtprüfung 13.12.2026 (Perf., Fund 1): gemeinsamer Zustand aller Speichervorgänge eines Neustarts.
 * Schlägt ein Speichern fehl, prüft genau eine Abfrage (SELECT 1, gebündelt für gleichzeitige Fehler), ob die
 * Datenbank erreichbar ist. Nein → `aborted`: keine weiteren Wiederholungen und keine weiteren Elemente mehr;
 * der Neustart läuft weiter und der Aufrufer meldet die nicht gespeicherten Stände laut im Log.
 */
export class ShutdownGuard {
  aborted = false;
  private probing: Promise<boolean> | null = null;
  constructor(private readonly what = 'Neustart') {}

  async dbReachable(): Promise<boolean> {
    if (this.aborted) return false;
    this.probing ??= db()
      .query('SELECT 1')
      .then(
        () => true,
        () => false,
      )
      .finally(() => (this.probing = null));
    const ok = await this.probing;
    if (!ok && !this.aborted) {
      this.aborted = true;
      log.error(`${this.what}: Datenbank nicht erreichbar – Speichern wird abgebrochen (keine Wiederholungen, keine weiteren Einträge)`);
    }
    return ok;
  }
}

export interface LimitedOptions {
  /** Gesamtfrist in ms: danach werden keine weiteren Elemente gestartet, das Ergebnis kommt sofort zurück */
  deadlineMs?: number;
  /** wird vor jedem Element gefragt; true = keine weiteren Elemente starten (z. B. Datenbank ausgefallen) */
  shouldStop?: () => boolean;
}

export interface LimitedResult<T> {
  /** fertig abgearbeitete Elemente (auch solche, deren fn einen Fehler warf) */
  done: number;
  /** nie gestartete Elemente (Abbruch oder Frist) */
  notStarted: T[];
  /** bei Fristablauf noch laufende Elemente (laufen im Hintergrund weiter) */
  running: T[];
  timedOut: boolean;
  stopped: boolean;
}

/**
 * Arbeitet `items` mit höchstens `limit` gleichzeitigen Aufrufen von `fn` ab. Fehler eines Elements gehen an
 * `onError` (Standard: verschlucken – der Aufrufer loggt in fn selbst) und halten die übrigen nicht auf.
 */
export async function runLimited<T>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<void>,
  opts: LimitedOptions & { onError?: (item: T, e: unknown) => void } = {},
): Promise<LimitedResult<T>> {
  const state: ('pending' | 'running' | 'done')[] = items.map(() => 'pending');
  let next = 0;
  let done = 0;
  let timedOut = false;
  let stopped = false;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      if (timedOut) return;
      if (opts.shouldStop?.()) {
        stopped = true;
        return;
      }
      const i = next++;
      state[i] = 'running';
      try {
        await fn(items[i]!);
      } catch (e) {
        opts.onError?.(items[i]!, e);
      }
      state[i] = 'done';
      done++;
    }
  };
  const workers = Promise.all(Array.from({ length: Math.max(1, Math.min(Math.trunc(limit) || 1, items.length)) }, worker));
  if (opts.deadlineMs === undefined) {
    await workers;
  } else {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        timedOut = true;
        resolve();
      }, opts.deadlineMs);
    });
    try {
      await Promise.race([workers, deadline]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  return {
    done,
    notStarted: items.filter((_, i) => state[i] === 'pending'),
    running: items.filter((_, i) => state[i] === 'running'),
    timedOut,
    stopped,
  };
}
