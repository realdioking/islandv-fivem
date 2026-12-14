/**
 * Gesamtprüfung 13.12.2026 (Performance-Review 14.12.2026, Fund 7): Takt-Drift der 1-s-Takte.
 *
 * `every()` (core/timers.ts) plant den nächsten Lauf erst nach Ende des vorigen – die echte Periode ist 1 s + Laufzeit.
 * Wer je Lauf fest „1 Sekunde“ abzieht (Payday, Knast, Koma), läuft unter DB-Last langsamer als die echte Zeit.
 * Die Bausteine hier messen stattdessen die echte vergangene Zeit (monotone Uhr) und entkoppeln lange Spielerarbeit
 * vom Takt (pro Schlüssel höchstens ein laufender Job, der Takt wartet nicht darauf).
 *
 * Eigene Datei statt core/timers.ts, weil viele Tests core/timers mit `{ every, after }` ersetzen.
 */

/** Monotone Uhr in Millisekunden (unabhängig von Systemzeit-Umstellungen). */
export const monotonicMs = (): number => performance.now();

export interface ElapsedClockOptions {
  /** höchstens so viele Sekunden je Lauf anrechnen (ein Hänger löst keinen Sprung aus), Standard 5 */
  maxStepS?: number;
  /**
   * höchstens so viele Sekunden insgesamt nachholen (Akkumulator-Obergrenze), Standard 60.
   * Begründung: kurze Hänger (GC, DB-Stau) haben Spieler real erlebt – die Zeit wird in den Folgeläufen mit je höchstens
   * `maxStepS` nachgeholt. Bei sehr langen Hängern (Server eingefroren, VM pausiert, Debugger) konnte niemand spielen;
   * der Bestand (RageMP, Taktzählung) rechnete dort 0 s an. Darüber hinaus wird daher nichts nachgeholt.
   */
  maxCarryS?: number;
  /** Uhr (Tests) */
  clock?: () => number;
}

export interface ElapsedClock {
  /**
   * Ganze Sekunden, die dieser Lauf anrechnen soll (≥ 0, ≤ maxStepS). Der Bruchteil bleibt im Akkumulator, damit
   * gespeicherte Ganzzahl-Zähler (paydayTime, prisonTime, deathTime, respawnTime) ganzzahlig bleiben.
   * Gemessen ab Erzeugung der Uhr (Registrierung des Takts) – der erste Lauf nach 1 s liefert also 1.
   */
  take(): number;
}

/**
 * Misst je Takt die echte vergangene Zeit. Bei normaler Last (Periode ≈ 1,00x s) liefert `take()` praktisch immer 1 –
 * die Toleranz von 0,05 s verhindert, dass ein minimal zu früh feuernder Timer einen 0-s-Lauf erzeugt; langfristig
 * wird trotzdem exakt die echte Zeit angerechnet (der Akkumulator darf dafür kurz leicht negativ werden).
 */
export function elapsedClock(opts: ElapsedClockOptions = {}): ElapsedClock {
  const maxStep = opts.maxStepS ?? 5;
  const maxCarry = opts.maxCarryS ?? 60;
  const clock = opts.clock ?? monotonicMs;
  let last = clock();
  let acc = 0;
  return {
    take(): number {
      const t = clock();
      const dt = Math.max(0, (t - last) / 1000);
      last = t;
      acc = Math.min(acc + dt, maxCarry);
      const credit = Math.max(0, Math.min(maxStep, Math.floor(acc + 0.05)));
      acc -= credit;
      return credit;
    },
  };
}

/**
 * Pro Schlüssel (Charakter) höchstens ein laufender Job; der Aufrufer (Takt) wartet nicht darauf.
 * Die Reihenfolge der DB-Schreibzugriffe je Charakter bleibt erhalten, weil ein neuer Job erst nach Ende des vorigen
 * startet (solange einer läuft, wird der Takt für diesen Charakter ausgelassen).
 */
export class KeyedJobs<K> {
  private readonly running = new Map<K, Promise<void>>();

  constructor(private readonly onError: (key: K, e: unknown) => void) {}

  /** Startet `fn`, falls für `key` nichts läuft. Liefert false, wenn ausgelassen. */
  start(key: K, fn: () => void | Promise<void>): boolean {
    if (this.running.has(key)) return false;
    let job: Promise<void>;
    try {
      const r = fn();
      if (!(r instanceof Promise)) return true; // synchron fertig – nichts zu merken
      job = r;
    } catch (e) {
      this.onError(key, e);
      return true;
    }
    const tracked = job
      .catch((e) => this.onError(key, e))
      .finally(() => {
        if (this.running.get(key) === tracked) this.running.delete(key);
      });
    this.running.set(key, tracked);
    return true;
  }

  has(key: K): boolean {
    return this.running.has(key);
  }

  /** wartet auf den laufenden Job (z. B. vor dem Speichern beim Verlassen); Fehler werden bereits protokolliert */
  wait(key: K): Promise<void> | undefined {
    return this.running.get(key);
  }

  get size(): number {
    return this.running.size;
  }
}
