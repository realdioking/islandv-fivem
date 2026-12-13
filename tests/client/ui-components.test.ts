import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * Vue-Komponenten der NUI (13.12.2026):
 * - Komponentennamen in global.components (components.js: Components/Windows.register({ name })) sind eindeutig –
 *   eine zweite Komponente gleichen Namens überschreibt beim Einhängen den Eintrag, callComponent trifft dann die falsche.
 * - Jedes callComponent-/callSubComponent-Ziel des Clients hat eine Komponente mit dieser Methode. Gesammelt wird zur
 *   Laufzeit (Client laden, alle Event-Handler mit Beispielargumenten aufrufen, SendNuiMessage mitschneiden) und
 *   statisch (wörtliche Aufrufe in src/client).
 */
type Fn = (...a: unknown[]) => unknown;
const handlers = new Map<string, Fn[]>();
interface Call {
  target: string;
  method: string;
  refs?: string[];
  fallbackMethod?: string;
}
const calls = new Map<string, Call>();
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
const record = (c: Call) => {
  const key = `${c.target}.${c.method}${c.refs ? `[${c.refs.join('.')}]|${c.fallbackMethod ?? ''}` : ''}`;
  if (!calls.has(key)) calls.set(key, c);
};
const stubs: Record<string, unknown> = {
  onNet: addHandler,
  on: addHandler,
  AddEventHandler: addHandler,
  emitNet: () => undefined,
  emit: () => undefined,
  RegisterNetEvent: () => undefined,
  RegisterNuiCallback: () => undefined,
  RegisterNuiCallbackType: () => undefined,
  RegisterCommand: () => undefined,
  RegisterKeyMapping: () => undefined,
  SendNuiMessage: (s: string) => {
    try {
      const m = JSON.parse(s) as { type?: string } & Call;
      if (m.type === 'call' && typeof m.target === 'string') record(m);
    } catch {
      /* keine Nachricht im NUI-Protokoll */
    }
  },
  setTick: () => 0,
  clearTick: () => undefined,
  exports: deep(),
  GetCurrentResourceName: () => 'islandv',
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

/** Bewusst doppelte Komponentennamen: Name → genau diese Dateien, mit Begründung */
const ALLOWED_DUPLICATES = new Map<string, { files: string[]; reason: string }>([
  ['Chat', { files: ['hud/Chat.vue', 'window/Chat.vue'], reason: 'HUD-Chat und Chat-Fenster sind nie gleichzeitig eingehängt (Bestand)' }],
  ['Laptop', { files: ['hud/Laptop.vue', 'window/Laptop.vue'], reason: 'HUD-Laptop (Altbestand) und Laptop-Fenster – bewusst gleicher Name (Bestand)' }],
  ['Smartphone', { files: ['hud/Smartphone.vue', 'window/Smartphone.vue'], reason: 'HUD-Handy und Handy-Fenster – bewusst gleicher Name (Bestand)' }],
  [
    'Lifeinvader',
    {
      files: ['hud/LaptopApps/Lifeinvader.vue', 'hud/LaptopApps/VehicleLocation.vue', 'window/Lifeinvader.vue'],
      reason:
        'offen: Apps des HUD-Laptops (Altbestand) – VehicleLocation.vue heißt wie im Bestand fälschlich „Lifeinvader“; ' +
        'Umbenennung außerhalb dieses Auftrags (Shoprob.vue am 13.12.2026 korrigiert)',
    },
  ],
]);
/** callComponent-Ziele ohne Komponente/Methode, die harmlos sind (alle optional) */
const ALLOWED_MISSING = new Map<string, string>([
  ['SPECIAL.setUserFractionID', 'laptop.ts schickt die Fraktion an alle FRACTION_APPS (optional); SPECIAL braucht sie nicht'],
  ['DARKNET.setUserFractionID', 'dito – DARKNET braucht die Fraktion nicht'],
  // laptop_streifen_closeCreateModal: Schleife über alle Streifen-Apps und STREIFEN (optional) – wirksam ist STREIFEN
  ...['LSPD', 'FIB', 'LSMC', 'DRIVING', 'GOVERMENT', 'ARMY'].map(
    (a) => [`${a}.closeCreateModal`, 'Schleife in laptop.ts über alle Streifen-Apps (optional); das Modal sitzt in STREIFEN'] as [string, string],
  ),
]);

const walk = (d: string, ext: string[]): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p, ext) : ext.some((e) => p.endsWith(e)) ? [p] : [];
  });
