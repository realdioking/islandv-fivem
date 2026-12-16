/**
 * Phase 4 – Generator für das neue Design (ADR-029).
 *
 * Liest alle alten Stylesheets unter ui/src/style (ohne theme/ und Fremdbibliotheken), sucht jede Farbangabe aus der
 * Bestandspalette und schreibt dieselbe Regel mit der neuen Theme-Farbe nach ui/src/style/theme/gen/<gleicher Pfad> –
 * jeweils unter `body.theme-new`. Damit erhält jedes Fenster das neue Farbschema, ohne dass eine alte Datei
 * verändert wird (Alt bleibt 1:1). Handgestaltete Fenster folgen in theme/windows/*.css und überschreiben.
 *
 * Eingebunden wird jede Theme-Datei genau dort, wo die alte eingebunden ist, und mit denselben Attributen
 * (meist `<style scoped src>`): Direkt hinter jedem `<style … src=".../style/X.css">` einer Komponente steht
 * `<style … src=".../style/theme/gen/X.css">`. So gelten dieselben Scoping-Grenzen wie im Bestand – gleiche
 * Klassennamen in verschiedenen Fenstern (z. B. .inv_* in Inventar und Kleidungsladen) beeinflussen sich nicht.
 *
 * Spezifität: `body.theme-new .x[data-v-…]` schlägt `.x[data-v-…]` immer. `!important` wird übernommen.
 *
 * UIAREA 16.12.2026: Smartphone, Tablet, Funkgerät und HUD haben eine eigene Design-Einstellung (ui/src/theme-areas.mjs).
 * Regeln aus Stylesheets, die nur Komponenten eines Bereichs einbinden, und aus den Blöcken dieser Komponenten hängen
 * an `body.theme-new-<bereich>` statt an `body.theme-new`.
 *
 * Aufruf: node scripts/gen-ui-theme.mjs        → schreibt gen/ und ergänzt die <style>-Zeilen in den Komponenten
 *         node scripts/gen-ui-theme.mjs --check → Exit 1, wenn etwas veraltet ist (Test)
 */
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'ui', 'package.json'));
const postcss = require('postcss');
const { areaOfComponent, THEME_AREA_STYLES } = await import(pathToFileURL(join(root, 'ui', 'src', 'theme-areas.mjs')).href);

const STYLE_DIR = join(root, 'ui', 'src', 'style');
const GEN_DIR = join(STYLE_DIR, 'theme', 'gen');
/** Handgestaltete Fenster: theme/windows/<Pfad wie die alte Datei>.css, eingebunden hinter der gen-Datei */
const HAND_DIR = join(STYLE_DIR, 'theme', 'windows');
const COMPONENT_DIR = join(root, 'ui', 'src', 'components');
const SKIP = /(^|[\\/])(theme[\\/]|bootstrap|fontawesome|font\.css)/;

/** Bestandsfarbe (r,g,b) → Theme-Familie. Nur exakt diese Töne werden ersetzt; alles andere bleibt wie im Bestand. */
const FAMILIES = {
  accent: ['79,108,130', '101,133,156', '90,126,154', '87,131,162', '79,153,195', '79,109,195', '27,94,133', '162,193,216'],
  surface: ['38,40,47', '26,27,31'],
  text: ['175,194,208'],
  success: ['79,130,111', '79,130,96', '113,189,122', '72,146,105', '140,197,176', '80,199,50', '69,90,49', '124,162,88', '90,119,63', '96,132,62', '101,230,140'],
  danger: ['130,79,79', '189,113,113', '146,72,72', '199,50,50', '208,60,60', '189,89,89', '175,116,116', '101,28,28'],
  warn: ['183,199,50', '185,156,44', '111,101,64', '130,112,79', '254,198,39'],
};
const familyOf = new Map(Object.entries(FAMILIES).flatMap(([fam, list]) => list.map((rgb) => [rgb, fam])));

function parseColor(text) {
  const t = text.toLowerCase();
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(t);
  if (m) {
    const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
    return { rgb: [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(','), a: 1 };
  }
  m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(t);
  if (m) return { rgb: `${+m[1]},${+m[2]},${+m[3]}`, a: m[4] === undefined ? 1 : Number(m[4]) };
  return null;
}

const COLOR_RE = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([^)]*\)/g;
/** Liefert den Wert mit Theme-Farben oder null, wenn keine Palettenfarbe darin vorkommt */
export function mapValue(value) {
  let hit = false;
  const out = value.replace(COLOR_RE, (c) => {
    const p = parseColor(c);
    const fam = p && familyOf.get(p.rgb);
    if (!fam) return c;
    hit = true;
    return p.a === 1 ? `rgb(var(--iv-${fam}-rgb))` : `rgba(var(--iv-${fam}-rgb), ${p.a})`;
  });
  return hit ? out : null;
}

