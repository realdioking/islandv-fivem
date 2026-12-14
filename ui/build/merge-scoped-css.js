'use strict';
/**
 * Gesamtprüfung 13.12.2026 (Performance-Fund 4): doppelte scoped-Stylesheets im NUI-CSS zusammenführen – mit Beweis,
 * dass sich das Aussehen nicht ändert.
 *
 * Hintergrund: Viele Komponenten binden dasselbe Stylesheet als `<style scoped src="…">` ein (smartphone.css 20×,
 * scrollbar_laptop.css 21×, laptop_lspd.css 8×, jeweils + theme/gen + theme/windows). vue-loader kopiert jede
 * Einbindung mit dem Scope-Attribut der Komponente (`.x[data-v-AAAAAAAA]`) ins Bundle – dieselbe Regel steht dann
 * bis zu 20× im CSS, nur das Scope-Attribut unterscheidet sich.
 *
 * Umstellung: Kopien mit gleichem Selektor (bis auf das Scope-Attribut), gleichen Deklarationen und gleicher
 * @media/@supports-Bedingung werden zu EINER Regel mit Selektorliste zusammengefasst:
 *   `.x[data-v-A]{…}` … `.x[data-v-B]{…}`  →  `.x[data-v-A],.x[data-v-B]{…}` (an der Stelle einer der Kopien)
 *
 * Warum das Aussehen garantiert gleich bleibt:
 *  1. Treffermenge: Jeder Selektor der Liste wird einzeln ausgewertet und behält seine Spezifität. Ein Element wird
 *     von genau denselben (Selektor, Deklaration)-Paaren getroffen wie vorher. Die Scope-Attribute bleiben erhalten –
 *     es gibt keinen neuen Präfix, nichts schlägt in fremde Komponenten durch.
 *  2. Ungültige Selektoren verwerfen die ganze Liste: Alle Selektoren einer zusammengeführten Regel sind Kopien
 *     derselben Liste (nur anderes Scope-Attribut), also gleich gültig wie vorher jede einzelne Kopie.
 *  3. Reihenfolge in der Kaskade: Kopien wandern nur nach vorn (an eine frühere Kopie). Kehrt sich dadurch die
 *     Reihenfolge zweier Regeln x, y um, ist das nur zulässig, wenn sich der Gewinner für keine Eigenschaft eines
 *     Elements ändern kann, d. h. mindestens eins gilt:
 *       a) identische Deklarationen (dann ist egal, welche gewinnt),
 *       b) keine gemeinsame Eigenschaftsfamilie (Kurzform/Langform/Alias/Vendor-Präfix zählen als gleiche Familie;
 *          `all` überschneidet sich mit allem),
 *       c) unterschiedliche Spezifität (dann entscheidet sie bzw. !important – nicht die Reihenfolge),
 *       d) verschiedene Boxen (Element vs. ::before vs. ::-webkit-scrollbar …),
 *       e) die Scope-Attribute im Subjekt können nie gemeinsam an einem Element hängen (Komponenten ohne
 *          Benutzungsbeziehung, siehe build/scope-graph.js; unbekannte Scopes gelten als verwandt).
 *     Sonst bleibt die Kopie stehen (die Gruppe wird dort geteilt).
 *  4. @keyframes, @font-face, @page, @import bleiben unangetastet (Reihenfolge und Inhalt identisch).
 *  Unbekannte Spezifität/Pseudoelemente gelten als „gleich mit allem“ (konservativ).
 *
 * Zusätzlich prüft `verifyEquivalent(vorher, nachher)` das Ergebnis UNABHÄNGIG vom Zusammenführen (eigener Durchlauf
 * über beide Dateien, ohne Annahmen über die Art der Umstellung): gleiche Menge an (Bedingung, Selektor,
 * Deklarationen)-Atomen, gleiche Nicht-Regel-Knoten, gleiche Selektorlisten je Regel (bis auf Scope) und jedes
 * vertauschte Paar erfüllt a)–e). Schlägt die Prüfung fehl, bleibt das CSS unverändert (Warnung im Build).
 *
 * Grenze: Ein Präfix-Ansatz (gemeinsame Datei einmal global unter einer Wurzelklasse) würde das CSS stärker
 * verkleinern, ändert aber die Treffermenge (Elemente ohne Scope, Kindkomponenten, v-html) – nicht beweisbar gleich,
 * daher nicht umgesetzt (docs/reviews/2026-12-14-performance.md, Fund 4).
 *
 * Keine neue Abhängigkeit: postcss, postcss-selector-parser und hash-sum sind über @vue/cli-service/vue-loader
 * bereits installiert.
 *
 * Vue-3-Migration Schritt 1 (14.12.2026, ADR-039): Mit dem Umstieg auf Vite sind vue-loader (hash-sum) und
 * postcss-selector-parser (kam über @vue/cli-service) nicht mehr installiert; postcss kommt jetzt über Vite. Die
 * Zusammenführung ist im Build AUS (ui/vite.config.mjs bindet sie nicht ein; CSS größer, Aussehen gleich). Damit das
 * Modul trotzdem ladbar bleibt (Tests, Aufruf von Hand), wird postcss-selector-parser erst bei Bedarf geladen;
 * `available()` meldet, ob alles Nötige da ist. Offen (docs/specs/UI-vue3-migration.md, Abschnitt 5c): Scope-Hash von
 * @vitejs/plugin-vue2 in scope-graph.js nachbilden, Zusammenführung als Vite-Plugin (generateBundle) und
 * postcss-selector-parser als eigene devDependency (Betreiberfreigabe).
 */
