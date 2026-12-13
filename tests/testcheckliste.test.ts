import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error – reines JS-Skript ohne Typen
import { checklistData, itemId, parseChecklist, renderDataModule, renderHtml } from '../scripts/gen-testcheckliste.mjs';
import { CHECKLIST_DATA } from '../src/server/devtools/checklist-data';
import { checklistIds, cleanNote, parseStatus } from '../src/server/devtools/checklist-model';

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

describe('Ingame-Testcheckliste: Daten für den Server (13.12.2026)', () => {
  type Item = { id: string; text: string; done: boolean };
  type Data = { title: string; sections: { title: string; groups: { title: string; items: Item[] }[] }[] };
  const all = (d: Data) => d.sections.flatMap((s) => s.groups.flatMap((g) => g.items));

  it('Kennungen sind stabil (nur vom Text abhängig, wie in der HTML-Seite) und Dubletten eindeutig', () => {
    const a = checklistData(parseChecklist('## A\n### X\n- [ ] eins\n- [ ] zwei\n## B\n- [ ] eins\n')) as Data;
    const b = checklistData(parseChecklist('## Neu\n- [ ] zwei\n- [x] eins\n## Bereits ingame getestet\n- [x] eins\n')) as Data;
    expect(all(a).map((i) => i.id)).toEqual([itemId('eins'), itemId('zwei'), itemId('eins') + '-2']);
    // Punkt wandert in einen anderen Bereich → gleiche Kennung, Stand bleibt erhalten
    expect(all(b).find((i) => i.text === 'zwei')!.id).toBe(itemId('zwei'));
    expect(all(b).find((i) => i.text === 'eins')!.id).toBe(itemId('eins'));
  });

  it('übernimmt Bereiche, Unterbereiche und [x] als erledigt (Doku)', () => {
    const d = checklistData(parseChecklist('# T\n\nText\n\n## A\n### X\n- [ ] offen\n- [X] fertig\n## Bereits ingame getestet\n- [x] alt\n')) as Data;
    expect(d.title).toBe('T');
    expect(d.sections.map((s) => s.title)).toEqual(['A', 'Bereits ingame getestet']);
    expect(d.sections[0]!.groups[0]!.title).toBe('X');
    expect(all(d).map((i) => [i.text, i.done])).toEqual([
      ['offen', false],
      ['fertig', true],
      ['alt', true],
    ]);
    expect(renderDataModule(parseChecklist('## A\n- [ ] x\n'))).toContain('export const CHECKLIST_DATA: ChecklistData = {');
  });

  it('src/server/devtools/checklist-data.ts ist aus der aktuellen Markdown-Datei erzeugt', () => {
    const md = readFileSync('docs/TESTCHECKLISTE.md', 'utf8');
    const ts = readFileSync('src/server/devtools/checklist-data.ts', 'utf8').replace(/\r\n/g, '\n');
    expect(ts).toBe(renderDataModule(parseChecklist(md)));
    const ids = checklistIds(CHECKLIST_DATA);
    expect(ids.size).toBe(all(CHECKLIST_DATA as unknown as Data).length);
    for (const id of ids) expect(id.length).toBeLessThanOrEqual(16);
  });

  it('Status und Notiz werden geprüft (Server)', () => {
    expect(parseStatus('ok')).toBe('ok');
    expect(parseStatus('fehler')).toBe('fehler');
    expect(parseStatus('offen')).toBe('offen');
    expect(parseStatus('OK')).toBeNull();
    expect(parseStatus(1)).toBeNull();
    expect(cleanNote(' a\u0000b \n c ')).toBe('a b c');
    expect(cleanNote('x'.repeat(255))).toHaveLength(255);
    expect(cleanNote('x'.repeat(256))).toBeNull();
    expect(cleanNote(undefined)).toBe('');
  });
});