/** Body-Klasse des neuen Designs: Gesamtdesign oder ein Bereich (UIAREA) */
export const themeClass = (area) => (area ? `theme-new-${area}` : 'theme-new');

function prefix(selector, cls = 'theme-new') {
  const s = selector.trim();
  if (/^(html|:root)\b/.test(s)) return null;
  if (/^body\b/.test(s)) return s.replace(/^body/, `body.${cls}`);
  return `body.${cls} ${s}`;
}

function cssFiles(dir) {
  const out = [];
  for (const f of readdirSync(dir).sort()) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) out.push(...cssFiles(p));
    else if (f.endsWith('.css') && !SKIP.test(relative(STYLE_DIR, p))) out.push(p);
  }
  return out;
}

/** Familie der ersten Palettenfarbe in einem Wert (oder null) */
function familyIn(value) {
  for (const c of value.match(COLOR_RE) ?? []) {
    const p = parseColor(c);
    const fam = p && familyOf.get(p.rgb);
    if (fam) return fam;
  }
  return null;
}

/** vh-Radien des Bestands (meist 0,3–0,5vh) für das neue Design vergrößern, höchstens 1,2vh */
function roundMore(value) {
  return value.replace(/([\d.]+)vh/g, (_, n) => `${Math.min(1.2, Math.round(Number(n) * 2.4 * 100) / 100)}vh`);
}

/**
 * Rollen im Fensteraufbau des Bestands, erkannt am Klassennamen + Palettenfarbe:
 * Kopf (`*_top|_head|_header` in Akzentfarbe), Fuß (`*_footer` in Akzentfarbe), Fläche (`*_content` in Flächenfarbe),
 * Knopf (`btn` im Namen). Ergebnis: zusätzliche Deklarationen mit der neuen Form (Maße bleiben).
 */
const COLORED = new Set(['accent', 'success', 'danger', 'warn']);
const isBtn = (n) => /(^|[_-])btn/i.test(n);

/** Farbfläche, die im neuen Design getönt wird: Knopf mit Palettenfläche oder Schrift in derselben Familie wie die Fläche */
function tintFamily(rule) {
  const decl = (prop) => rule.nodes.find((n) => n.type === 'decl' && n.prop === prop);
  const bg = decl('background') ?? decl('background-color');
  const fam = bg ? familyIn(bg.value) : null;
  if (!fam || !COLORED.has(fam)) return null;
  const names = rule.selectors.map((sel) => /\.([A-Za-z0-9_-]+)\s*$/.exec(sel.trim())?.[1]);
  // Kopf/Fuß/Fläche behalten ihre Rahmen-Rolle (roleDecls)
  if (names.some((n) => !n || /_(top|head|header|title|footer|content)$/.test(n))) return null;
  const color = decl('color');
  if (names.every(isBtn) || (color && familyIn(color.value) === fam)) return fam;
  return null;
}

/** Klassen, deren Grundregel getönt wird (für ihre :hover/:active-Regeln) */
function tintedClasses(ast) {
  const set = new Set();
  ast.walkRules((rule) => {
    if (!tintFamily(rule)) return;
    for (const sel of rule.selectors) set.add(/\.([A-Za-z0-9_-]+)\s*$/.exec(sel.trim())[1]);
  });
  return set;
}

/** Menü-/Listen-/Knopfflächen (am Klassennamen), die im Bestand vollflächig in Akzentfarbe waren */
const MENU_LIKE = /(nav|item|btn|button|tab|menu|entry|option|sub|card|box|arrow)/i;
function solidAccentMenu(rule) {
  const names = rule.selectors.map((sel) => /\.([A-Za-z0-9_-]+)(?::hover|:active|:focus|\.active)?\s*$/.exec(sel.trim())?.[1]);
  if (names.some((n) => !n || !MENU_LIKE.test(n) || /_(top|head|header|title|footer|content)$/.test(n))) return false;
  const bg = rule.nodes.find((n) => n.type === 'decl' && (n.prop === 'background' || n.prop === 'background-color'));
  if (!bg) return false;
  return (bg.value.match(COLOR_RE) ?? []).some((c) => {
    const p = parseColor(c);
    return p && familyOf.get(p.rgb) === 'accent' && p.a >= 0.65;
  });
}