const postcss = require('postcss');
const { buildScopeGraph } = require('./scope-graph');

const SCOPE = /\[data-v-[0-9a-f]{8}\]/g;
const VENDOR = /^-(webkit|moz|ms|o)-/;

/** Eigenschaftsfamilien, die sich über Kurzform/Langform/Alias überschneiden (eigene Wurzel reicht dafür nicht) */
const SPECIAL = new Map([
  ['line-height', ['font', 'line']],
  ['white-space', ['white', 'text']],
  ['word-wrap', ['overflow', 'word']],
  ['overflow-wrap', ['overflow']],
  ['vertical-align', ['vertical', 'baseline']],
  ['alignment-baseline', ['vertical', 'baseline']],
  ['dominant-baseline', ['vertical', 'baseline']],
  ['baseline-shift', ['vertical', 'baseline']],
  ['baseline-source', ['vertical', 'baseline']],
  ['columns', ['column']],
  ['column-gap', ['gap', 'column']],
  ['row-gap', ['gap', 'row']],
  ['gap', ['gap']],
  ['grid-gap', ['gap', 'grid']],
  ['grid-row-gap', ['gap', 'grid']],
  ['grid-column-gap', ['gap', 'grid']],
  ['float', ['float']],
]);
const SIZE = /^(min-|max-)?(width|height|inline-size|block-size|logical-width|logical-height)$/;
const INSET = /^(top|right|bottom|left|inset(-.*)?)$/;
const PLACE = /^(align|justify|place)-/;
const BREAK = /^(page-break|break|column-break)-/;

/**
 * Familien einer Eigenschaft. Zwei Deklarationen können sich in der Kaskade nur dann gegenseitig überschreiben, wenn
 * sie mindestens eine Familie teilen. '*' (Eigenschaft `all`) überschneidet sich mit allem.
 */
function families(prop) {
  const p = prop.trim().toLowerCase();
  if (p.startsWith('--')) return ['var:' + p]; // eigene Eigenschaften: nur gleichnamige
  const s = p.replace(VENDOR, '');
  if (s === 'all') return ['*'];
  if (SPECIAL.has(s)) return SPECIAL.get(s);
  if (SIZE.test(s)) return ['size'];
  if (INSET.test(s)) return ['inset'];
  if (PLACE.test(s)) return ['place'];
  if (BREAK.test(s)) return ['break'];
  return [s.split('-')[0]];
}

