import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * Laufzeit-Abdeckung der NUI-Auslöser: lädt den kompletten Client (main.ts) mit gestubbten Natives, sammelt alle
 * registrierten Event-Handler (auch dynamisch erzeugte wie die Laptop-Weiterleitungen) und prüft, welche
 * mp.trigger-Aufrufe der Oberfläche keinen Empfänger haben. Seit 13.12.2026 werden zusammengesetzte Namen
 * ("laptop_fib_" + val, this.eventPrefix, this.choice, `laptop_${this.eventPrefix}_…`) in konkrete Namen aufgelöst
 * (Literal-Argumente der Methodenaufrufe, eventPrefix der Einbindungen) statt pauschal als abgedeckt gewertet.
 */
const registered = new Set<string>();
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
const stubs: Record<string, unknown> = {
  onNet: (n: string) => registered.add(n),
  on: (n: string) => registered.add(n),
  AddEventHandler: (n: string) => registered.add(n),
  RegisterNetEvent: () => undefined,
  RegisterNuiCallback: () => undefined,
  RegisterNuiCallbackType: () => undefined,
  RegisterCommand: () => undefined,
  RegisterKeyMapping: () => undefined,
  setTick: () => 0,
  clearTick: () => undefined,
  exports: deep(),
  GetCurrentResourceName: () => 'islandv',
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
 * Auslöser, die auch im Original ins Leere liefen (kein Client- oder kein Server-Empfänger) – kein Funktionsverlust.
 */
const TAB_DEAD = 'Reiter-Auslöser (makeActive) – im Original weder Client- (module/window/laptop) noch Server-Empfänger; Daten kommen über andere Events';
const DEAD_IN_ORIGINAL = new Map<string, string>([
  ['clothShop_showBody', 'keybind/index.js ruft es lokal auf, niemand registriert es'],
  ['clothShop_unshowBody', 'dito'],
  ['shoprob_sendText', 'Shoprob.vue – kein Empfänger im Original'],
  ['quizfight_requestMainscreen', 'kein Empfänger im Original'],
  ['quizfight_requestToplist', 'Client leitete weiter, Server ohne RemoteEvent'],
  ['smartphone_requestNumber', 'service.vue – kein Empfänger im Original'],
  ['tattoo_rem', 'Client leitete weiter, Server ohne RemoteEvent'],
  ...['requestParagraph', 'giveCrime', 'requestVehicleData', 'sendMessage', 'removeCrime', 'removeLicense', 'addMember', 'kick', 'uprank', 'downrank', 'gtf', 'fmedic', 'saveDetails'].map(
    (a) => [`laptop_special_${a}`, 'SPECIAL.vue – im Original ohne Client-/Server-Empfänger'] as [string, string],
  ),
  // 13.12.2026: laptop_special_sendNotification entfernt (veraltet – die Oberfläche löst es nicht mehr aus).
  // Zusammengesetzte Reiter-Auslöser ("laptop_fib_" + val) werden jetzt einzeln geprüft statt pauschal
  ...[
    'laptop_army_searchActive', 'laptop_army_vehicleActive', 'laptop_army_notification',
    'laptop_fib_searchActive', 'laptop_fib_vehicleActive', 'laptop_fib_notification', // 13.12.2026: laptop_fib_fiblocateActive entfällt (Reiter „Ortung“ → „Gesucht“)
    'laptop_GOVERMENT_searchActive', 'laptop_GOVERMENT_vehicleActive', 'laptop_GOVERMENT_notification',
    'laptop_lspd_vehicleActive', 'laptop_lspd_notification',
    'laptop_lsmc_ehkActive', 'laptop_lsmc_notification',
    'laptop_driving_givelicActive', 'laptop_driving_notification',
  ].map((n) => [n, TAB_DEAD] as [string, string]),
]);
/** Noch zu portieren (leer = alle UI-Auslöser haben einen Empfänger) */
const PENDING = new Set<string>([]);

const walk = (d: string, ext: string[]): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p, ext) : ext.some((e) => p.endsWith(e)) ? [p] : [];
  });

