/**
 * Client-Eventschicht (Ersatz für mp.events.add / callRemote / call).
 * onNet registriert das Event für Server-Aufrufe und lokale emit()-Aufrufe (UI → Client) gleichermaßen,
 * so wie mp.events.add im Bestand beide Quellen bediente.
 */

/**
 * OPS 13.12.2026: Empfänger für Fehler aus Event-Handlern (modules/ops.ts meldet sie gebündelt an den Server).
 * Als Setter statt Import, damit core/events nicht von einem Modul abhängt (kein Import-Zyklus).
 */
let errorSink: ((origin: string, err: unknown) => void) | null = null;
export function setClientErrorSink(fn: ((origin: string, err: unknown) => void) | null): void {
  errorSink = fn;
}
/** Fehler aus eigener Fehlerbehandlung eines Moduls melden (ohne Sink nur Konsole) */
export function reportClientError(origin: string, err: unknown): void {
  try {
    errorSink?.(origin, err);
  } catch {
    // Melden darf nie selbst einen Fehler werfen
  }
}

export function onEvent(name: string, handler: (...args: any[]) => unknown): void {
  onNet(name, (...args: any[]) => {
    Promise.resolve()
      .then(() => handler(...args))
      .catch((e) => {
        console.log(`^1[IslandV] Fehler im Client-Event ${name}: ${e instanceof Error ? e.stack : String(e)}^7`);
        reportClientError(`event ${name}`, e);
      });
  });
}

/** Ersatz für mp.events.callRemote. */
export function callRemote(name: string, ...args: unknown[]): void {
  emitNet(name, ...args);
}

/** Ersatz für mp.events.call (lokal). */
export function callLocal(name: string, ...args: unknown[]): void {
  emit(name, ...args);
}