/** Bezeichner inkl. Umlaute (setEinsätze) */
const ID = '[\\w$\\u00C0-\\u024F]+';
const rel = (p: string) => p.replace(/\\/g, '/').replace(/^ui\/src\/components\//, '');

interface Comp {
  file: string;
  methods: Set<string>;
}
/** Methoden einer Datei (grob: alle Funktions-/Methodendefinitionen) */
function methodsOf(src: string): Set<string> {
  const methods = new Set<string>();
  for (const d of src.matchAll(new RegExp(`^\\s*(?:async\\s+)?(${ID})\\s*(?::\\s*(?:async\\s+)?function\\s*\\w*\\s*)?\\(`, 'gm'))) methods.add(d[1]!);
  for (const d of src.matchAll(new RegExp(`^\\s*(${ID})\\s*:\\s*(?:async\\s*)?\\([^)]*\\)\\s*=>`, 'gm'))) methods.add(d[1]!);
  return methods;
}
/** Registrierte Komponenten: Name → Dateien mit ihren Methoden (grob: alle Funktions-/Methodendefinitionen der Datei) */
function components(): Map<string, Comp[]> {
  const out = new Map<string, Comp[]>();
  for (const p of walk('ui/src', ['.vue', '.js'])) {
    const src = readFileSync(p, 'utf8');
    const m = /(\w+)\.register\(\s*\{\s*(?:\/\/[^\n]*\n\s*)*name:\s*['"]([\w-]+)['"]/.exec(src);
    if (!m) continue;
    const methods = methodsOf(src);
    if (m[1] === 'Windows') methods.add('dismiss'); // windows.js ergänzt dismiss
    out.set(m[2]!, [...(out.get(m[2]!) ?? []), { file: rel(p), methods }]);
  }
  return out;
}

const SAMPLES: unknown[][] = [['1', '2', '3', '4', '5'], [1, 2, 3, 4, 5], [true, 1, 'x'], ['{"a":1}', '[]'], []];
/** Siehe client-server-events.test.ts: add() läuft dort per void und lehnt mit falschen Beispielargumenten unbehandelt ab */
const SKIP_RUNTIME = new Set(['attatchment_add']);
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
async function collectCalls(): Promise<void> {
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
            /* nur die NUI-Aufrufe zählen */
          }
          await flush();
        }
      }
    }
  } finally {
    console.log = log;
  }
  for (const p of walk('src/client', ['.ts'])) {
    const src = readFileSync(p, 'utf8');
    for (const m of src.matchAll(/\bcallComponent\(\s*'([\w-]+)',\s*'(\w+)'/g)) record({ target: m[1]!, method: m[2]! });
  }
}

describe('NUI-Komponenten', () => {
  it('Komponentennamen sind eindeutig (bis auf begründete Ausnahmen)', () => {
    const dup = [...components()].filter(([, list]) => list.length > 1);
    const unexpected = dup.filter(([name, list]) => {
      const allowed = ALLOWED_DUPLICATES.get(name);
      return !allowed || allowed.files.join('|') !== list.map((c) => c.file).sort().join('|');
    });
    if (unexpected.length) console.log(unexpected.map(([n, l]) => `doppelt: ${n} (${l.map((c) => c.file).join(', ')})`).join('\n'));
    expect(unexpected.map(([n]) => n)).toEqual([]);
    // Ausnahmen nicht veraltet
    expect([...ALLOWED_DUPLICATES.keys()].filter((n) => !dup.some(([d]) => d === n))).toEqual([]);
    // Shoprob.vue heißt nicht mehr „Lifeinvader“
    expect(components().get('Shoprob')?.map((c) => c.file)).toEqual(['window/Shoprob.vue']);
  });

  it('jedes callComponent-Ziel hat eine Komponente mit der Methode', async () => {
    await collectCalls();
    const comps = components();
    const uiSrc = walk('ui/src', ['.vue', '.js']).map((p) => readFileSync(p, 'utf8'));
    // mp-shim: Ziel ohne Komponente → window[target] (main.js: window.uiTheme, Chat.vue: window.setChatInput)
    const globalHas = (target: string, method: string) =>
      target === 'window'
        ? uiSrc.some((src) => new RegExp(`window\\.${method}\\s*=`).test(src))
        : uiSrc.some((src) => new RegExp(`window\\.${target}\\s*=`).test(src) && new RegExp(`\\b${method}\\s*[:(]`).test(src));
    const has = (target: string, method: string) => (comps.get(target) ?? []).some((c) => c.methods.has(method)) || (!comps.has(target) && globalHas(target, method));
    /** callSubComponent: Unterkomponente über ref="…" am Tag <Name ref="…"> */
    const refHas = (refs: string[] | undefined, method: string) => {
      const ref = refs?.at(-1);
      if (!ref) return false;
      // Unterkomponenten sind meist nicht global registriert (MemberRights.vue) – Methoden aus der Datei <Tag>.vue
      const fileHas = (tag: string) => walk('ui/src', ['.vue']).some((p) => p.replace(/\\/g, '/').endsWith(`/${tag}.vue`) && methodsOf(readFileSync(p, 'utf8')).has(method));
      return uiSrc.some((src) => [...src.matchAll(new RegExp(`<(\\w+)[^>]*\\bref="${ref}"`, 'g'))].some((m) => has(m[1]!, method) || fileHas(m[1]!)));
    };
    const SAMPLE_VALUES = new Set(SAMPLES.flat().map(String));
    const missing: string[] = [];
    for (const c of calls.values()) {
      if (SAMPLE_VALUES.has(c.target)) continue; // durchgereichtes Beispielargument (window_close(name) → name.dismiss)
      // callSubComponent: Methode in der Unterkomponente ($refs) oder Rückfall auf der Wurzel
      const method = c.refs ? c.fallbackMethod ?? c.method : c.method;
      const key = `${c.target}.${method}`;
      const ok = has(c.target, method) || (c.refs !== undefined && refHas(c.refs, c.method));
      if (!ok && !ALLOWED_MISSING.has(key)) missing.push(key);
    }
    if (missing.length) console.log(missing.map((m) => `ohne Komponente/Methode: ${m}`).join('\n'));
    console.log(`NUI-Aufrufe: ${calls.size}, Komponenten: ${comps.size}`);
    expect(calls.size).toBeGreaterThan(100);
    expect([...new Set(missing)]).toEqual([]);
    // Ausnahmen werden noch aufgerufen und fehlen weiterhin
    const used = new Set([...calls.values()].map((c) => `${c.target}.${c.refs ? c.fallbackMethod ?? c.method : c.method}`));
    expect([...ALLOWED_MISSING.keys()].filter((k) => !used.has(k) || has(k.split('.')[0]!, k.split('.')[1]!))).toEqual([]);
  }, 60_000);
});