let selectorParserLib = null;
/** postcss-selector-parser erst bei Bedarf laden (Vue-3-Migration Schritt 1: nicht mehr über vue-cli installiert) */
function selectorParser() {
  if (!selectorParserLib) selectorParserLib = require('postcss-selector-parser');
  return selectorParserLib();
}
/** Sind alle Bibliotheken für Zusammenführung/Gleichheitsprüfung vorhanden? { ok, reason } */
function available() {
  try {
    require.resolve('postcss-selector-parser');
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: 'postcss-selector-parser nicht installiert (kam bis Schritt 1 über @vue/cli-service)' };
  }
}
/** Pseudoklassen mit Selektorargument: Spezifität = größtes Argument (:where = 0) */
const ARG_MAX = new Set([':not', ':is', ':matches', ':has']);
/** Alte Pseudoelemente mit einfachem Doppelpunkt */
const LEGACY_PSEUDO_EL = new Set([':before', ':after', ':first-line', ':first-letter']);

const addSpec = (x, y) => [x[0] + y[0], x[1] + y[1], x[2] + y[2]];
const cmpSpec = (x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2];

/** Spezifität eines zusammengesetzten Selektors (Knoten „selector“) oder null, wenn unbekannt */
function specOfSelectorNode(sel) {
  let s = [0, 0, 0];
  for (const n of sel.nodes) {
    switch (n.type) {
      case 'id':
        s = addSpec(s, [1, 0, 0]);
        break;
      case 'class':
      case 'attribute':
        s = addSpec(s, [0, 1, 0]);
        break;
      case 'tag':
        s = addSpec(s, [0, 0, 1]);
        break;
      case 'universal':
      case 'combinator':
      case 'comment':
      case 'nesting':
        break;
      case 'pseudo': {
        const name = n.value.toLowerCase();
        if (name.startsWith('::') || LEGACY_PSEUDO_EL.has(name)) {
          if (n.nodes && n.nodes.length) return null; // ::slotted(), ::part() … nicht modelliert
          s = addSpec(s, [0, 0, 1]);
        } else if (name === ':where') {
          // 0
        } else if (ARG_MAX.has(name)) {
          let max = null;
          for (const arg of n.nodes) {
            const a = specOfSelectorNode(arg);
            if (!a) return null;
            if (!max || cmpSpec(a, max) > 0) max = a;
          }
          if (!max) return null;
          s = addSpec(s, max);
        } else if (n.nodes && n.nodes.length) {
          // :nth-child(… of S), :-webkit-any(), :lang(), :dir() … – nicht sicher modelliert
          if (/^:(lang|dir|nth-child|nth-last-child|nth-of-type|nth-last-of-type)$/.test(name) && !/\bof\b/i.test(String(n))) s = addSpec(s, [0, 1, 0]);
          else return null;
        } else {
          s = addSpec(s, [0, 1, 0]);
        }
        break;
      }
      default:
        return null;
    }
  }
  return s;
}

const specCache = new Map();
/**
 * Spezifität eines einzelnen (komplexen) Selektors als Text „a,b,c“ oder '?' (unbekannt → gilt als gleich mit allem).
 * Regeln: Selectors Level 4 (Chromium). Das Scope-Attribut zählt wie jedes Attribut (0,1,0).
 */
function specificity(selector) {
  const key = selector.trim();
  if (specCache.has(key)) return specCache.get(key);
  let out = '?';
  try {
    const ast = selectorParser().astSync(key);
    if (ast.nodes.length === 1) {
      const s = specOfSelectorNode(ast.nodes[0]);
      if (s) out = s.join(',');
    }
  } catch {
    out = '?';
  }
  specCache.set(key, out);
  return out;
}

function inKeyframes(node) {
  for (let p = node.parent; p && p.type !== 'root'; p = p.parent) {
    if (p.type === 'atrule' && /keyframes$/i.test(p.name)) return true;
  }
  return false;
}

/** Bedingungskette einer Regel (@media/@supports …, von außen nach innen) */
function contextOf(rule) {
  const ctx = [];
  for (let p = rule.parent; p && p.type !== 'root'; p = p.parent) {
    if (p.type === 'atrule') ctx.unshift(`@${p.name.toLowerCase()} ${p.params}`);
  }
  return ctx.join('\u0001');
}

/** Deklarationen einer Regel als Vergleichstext (inkl. !important, Reihenfolge zählt) */
function bodyOf(rule) {
  return rule.nodes
    .filter((n) => n.type === 'decl')
    .map((d) => `${d.prop.trim().toLowerCase()}:${d.value.trim()}${d.important ? '!important' : ''}`)
    .join(';');
}

