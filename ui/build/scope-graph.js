'use strict';
/**
 * Gesamtprüfung 13.12.2026 (Performance-Fund 4): Welche Komponenten-Scopes können gemeinsam an EINEM Element hängen?
 *
 * Grundlage (Vue 2.6, vue/src/core/vdom/patch.js `setScope`): Ein Element erhält das Scope-Attribut
 *  - der Komponente, deren Render-Funktion es erzeugt hat (vnode.context bzw. fnScopeId),
 *  - aller Komponenten, deren Platzhalter es als Wurzelelement vertritt (vnode.parent-Kette: Wurzel einer
 *    Kindkomponente trägt zusätzlich den Scope der Komponente, in deren Template die Kindkomponente steht),
 *  - der gerade rendernden Instanz bei Slot-Inhalt (activeInstance ≠ context).
 * In allen Fällen stehen die beteiligten Komponenten auf EINEM Pfad „Komponente benutzt (direkt oder über weitere
 * Komponenten/Slots) Komponente“. Zwei Scopes a ≠ b können deshalb nur dann am selben Element hängen, wenn im
 * Benutzungsgraphen ein Weg von a nach b oder von b nach a existiert.
 *
 * Der Graph wird konservativ (Obermenge) aus den Quellen gebaut:
 *  - Kante A → B für jede .vue-Datei B, die A importiert – auch indirekt über .js-Module (Import ≠ Benutzung, aber
 *    jede Benutzung braucht einen Import oder eine globale Registrierung),
 *  - Kante A → global registrierte Komponente (Vue.component), wenn ihr Name als Tag im Template von A vorkommt
 *    oder A dynamische Komponenten nutzt (`<component :is>`, `is=`, Render-Funktion),
 *  - nicht auflösbare dynamische Importe/Registrierungen → Kante zu ALLEN Komponenten.
 * Unbekannte Scopes (Hash keiner Datei zuordenbar, z. B. aus Bibliotheken) gelten als mit allem verwandt.
 *
 * Der Scope-Hash entspricht vue-loader 15 im Produktionsbuild: hash-sum(kurzer Pfad + "\n" + Quelltext mit \n).
 */
const fs = require('fs');
const path = require('path');
/**
 * Scope-Hash wie vue-loader 15: dieselbe hash-sum-Version wie vue-loader (eigene, verschachtelte Abhängigkeit).
 * Vue-3-Migration Schritt 1 (14.12.2026, ADR-039): vue-loader ist nicht mehr installiert (Build mit Vite +
 * @vitejs/plugin-vue2, das den Scope anders berechnet). Ohne vue-loader gibt es keinen passenden Hash → buildScopeGraph
 * meldet einen klaren Fehler, statt beim Laden des Moduls abzubrechen. Wer den Graphen ohne vue-loader braucht (Test der
 * Graph-Logik, später plugin-vue2), übergibt die Hash-Funktion als opts.hash.
 */
function vueLoaderHash() {
  let file;
  try {
    file = require.resolve('hash-sum', { paths: [path.dirname(require.resolve('vue-loader/package.json'))] });
  } catch (e) {
    return null;
  }
  return require(file);
}

function walk(dir) {
  const out = [];
  for (const f of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(vue|js)$/.test(f)) out.push(p);
  }
  return out;
}