function roleDecls(rule, tintedSet = new Set()) {
  const decl = (prop) => rule.nodes.find((n) => n.type === 'decl' && n.prop === prop);
  const bg = decl('background') ?? decl('background-color');
  const fam = bg ? familyIn(bg.value) : null;
  // Zustände (:hover/:active/:focus/.active) getönter Flächen: etwas kräftiger, aber nicht vollflächig
  const states = rule.selectors.map((sel) => /\.([A-Za-z0-9_-]+)(?::hover|:active|:focus|\.active)\s*$/.exec(sel.trim())?.[1]);
  if (states.every((n) => n && (isBtn(n) || tintedSet.has(n)))) {
    if (fam && COLORED.has(fam)) return tinted(fam, 0.3);
    return [];
  }
  // Vollflächiges Akzentblau auf Menüeinträgen wirkt im neuen Design grell: leichte Tönung mit Rand
  if (solidAccentMenu(rule)) {
    const hover = /:hover|:active|:focus|\.active/.test(rule.selector);
    return [`  background-color: rgba(var(--iv-accent-rgb), ${hover ? 0.3 : 0.16});`, '  background-image: none;', `  border: 1px solid rgba(var(--iv-accent-rgb), ${hover ? 0.6 : 0.4});`];
  }
  const tint = tintFamily(rule);
  if (tint) {
    const radius = decl('border-radius');
    return [...tinted(tint, 0.18), '  text-shadow: none;', ...(radius ? [`  border-radius: ${roundMore(radius.value)};`] : [])];
  }
  const names = rule.selectors.map((sel) => /\.([A-Za-z0-9_-]+)\s*$/.exec(sel.trim())?.[1]);
  if (names.some((n) => !n)) return [];
  const radius = decl('border-radius');
  const out = [];
  if (names.every((n) => /_(top|head|header|title)$/.test(n)) && fam === 'accent') {
    out.push('  background: rgba(var(--iv-surface-rgb), 0.98);', '  background-image: none;', '  border-bottom: 0.25vh solid rgb(var(--iv-accent-rgb));');
  } else if (names.every((n) => /_footer$/.test(n)) && fam === 'accent') {
    out.push('  background: rgba(var(--iv-surface-rgb), 0.98);', '  background-image: none;', '  border-top: 1px solid var(--iv-border);');
  } else if (names.every((n) => /_content$/.test(n)) && fam === 'surface') {
    out.push('  backdrop-filter: var(--iv-blur);', '  background-image: none;');
  } else if (!names.every((n) => /(^|[_-])btn/i.test(n))) {
    return [];
  }
  if (radius) out.push(`  border-radius: ${roundMore(radius.value)};`);
  return out;
}

/** Getönter Knopf einer Farbfamilie (Deckkraft der Fläche je Zustand) */
function tinted(fam, alpha) {
  return [
    `  background: rgba(var(--iv-${fam}-rgb), ${alpha});`,
    '  background-image: none;',
    `  border: 1px solid rgba(var(--iv-${fam}-rgb), ${alpha + 0.32});`,
    `  color: var(--iv-${fam}-light);`,
  ];
}

