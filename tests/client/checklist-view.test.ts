import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error – reine JS-Datei der Oberfläche ohne Typdeklaration
import { countItems, effectiveStatus, exportText, formatTime, inlineParts, matchesFilter, matchesSearch } from '../../src/shared/checklist-view.js';

/**
 * 13.12.2026 – Ingame-Testcheckliste: Anzeige-/Exportlogik des Fensters (ui TestChecklist.vue) und Einbindung
 * (Fensterliste, Client-Weiterleitung). Ingame nicht getestet.
 */
type Entry = { id: string; status: string; note: string; by: string; at: number };
const doc = {
  title: 'T',
  sections: [
    { title: 'A', groups: [{ title: 'X', items: [{ id: 'p1', text: 'eins `code`', done: false }, { id: 'p2', text: 'zwei', done: true }] }] },
    { title: 'B', groups: [{ title: '', items: [{ id: 'p3', text: 'drei', done: false }, { id: 'p4', text: 'vier', done: false }] }] },
  ],
};
const at = new Date(2026, 11, 13, 14, 5).getTime();
const states: Record<string, Entry> = {
  p1: { id: 'p1', status: 'ok', note: '', by: 'Max Muster', at },
  p3: { id: 'p3', status: 'fehler', note: 'klemmt', by: 'Anna Admin', at },
  p4: { id: 'p4', status: 'offen', note: 'später', by: 'Anna Admin', at },
};

describe('Ingame-Testcheckliste – Fensterlogik', () => {
  it('Status: gespeichert vor Doku-Markierung; „offen“ gespeichert fällt auf die Doku zurück', () => {
    expect(effectiveStatus(doc.sections[0]!.groups[0]!.items[1], undefined)).toBe('doku');
    expect(effectiveStatus(doc.sections[0]!.groups[0]!.items[1], { status: 'fehler' })).toBe('fehler');
    expect(effectiveStatus(doc.sections[0]!.groups[0]!.items[1], { status: 'offen' })).toBe('doku');
    expect(effectiveStatus(doc.sections[1]!.groups[0]!.items[0], undefined)).toBe('offen');
  });

  it('Filter und Zählung (Doku zählt als ok)', () => {
    expect(['offen', 'ok', 'fehler', 'doku'].filter((s) => matchesFilter(s, 'ok'))).toEqual(['ok', 'doku']);
    expect(['offen', 'ok', 'fehler', 'doku'].filter((s) => matchesFilter(s, 'offen'))).toEqual(['offen']);
    expect(['offen', 'ok', 'fehler', 'doku'].filter((s) => matchesFilter(s, 'fehler'))).toEqual(['fehler']);
    expect(['offen', 'ok', 'fehler', 'doku'].filter((s) => matchesFilter(s, 'alle'))).toHaveLength(4);
    const items = doc.sections.flatMap((s) => s.groups.flatMap((g) => g.items));
    expect(countItems(items, states)).toEqual({ total: 4, ok: 2, fehler: 1, offen: 1 });
  });

  it('Suche über Text, Notiz und Namen', () => {
    const p3 = doc.sections[1]!.groups[0]!.items[0];
    expect(matchesSearch(p3, states.p3, 'klemmt')).toBe(true);
    expect(matchesSearch(p3, states.p3, 'anna')).toBe(true);
    expect(matchesSearch(p3, undefined, 'anna')).toBe(false);
    expect(matchesSearch(p3, undefined, '')).toBe(true);
  });

  it('Inline-Formatierung ohne HTML', () => {
    expect(inlineParts('a `b` **c** <i>')).toEqual([
      { kind: 'text', text: 'a ' },
      { kind: 'code', text: 'b' },
      { kind: 'text', text: ' ' },
      { kind: 'bold', text: 'c' },
      { kind: 'text', text: ' <i>' },
    ]);
  });

  it('„Ergebnisse kopieren“: Bereich, Punkt, Status, Notiz, wer und wann', () => {
    expect(formatTime(at)).toBe('13.12.2026 14:05');
    expect(formatTime(0)).toBe('');
    expect(exportText(doc, {})).toBe('');
    expect(exportText(doc, states)).toBe(
      [
        'Testcheckliste ingame – 1 ok, 1 Fehler',
        '## A',
        '### X',
        '- [x] eins `code` (Max Muster, 13.12.2026 14:05)',
        '',
        '## B',
        '- [FEHLER] drei – Notiz: klemmt (Anna Admin, 13.12.2026 14:05)',
        '- [ ] vier – Notiz: später (Anna Admin, 13.12.2026 14:05)',
        '',
      ].join('\n'),
    );
  });

  it('Fenster ist registriert, nutzt die Logik und meldet das Schließen', () => {
    const win = readFileSync('ui/src/components/window/Window.vue', 'utf8');
    expect(win).toContain('import TestChecklist from "./TestChecklist"');
    const vue = readFileSync('ui/src/components/window/TestChecklist.vue', 'utf8');
    expect(vue).toContain('name: "TestChecklist"');
    expect(vue).toContain('src/shared/checklist-view.js');
    expect(vue).toContain('mp.trigger("checklist_close")');
    expect(vue).toContain('document.execCommand("copy")');
    // webpack 4 der Oberfläche kennt kein ?. / ?? – gilt für die gemeinsame JS-Datei
    expect(readFileSync('src/shared/checklist-view.js', 'utf8')).not.toMatch(/\?\.|\?\?/);
  });
});
