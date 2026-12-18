import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Gesamtprüfung 13.12.2026 (Performance-Fund 4): Zusammenführen doppelter scoped-Kopien im NUI-CSS
 * (ui/build/merge-scoped-css.js, ui/build/scope-graph.js). Geprüft wird die Gleichheit des Aussehens – zusätzlich
 * zur eingebauten Prüfung mit einer unabhängigen Kaskaden-Simulation auf Zufalls-Stylesheets.
 */
type Related = (a: string, b: string) => boolean;
interface Merge {
  mergeScopedCss(css: string, opts?: { related?: Related }): { css: string; groups: number; removed: number };
  verifyEquivalent(a: string, b: string, opts?: { related?: Related }): { ok: boolean; reason?: string };
  families(prop: string): string[];
  specificity(sel: string): string;
  available(): { ok: boolean; reason?: string };
}
const req = createRequire(import.meta.url);
const ui = join(import.meta.dirname, '..', '..', 'ui');
const M = req(join(ui, 'build', 'merge-scoped-css.js')) as Merge;
const G = req(join(ui, 'build', 'scope-graph.js')) as {
  buildScopeGraph(dir: string, opts?: { hash?: (text: string) => string }): { related: Related; fileOfHash: Map<string, string>; unknown: Set<string> };
};
/**
 * Vue-3-Migration Schritt 1 (14.12.2026, ADR-039): Build mit Vite statt vue-cli. postcss-selector-parser (Spezifität)
 * kam über @vue/cli-service und ist nicht mehr installiert; die Zusammenführung ist im Build aus. Die Prüfungen, die den
 * Selektor-Parser brauchen, laufen nur, wenn er (nach Betreiberfreigabe als eigene devDependency) wieder vorhanden ist –
 * der Block „Zusammenführung aus“ hält den Zustand fest. Offen: docs/specs/UI-vue3-migration.md, Abschnitt 5c.
 */
const AV = M.available();
const needsParser = describe.skipIf(!AV.ok);

const A = 'aaaaaaaa';
const B = 'bbbbbbbb';
const C = 'cccccccc';
const never: Related = () => false;
const always: Related = () => true;