const IMPORT_RES = [
  /(?:^|[^\w$.])(?:import|export)\s+(?:[^'"`;]*?\sfrom\s*)?['"]([^'"]+)['"]/g,
  /(?:^|[^\w$.])import\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /(?:^|[^\w$.])require\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
];
/** import(x)/require(x) mit nicht wörtlichem Argument (Variable, Template-String) */
const DYNAMIC_IMPORT = /(?:^|[^\w$.])(?:import|require)\s*\(\s*[^'"\s)]/;
const DYNAMIC_COMPONENT = /<component[\s>]|\s(?:v-bind)?:is\s*=|\sis\s*=\s*["']/;
const RENDER_FN = /\brender\s*[:(]|\$createElement|\.extend\s*\(|\.\$mount\s*\(/;

function scriptPart(file, text) {
  if (!file.endsWith('.vue')) return text;
  return [...text.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
}
function templatePart(text) {
  const start = text.indexOf('<template');
  const end = text.lastIndexOf('</template>');
  return start >= 0 && end > start ? text.slice(start, end) : '';
}
const normTag = (t) => t.toLowerCase().replace(/-/g, '');

/**
 * @param {string} uiDir Wurzel des UI-Projekts (vue-loader rootContext)
 * @param {{ hash?: (text: string) => string }} [opts] Scope-Hash über „kurzer Pfad + \n + Quelltext“; Standard: vue-loader 15
 * @returns {{ related: (a: string, b: string) => boolean, fileOfHash: Map<string, string>, unknown: Set<string> }}
 */
function buildScopeGraph(uiDir, opts = {}) {
  const hash = opts.hash ?? vueLoaderHash();
  if (!hash) throw new Error('Scope-Hash nicht verfügbar: vue-loader 15 ist nicht installiert (Build mit Vite, Vue-3-Migration Schritt 1) – CSS-Zusammenführung bleibt aus');
  const srcDir = path.join(uiDir, 'src');
  const files = walk(srcDir);
  const text = new Map(files.map((f) => [f, fs.readFileSync(f, 'utf8')]));
  const vueFiles = files.filter((f) => f.endsWith('.vue'));
  const fileOfHash = new Map();
  for (const f of vueFiles) {
    const short = path.relative(uiDir, f).replace(/^(\.\.[\/\\])+/, '').replace(/\\/g, '/');
    fileOfHash.set(hash(short + '\n' + text.get(f).replace(/\r\n/g, '\n')), f);
  }

  const resolve = (spec, from) => {
    let base;
    if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec);
    else if (spec.startsWith('@/')) base = path.join(srcDir, spec.slice(2));
    else return []; // Paket – enthält keine Komponenten mit eigenem Scope aus ui/src
    // alle passenden Kandidaten (konservativ, unabhängig von der Endungsreihenfolge des Resolvers)
    return [base, base + '.vue', base + '.js', path.join(base, 'index.js'), path.join(base, 'index.vue')].filter((c) => text.has(c));
  };
  const importsOf = new Map();
  const dynamicImport = new Set();
  for (const f of files) {
    const script = scriptPart(f, text.get(f));
    const list = [];
    for (const re of IMPORT_RES) for (const m of script.matchAll(re)) {
      list.push(...resolve(m[1], f));
    }
    importsOf.set(f, list);
    if (DYNAMIC_IMPORT.test(script)) dynamicImport.add(f);
  }

  // Global registrierte Komponenten: Vue.component('name', Ident) → Datei über `import Ident from '…'`
  const globals = []; // { name, files }
  for (const f of files) {
    const script = scriptPart(f, text.get(f));
    for (const m of script.matchAll(/Vue\.component\s*\(\s*['"]([^'"]+)['"]\s*,\s*([\w$]+)/g)) {
      const imp = new RegExp(`import\\s+${m[2].replace(/\$/g, '\\$')}\\s+from\\s*['"]([^'"]+)['"]`).exec(script);
      const target = imp ? resolve(imp[1], f).filter((c) => c.endsWith('.vue')) : [];
      globals.push({ name: m[1], files: target.length ? target : vueFiles });
    }
    if (/Vue\.component\s*\(\s*[^'"\s]/.test(script)) globals.push({ name: '*', files: vueFiles });
  }

  /** .vue-Dateien, die von f aus über Importe erreichbar sind (durch .js-Module hindurch) */
  const importedVue = (f) => {
    const out = new Set();
    const seen = new Set([f]);
    const stack = [...importsOf.get(f)];
    while (stack.length) {
      const g = stack.pop();
      if (seen.has(g)) continue;
      seen.add(g);
      if (g.endsWith('.vue')) {
        out.add(g);
        continue;
      }
      if (dynamicImport.has(g)) for (const v of vueFiles) out.add(v);
      stack.push(...importsOf.get(g));
    }
    return out;
  };

  const edges = new Map();
  for (const f of vueFiles) {
    const t = text.get(f);
    const set = importedVue(f);
    if (dynamicImport.has(f)) for (const v of vueFiles) set.add(v);
    const tpl = templatePart(t);
    const dynamic = DYNAMIC_COMPONENT.test(tpl) || RENDER_FN.test(scriptPart(f, t));
    const tags = new Set([...tpl.matchAll(/<([A-Za-z][\w-]*)/g)].map((m) => normTag(m[1])));
    for (const g of globals) {
      if (dynamic || g.name === '*' || tags.has(normTag(g.name))) for (const v of g.files) set.add(v);
    }
    edges.set(f, set);
  }
  // Erreichbarkeit (transitive Hülle)
  const reach = new Map();
  for (const f of vueFiles) {
    const seen = new Set();
    const stack = [...edges.get(f)];
    while (stack.length) {
      const g = stack.pop();
      if (seen.has(g)) continue;
      seen.add(g);
      stack.push(...edges.get(g));
    }
    reach.set(f, seen);
  }
  const unknown = new Set();
  const related = (a, b) => {
    if (a === b) return true;
    const fa = fileOfHash.get(a);
    const fb = fileOfHash.get(b);
    if (!fa) unknown.add(a);
    if (!fb) unknown.add(b);
    if (!fa || !fb) return true;
    return reach.get(fa).has(fb) || reach.get(fb).has(fa);
  };
  return { related, fileOfHash, unknown, reach };
}

module.exports = { buildScopeGraph };