function familiesOfRule(rule) {
  const set = new Set();
  for (const n of rule.nodes) if (n.type === 'decl') for (const f of families(n.prop)) set.add(f);
  return set;
}

/** Stilregeln in Dokumentreihenfolge (ohne Keyframe-Schritte) */
function styleRules(root) {
  const rules = [];
  root.walkRules((r) => {
    if (!inKeyframes(r)) rules.push(r);
  });
  return rules;
}

/** Nicht-Regel-Knoten (Keyframes, Font-Face, Page, Import …) in Reihenfolge – müssen unverändert bleiben */
function otherNodes(root) {
  const out = [];
  root.walkAtRules((a) => {
    if (/^(media|supports)$/i.test(a.name)) return;
    if (!inKeyframes(a)) out.push(a.toString());
  });
  root.walkComments((c) => {
    // Lizenzkommentare (/*! … */) bleiben erhalten; ihr Text wird mitverglichen
    if (c.text.startsWith('!')) out.push('/*' + c.text + '*/');
  });
  return out;
}

/** Hat die Regel überhaupt nichts außer Deklarationen? (sonst nicht anfassen) */
function plainRule(rule) {
  return rule.nodes.length > 0 && rule.nodes.every((n) => n.type === 'decl' || n.type === 'comment');
}

const scopeCache = new Map();
/**
 * Subjekt (letzter zusammengesetzter Selektor):
 *  - scopes: Scope-Attribute dort – nur sie schränken die getroffenen Elemente ein. Leer = Selektor kann jedes Element
 *    treffen (unscoped oder `::v-deep`/`>>>`).
 *  - pseudo: Pseudoelement ('' = das Element selbst). Regeln für verschiedene Boxen (Element, ::before,
 *    ::-webkit-scrollbar …) konkurrieren in der Kaskade nie miteinander.
 */
function subjectInfo(selector) {
  const key = selector.trim();
  if (scopeCache.has(key)) return scopeCache.get(key);
  const out = [];
  let pseudo = '';
  try {
    const ast = selectorParser().astSync(key);
    if (ast.nodes.length === 1) {
      const nodes = ast.nodes[0].nodes;
      let k = nodes.length - 1;
      while (k >= 0 && nodes[k].type !== 'combinator') k--;
      for (const n of nodes.slice(k + 1)) {
        if (n.type === 'attribute' && /^data-v-[0-9a-f]{8}$/.test(n.attribute) && n.value === undefined) out.push(n.attribute.slice(7));
        if (n.type === 'pseudo') {
          const name = n.value.toLowerCase();
          if (name.startsWith('::') || LEGACY_PSEUDO_EL.has(name)) pseudo += (name.startsWith('::') ? name : ':' + name) + (n.nodes && n.nodes.length ? String(n.nodes) : '');
        }
      }
    } else {
      pseudo = '?';
    }
  } catch {
    out.length = 0;
    pseudo = '?';
  }
  const info = { scopes: out, pseudo };
  scopeCache.set(key, info);
  return info;
}

/**
 * Atome einer Stilregel: je Selektor (Bedingung, Spezifität, Subjekt-Scopes) mit den Deklarationen der Regel.
 * Sonderregeln (andere Kinder als Deklarationen) gelten als Familie '*' mit unbekannter Spezifität und ohne Scope.
 */
function ruleAtoms(r, pos) {
  if (!plainRule(r)) {
    const raw = `raw\u0000${contextOf(r)}\u0000${r.toString()}`;
    return [{ key: raw, pos, body: raw, fams: new Set(['*']), spec: '?', scopes: [], pseudo: '?', norm: raw }];
  }
  const ctx = contextOf(r);
  const body = bodyOf(r);
  const fams = familiesOfRule(r);
  const norm = [...new Set(r.selectors.map((s) => s.replace(SCOPE, '[S]')))].sort().join(',');
  return r.selectors.map((sel) => {
    const { scopes, pseudo } = subjectInfo(sel);
    // Pseudoelement unbekannt → wie unbekannte Spezifität behandeln (konkurriert mit allem der Familie)
    const spec = pseudo === '?' ? '?' : specificity(sel);
    return { key: `${ctx}\u0000${sel}\u0000${body}`, pos, body, fams, spec, scopes, pseudo, norm };
  });
}

