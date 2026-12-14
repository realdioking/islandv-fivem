/**
 * Statische Startspur des Servers (Modul-Manifest, 14.12.2026): Reihenfolge, in der start() die importierten Funktionen
 * und Werte benutzt – mit eingesetzten Unterlisten (registerSystems, LOAD_STEPS, REGISTER_STEPS, START_STEPS).
 *
 * Damit lässt sich die Startreihenfolge des alten main.ts (Commit 30f2db9, Handliste) mit der neuen (Manifest) vergleichen:
 * tests/support/startup-order-30f2db9.json wurde einmalig mit oldMainTrace() aus `git show 30f2db9:src/server/main.ts`
 * erzeugt; tests/server-modules.test.ts prüft, dass manifestTrace() dieselbe Folge liefert.
 * Die Arrays werden strikt in Array-Reihenfolge ausgeführt (core/modules.ts, eigener Test) – Textreihenfolge = Laufreihenfolge.
 */

/**
 * Kommentare entfernen – zuerst Zeilenkommentare (sonst öffnet z. B. „// Lader (Load/*.cs)“ einen Scheinblock), dann
 * Blockkommentare. Kein vollständiger Parser; reicht für main.ts/modules.ts (keine // in Zeichenketten außer nach :).
 */
export function stripComments(src: string): string {
  return src.replace(/(^|[^:'"`])\/\/.*$/gm, '$1').replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Namen aller benannten Importe einer Datei (`import { a, b as c } from …` → a, c); Typ-Importe zählen nicht */
export function importedNames(src: string): Set<string> {
  const names = new Set<string>();
  for (const m of src.matchAll(/^import\s+(type\s+)?\{([^}]*)\}\s+from/gm)) {
    if (m[1]) continue;
    for (const part of m[2]!.split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop()!.trim();
      if (name && !name.startsWith('type ')) names.add(name);
    }
  }
  return names;
}

/** Text zwischen der öffnenden Klammer nach `marker` und der passenden schließenden Klammer */
export function blockAfter(src: string, marker: string, open: '{' | '[' = '{'): string {
  const at = src.indexOf(marker);
  if (at < 0) throw new Error(`Marke nicht gefunden: ${marker}`);
  const close = open === '{' ? '}' : ']';
  const start = src.indexOf(open, at); // ab der Marke selbst: "= [" enthält die öffnende Klammer
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === open) depth++;
    else if (src[i] === close && --depth === 0) return src.slice(start + 1, i);
  }
  throw new Error(`Block nicht geschlossen: ${marker}`);
}

/** Vorkommen der Bezeichner aus `names` in Textreihenfolge; Inhalte von '…'/"…"-Zeichenketten zählen nicht (z. B. name: 'world-entities') */
export function tokens(text: string, names: ReadonlySet<string>): string[] {
  return [...text.replace(/'[^'\n]*'|"[^"\n]*"/g, "''").matchAll(/[A-Za-z_$][\w$]*/g)].map((m) => m[0]).filter((t) => names.has(t));
}

/** Alte main.ts (Handliste): start() mit eingesetztem registerSystems() */
export function oldMainTrace(mainSrc: string): string[] {
  const src = stripComments(mainSrc);
  const reg = blockAfter(src, 'export function registerSystems(): void');
  const start = blockAfter(src, 'async function start(): Promise<void>').replace(/\bregisterSystems\(\);/, reg);
  return tokens(start, importedNames(src));
}

/** Neue main.ts + modules.ts (Manifest): start() mit eingesetztem registerSystems() und den drei Arrays */
export function manifestTrace(mainSrc: string, modulesSrc: string): string[] {
  const main = stripComments(mainSrc);
  const mods = stripComments(modulesSrc);
  const arrays: Record<string, string> = {};
  // `export const X: readonly Step[] = [ … ]` – ab "= [" suchen, damit die Typ-Klammern `[]` nicht greifen
  for (const name of ['LOAD_STEPS', 'REGISTER_STEPS', 'START_STEPS']) arrays[name] = blockAfter(mods.slice(mods.indexOf(`export const ${name}`)), '= [', '[');
  const reg = blockAfter(main, 'export function registerSystems(): void');
  let start = blockAfter(main, 'async function start(): Promise<void>').replace(/\bregisterSystems\(\);/, reg);
  start = start.replace(/\b(LOAD_STEPS|REGISTER_STEPS|START_STEPS)\b/g, (n) => ` ${arrays[n]} `);
  const names = new Set([...importedNames(main), ...importedNames(mods)]);
  return tokens(start, names);
}