describe('Vue-3-Migration Schritt 1: CSS-Zusammenführung aus', () => {
  it('der Vite-Build bindet die Zusammenführung nicht ein, das Modul bleibt ladbar und meldet den Grund', () => {
    const cfg = readFileSync(join(ui, 'vite.config.mjs'), 'utf8');
    expect(cfg).not.toMatch(/require\(|import[^;]*merge-scoped-css/);
    expect(typeof M.mergeScopedCss).toBe('function');
    if (!AV.ok) expect(AV.reason).toMatch(/postcss-selector-parser/);
  });
  it('Scope-Graph ohne vue-loader: klarer Fehler statt Absturz beim Laden', () => {
    let hasVueLoader = true;
    try {
      req.resolve('vue-loader/package.json', { paths: [ui] });
    } catch {
      hasVueLoader = false;
    }
    if (!hasVueLoader) expect(() => G.buildScopeGraph(ui)).toThrow(/Scope-Hash nicht verfügbar/);
  });
});

describe('Eigenschaftsfamilien', () => {
  it('Kurzformen, Aliase und Präfixe landen in einer gemeinsamen Familie (ohne Selektor-Parser)', () => {
    const share = (x: string, y: string) => M.families(x).some((f) => M.families(y).includes(f));
    expect(share('font', 'line-height')).toBe(true);
    expect(share('-webkit-transform', 'transform')).toBe(true);
    expect(share('color', 'background')).toBe(false);
    expect(M.families('all')).toEqual(['*']);
  });
});

needsParser('Spezifität und Eigenschaftsfamilien', () => {
  it('Spezifität nach Selectors Level 4', () => {
    expect(M.specificity(`.a[data-v-${A}]`)).toBe('0,2,0');
    expect(M.specificity('#x .a:hover')).toBe('1,2,0');
    expect(M.specificity('div > p::before')).toBe('0,0,3');
    expect(M.specificity('a:before')).toBe('0,0,2');
    expect(M.specificity('.a:not(#b)')).toBe('1,1,0');
    expect(M.specificity(':where(#b) .a')).toBe('0,1,0');
    expect(M.specificity('li:nth-child(2n+1)')).toBe('0,1,1');
    expect(M.specificity('*')).toBe('0,0,0');
    // nicht sicher modelliert → unbekannt (gilt als gleich mit allem)
    expect(M.specificity('li:nth-child(2 of .x)')).toBe('?');
  });
  it('Kurzformen, Aliase und Präfixe landen in einer gemeinsamen Familie', () => {
    const share = (x: string, y: string) => M.families(x).some((f) => M.families(y).includes(f));
    expect(share('font', 'line-height')).toBe(true);
    expect(share('inset', 'top')).toBe(true);
    expect(share('word-wrap', 'overflow-wrap')).toBe(true);
    expect(share('-webkit-transform', 'transform')).toBe(true);
    expect(share('background', 'background-color')).toBe(true);
    expect(share('place-items', 'align-items')).toBe(true);
    expect(share('gap', 'grid-row-gap')).toBe(true);
    expect(share('max-width', 'inline-size')).toBe(true);
    expect(share('color', 'background')).toBe(false);
    expect(M.families('all')).toEqual(['*']);
  });
});

needsParser('Zusammenführen', () => {
  it('führt Kopien zusammen, wenn dazwischen nur Regeln nicht verwandter Komponenten stehen', () => {
    const css = `.x[data-v-${A}]{color:red}.y[data-v-${C}]{color:blue}.x[data-v-${B}]{color:red}`;
    const r = M.mergeScopedCss(css, { related: never });
    expect(r.css).toBe(`.x[data-v-${A}],.x[data-v-${B}]{color:red}.y[data-v-${C}]{color:blue}`);
    expect(M.verifyEquivalent(css, r.css, { related: never }).ok).toBe(true);
    // ohne Scope-Wissen nicht beweisbar → bleibt
    expect(M.mergeScopedCss(css, { related: always }).css).toBe(css);
  });
  it('lässt Kopien stehen, wenn eine konkurrierende Regel desselben Scopes dazwischen liegt', () => {
    const css = `.x[data-v-${A}]{color:red}.y[data-v-${B}]{color:blue}.x[data-v-${B}]{color:red}`;
    expect(M.mergeScopedCss(css, { related: never }).css).toBe(css);
  });
  it('andere Spezifität, andere Familie oder anderes Pseudoelement dazwischen blockieren nicht', () => {
    const between = [`#i[data-v-${B}]{color:blue}`, `.y[data-v-${B}]{margin:0}`, `.y[data-v-${B}]::before{color:blue}`];
    for (const mid of between) {
      const css = `.x[data-v-${A}]{color:red}${mid}.x[data-v-${B}]{color:red}`;
      const r = M.mergeScopedCss(css, { related: always });
      expect(r.removed).toBe(1);
      expect(M.verifyEquivalent(css, r.css, { related: always }).ok).toBe(true);
    }
  });
  it('unscoped Regeln dazwischen blockieren immer (können jedes Element treffen)', () => {
    const css = `.x[data-v-${A}]{color:red}.y.z{color:blue}.x[data-v-${B}]{color:red}`;
    expect(M.mergeScopedCss(css, { related: never }).removed).toBe(0);
  });
  it('Keyframes bleiben unberührt, leere @media-Blöcke verschwinden, Bedingungen werden nicht vermischt', () => {
    const css = `@keyframes k{0%{opacity:0}to{opacity:1}}@media (max-width:10px){.x[data-v-${A}]{color:red}}.x[data-v-${B}]{color:red}@media (max-width:10px){.x[data-v-${B}]{color:red}}`;
    const r = M.mergeScopedCss(css, { related: never });
    expect(r.css).toBe(`@keyframes k{0%{opacity:0}to{opacity:1}}@media (max-width:10px){.x[data-v-${A}],.x[data-v-${B}]{color:red}}.x[data-v-${B}]{color:red}`);
    expect(M.verifyEquivalent(css, r.css, { related: never }).ok).toBe(true);
  });
});

needsParser('Gleichheitsprüfung erkennt Abweichungen', () => {
  const base = `.x[data-v-${A}]{color:red}.y[data-v-${A}]{color:blue}`;
  it('vertauschte konkurrierende Regeln', () => {
    expect(M.verifyEquivalent(base, `.y[data-v-${A}]{color:blue}.x[data-v-${A}]{color:red}`).ok).toBe(false);
    // verschiedene Eigenschaften → Reihenfolge egal
    expect(M.verifyEquivalent(`.x{color:red}.y{margin:0}`, `.y{margin:0}.x{color:red}`).ok).toBe(true);
  });
  it('fehlende, geänderte oder vermischte Regeln und geänderte Keyframes', () => {
    expect(M.verifyEquivalent(base, `.x[data-v-${A}]{color:red}`).ok).toBe(false);
    expect(M.verifyEquivalent(base, `.x[data-v-${A}]{color:red}.y[data-v-${A}]{color:green}`).ok).toBe(false);
    expect(M.verifyEquivalent(`.x{color:red}.y{color:red}`, `.x,.y{color:red}`).ok).toBe(false);
    expect(M.verifyEquivalent('@keyframes k{to{opacity:1}}', '@keyframes k{to{opacity:0}}').ok).toBe(false);
  });
});

/**
 * Unabhängige Kaskaden-Simulation: Elemente mit Klassen + Scope-Attributen (nur Scope-Kombinationen, die laut
 * related zusammen vorkommen dürfen), je Box (Element, ::before) und Eigenschaft der Gewinner nach
 * (!important, Spezifität, Reihenfolge). Vorher und nachher müssen für jedes Element identisch sein.
 */
needsParser('Kaskaden-Simulation auf Zufalls-Stylesheets', () => {
  const classes = ['a', 'b', 'c'];
  const scopes = [A, B, C, 'dddddddd'];
  const props = ['color', 'margin', 'margin-top', 'background'];
  function rng(seed: number) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 2 ** 32;
    };
  }
  /** Langformen einer Eigenschaft (für die Simulation reicht margin → margin-top) */
  const longhands = (p: string) => (p === 'margin' ? ['margin-top', 'margin-rest'] : [p]);
  interface Sel { cls: string[]; scope: string | null; pseudo: string; id: boolean }
  function parseSel(sel: string): Sel {
    const scope = /\[data-v-([0-9a-f]{8})\]/.exec(sel)?.[1] ?? null;
    return { cls: [...sel.matchAll(/\.([a-z])/g)].map((m) => m[1]), scope, pseudo: sel.includes('::before') ? 'before' : '', id: sel.includes('#i') };
  }
  function winners(css: string, el: { cls: Set<string>; scopes: Set<string>; id: boolean }) {
    const out = new Map<string, string>();
    const best = new Map<string, [number, number, number, number]>();
    let order = 0;
    for (const m of css.replace(/@media[^{]*\{/g, '').replace(/\}\}/g, '}').matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      order++;
      const decls = m[2].split(';').filter(Boolean).map((d) => d.split(':'));
      for (const sel of m[1].split(',')) {
        const s = parseSel(sel);
        if (s.cls.some((c) => !el.cls.has(c)) || (s.scope && !el.scopes.has(s.scope)) || (s.id && !el.id)) continue;
        const spec = (s.id ? 100 : 0) + s.cls.length + (s.scope ? 1 : 0);
        for (const [p, raw] of decls) {
          const imp = raw.endsWith('!important') ? 1 : 0;
          for (const lp of longhands(p)) {
            const key = `${s.pseudo}|${lp}`;
            const rank: [number, number, number, number] = [imp, spec, order, 0];
            const cur = best.get(key);
            if (!cur || rank[0] > cur[0] || (rank[0] === cur[0] && (rank[1] > cur[1] || (rank[1] === cur[1] && rank[2] >= cur[2])))) {
              best.set(key, rank);
              out.set(key, raw);
            }
          }
        }
      }
    }
    return [...out].sort().join(';');
  }
  // 500 Simulationen dauern unter Volllast (Gesamtlauf) > 5 s – eigenes Zeitlimit statt Standard
  it('500 Zufallsfälle: Aussehen jedes möglichen Elements unverändert, Prüfung bestätigt', { timeout: 60_000 }, () => {
    let mergedTotal = 0;
    for (let seed = 1; seed <= 500; seed++) {
      const r = rng(seed);
      const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
      // Verwandtschaft: zufällige symmetrische Relation
      const rel = new Set<string>();
      for (const x of scopes) for (const y of scopes) if (x < y && r() < 0.3) rel.add(`${x}|${y}`);
      const related: Related = (x, y) => x === y || rel.has(x < y ? `${x}|${y}` : `${y}|${x}`);
      // gemeinsames Stylesheet (wird je Scope kopiert) + eigene Regeln je Komponente
      const shared = Array.from({ length: 3 }, () => ({
        sel: '.' + pick(classes) + (r() < 0.3 ? '.' + pick(classes) : '') + (r() < 0.2 ? '::before' : ''),
        body: `${pick(props)}:${pick(['red', 'blue', '0', '1px'])}${r() < 0.1 ? '!important' : ''}`,
      }));
      const rule = (sel: string, scope: string, body: string) => {
        const pseudo = sel.endsWith('::before') ? '::before' : '';
        return `${sel.replace('::before', '')}[data-v-${scope}]${pseudo}{${body}}`;
      };
      let css = '';
      for (const sc of scopes) {
        if (r() < 0.2) continue;
        for (const s of shared) css += rule(s.sel, sc, s.body);
        for (let k = 0; k < 2; k++) {
          const own = (r() < 0.15 ? '#i' : '') + '.' + pick(classes);
          if (r() < 0.15) css += `${own}{${pick(props)}:green}`; // unscoped
          else css += rule(own, sc, `${pick(props)}:${pick(['green', '2px'])}`);
        }
      }
      const res = M.mergeScopedCss(css, { related });
      mergedTotal += res.removed;
      expect(M.verifyEquivalent(css, res.css, { related }).ok).toBe(true);
      // alle Elemente: Klassenmengen × zulässige Scope-Mengen × mit/ohne id
      const scopeSets: string[][] = [[]];
      for (const sc of scopes) for (const set of [...scopeSets]) if (set.every((x) => related(x, sc))) scopeSets.push([...set, sc]);
      for (let mask = 0; mask < 8; mask++) {
        const cls = new Set(classes.filter((_c, i) => mask & (1 << i)));
        for (const ss of scopeSets) {
          for (const id of [false, true]) {
            const el = { cls, scopes: new Set(ss), id };
            expect(winners(res.css, el), `Seed ${seed}`).toBe(winners(css, el));
          }
        }
      }
    }
    expect(mergedTotal).toBeGreaterThan(100); // die Simulation prüft tatsächlich Zusammenführungen
  });
});

