import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error – reine JS-Datei der Oberfläche ohne Typdeklaration
import { DEFAULT_FILTER, FILTERS, countItems, effectiveStatus, exportText, formatTime, initialRunValues, inlineParts, joinRunValues, matchesFilter, matchesSearch, previewRun } from '../../src/shared/checklist-view.js';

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

  it('Filter und Zählung (Doku zählt als ok; CHECKLIST2: „Zu testen“ = offen + Fehler)', () => {
    expect(['offen', 'ok', 'fehler', 'doku'].filter((s) => matchesFilter(s, 'ok'))).toEqual(['ok', 'doku']);
    expect(['offen', 'ok', 'fehler', 'doku', 'auto'].filter((s) => matchesFilter(s, 'offen'))).toEqual(['offen', 'fehler']);
    expect(['offen', 'ok', 'fehler', 'doku', 'auto'].filter((s) => matchesFilter(s, 'erledigt'))).toEqual(['ok', 'doku', 'auto']);
    expect(FILTERS.map((x: string[]) => x[0])).toEqual(['offen', 'fehler', 'erledigt', 'alle']);
    expect(DEFAULT_FILTER).toBe('offen');
    expect(['offen', 'ok', 'fehler', 'doku'].filter((s) => matchesFilter(s, 'fehler'))).toEqual(['fehler']);
    expect(['offen', 'ok', 'fehler', 'doku'].filter((s) => matchesFilter(s, 'alle'))).toHaveLength(4);
    const items = doc.sections.flatMap((s) => s.groups.flatMap((g) => g.items));
    expect(countItems(items, states)).toEqual({ total: 4, ok: 2, fehler: 1, offen: 1, auto: 0 }); // CHECKAUTO: auto-Zähler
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
    expect(vue).toContain('import { copyText } from "../clipboard"'); // 16.12.2026: gemeinsame Zwischenablage
    expect(readFileSync('ui/src/components/clipboard.js', 'utf8')).toContain('document.execCommand("copy")');
    // webpack 4 der Oberfläche kennt kein ?. / ?? – gilt für die gemeinsame JS-Datei
    expect(readFileSync('src/shared/checklist-view.js', 'utf8')).not.toMatch(/\?\.|\?\?/);
  });
});

/** CHECKAUTO 14.12.2026: automatisch erkannt, Ausführen, Pins (Fensterlogik und Einbindung; ingame nicht getestet) */
describe('Ingame-Testcheckliste – CHECKAUTO', () => {
  const items = doc.sections.flatMap((s) => s.groups.flatMap((g) => g.items));
  const autos = { p1: { id: 'p1', trigger: 'cmd:/x', by: 'Bot Tester', at }, p2: { id: 'p2', trigger: 'cmd:/x', by: 'B', at }, p4: { id: 'p4', trigger: 'event:e', by: 'Bot Tester', at } };

  it('CHECKLIST2: vom Server erkannt zählt als erledigt (raus aus „Zu testen“); manueller Status und Doku haben Vorrang', () => {
    expect(effectiveStatus(items[3], undefined, autos.p4)).toBe('auto');
    expect(effectiveStatus(items[0], { status: 'ok' }, autos.p1)).toBe('ok');
    expect(effectiveStatus(items[1], undefined, autos.p2)).toBe('doku');
    expect(effectiveStatus(items[2], { status: 'fehler' }, undefined)).toBe('fehler');
    expect(matchesFilter('auto', 'offen')).toBe(false);
    expect(matchesFilter('auto', 'erledigt')).toBe(true);
    expect(matchesFilter('auto', 'auto')).toBe(true);
    expect(matchesFilter('auto', 'ok')).toBe(false);
    expect(matchesFilter('offen', 'auto')).toBe(false);
    // p4 hat eine Notiz mit Status offen → automatisch erkannt, zählt als erledigt
    expect(countItems(items, states, autos)).toEqual({ total: 4, ok: 3, fehler: 1, offen: 0, auto: 1 });
  });

  it('Export kennzeichnet automatisch erkannte Punkte als [AUTO]', () => {
    const text = exportText(doc, {}, { p3: { id: 'p3', trigger: 'cmd:/x', by: 'Bot Tester', at } });
    expect(text).toBe(['Testcheckliste ingame – 0 ok, 0 Fehler, 1 automatisch erkannt', '## B', '- [AUTO] drei (automatisch erkannt: Bot Tester, 13.12.2026 14:05)', ''].join('\n'));
    // manuell gesetzt schlägt automatisch
    expect(exportText(doc, states, autos)).toContain('- [x] eins `code` (Max Muster');
    expect(exportText(doc, states, autos)).toContain('- [AUTO] vier – Notiz: später (automatisch erkannt: Bot Tester');
  });

  it('Ausführen: Startwerte (eigene ID, erste Auswahl), Übertragung und Vorschau', () => {
    const tokens = [
      { kind: 'text', text: '/vmute' },
      { kind: 'id', name: 'ID' },
      { kind: 'choice', options: ['an', 'aus'] },
      { kind: 'word', name: 'Grund' },
    ];
    expect(initialRunValues(tokens, 7)).toEqual(['7', 'an', '']);
    expect(initialRunValues(tokens, 0)).toEqual(['', 'an', '']);
    expect(joinRunValues([' 7 ', 'aus', 'Test'])).toBe('7\naus\nTest');
    expect(previewRun(tokens, ['7', 'aus', ''])).toBe('/vmute 7 aus <Grund>');
  });

  it('Einbindung: Fenster (Ausführen, Pins, Auto), HUD-Liste und Client-Weiterleitung', () => {
    const vue = readFileSync('ui/src/components/window/TestChecklist.vue', 'utf8');
    expect(vue).toContain('mp.trigger("checklist_run", it.id, r.i, joinRunValues(');
    expect(vue).toContain('mp.trigger("checklist_pin", it.id, !it.pinned)');
    expect(vue).toMatch(/applyAuto: function/);
    expect(vue).toMatch(/setPins: function/);
    expect(vue).not.toMatch(/v-for="[^"]*"[^>]*v-if=|v-if="[^"]*"[^>]*v-for=/); // Vue 3: kein v-if + v-for am selben Element
    const hud = readFileSync('ui/src/components/hud/Hud.vue', 'utf8');
    expect(hud).toContain('import ChecklistPins from "./ChecklistPins"');
    expect(hud).toMatch(/huds: \[[\s\S]*ChecklistPins,[\s\S]*\]/);
    const pins = readFileSync('ui/src/components/hud/ChecklistPins.vue', 'utf8');
    expect(pins).toContain('name: "ChecklistPins"');
    expect(pins).toContain('body.theme-new .cp_box');
    const client = readFileSync('src/client/modules/checklist.ts', 'utf8');
    for (const ev of ["'checklist_run'", "'checklist_pin'", "onEvent('checklist_auto'", "onEvent('checklist_pins'"]) expect(client).toContain(ev);
    expect(client).toContain("callComponent(CHECKLIST_PINS_HUD, 'setData', [String(list)], true)");
  });
});
