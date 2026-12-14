import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error – reines JS-Skript ohne Typen
import { checklistData, itemId, parseChecklist, renderDataModule, renderHtml, splitMarkers } from '../scripts/gen-testcheckliste.mjs';
import { CHECKLIST_DATA } from '../src/server/devtools/checklist-data';
import { autoTriggerIndex, checklistIds, cleanNote, fillRunTemplate, parseRunTemplate, parseStatus, plainItemText } from '../src/server/devtools/checklist-model';
import { hooks } from '../src/server/core/hooks';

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

describe('CHECKAUTO 14.12.2026: Marker, Whitelist und Platzhalter', () => {
  type Item = { id: string; text: string; done: boolean; auto?: string[]; run?: string[] };
  const items = (CHECKLIST_DATA.sections as unknown as { groups: { items: Item[] }[] }[]).flatMap((s) => s.groups.flatMap((g) => g.items));

  it('Generator übernimmt Marker, Kennung und Text bleiben wie ohne Marker', () => {
    const plain = parseChecklist('## A\n- [ ] /defcon 2 → Army `/heat`\n');
    const marked = parseChecklist('## A\n- [ ] /defcon 2 → Army `/heat` <!-- auto: cmd=/DefCon event=goals_request hook=prisonerJailed --> <!-- run: /defcon  4 -->\n');
    const a = plain.sections[0].groups[0].items[0];
    const b = marked.sections[0].groups[0].items[0];
    expect(b.id).toBe(a.id);
    expect(b.text).toBe(a.text);
    expect(a.run).toEqual(['/heat']); // Befehl in Backticks ohne Marker ausführbar
    expect(a.auto).toBeUndefined();
    expect(b.auto).toEqual(['cmd:/defcon', 'event:goals_request', 'hook:prisonerJailed']);
    expect(b.run).toEqual(['/heat', '/defcon 4']);
    expect(renderHtml(marked)).toBe(renderHtml(plain)); // Marker unsichtbar in der HTML-Seite
    expect(renderDataModule(marked)).toContain('"auto": [');
  });

  it('fehlerhafte Marker brechen den Generator ab', () => {
    expect(() => splitMarkers('x <!-- todo -->')).toThrow(/Unbekannter Marker/);
    expect(() => splitMarkers('x <!-- auto: cmd=defcon -->')).toThrow(/Ungültiger auto-Marker/);
    expect(() => splitMarkers('x <!-- auto: befehl=/x -->')).toThrow(/Ungültiger auto-Marker/);
    expect(() => splitMarkers('x <!-- run: defcon 4 -->')).toThrow(/run-Marker/);
    expect(splitMarkers('Feld `dutyTime.afkMinutes` und `ls -l`').run).toEqual([]);
  });

  it('Befehlsvorlagen: Platzhalter, Auswahl, strenge Werte', () => {
    expect(parseRunTemplate('/vmute <ID> 2 Test')).toEqual([
      { kind: 'text', text: '/vmute' },
      { kind: 'id', name: 'ID' },
      { kind: 'text', text: '2' },
      { kind: 'text', text: 'Test' },
    ]);
    expect(parseRunTemplate('/design neu|alt|standard')![1]).toEqual({ kind: 'choice', options: ['neu', 'alt', 'standard'] });
    expect(parseRunTemplate('/mapdiag ipl hei_cs1_05 aus/an')![3]).toEqual({ kind: 'choice', options: ['aus', 'an'] });
    expect(parseRunTemplate('/')).toBeNull();
    expect(parseRunTemplate('defcon 4')).toBeNull();
    expect(parseRunTemplate('/x <ID>,')).toBeNull();
    const t = parseRunTemplate('/x <ID> <Name> a|b')!;
    expect(fillRunTemplate(t, ['12', 'Max', 'b'])).toEqual({ message: '/x 12 Max b' });
    expect(fillRunTemplate(t, ['-1', 'Max', 'b'])).toEqual({ error: 'ID: nur eine Zahl erlaubt.' });
    expect(fillRunTemplate(t, ['1', 'Max Muster', 'b'])).toHaveProperty('error');
    expect(fillRunTemplate(t, ['1', 'M'.repeat(33), 'b'])).toHaveProperty('error');
    expect(fillRunTemplate(t, ['1', 'Max', 'c'])).toHaveProperty('error');
    expect(fillRunTemplate(t, ['1', 'Max'])).toEqual({ error: 'Falsche Anzahl an Werten.' });
    expect(plainItemText('**fett** und `code`')).toBe('fett und code');
    expect(plainItemText('x'.repeat(100))).toHaveLength(90);
  });

  // Quelltext einmal lesen: Befehle, Client-Events und Hooks der Marker müssen existieren (Tippfehler fallen hier auf)
  const source = (() => {
    const out: string[] = [];
    const walk = (d: string): void => {
      for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.ts') && !p.endsWith('checklist-data.ts') && !p.endsWith('command-catalog.ts')) out.push(readFileSync(p, 'utf8'));
      }
    };
    walk('src/server');
    return out.join('\n');
  })();

  it('docs/TESTCHECKLISTE.md: 40–80 Punkte mit Auto-Markern, alle Auslöser existieren im Server', () => {
    const marked = items.filter((i) => i.auto);
    expect(marked.length).toBeGreaterThanOrEqual(40);
    expect(marked.length).toBeLessThanOrEqual(80);
    const triggers = [...autoTriggerIndex(CHECKLIST_DATA).keys()];
    for (const t of triggers) {
      const [kind, name] = [t.slice(0, t.indexOf(':')), t.slice(t.indexOf(':') + 1)];
      if (kind === 'cmd') expect(source, t).toMatch(new RegExp(`'${name.replace('/', '\\/')}'`));
      else if (kind === 'event') expect(source, t).toMatch(new RegExp(`onClient\\(\\s*'${name}'`));
      else expect(Object.keys(hooks), t).toContain(name);
    }
  });

  it('alle ausführbaren Befehle der Checkliste lassen sich zerlegen (oder sind bewusst nicht ausführbar)', () => {
    const runs = items.flatMap((i) => i.run ?? []);
    expect(runs.length).toBeGreaterThan(40);
    const bad = runs.filter((r) => !parseRunTemplate(r));
    expect(bad).toEqual([]);
    for (const r of ['/vmute <ID> 2 Test', '/defcon 2', '/defcon 4', '/wartung an 1 30 Test', '/konsistenz neu']) expect(runs).toContain(r);
  });
});