describe('Scope-Graph der echten NUI', () => {
  // Vue-3-Migration Schritt 1: vue-loader (hash-sum) fehlt – für die Graph-Logik genügt ein beliebiger eindeutiger
  // 8-stelliger Hash (hier sha256 wie bei @vitejs/plugin-vue2; dessen genaue Eingabe ist noch nicht nachgebildet).
  const g = G.buildScopeGraph(ui, { hash: (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 8) });
  const hashOf = (rel: string) => [...g.fileOfHash].find(([, f]) => f.replace(/\\/g, '/').endsWith(rel))?.[0] ?? '';
  it('ordnet jede Komponente einem 8-stelligen Scope zu', () => {
    expect(g.fileOfHash.size).toBeGreaterThan(100);
    for (const h of g.fileOfHash.keys()) expect(h).toMatch(/^[0-9a-f]{8}$/);
  });
  it('Benutzung macht verwandt, Geschwister nicht', () => {
    expect(g.related(hashOf('window/Smartphone.vue'), hashOf('smartphoneApps/PhoneTabs.vue'))).toBe(true);
    expect(g.related(hashOf('window/Smartphone.vue'), hashOf('smartphoneApps/messages.vue'))).toBe(true);
    expect(g.related(hashOf('smartphoneApps/messages.vue'), hashOf('smartphoneApps/contact.vue'))).toBe(false);
    // unbekannter Scope gilt als verwandt
    expect(g.related('ffffffff', hashOf('smartphoneApps/contact.vue'))).toBe(true);
  });
});
