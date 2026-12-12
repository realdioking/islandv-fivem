import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Regression 12.12.2026: Im Bestand trugen Symbole/Texte innerhalb eines Knopfs denselben Klick-Handler wie der Knopf.
 * Ein Klick auf das Symbol sprudelte zum Knopf hoch und löste die Aktion zweimal aus (SMS-Standort doppelt,
 * Roulette-Einsatz doppelt …). Elemente dürfen keinen Handler wiederholen, den ein Vorfahr bereits hat – außer ein
 * Element dazwischen stoppt das Ereignis (.stop/.self) oder ein v-for/slot-scope ändert die Bedeutung der Variablen.
 */
const ROOT = join(__dirname, '..', 'ui', 'src', 'components');
const VOID = new Set(['img', 'input', 'br', 'hr', 'meta', 'link', 'source']);
const walk = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.vue') ? [join(d, e.name)] : []));

function nestedDuplicates(src: string): string[] {
  const end = src.search(/<script[\s>]/);
  const tpl = end < 0 ? src : src.slice(0, end);
  const stack: { name: string; h: string | null; blocker: boolean; scope: boolean }[] = [];
  const found: string[] = [];
  for (const g of tpl.matchAll(/<(\/?)([\w-]+)((?:[^>"']|"[^"]*"|'[^']*')*)>/g)) {
    const [, close, name, attrs] = g as unknown as [string, string, string, string];
    if (close) {
      let i = stack.length - 1;
      while (i >= 0 && stack[i]!.name !== name) i--;
      if (i >= 0) stack.length = i;
      continue;
    }
    const h = attrs.match(/\s(?:@click|v-on:click)="([^"]*)"/)?.[1] ?? null;
    const blocker = /(?:@click|v-on:click)\.(?:stop|self)/.test(attrs);
    const scope = /\sv-for=|\sslot-scope=|\sv-slot/.test(attrs);
    if (h) {
      let scoped = scope;
      for (let i = stack.length - 1; i >= 0; i--) {
        const s = stack[i]!;
        if (s.h === h) {
          if (!scoped) found.push(h);
          break;
        }
        if (s.blocker) break;
        if (s.scope) scoped = true;
      }
    }
    if (!/\/\s*$/.test(attrs) && !VOID.has(name.toLowerCase())) stack.push({ name, h, blocker, scope });
  }
  return found;
}

describe('UI: kein doppelter Klick durch Ereignis-Bubbling', () => {
  it('erkennt das Muster', () => {
    expect(nestedDuplicates('<button @click="go()"><i @click="go()"></i></button>')).toEqual(['go()']);
    expect(nestedDuplicates('<button @click="go()"><i @click.stop="go()"></i></button>')).toEqual([]);
    expect(nestedDuplicates('<div @click="go(x)"><b v-for="x in l" @click="go(x)"></b></div>')).toEqual([]);
  });
  it('keine Komponente wiederholt den Handler eines Vorfahren', () => {
    const bad = walk(ROOT)
      .map((f) => [relative(ROOT, f), nestedDuplicates(readFileSync(f, 'utf8'))] as const)
      .filter(([, d]) => d.length > 0)
      .map(([f, d]) => `${f}: ${d.join(', ')}`);
    expect(bad).toEqual([]);
  });
});
