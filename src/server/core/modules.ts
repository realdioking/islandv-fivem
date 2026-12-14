import type { Queryable } from './db';
import type { Logger } from './logger';

/**
 * Modul-Manifest – Typen und Ablauf (Architektur-Review 14.12.2026, Schwäche 4 „Modul-Manifest statt Handliste“).
 *
 * Der Serverstart besteht aus drei Phasen, jede mit eigener, fester Reihenfolge (die Einträge stehen in
 * src/server/modules.ts):
 *   1. Ladephase  (LoadStep)     – Daten aus der DB, nach den Migrationen, vor allen Registrierungen
 *   2. Registrierung (RegisterStep) – Events, Befehle, Hooks, Timer der Systeme
 *   3. Startphase (StartStep)    – Hintergrunddienste nach `world.ready` (Sicherung, Monitoring …)
 * Ladereihenfolge und Registrierungsreihenfolge sind im Bestand verschieden (z. B. lädt fraction/heat früh, registriert
 * sich aber spät). Deshalb gibt es je Phase eine eigene Liste statt eines Eintrags `{ load, register }` je System –
 * ein gemeinsamer Eintrag würde eine gemeinsame Reihenfolge erzwingen und damit den Start verändern.
 *
 * Die Listen werden strikt in Array-Reihenfolge ausgeführt; `after` sortiert NICHT um, sondern dokumentiert bekannte
 * Abhängigkeiten und wird per Test geprüft (checkStepOrder), damit sich keine Reihenfolge unbemerkt ändert.
 */

interface StepBase {
  /** Eindeutiger Name innerhalb der Phase (Kleinbuchstaben, Bindestriche) */
  readonly name: string;
  /** Namen von Einträgen derselben Phase, die vorher laufen müssen (nur dokumentiert + geprüft, keine Umsortierung) */
  readonly after?: readonly string[];
}

interface FatalLoadStep extends StepBase {
  /** Lädt die Daten (inkl. bisheriger Startmeldung). Ein Fehler bricht den Start ab (wie bisher ohne catch in main.ts). */
  readonly load: (db: Queryable) => Promise<unknown>;
  readonly optional?: false;
}

interface OptionalLoadStep extends StepBase {
  readonly load: (db: Queryable) => Promise<unknown>;
  /** Fehler wird mit `failMessage` geloggt und der Start läuft weiter – „ein Fehler legt nur dieses System still“. */
  readonly optional: true;
  /** Bisheriger Fehlertext aus main.ts (unverändert, damit Log-Auswertungen weiter greifen) */
  readonly failMessage: string;
}

export type LoadStep = FatalLoadStep | OptionalLoadStep;

export interface RegisterStep extends StepBase {
  readonly register: () => void;
}

export interface StartStep extends StepBase {
  readonly start: () => void;
}

/**
 * Ladephase strikt nacheinander. Nicht-optionale Fehler werden weitergereicht (start() bricht ab, nachfolgende
 * Lader laufen nicht – wie bisher); optionale Fehler werden geloggt und der nächste Eintrag läuft.
 */
export async function runLoadSteps(steps: readonly LoadStep[], db: Queryable, log: Pick<Logger, 'error'>): Promise<void> {
  for (const step of steps) {
    if (!step.optional) {
      await step.load(db);
      continue;
    }
    try {
      await step.load(db);
    } catch (e) {
      log.error(step.failMessage, e);
    }
  }
}

/** Registrierung strikt nacheinander; ein Fehler wirft wie bisher durch (Start bricht ab). */
export function runRegisterSteps(steps: readonly RegisterStep[]): void {
  for (const step of steps) step.register();
}

/** Startphase strikt nacheinander; ein Fehler wirft wie bisher durch. */
export function runStartSteps(steps: readonly StartStep[]): void {
  for (const step of steps) step.start();
}

/**
 * Prüft eine Phase: Namen eindeutig, jedes `after` verweist auf einen vorhandenen Eintrag, der VOR dem Eintrag steht.
 * Liefert die Verstöße als Text (leer = in Ordnung). Sortiert nichts um.
 */
export function checkStepOrder(steps: readonly StepBase[]): string[] {
  const problems: string[] = [];
  const index = new Map<string, number>();
  steps.forEach((s, i) => {
    if (index.has(s.name)) problems.push(`Name doppelt: ${s.name}`);
    else index.set(s.name, i);
  });
  steps.forEach((s, i) => {
    for (const dep of s.after ?? []) {
      const at = index.get(dep);
      if (at === undefined) problems.push(`${s.name}: after-Eintrag „${dep}“ existiert nicht`);
      else if (at >= i) problems.push(`${s.name} steht vor seiner Abhängigkeit ${dep}`);
    }
  });
  return problems;
}