/* ---------- Auflösung zusammengesetzter Namen (13.12.2026) ---------- */

/** Text innerhalb der Klammer ab index (index zeigt auf „(“) – berücksichtigt Zeichenketten */
function balanced(src: string, index: number): string {
  let depth = 0;
  let quote = '';
  for (let i = index; i < src.length; i++) {
    const ch = src[i]!;
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    else if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) {
      depth--;
      if (depth === 0) return src.slice(index + 1, i);
    }
  }
  return '';
}
/** Trennen auf oberster Ebene an sep (',' oder '+') */
function splitTop(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    else if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    else if (ch === sep && depth === 0) {
      out.push(s.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (s.slice(start).trim()) out.push(s.slice(start).trim());
  return out;
}
const lit = (s: string): string | null => {
  const m = /^(['"])([^'"`]*)\1$/.exec(s.trim());
  return m ? m[2]! : null;
};
const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'with']);
/** Umgebende Methode (Name, Parameter) einer Fundstelle in einer Vue-/JS-Datei */
function enclosingMethod(src: string, index: number): { name: string; params: string[] } | null {
  let best: { name: string; params: string[] } | null = null;
  for (const m of src.matchAll(/\b(\w+)\s*(?::\s*(?:async\s+)?function\s*)?\(([^()]*)\)\s*\{/g)) {
    if (m.index! > index) break;
    if (KEYWORDS.has(m[1]!)) continue;
    best = { name: m[1]!, params: m[2]!.split(',').map((p) => p.split('=')[0]!.trim()).filter(Boolean) };
  }
  return best;
}

interface UiFile {
  file: string;
  src: string;
  component: string;
}
class UiResolver {
  readonly files: UiFile[];
  /** Rekursionsschutz für this.X ↔ Methodenaufrufe (makeActive(this.choice) setzt this.choice = val) */
  private readonly visiting = new Set<string>();
  constructor(files: UiFile[]) {
    this.files = files;
  }
  /** eventPrefix="'x'" an allen Verwendungen der Komponente (Tag = Dateiname, z. B. <AKTE …>) */
  eventPrefixes(component: string): string[] {
    const out: string[] = [];
    for (const f of this.files) {
      for (const m of f.src.matchAll(/eventPrefix="'(\w+)'"/g)) {
        const tags = [...f.src.slice(0, m.index).matchAll(/<([A-Za-z][\w-]*)/g)];
        if (tags.at(-1)?.[1] === component) out.push(m[1]!);
      }
    }
    return out;
  }
  /** Literal-Argumente an Position pi aller Aufrufe von method in derselben Datei; null bei nicht-wörtlichem Argument */
  callArgs(f: UiFile, method: string, pi: number): string[] | null {
    const out: string[] = [];
    for (const m of f.src.matchAll(new RegExp(`(?<![\\w])${method}\\s*\\(`, 'g'))) {
      const before = f.src.slice(Math.max(0, m.index! - 12), m.index!);
      const after = f.src.slice(m.index! + m[0].length - 1);
      const args = splitTop(balanced(after, 0), ',');
      // Definition „method: function (…) {“ bzw. „method(…) {“ überspringen
      if (/function\s*$/.test(before) || new RegExp(`^\\([^()]*\\)\\s*\\{`).test(after)) continue;
      if (args.length <= pi) continue;
      const a = args[pi]!;
      const t = /^this\.(\w+)$/.exec(a);
      const v = t ? this.thisValues(f, t[1]!) : [lit(a)];
      if (!v || v.some((x) => x === null)) return null;
      out.push(...(v as string[]));
    }
    return out;
  }
  /** Komponente wird überall mit eventPrefix eingebunden (dann ist der Zweig ohne Präfix nie erreichbar) */
  alwaysPrefixed(component: string): boolean {
    let uses = 0;
    let prefixed = 0;
    for (const f of this.files) {
      for (const m of f.src.matchAll(new RegExp(`<${component}\\b([^>]*)>`, 'g'))) {
        uses++;
        if (/eventPrefix="'\w+'"/.test(m[1]!)) prefixed++;
      }
    }
    return uses > 0 && uses === prefixed;
  }
  /** this.X: Startwert in data() und alle Zuweisungen this.X = '…' / this.X = param (→ Aufrufstellen) */
  thisValues(f: UiFile, key: string): string[] | null {
    const guard = `${f.file}#${key}`;
    if (this.visiting.has(guard)) return [];
    this.visiting.add(guard);
    try {
      return this.thisValuesInner(f, key);
    } finally {
      this.visiting.delete(guard);
    }
  }
  private thisValuesInner(f: UiFile, key: string): string[] | null {
    const out: string[] = [];
    for (const m of f.src.matchAll(new RegExp(`\\b${key}\\s*:\\s*(['"])(\\w+)\\1`, 'g'))) out.push(m[2]!);
    for (const m of f.src.matchAll(new RegExp(`this\\.${key}\\s*=(?!=)\\s*([^;\\n]+)`, 'g'))) {
      const rhs = m[1]!.trim();
      const v = lit(rhs);
      if (v !== null) {
        out.push(v);
        continue;
      }
      const meth = enclosingMethod(f.src, m.index!);
      const pi = meth ? meth.params.indexOf(rhs) : -1;
      if (!meth || pi < 0) return null;
      const args = this.callArgs(f, meth.name, pi);
      if (!args) return null;
      out.push(...args);
    }
    return out;
  }
  /** Werte eines Teilausdrucks an einer Fundstelle */
  values(f: UiFile, expr: string, index: number): string[] | null {
    const l = lit(expr);
    if (l !== null) return [l];
    if (expr === 'this.eventPrefix') return this.eventPrefixes(f.component);
    const t = /^this\.(\w+)$/.exec(expr);
    if (t) return this.thisValues(f, t[1]!);
    if (!/^\w+$/.test(expr)) return null;
    const meth = enclosingMethod(f.src, index);
    const pi = meth ? meth.params.indexOf(expr) : -1;
    if (meth && pi >= 0) return this.callArgs(f, meth.name, pi);
    // const eventName = cond ? `laptop_${this.eventPrefix}_x` : 'laptop_x' (EINSATZ.vue)
    const decl = new RegExp(`const\\s+${expr}\\s*=\\s*([^;\\n]+)`).exec(f.src.slice(0, index).split(/\n(?=\s*\w+\s*(?::\s*function)?\s*\([^()]*\)\s*\{)/).at(-1)!);
    if (!decl) return null;
    let rhs = decl[1]!;
    // this.eventPrefix ? `…${this.eventPrefix}…` : '…' – Rückfall nur, wenn die Komponente irgendwo ohne Präfix eingebunden ist
    const cond = /^this\.eventPrefix\s*\?\s*(`[^`]*`)\s*:/.exec(rhs.trim());
    if (cond && this.alwaysPrefixed(f.component)) rhs = cond[1]!;
    const out: string[] = [];
    for (const m of rhs.matchAll(/`([^`]*)`|(['"])([^'"]*)\2/g)) {
      const v = m[1] !== undefined ? this.template(f, m[1], index) : [m[3]!];
      if (!v) return null;
      out.push(...v);
    }
    return out.length ? out : null;
  }
  template(f: UiFile, tpl: string, index: number): string[] | null {
    let names = [''];
    for (const part of tpl.split(/(\$\{[^}]+\})/)) {
      const m = /^\$\{([^}]+)\}$/.exec(part);
      const v = m ? this.values(f, m[1]!.trim(), index) : [part];
      if (!v) return null;
      names = names.flatMap((n) => [...new Set(v)].map((x) => n + x));
    }
    return names;
  }
  /** Erster mp.trigger-Ausdruck → konkrete Namen (null = nicht auflösbar) */
  resolve(f: UiFile, expr: string, index: number): string[] | null {
    const tpl = /^`([^`]*)`$/.exec(expr);
    if (tpl) return this.template(f, tpl[1]!, index);
    let names = [''];
    for (const part of splitTop(expr, '+')) {
      const v = this.values(f, part, index);
      if (!v) return null;
      names = names.flatMap((n) => [...new Set(v)].map((x) => n + x));
    }
    return names;
  }
}

/** Alle mp.trigger-Namen der Oberfläche (Name → Datei) und nicht auflösbare Stellen */
function uiTriggers(): { ui: Map<string, string>; unresolved: string[] } {
  const files: UiFile[] = walk('ui/src', ['.vue', '.js', '.ts']).map((p) => ({
    file: p.replace(/\\/g, '/'),
    src: readFileSync(p, 'utf8'),
    component: p.replace(/\\/g, '/').split('/').at(-1)!.replace(/\.\w+$/, ''),
  }));
  const R = new UiResolver(files);
  const ui = new Map<string, string>();
  const unresolved: string[] = [];
  for (const f of files) {
    for (const m of f.src.matchAll(/mp\.trigger\(/g)) {
      const expr = splitTop(balanced(f.src, m.index! + m[0].length - 1), ',')[0] ?? '';
      if (!expr) continue;
      const names = R.resolve(f, expr, m.index!);
      const at = `${f.file}:${f.src.slice(0, m.index).split('\n').length}`;
      if (!names) {
        unresolved.push(`${expr} (${at})`);
        continue;
      }
      for (const n of names) if (!ui.has(n)) ui.set(n, at);
    }
  }
  return { ui, unresolved };
}

describe('NUI-Auslöser zur Laufzeit', () => {
  it('jeder mp.trigger der Oberfläche hat einen Client-Empfänger', async () => {
    vi.useFakeTimers();
    await import('../../src/client/main');
    const { ui, unresolved } = uiTriggers();
    const ignore = new Set(['player_chat', ...DEAD_IN_ORIGINAL.keys()]);
    // 13.12.2026: keine Präfix-Pauschale mehr – zusammengesetzte Namen sind oben in konkrete Namen aufgelöst
    const missing = [...ui].filter(([n]) => !ignore.has(n) && !registered.has(n));
    if (missing.length) console.log(missing.map(([n, f]) => `fehlt: ${n} (${f})`).join('\n'));
    if (unresolved.length) console.log(unresolved.map((u) => `nicht auflösbar: ${u}`).join('\n'));
    console.log(`Laufzeit-Abdeckung: ${ui.size - missing.length}/${ui.size}, registrierte Client-Events: ${registered.size}`);
    expect(registered.size).toBeGreaterThan(100);
    expect(unresolved).toEqual([]);
    expect(missing.map(([n]) => n).filter((n) => !PENDING.has(n))).toEqual([]);
  });

  it('Ausnahmen sind noch aktuell (Auslöser existiert, hat weiterhin keinen Empfänger)', async () => {
    await import('../../src/client/main');
    const { ui } = uiTriggers();
    // clothShop_*Body löst der Client selbst aus (keybinds.ts), nicht die Oberfläche
    const stale = [...DEAD_IN_ORIGINAL.keys()].filter((n) => !ui.has(n) && !['clothShop_showBody', 'clothShop_unshowBody'].includes(n));
    const nowHandled = [...DEAD_IN_ORIGINAL.keys()].filter((n) => registered.has(n));
    if (stale.length || nowHandled.length) console.log(`veraltet: ${stale.join(', ')} | inzwischen mit Empfänger: ${nowHandled.join(', ')}`);
    expect(stale).toEqual([]);
    expect(nowHandled).toEqual([]);
  });
});