/** Theme-CSS für eine alte Datei (leer = keine Palettenfarbe darin) */
export function themeFor(source, cls = 'theme-new') {
  const ast = postcss.parse(source);
  const chunk = [];
  // Bestand: Fläche und Schrift oft in derselben Farbfamilie (Grün auf Grün) – im neuen Design unlesbar und grell.
  // Solche Flächen und alle Knöpfe mit Farbfläche werden getönt: leichte Fläche, farbiger Rand, helle Schrift.
  const tintedSet = tintedClasses(ast);
  ast.walkRules((rule) => {
    // keine Keyframes/Fontface; Media-Regeln bleiben mit ihrer Bedingung erhalten
    let parent = rule.parent;
    const media = [];
    while (parent && parent.type !== 'root') {
      if (parent.type === 'atrule') {
        if (parent.name !== 'media') return;
        media.push(`@media ${parent.params}`);
      }
      parent = parent.parent;
    }
    const decls = [];
    rule.walkDecls((d) => {
      const imp = d.important ? ' !important' : '';
      if (/url\(/i.test(d.value)) {
        // Bild mit relativem Pfad (gilt nur vom alten Ordner aus): nur die Farbe der background-Kurzform übernehmen
        if (d.prop !== 'background') return;
        const colors = (d.value.match(COLOR_RE) ?? []).map(mapValue).filter(Boolean);
        if (colors.length === 1) decls.push(`  background-color: ${colors[0]}${imp};`);
        return;
      }
      const v = mapValue(d.value);
      if (v) decls.push(`  ${d.prop}: ${v}${imp};`);
    });
    // Rollen nur für Regeln mit Palettenfarbe (sonst wäre es kein Bestandsfenster-Rahmen) bzw. Knöpfe mit Radius
    const roles = roleDecls(rule, tintedSet);
    if (roles.length && (decls.length || roles.some((r) => r.includes('border-radius')))) decls.push(...roles);
    if (!decls.length) return;
    const sels = rule.selectors.map((s) => prefix(s, cls)).filter(Boolean);
    if (!sels.length) return;
    let css = `${sels.join(',\n')} {\n${decls.join('\n')}\n}`;
    for (const m of media) css = `${m} {\n${css}\n}`;
    chunk.push(css);
  });
  return chunk;
}

const HEADER = (rel, cls = 'theme-new') => `/* Generiert von scripts/gen-ui-theme.mjs aus style/${rel} – nicht von Hand bearbeiten. Nur mit body.${cls} aktiv. */\n`;

function vueFiles(dir) {
  const out = [];
  for (const f of readdirSync(dir).sort()) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) out.push(...vueFiles(p));
    else if (f.endsWith('.vue')) out.push(p);
  }
  return out;
}