/** Können zwei Atome dasselbe Element treffen? (related: Scope-Beziehung zweier Komponenten, siehe scope-graph.js) */
function mayShareElement(x, y, related) {
  if (!x.scopes.length || !y.scopes.length) return true;
  for (const a of x.scopes) for (const b of y.scopes) if (a !== b && !related(a, b)) return false;
  return true;
}

/**
 * Gruppen „Familie|Spezifität“: Nur Atome derselben Gruppe können sich über die Reihenfolge beeinflussen.
 * Unbekannte Spezifität zählt in jeder Spezifität ihrer Familie mit, Familie '*' in jeder Gruppe.
 */
function cascadeBuckets(items, atomOf) {
  const buckets = new Map();
  const unknownByFam = new Map();
  const star = [];
  const add = (map, k, p) => {
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(p);
  };
  for (const it of items) {
    const a = atomOf(it);
    for (const f of a.fams) {
      if (f === '*') star.push(it);
      else if (a.spec === '?') add(unknownByFam, f, it);
      else add(buckets, `${f}|${a.spec}|${a.pseudo}`, it);
    }
  }
  const famsWithSpec = new Set([...buckets.keys()].map((k) => k.split('|')[0]));
  for (const f of unknownByFam.keys()) if (!famsWithSpec.has(f)) buckets.set(`${f}|?|?`, []);
  if (star.length && buckets.size === 0) buckets.set('*|?|?', []);
  const out = [];
  for (const [key, own] of buckets) {
    const fam = key.split('|')[0];
    out.push({ key, list: [...new Set([...own, ...(unknownByFam.get(fam) ?? []), ...star])] });
  }
  return out;
}

/**
 * Alle vertauschten Paare einer Gruppe: x steht vorher vor y, nachher hinter y. visit(x, y) je Paar; true = abbrechen.
 * before/after: Positionen; Aufwand O(n log n + Anzahl vertauschter Paare).
 */
function forEachInversion(list, before, after, visit) {
  const sorted = [...list].sort((x, y) => before(x) - before(y));
  const byAfter = []; // bereits verarbeitete Atome, aufsteigend nach Nachher-Position
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j < sorted.length && before(sorted[j]) === before(sorted[i])) j++;
    for (let k = i; k < j; k++) {
      const y = sorted[k];
      const ay = after(y);
      // erste Stelle mit after > ay
      let lo = 0;
      let hi = byAfter.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (after(byAfter[mid]) <= ay) lo = mid + 1;
        else hi = mid;
      }
      for (let m = lo; m < byAfter.length; m++) if (visit(byAfter[m], y)) return true;
    }
    for (let k = i; k < j; k++) {
      const y = sorted[k];
      const ay = after(y);
      let lo = 0;
      let hi = byAfter.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (after(byAfter[mid]) <= ay) lo = mid + 1;
        else hi = mid;
      }
      byAfter.splice(lo, 0, y);
    }
    i = j;
  }
  return false;
}

const ALWAYS = () => true;

/**
 * Führt scoped-Kopien zusammen. Liefert das neue CSS und Kennzahlen.
 *
 * Plan: Jede Gruppe gleicher Kopien wandert an die Stelle ihrer ERSTEN Kopie (nur Verschiebungen nach vorn).
 * Danach wird jedes Paar geprüft, dessen Reihenfolge sich dadurch umkehrt: Es ist nur zulässig, wenn beide dieselben
 * Deklarationen haben oder sich in der Kaskade nicht beeinflussen können (keine gemeinsame Eigenschaftsfamilie, andere
 * Spezifität oder Scopes nicht verwandter Komponenten). Kopien mit unzulässigem Paar bleiben an ihrer Stelle; das wird
 * wiederholt, bis kein unzulässiges Paar mehr übrig ist.
 * @param {string} css
 * @param {{ related?: (a: string, b: string) => boolean }} [opts] related: können Elemente beide Scopes tragen?
 *   Ohne Angabe: immer (dann wird nur zusammengeführt, was ganz ohne Scope-Wissen beweisbar ist).
 * @returns {{ css: string, groups: number, removed: number }}
 */
