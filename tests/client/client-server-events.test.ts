import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * Abdeckung Client → Server (13.12.2026): Gegenstück zu server-client-events.test.ts.
 * - Laufzeit: lädt den kompletten Client (main.ts) mit gestubbten Natives, ruft jeden registrierten Event-Handler und
 *   jede Tastenbelegung (RegisterCommand) mit Beispielargumenten auf und sammelt alle emitNet-Namen – so werden auch
 *   Weiterleitungen (`onEvent(name, … callRemote(name))`, `laptop_${pr}_cancelZone`) erfasst.
 * - Statisch: alle wörtlichen callRemote/emitNet/TriggerServerEvent-Namen in src/client (Pfade, die zur Laufzeit hier
 *   nicht durchlaufen werden).
 * - Server: registerSystems() aus server/main.ts, maßgeblich ist registeredEventNames() (alle onClient-Handler, auch
 *   dynamisch erzeugte).
 * Ein Event ohne Server-Handler verpufft in FiveM still. Zusätzlich: jedes lokal ausgelöste Event (callLocal/emit) hat
 * einen Client-Empfänger.
 */
type Fn = (...a: unknown[]) => unknown;
const handlers = new Map<string, Fn[]>();
const commands: Fn[] = [];
const remote = new Set<string>();
const local = new Set<string>();
function deep(): unknown {
  const fn = function () {
    return deep();
  };
  return new Proxy(fn, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : k === Symbol.iterator ? function* () {} : deep()),
    apply: () => deep(),
    set: () => true,
  });
}
const addHandler = (n: string, h: Fn) => handlers.set(n, [...(handlers.get(n) ?? []), h]);
const stubs: Record<string, unknown> = {
  onNet: addHandler,
  on: addHandler,
  AddEventHandler: addHandler,
  emitNet: (n: unknown) => remote.add(String(n)),
  TriggerServerEvent: (n: unknown) => remote.add(String(n)),
  emit: (n: unknown) => local.add(String(n)),
  TriggerEvent: (n: unknown) => local.add(String(n)),
  RegisterNetEvent: () => undefined,
  RegisterNuiCallback: () => undefined,
  RegisterNuiCallbackType: () => undefined,
  RegisterCommand: (_n: string, h: Fn) => commands.push(h),
  RegisterKeyMapping: () => undefined,
  setTick: () => 0,
  clearTick: () => undefined,
  exports: deep(),
  GetCurrentResourceName: () => 'islandv',
  GetConvar: (_n: string, fb: string) => fb,
  LocalPlayer: { state: new Proxy({}, { get: () => undefined, set: () => true }) },
  source: 0,
};
const realGlobal = globalThis as Record<string, unknown>;
for (const [k, v] of Object.entries(stubs)) realGlobal[k] = v;
const base = Object.getPrototypeOf(globalThis) as object;
Object.setPrototypeOf(
  globalThis,
  new Proxy(base, {
    has: (t, k) => (typeof k === 'string' && /^[A-Z]/.test(k) ? true : Reflect.has(t, k)),
    get: (t, k, r) => (typeof k === 'string' && /^[A-Z]/.test(k) && !Reflect.has(t, k) ? deep() : Reflect.get(t, k, r)),
  }),
);

/**
 * Client→Server-Events ohne Server-Handler – mit Begründung. Jeder Eintrag muss im Client noch gesendet werden.
 */
const NO_SERVER_HANDLER = new Map<string, string>([
  ['laptop_lsc_servicesActive', 'toter Code, Entfernung offen: client/modules/laptop.ts leitet laptop_lsc_serviceActive weiter, die UI hat keine LSC-App und der Server keinen Handler'],
]);
/** Lokal ausgelöste Events ohne Client-Empfänger – mit Begründung */
const NO_LOCAL_HANDLER = new Map<string, string>([
  [
    'player_characterReady',
    'player-state.ts löst es nach dem Charakterladen aus; im Bestand (module/player/index.js) gab forceEnableAttackControlsAndCursor ' +
      'darauf Angriffstasten frei und blendete den Mauszeiger aus – im Port ohne Empfänger, Übernahme offen',
  ],
  ['clothShop_showBody', 'keybinds.ts (Bestand keybind/index.js) ruft es lokal auf, auch im Original ohne Empfänger (ui-runtime-coverage DEAD_IN_ORIGINAL)'],
  ['clothShop_unshowBody', 'dito'],
]);

const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
  });

