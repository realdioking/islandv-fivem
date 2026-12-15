import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * Abdeckung Server → Client (12.12.2026): lädt den kompletten Client (main.ts) mit gestubbten Natives, sammelt alle
 * registrierten Event-Handler und prüft, ob jedes Event, das der Server per triggerEvent/emitAll/emitTo/emitNet
 * an Clients schickt, dort einen Empfänger hat. Ein Event ohne Empfänger verpufft in FiveM still – genau das
 * soll dieser Test verhindern. Seit 13.12.2026 werden nicht-wörtliche Namen aufgelöst statt pauschal abgedeckt:
 * Vorlagen (`laptop_${eventPrefix}_…`) über die Aufrufstellen der umgebenden Funktion, ev('…') in laptop/state-app.ts
 * über die createStateApp-Präfixe, Variablen über Literal-Typen (economy/jobs.ts). Jede tatsächlich verwendete
 * Ausprägung braucht einen Empfänger; nicht auflösbare Stellen lassen den Test scheitern.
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
 * Server-Events, die bewusst keinen Client-Empfänger haben – mit Begründung. Jeder Eintrag muss im Servercode
 * noch vorkommen (sonst veraltet und zu löschen).
 */
// 12.12.2026: SaltyChat_PlayerDied, yaca:setAlive, atm_responseData, clothShop_responseData, fuelstation_responseData,
// login_getUsername und player_carry_start wurden als tote Events entfernt (Betreiberfreigabe) – die Liste war danach leer.
const NO_RECEIVER = new Map<string, string>([
  // Wünsche Runde 7 (13.12.2026): Antwort der alten Schnittstelle laptop_fib_getSuspend (Server-Handler bleibt bestehen);
  // die Apps fragen sie nicht mehr an – der Verwalten-Dialog (SuspendDialog.vue) nutzt die Daten der Verwaltungsliste.
  ['laptop_fib_setSuspendData', 'Antwort der alten Schnittstelle laptop_fib_getSuspend, ohne Aufrufer in der UI (Wünsche Runde 7)'],
]);

const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
  });

/* ---------- Auflösung nicht-wörtlicher Eventnamen (13.12.2026) ---------- */

/**
 * Funktionen, die nur einen übergebenen Namen weiterreichen (Name = Parameter). Ihre Aufrufstellen werden über die
 * Muster unten bzw. die Parameter-Auflösung erfasst; der Aufruf im Rumpf selbst ist kein eigener Eventname.
 */
const WRAPPERS = new Set(['src/server/core/events.ts', 'src/server/core/player.ts', 'src/server/economy/casino.ts#eventToTable']);

interface Source {
  file: string;
  src: string;
}
const rel = (f: string) => f.replace(/\\/g, '/');
const lineOf = (src: string, index: number) => src.slice(0, index).split('\n').length;

