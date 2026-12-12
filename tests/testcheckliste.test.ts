import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error – reines JS-Skript ohne Typen
import { itemId, parseChecklist, renderHtml } from '../scripts/gen-testcheckliste.mjs';

describe('Testcheckliste als anklickbare Seite (12.12.2026)', () => {
  it('liest Bereiche, Unterbereiche und Punkte; erledigte bleiben markiert', () => {
    const d = parseChecklist('# T\n\nEinleitung\n\n## A\n### X\n- [ ] eins\n- [x] zwei\n## B\n- [ ] drei\n');
    expect(d.title).toBe('T');
    expect(d.sections.map((s: { title: string }) => s.title)).toEqual(['A', 'B']);
    expect(d.sections[0].groups[0].items).toEqual([
      { id: itemId('eins'), text: 'eins', done: false },
      { id: itemId('zwei'), text: 'zwei', done: true },
    ]);
    expect(renderHtml(d)).toContain('data-id="' + itemId('drei') + '"');
  });
  it('Kennung hängt nur vom Text ab; HTML escaped', () => {
    expect(itemId('a')).toBe(itemId('a'));
    expect(itemId('a')).not.toBe(itemId('b'));
    expect(renderHtml(parseChecklist('## A\n- [ ] <b>x</b> `c`\n'))).toContain('&lt;b&gt;x&lt;/b&gt; <code>c</code>');
  });
  it('docs/TESTCHECKLISTE.html ist aus der aktuellen Markdown-Datei erzeugt', () => {
    const md = readFileSync('docs/TESTCHECKLISTE.md', 'utf8');
    const html = readFileSync('docs/TESTCHECKLISTE.html', 'utf8').replace(/\r\n/g, '\n');
    expect(html).toBe(renderHtml(parseChecklist(md)));
  });
});