function mergeScopedCss(css, opts = {}) {
  const related = opts.related ?? ALWAYS;
  const root = postcss.parse(css);
  const rules = styleRules(root);
  const atomsOf = rules.map((r, i) => ruleAtoms(r, i));
  const groupOf = new Array(rules.length).fill(-1);
  const groups = new Map();
  rules.forEach((r, i) => {
    if (!plainRule(r)) return;
    const norm = r.selector.replace(SCOPE, '[S]');
    if (norm === r.selector) return; // nur scoped-Regeln
    const key = `${contextOf(r)}\u0000${norm}\u0000${bodyOf(r)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  });
  /** Zielposition je Regel (= eigene Position, wenn sie nicht wandert) */
  const target = rules.map((_r, i) => i);
  const list = [];
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const gid = list.length;
    for (const m of members) {
      groupOf[m] = gid;
      target[m] = members[0];
    }
    list.push(members);
  }
  const all = atomsOf.flat();
  const buckets = cascadeBuckets(all, (a) => a);
  let converged = false;
  for (let round = 0; round < 5000; round++) {
    const stay = new Set();
    for (const { list: bucket } of buckets) {
      const moving = bucket.filter((a) => target[a.pos] !== a.pos);
      if (!moving.length) continue;
      forEachInversion(
        bucket,
        (a) => a.pos,
        (a) => target[a.pos],
        (x, y) => {
          if (x.body === y.body) return false;
          if (!mayShareElement(x, y, related)) return false;
          // Nur Verschiebungen nach vorn: y ist die gewanderte Regel
          stay.add(y.pos);
          if (opts.onConflict) opts.onConflict(x, y);
          return false;
        },
      );
    }
    if (!stay.size) {
      converged = true;
      break;
    }
    // Je Ziel nur die FRÜHESTE blockierte Kopie: sie bleibt stehen und wird selbst Ziel für die späteren Kopien mit
    // demselben bisherigen Ziel (Gruppe wird dort geteilt, weiter nur Verschiebungen nach vorn). Die übrigen
    // blockierten Kopien werden in der nächsten Runde mit dem neuen Ziel neu geprüft.
    const splitAt = new Map(); // altes Ziel → früheste blockierte Kopie
    for (const y of stay) {
      const old = target[y];
      if (!splitAt.has(old) || y < splitAt.get(old)) splitAt.set(old, y);
    }
    for (const [old, y] of splitAt) {
      for (const z of list[groupOf[y]]) if (z >= y && target[z] === old) target[z] = y;
    }
  }
  // Ohne Konvergenz (sollte nie passieren): nichts verschieben
  if (!converged) for (let i = 0; i < target.length; i++) target[i] = i;

  let removed = 0;
  let merged = 0;
  for (const members of list) {
   for (const t of members) {
    if (target[t] !== t) continue;
    const moved = members.filter((m) => m !== t && target[m] === t);
    if (!moved.length) continue;
    merged++;
    // Selektoren aller zusammengeführten Kopien in Dokumentreihenfolge
    rules[t].selector = [t, ...moved].map((m) => rules[m].selector).join(',');
    for (const m of moved) {
      const parent = rules[m].parent;
      rules[m].remove();
      removed++;
      // leer gewordene @media/@supports-Blöcke entfernen (ohne Regeln keine Wirkung)
      let p = parent;
      while (p && p.type === 'atrule' && p.nodes && p.nodes.length === 0) {
        const up = p.parent;
        p.remove();
        p = up;
      }
    }
   }
  }
  return { css: root.toString(), groups: merged, removed };
}

/**
 * Unabhängige Gleichheitsprüfung vorher/nachher (siehe Kopf). Liefert { ok: true } oder { ok: false, reason }.
 * Arbeitet auf Atomen (ein Selektor einer Regel mit Bedingung und Deklarationen) beider Dateien und prüft ohne
 * Annahmen über die Art der Umstellung:
 *  - identische Nicht-Regel-Knoten (Keyframes, Font-Face …) in gleicher Reihenfolge,
 *  - identische Menge an Atomen (Bedingung + Selektor + Deklarationen),
 *  - jede Regel nachher besteht nur aus Kopien (bis auf Scope) derselben Selektorliste wie ihre Herkunftsregeln,
 *  - jedes Paar, dessen Reihenfolge sich umgekehrt hat, hat identische Deklarationen oder kann sich in der Kaskade
 *    nicht beeinflussen (andere Familie/Spezifität oder Scopes nicht verwandter Komponenten).
 * @param {string} beforeCss
 * @param {string} afterCss
 * @param {{ related?: (a: string, b: string) => boolean }} [opts]
 */
function verifyEquivalent(beforeCss, afterCss, opts = {}) {
  const related = opts.related ?? ALWAYS;
  const before = postcss.parse(beforeCss);
  const after = postcss.parse(afterCss);
  const o1 = otherNodes(before);
  const o2 = otherNodes(after);
  if (o1.length !== o2.length || o1.some((x, i) => x !== o2[i])) return { ok: false, reason: 'Keyframes/Font-Face/sonstige At-Regeln verändert' };

  const a1 = styleRules(before).flatMap((r, i) => ruleAtoms(r, i));
  const a2 = styleRules(after).flatMap((r, i) => ruleAtoms(r, i));
  if (a1.length !== a2.length) return { ok: false, reason: `Anzahl Selektor-Atome ${a1.length} → ${a2.length}` };
  // Zuordnung: i-tes Vorkommen eines Schlüssels vorher ↔ i-tes nachher (beide in Dokumentreihenfolge)
  const queue = new Map();
  for (const a of a2) {
    if (!queue.has(a.key)) queue.set(a.key, []);
    queue.get(a.key).push(a);
  }
  const taken = new Map();
  const pairs = [];
  for (const b of a1) {
    const q = queue.get(b.key);
    const i = taken.get(b.key) ?? 0;
    if (!q || i >= q.length) return { ok: false, reason: `Atom fehlt nachher: ${b.key.split('\u0000')[1] ?? b.key}` };
    taken.set(b.key, i + 1);
    pairs.push({ b, a: q[i] });
  }
  const normOfAfterRule = new Map();
  for (const { b, a } of pairs) {
    if (a.norm !== b.norm) return { ok: false, reason: 'Selektorliste (bis auf Scope) verändert' };
    const prev = normOfAfterRule.get(a.pos);
    if (prev === undefined) normOfAfterRule.set(a.pos, b.norm);
    else if (prev !== b.norm) return { ok: false, reason: 'Regel nachher mischt verschiedene Selektorlisten' };
  }
  let reason = null;
  for (const { key, list } of cascadeBuckets(pairs, (p) => p.b)) {
    const bad = forEachInversion(
      list,
      (p) => p.b.pos,
      (p) => p.a.pos,
      (x, y) => {
        if (x.b.body === y.b.body || !mayShareElement(x.b, y.b, related)) return false;
        reason = `Reihenfolge in „${key}“ vertauscht: ${x.b.key.split('\u0000')[1]} / ${y.b.key.split('\u0000')[1]}`;
        return true;
      },
    );
    if (bad) return { ok: false, reason };
  }
  return { ok: true };
}

/**
 * webpack-4-Plugin: führt nach allen Optimierungen (emit) die Zusammenführung für jede .css-Datei aus und übernimmt
 * das Ergebnis nur, wenn verifyEquivalent es bestätigt. Sonst bleibt die Datei unverändert (Warnung im Build).
 */
class MergeScopedCssPlugin {
  /** @param {{ uiDir: string }} opts */
  constructor(opts) {
    this.uiDir = opts.uiDir;
  }

  apply(compiler) {
    compiler.hooks.emit.tap('MergeScopedCssPlugin', (compilation) => {
      const names = Object.keys(compilation.assets).filter((n) => /\.css$/.test(n));
      if (!names.length) return;
      let graph;
      try {
        graph = buildScopeGraph(this.uiDir);
      } catch (e) {
        compilation.warnings.push(new Error(`MergeScopedCss: Scope-Graph nicht erstellt (${e && e.message ? e.message : e}) – CSS unverändert`));
        return;
      }
      for (const name of names) {
        const original = compilation.assets[name].source().toString();
        let result;
        try {
          const merged = mergeScopedCss(original, { related: graph.related });
          const check = verifyEquivalent(original, merged.css, { related: graph.related });
          result = check.ok ? merged : { error: check.reason };
        } catch (e) {
          result = { error: e && e.message ? e.message : String(e) };
        }
        if (result.error) {
          compilation.warnings.push(new Error(`MergeScopedCss: ${name} unverändert gelassen – Gleichheit nicht bewiesen (${result.error})`));
          continue;
        }
        const css = result.css;
        compilation.assets[name] = { source: () => css, size: () => Buffer.byteLength(css) };
        const unknown = graph.unknown.size ? `, ${graph.unknown.size} unbekannte Scopes konservativ behandelt` : '';
        // eslint-disable-next-line no-console
        console.log(`MergeScopedCss: ${name} ${Buffer.byteLength(original)} → ${Buffer.byteLength(css)} Bytes (${result.removed} Kopien in ${result.groups} Regeln zusammengeführt, Gleichheit geprüft${unknown})`);
      }
    });
  }
}

module.exports = { mergeScopedCss, verifyEquivalent, families, specificity, subjectInfo, MergeScopedCssPlugin, available };

/*
 * Aufruf von Hand (Nachweis vorher/nachher, ohne Build):
 *   node ui/build/merge-scoped-css.js <vorher.css> <nachher.css>   → unabhängige Gleichheitsprüfung + Kennzahlen je Komponente
 *   node ui/build/merge-scoped-css.js <vorher.css>                 → Probelauf: zusammenführen und prüfen (schreibt nichts)
 */
if (require.main === module) {
  const fs = require('fs');
  const path = require('path');
  const [beforeFile, afterFile] = process.argv.slice(2);
  if (!beforeFile) {
    console.error('Aufruf: node ui/build/merge-scoped-css.js <vorher.css> [nachher.css]');
    process.exit(2);
  }
  // Vue-3-Migration Schritt 1: ohne vue-loader/postcss-selector-parser klar abbrechen (Zusammenführung ist aus)
  const av = available();
  let graph;
  try {
    if (!av.ok) throw new Error(av.reason);
    graph = buildScopeGraph(path.join(__dirname, '..'));
  } catch (e) {
    console.error(`CSS-Zusammenführung nicht verfügbar: ${e && e.message ? e.message : e}`);
    process.exit(2);
  }
  const before = fs.readFileSync(beforeFile, 'utf8');
  const after = afterFile ? fs.readFileSync(afterFile, 'utf8') : mergeScopedCss(before, { related: graph.related }).css;
  const check = verifyEquivalent(before, after, { related: graph.related });
  // Kennzahlen je Komponente: Selektor-Atome (Bedingung + Selektor + Deklarationen) vorher/nachher müssen gleich sein
  const perScope = (css) => {
    const m = new Map();
    for (const r of styleRules(postcss.parse(css))) {
      for (const a of ruleAtoms(r, 0)) {
        const k = a.key.match(/data-v-([0-9a-f]{8})/)?.[1] ?? '(ohne Scope)';
        m.set(k, (m.get(k) ?? 0) + 1);
      }
    }
    return m;
  };
  const pb = perScope(before);
  const pa = perScope(after);
  let diff = 0;
  for (const [k, n] of pb) {
    if (pa.get(k) !== n) {
      diff++;
      const f = graph.fileOfHash.get(k);
      console.log(`  abweichend: ${f ? path.relative(path.join(__dirname, '..', 'src'), f) : k}: ${n} → ${pa.get(k) ?? 0} Atome`);
    }
  }
  console.log(`Komponenten (Scopes): ${pb.size}, Atome je Komponente gleich: ${diff === 0 ? 'ja' : `nein (${diff})`}`);
  console.log(`Größe: ${Buffer.byteLength(before)} → ${Buffer.byteLength(after)} Bytes; Regeln: ${styleRules(postcss.parse(before)).length} → ${styleRules(postcss.parse(after)).length}`);
  console.log(`Unbekannte Scopes (konservativ als verwandt behandelt): ${graph.unknown.size}`);
  console.log(check.ok ? 'Gleichheit bewiesen (Kaskade für jedes Element unverändert).' : `NICHT bewiesen: ${check.reason}`);
  process.exit(check.ok && diff === 0 ? 0 : 1);
}