/** Text der Klammer ab index (index zeigt auf „(“) bis zur passenden „)“ – berücksichtigt Zeichenketten */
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
    else if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') {
      depth--;
      if (depth === 0) return src.slice(index + 1, i);
    }
  }
  return '';
}
/** Argumente auf oberster Ebene trennen */
function splitArgs(s: string): string[] {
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
    else if (ch === ',' && depth === 0) {
      out.push(s.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (s.slice(start).trim()) out.push(s.slice(start).trim());
  return out;
}
/** Umgebende Funktion (Name, Parameternamen, Rumpfbeginn) einer Fundstelle */
function enclosing(src: string, index: number): { name: string; params: string[]; start: number } | null {
  const re = /(?:function\s+(\w+)\s*(?:<[^>]*>)?\s*\(|(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?\()/g;
  let best: { name: string; params: string[]; start: number } | null = null;
  for (const m of src.matchAll(re)) {
    if (m.index! > index) break;
    const open = m.index! + m[0].length - 1;
    const params = splitArgs(balanced(src, open)).map((p) => p.replace(/^\.\.\./, '').split(/[:=?]/)[0]!.trim());
    best = { name: (m[1] ?? m[2])!, params, start: m.index! };
  }
  return best;
}
/** Kommentare durch Leerzeichen ersetzen (Zeilen und Positionen bleiben erhalten) – Beispiele in Kommentaren zählen nicht */
function stripComments(src: string): string {
  let out = '';
  let quote = '';
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quote) {
      out += ch;
      if (ch === '\\') {
        out += src[i + 1] ?? '';
        i++;
      } else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
    } else if (ch === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') {
        out += ' ';
        i++;
      }
      out += src[i] ?? '';
    } else if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? src.length : end + 2;
      out += src.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop - 1;
    } else out += ch;
  }
  return out;
}
const strLiteral = (s: string): string | null => {
  const m = /^(['"])([^'"`]*)\1$/.exec(s.trim());
  return m ? m[2]! : null;
};

class Resolver {
  readonly files: Source[];
  constructor(files: Source[]) {
    this.files = files;
  }
  /** prefix-Werte aller createStateApp({ prefix: '…' })-Konfigurationen (laptop/state-app.ts: cfg.prefix) */
  stateAppPrefixes(): string[] {
    const out: string[] = [];
    for (const { src } of this.files) for (const m of src.matchAll(/createStateApp\(\{\s*prefix:\s*'(\w+)'/g)) out.push(m[1]!);
    return out;
  }
  /** Werte einer exportierten Konstanten-Liste: export const NAME = ['a', 'b'] */
  constList(name: string): string[] | null {
    for (const { src } of this.files) {
      const m = new RegExp(`const\\s+${name}\\s*=\\s*\\[([^\\]]*)\\]`).exec(src);
      if (m) return splitArgs(m[1]!).map(strLiteral).filter((s): s is string => s !== null);
    }
    return null;
  }
  /** Werte eines Ausdrucks an einer Stelle (Literal, cfg.prefix, Parameter → Aufrufstellen, for-of-Variable) */
  values(expr: string, file: Source, index: number, depth = 0): string[] | null {
    if (depth > 6) return null;
    const lit = strLiteral(expr);
    if (lit !== null) return [lit];
    if (expr === 'cfg.prefix') return this.stateAppPrefixes();
    if (!/^\w+$/.test(expr)) return null;
    const fn = enclosing(file.src, index);
    if (!fn) return null;
    // Typ als Literal-Vereinigung (z. B. event: 'job_start' | 'job_next')
    const typed = new RegExp(`\\b${expr}\\s*:\\s*((?:'[^']*'\\s*\\|?\\s*)+)`).exec(file.src.slice(fn.start, index));
    if (typed) return [...typed[1]!.matchAll(/'([^']*)'/g)].map((m) => m[1]!);
    // for (const x of y) mit y = new Set([...]) / [...] in derselben Funktion
    const body = file.src.slice(fn.start, index);
    const loop = new RegExp(`for\\s*\\(const\\s+${expr}\\s+of\\s+(\\w+)\\)`).exec(body);
    if (loop) {
      const decl = new RegExp(`const\\s+${loop[1]}\\s*=\\s*(?:new Set(?:<[^>]*>)?\\(\\s*)?\\[([^\\]]*)\\]`).exec(body);
      if (!decl) return null;
      const out: string[] = [];
      for (const el of splitArgs(decl[1]!)) {
        const v = el.startsWith('...') ? this.constList(el.slice(3)) : this.values(el, file, fn.start + body.indexOf(decl[0]), depth + 1);
        if (!v) return null;
        out.push(...v);
      }
      return out;
    }
    // Parameter der umgebenden Funktion → alle Aufrufstellen im Server
    const pi = fn.params.indexOf(expr);
    if (pi < 0) return null;
    const out: string[] = [];
    let calls = 0;
    for (const f of this.files) {
      for (const m of f.src.matchAll(new RegExp(`(?<![\\w.]function\\s)(?<!function\\s)\\b${fn.name}\\s*\\(`, 'g'))) {
        const before = f.src.slice(Math.max(0, m.index! - 40), m.index!);
        if (/function\s*$/.test(before)) continue; // Definition
        const args = splitArgs(balanced(f.src, m.index! + m[0].length - 1));
        if (args.length <= pi) continue;
        const v = this.values(args[pi]!, f, m.index!, depth + 1);
        if (!v) return null;
        calls++;
        out.push(...v);
      }
    }
    return calls ? out : null;
  }
  /** Vorlage `a_${x}_b` → alle Namen; null, wenn ein Platzhalter nicht auflösbar ist */
  expandTemplate(tpl: string, file: Source, index: number): string[] | null {
    let names = [''];
    const parts = tpl.split(/(\$\{[^}]+\})/);
    for (const part of parts) {
      const m = /^\$\{([^}]+)\}$/.exec(part);
      if (!m) {
        names = names.map((n) => n + part);
        continue;
      }
      const v = this.values(m[1]!.trim(), file, index);
      if (!v) return null;
      names = names.flatMap((n) => [...new Set(v)].map((x) => n + x));
    }
    return names;
  }
}

/** Alle Eventnamen, die der Server an Clients sendet (Name → erste Fundstelle) und nicht auflösbare Stellen. */
/** 16.12.2026: Ergebnis zwischengespeichert – der Scan über src/server lief je Test erneut (3 × ~5 s unter Volllast, Zeitlimit) */
let scanCache: { sent: Map<string, string>; unresolved: string[] } | null = null;
function serverToClientEvents(): { sent: Map<string, string>; unresolved: string[] } {
  scanCache ??= scanServerToClientEvents();
  return scanCache;
}
function scanServerToClientEvents(): { sent: Map<string, string>; unresolved: string[] } {
  const files: Source[] = walk('src/server').map((f) => ({ file: rel(f), src: stripComments(readFileSync(f, 'utf8')) }));
  const R = new Resolver(files);
  const sent = new Map<string, string>();
  const unresolved: string[] = [];
  const add = (n: string, at: string) => {
    if (!sent.has(n)) sent.set(n, at);
  };
  const calls = [/\.triggerEvent\(/g, /\bemitAll\(/g, /\bemitNet\(/g, /\beventToTable\(/g, /\bemitTo\(/g];
  for (const file of files) {
    for (const re of calls) {
      for (const m of file.src.matchAll(re)) {
        const before = file.src.slice(Math.max(0, m.index! - 20), m.index! + 1);
        if (/function\s+\w*$/.test(before) || /function\s*$/.test(file.src.slice(Math.max(0, m.index! - 12), m.index!))) continue; // Definition
        const args = splitArgs(balanced(file.src, m.index! + m[0].length - 1));
        const expr = (re.source.includes('emitTo') ? args[1] : args[0]) ?? '';
        const at = `${file.file}:${lineOf(file.src, m.index!)}`;
        const fn = enclosing(file.src, m.index!);
        // Weiterreicher: Name ist ein Parameter, die Aufrufstellen werden selbst erfasst
        if (/^\w+$/.test(expr) && (WRAPPERS.has(file.file) || (fn && WRAPPERS.has(`${file.file}#${fn.name}`)))) continue;
        const lit = strLiteral(expr);
        if (lit !== null) {
          add(lit, at);
          continue;
        }
        let names: string[] | null = null;
        const tpl = /^`([^`]*)`$/.exec(expr);
        const evCall = /^ev\(\s*(['"])(\w+)\1\s*\)$/.exec(expr);
        if (tpl) names = R.expandTemplate(tpl[1]!, file, m.index!);
        else if (evCall) {
          // laptop/state-app.ts: const ev = (name) => `laptop_${cfg.prefix}_${name}`
          const def = /const\s+ev\s*=\s*\(name(?::\s*string)?\)\s*=>\s*`([^`]*)`/.exec(file.src);
          names = def ? R.expandTemplate(def[1]!.replace('${name}', evCall[2]!), file, m.index!) : null;
        } else names = R.values(expr, file, m.index!);
        if (!names || names.length === 0) unresolved.push(`${expr} (${at})`);
        else for (const n of names) add(n, at);
      }
    }
  }
  return { sent, unresolved };
}

describe('Server → Client-Events zur Laufzeit', () => {
  it('jedes vom Server gesendete Event hat einen Client-Empfänger (oder eine begründete Ausnahme)', async () => {
    // 13.12.2026: Zeitgeber des Clients nicht wirklich laufen lassen (gestubbte Natives würfen sonst nachträglich)
    vi.useFakeTimers();
    await import('../../src/client/main');
    const { sent, unresolved } = serverToClientEvents();
    // 13.12.2026: Vorlagen und Variablen werden in konkrete Namen aufgelöst (keine Präfix-Pauschale mehr) –
    // jede tatsächlich verwendete Ausprägung braucht einen Empfänger.
    const missing = [...sent].filter(([n]) => !NO_RECEIVER.has(n) && !registered.has(n));
    if (missing.length) console.log(missing.map(([n, f]) => `ohne Empfänger: ${n} (${f})`).join('\n'));
    if (unresolved.length) console.log(unresolved.map((u) => `nicht auflösbar: ${u}`).join('\n'));
    console.log(`Server→Client-Abdeckung: ${sent.size - missing.length}/${sent.size}`);
    expect(sent.size).toBeGreaterThan(100);
    expect(unresolved).toEqual([]);
    expect(missing.map(([n]) => n)).toEqual([]);
    // 15.12.2026: lädt den ganzen Client und durchsucht alle Server-Dateien – in der Gesamtprüfung knapp über 5 s
  }, 30_000);

  it('Auflösung erfasst die bekannten nicht-wörtlichen Stellen', () => {
    const { sent } = serverToClientEvents();
    // laptop/state-app.ts ev('…') mit cfg.prefix (army, GOVERMENT)
    for (const n of ['laptop_army_setHomeActiveData', 'laptop_GOVERMENT_setManageActive', 'laptop_army_setPrisonActive', 'laptop_GOVERMENT_setServiceActive']) expect(sent.has(n), n).toBe(true);
    // economy/jobs.ts: event: 'job_start' | 'job_next'
    expect(sent.has('job_start') && sent.has('job_next')).toBe(true);
    // akte/kennzeichen/rundmeldung: `laptop_${eventPrefix}_…` über die Aufrufstellen
    for (const n of ['laptop_lspd_setSearchActive', 'laptop_fib_setVehicleData', 'laptop_army_setZones', 'laptop_GOVERMENT_setParagraph']) expect(sent.has(n), n).toBe(true);
    expect([...sent.keys()].filter((n) => n.includes('${') || n.startsWith('laptop_undefined'))).toEqual([]);
  });

  it('Ausnahmeliste enthält nur Events, die der Server tatsächlich noch sendet', () => {
    const { sent } = serverToClientEvents();
    expect([...NO_RECEIVER.keys()].filter((n) => !sent.has(n))).toEqual([]);
  });
});