const INLINE_STYLE = /<style((?:(?!src=)[^>])*)>([\s\S]*?)<\/style>/g;
/** Komponente mit ergänzten Theme-Zeilen (idempotent); themed: alte Datei (relativ zu style/) → Theme-Dateien */
const IMPORT_LINE = /^([ \t]*)@import\s+(['"])([^'"]*?)style\/([^'"]+\.css)\2;[ \t]*((?:\r?\n[ \t]*@import\s+['"][^'"]*style\/theme\/[^'"]+['"];[ \t]*)*)$/gm;
const STYLE_TAG = /<style([^>]*?)\ssrc="([^"]*?)style\/([^"]+\.css)"([^>]*)>\s*<\/style>((?:\r?\n<style[^>]*\ssrc="[^"]*style\/theme\/[^"]+"[^>]*>\s*<\/style>)*)/g;
/**
 * Komponente mit ergänzten Theme-Zeilen; themed: alte Datei (relativ zu style/) → Theme-Dateien.
 * Vorhandene Theme-Zeilen direkt hinter einer Einbindung werden ersetzt (idempotent, auch wenn Dateien dazukommen).
 */
export function injectThemeStyles(text, themed) {
  // @import innerhalb eines <style>-Blocks (Window.vue, Laptop-Apps)
  text = text.replace(IMPORT_LINE, (whole, indent, q, base, rel, _old) => {
    const head = whole.slice(0, whole.length - _old.length);
    if (rel.startsWith('theme/')) return whole;
    const add = (themed.get(rel) ?? []).map((t) => `\n${indent}@import ${q}${base}style/${t}${q};`).join('');
    return head + add;
  });
  return text.replace(STYLE_TAG, (whole, pre, base, rel, post, _old) => {
    const head = whole.slice(0, whole.length - _old.length);
    if (rel.startsWith('theme/')) return whole;
    const add = (themed.get(rel) ?? []).map((t) => `\n<style${pre} src="${base}style/${t}"${post}></style>`).join('');
    return head + add;
  });
}

/** Alle Ausgaben berechnen: Map Pfad → Inhalt (gen/-Dateien und geänderte Komponenten) */
/** UIAREA: Stylesheet (relativ zu style/) → Bereich, wenn es ausschließlich Komponenten eines Bereichs einbinden, sonst null */
export function styleAreas() {
  const users = new Map();
  for (const vue of vueFiles(COMPONENT_DIR)) {
    const area = areaOfComponent(relative(COMPONENT_DIR, vue).replace(/\\/g, '/'));
    for (const m of readFileSync(vue, 'utf8').matchAll(/style\/([^"'\s]+\.css)/g)) {
      if (!users.has(m[1])) users.set(m[1], new Set());
      users.get(m[1]).add(area);
    }
  }
  const out = new Map(Object.entries(THEME_AREA_STYLES));
  for (const [rel, set] of users) if (!out.has(rel)) out.set(rel, set.size === 1 ? [...set][0] : null);
  return out;
}

export function generate() {
  const files = new Map();
  const themed = new Map();
  const areas = styleAreas();
  let rules = 0;
  for (const file of cssFiles(STYLE_DIR)) {
    const rel = relative(STYLE_DIR, file).replace(/\\/g, '/');
    const cls = themeClass(areas.get(rel) ?? null);
    const chunk = themeFor(readFileSync(file, 'utf8'), cls);
    const list = [];
    if (chunk.length) {
      list.push(`theme/gen/${rel}`);
      rules += chunk.length;
      files.set(join(GEN_DIR, rel), HEADER(rel, cls) + chunk.join('\n') + '\n');
    }
    if (existsSync(join(HAND_DIR, rel))) list.push(`theme/windows/${rel}`);
    if (list.length) themed.set(rel, list);
  }
  const components = new Map();
  for (const vue of vueFiles(COMPONENT_DIR)) {
    const text = readFileSync(vue, 'utf8');
    let next = injectThemeStyles(text, themed);
    // eigene <style>-Blöcke der Komponente → gen/components/<Pfad>.css, eingebunden direkt hinter dem Block
    const relVue = relative(COMPONENT_DIR, vue).replace(/\\/g, '/');
    // Blöcke, die selbst schon Theme-Regeln sind (body.theme-new …), gehören zum neuen Design – nicht erneut umsetzen
    const inline = [...next.matchAll(INLINE_STYLE)].filter((m) => !m[2].includes('body.theme-new'));
    const cls = themeClass(areaOfComponent(relVue));
    const chunks = inline.map((m) => themeFor(m[2], cls));
    if (chunks.some((c) => c.length)) {
      const rel = `components/${relVue.replace(/\.vue$/, '.css')}`;
      const target = join(GEN_DIR, rel);
      const all = chunks.flat();
      rules += all.length;
      files.set(target, HEADER(`../components/${relVue}`, cls) + all.join('\n') + '\n');
      const src = relative(dirname(vue), target).replace(/\\/g, '/');
      // hinter dem letzten Block mit Treffern; Attribute (scoped …) wie dort
      const last = inline[chunks.map((c) => c.length > 0).lastIndexOf(true)];
      const line = `<style${last[1]} src="${src}"></style>`;
      const end = last.index + last[0].length;
      // genau eine Einbindung, direkt hinter dem Block (weitere an anderer Stelle entfernen)
      const before = next.slice(0, end).split(`\n${line}`).join('');
      const rest = next.slice(end).replace(/^\r?\n/, '\n').split(`\n${line}`).join('');
      next = `${before}\n${line}${rest}`;
    } else {
      // 14.12.2026: keine Theme-Regeln mehr → verwaiste Einbindung der (dann gelöschten) gen-Datei entfernen,
      // sonst bricht der UI-Build mit „module not found“ ab
      const genName = `theme/gen/components/${relVue.replace(/\.vue$/, '.css')}`;
      next = next.replace(/\r?\n<style[^>]*\ssrc="([^"]*)"[^>]*>\s*<\/style>/g, (m, src) => (src.endsWith(genName) ? '' : m));
    }
    if (next !== text) components.set(vue, next);
  }
  return { files, components, themed, rules };
}

function genFilesOnDisk(dir = GEN_DIR) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? genFilesOnDisk(p) : [p];
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { files, components, rules } = generate();
  const stale = [...files].filter(([p, css]) => !existsSync(p) || readFileSync(p, 'utf8') !== css).map(([p]) => p);
  const orphan = genFilesOnDisk().filter((p) => !files.has(p));
  if (process.argv.includes('--check')) {
    const bad = [...stale, ...orphan, ...components.keys()];
    if (bad.length) {
      console.error(`Theme veraltet (${bad.length} Dateien, z. B. ${relative(root, bad[0])}) – node scripts/gen-ui-theme.mjs ausführen`);
      process.exit(1);
    }
    console.log(`Theme aktuell (${files.size} Dateien, ${rules} Regeln)`);
  } else {
    for (const p of stale) {
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, files.get(p));
    }
    for (const p of orphan) unlinkSync(p);
    for (const [p, text] of components) writeFileSync(p, text);
    console.log(`Theme: ${files.size} Dateien (${rules} Regeln), ${stale.length} neu geschrieben, ${orphan.length} entfernt, ${components.size} Komponenten ergänzt`);
  }
}
