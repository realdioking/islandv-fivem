/**
 * Nachgebildete FiveM-Server-Globals für Tests, die den kompletten Servercode laden (main.ts/modules.ts importieren alle
 * Systeme). Natives (Großbuchstabe am Anfang) und `exports` liefern einen tiefen Proxy, der jeden Aufruf schluckt.
 * Als Seiteneffekt-Import VOR dem Laden des Servercodes einbinden: `import './support/fivem-server-globals';`
 * (ausgelagert aus tests/server-registration.test.ts für tests/server-modules.test.ts, 14.12.2026).
 */
function deep(): unknown {
  const fn = function () {
    return deep();
  };
  return new Proxy(fn, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : deep()),
    apply: () => deep(),
    set: () => true,
  });
}
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: () => undefined,
  GetConvar: (_n: string, fb: string) => fb,
  GetCurrentResourceName: () => 'islandv',
  RegisterCommand: () => undefined,
  exports: deep(),
  source: 0,
});
const base = Object.getPrototypeOf(globalThis) as object;
Object.setPrototypeOf(
  globalThis,
  new Proxy(base, {
    has: (t, k) => (typeof k === 'string' && /^[A-Z]/.test(k) ? true : Reflect.has(t, k)),
    get: (t, k, r) => (typeof k === 'string' && /^[A-Z]/.test(k) && !Reflect.has(t, k) ? deep() : Reflect.get(t, k, r)),
  }),
);