/** Wörtliche Namen im Client (Name → erste Fundstelle) */
function staticNames(re: RegExp): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of walk('src/client')) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(re)) {
      if (m[2]!.includes('${')) continue; // Vorlagen erfasst der Laufzeitteil
      const line = src.slice(0, m.index).split('\n').length;
      if (!out.has(m[2]!)) out.set(m[2]!, `${f.replace(/\\/g, '/')}:${line}`);
    }
  }
  return out;
}
/** Beispielargumente landen bei durchgereichten Namen (yesno_function, nativeUI_command_extra …) als „Eventname“ */
const plausible = (n: string) => /^[A-Za-z][\w:.-]*$/.test(n) && !['x', 'true', 'false', 'undefined', 'null', 'NaN'].includes(n);

/**
 * Handler, die hier nicht mit Beispielargumenten aufgerufen werden: attatchment_add startet add() per `void` – falsche
 * Beispielargumente (kein Array) enden dort als unbehandelte Ablehnung. Er sendet nichts an den Server.
 */
const SKIP_RUNTIME = new Set(['attatchment_add']);
const SAMPLES: unknown[][] = [['1', '2', '3', '4', '5'], [1, 2, 3, 4, 5], [true, 1, 'x'], ['{"a":1}', '[]'], []];
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

let clientDone = false;
async function runClient(): Promise<void> {
  if (clientDone) return;
  clientDone = true;
  vi.useFakeTimers();
  const log = console.log;
  console.log = () => undefined;
  try {
    await import('../../src/client/main');
    for (const [name, hs] of [...handlers.entries()]) {
      if (SKIP_RUNTIME.has(name)) continue;
      for (const h of hs) {
        for (const args of SAMPLES) {
          try {
            await h(...args);
          } catch {
            /* Beispielargumente passen nicht immer – nur die gesendeten Namen zählen */
          }
          await flush();
        }
      }
    }
    for (const c of [...commands]) {
      try {
        await c(0, [], '');
      } catch {
        /* dito */
      }
      await flush();
    }
  } finally {
    console.log = log;
  }
}

async function serverEvents(): Promise<Set<string>> {
  // Pfad als Variable: der Client-Typcheck (tsconfig.tests-client) soll den Servercode nicht einbeziehen
  const mainPath = '../../src/server/main';
  const eventsPath = '../../src/server/core/events';
  const main = (await import(/* @vite-ignore */ mainPath)) as { registerSystems: () => void };
  main.registerSystems();
  const ev = (await import(/* @vite-ignore */ eventsPath)) as { registeredEventNames: () => string[] };
  return new Set(ev.registeredEventNames());
}

describe('Client → Server-Events', () => {
  it('jedes vom Client gesendete Event hat einen Server-Handler (oder eine begründete Ausnahme)', async () => {
    await runClient();
    const sent = new Map<string, string>([...remote].filter(plausible).map((n) => [n, 'Laufzeit'] as [string, string]));
    const literal = staticNames(/\b(?:callRemote|emitNet|TriggerServerEvent)\(\s*(['"`])([^'"`]+)\1/g);
    for (const [n, f] of literal) sent.set(n, f);
    const server = await serverEvents();
    const missing = [...sent].filter(([n]) => !server.has(n) && !NO_SERVER_HANDLER.has(n));
    if (missing.length) console.log(missing.map(([n, f]) => `ohne Server-Handler: ${n} (${f})`).join('\n'));
    console.log(`Client→Server-Abdeckung: ${sent.size - missing.length}/${sent.size} (Laufzeit ${remote.size}, wörtlich ${literal.size}), Server-Handler ${server.size}`);
    expect(sent.size).toBeGreaterThan(300);
    expect(server.size).toBeGreaterThan(300);
    expect(missing.map(([n]) => n)).toEqual([]);
    // Ausnahmen müssen noch gesendet werden und dürfen keinen Handler bekommen haben (sonst veraltet)
    expect([...NO_SERVER_HANDLER.keys()].filter((n) => !sent.has(n) || server.has(n))).toEqual([]);
  }, 60_000);

  it('jedes lokal ausgelöste Event (callLocal/emit) hat einen Client-Empfänger', async () => {
    await runClient();
    const fired = new Map<string, string>([...local].filter(plausible).map((n) => [n, 'Laufzeit'] as [string, string]));
    for (const [n, f] of staticNames(/\b(?:callLocal|emit|TriggerEvent)\(\s*(['"`])([^'"`]+)\1/g)) fired.set(n, f);
    const missing = [...fired].filter(([n]) => !handlers.has(n) && !NO_LOCAL_HANDLER.has(n));
    if (missing.length) console.log(missing.map(([n, f]) => `ohne Client-Empfänger: ${n} (${f})`).join('\n'));
    expect(missing.map(([n]) => n)).toEqual([]);
    expect([...NO_LOCAL_HANDLER.keys()].filter((n) => !fired.has(n) || handlers.has(n))).toEqual([]);
  }, 60_000);
});
