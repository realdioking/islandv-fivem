import { describeError, ErrorBuffer, sanitizeErrorText, ERROR_LIMITS } from '../shared/error-telemetry';

/**
 * OPS – Fehler der Oberfläche (NUI) sammeln und gebündelt an das Client-Skript geben (docs/specs/OPS-betrieb.md).
 *
 * Erfasst: window.onerror (auch Fehler in Nachrichten-Handlern der Brücke), unhandledrejection und – über
 * `window.ivReportError` – Vue.config.errorHandler (ui/src/main.js). Gleiche Fehler werden zusammengefasst; gesendet
 * wird höchstens alle FLUSH_MS über mp.trigger('ui_errorReport', JSON) (kein Dauer-Intervall: der Zeitgeber läuft nur,
 * solange etwas im Puffer liegt). Der Client ergänzt das offene Fenster und meldet an den Server.
 */
export const UI_FLUSH_MS = 5_000;

type Trigger = (name: string, ...args: unknown[]) => void;
interface ReporterWindow {
  addEventListener(type: string, fn: (e: unknown) => void): void;
  ivReportError?: (origin: string, err: unknown) => void;
}

export interface UiErrorReporter {
  report(origin: string, err: unknown): void;
  flush(): void;
}

export function createUiErrorReporter(trigger: Trigger, schedule: (fn: () => void, ms: number) => unknown = setTimeout): UiErrorReporter {
  const buffer = new ErrorBuffer();
  let scheduled = false;
  let reporting = false;
  const flush = () => {
    scheduled = false;
    const report = buffer.drain('');
    if (report) trigger('ui_errorReport', JSON.stringify(report));
  };
  return {
    report(origin: string, err: unknown) {
      // Fehler beim Melden selbst nicht erneut melden (keine Endlosschleife)
      if (reporting) return;
      reporting = true;
      try {
        const { message, stack } = describeError(err);
        buffer.add({ source: 'nui', origin: sanitizeErrorText(origin, ERROR_LIMITS.origin), message, stack, window: '' });
        if (!scheduled && buffer.size > 0) {
          scheduled = true;
          schedule(flush, UI_FLUSH_MS);
        }
      } finally {
        reporting = false;
      }
    },
    flush,
  };
}

/** In der Brücke einmal aufrufen: globale Fehler-Handler setzen und window.ivReportError bereitstellen */
export function installUiErrorReporter(w: ReporterWindow, trigger: Trigger): UiErrorReporter {
  const reporter = createUiErrorReporter(trigger);
  w.addEventListener('error', (e) => {
    const ev = e as { error?: unknown; message?: unknown; filename?: unknown; lineno?: unknown; target?: { tagName?: unknown; src?: unknown } };
    // Ladefehler von Bildern/Sounds (kein Skriptfehler) nicht melden – sie wären reine Masse
    if (ev.target && typeof ev.target.tagName === 'string' && ev.error === undefined && ev.message === undefined) return;
    const origin = typeof ev.filename === 'string' && ev.filename ? `window.onerror ${ev.filename.split('/').pop()}` : 'window.onerror';
    reporter.report(origin, ev.error ?? ev.message ?? 'Unbekannter Fehler');
  });
  w.addEventListener('unhandledrejection', (e) => {
    reporter.report('unhandledrejection', (e as { reason?: unknown }).reason ?? 'Promise abgelehnt');
  });
  w.ivReportError = (origin, err) => reporter.report(origin, err);
  return reporter;
}
