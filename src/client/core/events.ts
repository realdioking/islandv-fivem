/**
 * Client-Eventschicht (Ersatz für mp.events.add / callRemote / call).
 * onNet registriert das Event für Server-Aufrufe und lokale emit()-Aufrufe (UI → Client) gleichermaßen,
 * so wie mp.events.add im Bestand beide Quellen bediente.
 */
export function onEvent(name: string, handler: (...args: any[]) => void | Promise<void>): void {
  onNet(name, (...args: any[]) => {
    Promise.resolve()
      .then(() => handler(...args))
      .catch((e) => console.log(`^1[IslandV] Fehler im Client-Event ${name}: ${e instanceof Error ? e.stack : String(e)}^7`));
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
