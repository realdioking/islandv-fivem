import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Row, SqlParam } from '../src/server/core/db';

/**
 * 13.12.2026 – Ingame-Testcheckliste (/checkliste, devtools/checklist.ts): Testserver-Sperre, Prüfung von Kennung,
 * Status und Notiz, Speichern (parametrisiert), Live-Verteilung an offene Fenster, Ratenlimit.
 * Ablauftests mit nachgebildeten FiveM-Globals und DB – ersetzt keinen Test auf einem echten FXServer.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
let testServer = true;

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (n: string, fb: string) => (n === 'islandv_testserver' ? String(testServer) : fb),
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: () => 'Anzeige',
  GetEntityCoords: () => [0, 0, 0],
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

/** In-Memory-Tabelle test_checklist */
const table = new Map<string, { status: string; note: string; account_id: number; character_name: string }>();
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let failWrites = false;
/** Gesamtprüfung 13.12.2026: echte DB nachbilden – SELECT liest den Stand beim Aufruf und antwortet langsam, INSERT gilt erst beim Abschluss */
let slowDb = false;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fakeDb = {
  async query(sql: string): Promise<Row[]> {
    if (sql.includes('FROM `test_checklist`') && slowDb) {
      const snap = [...table];
      await sleep(20);
      return snap.map(([item_id, r]) => ({ item_id, status: r.status, note: r.note, character_name: r.character_name, ts: 1_797_170_700 }));
    }
    if (sql.includes('FROM `test_checklist`'))
      return [...table].map(([item_id, r]) => ({ item_id, status: r.status, note: r.note, character_name: r.character_name, ts: 1_797_170_700 }));
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (failWrites) throw new Error('DB weg');
    if (slowDb) await sleep(2);
    if (sql.startsWith('INSERT INTO `test_checklist`')) {
      const [id, status, note, account_id, character_name] = params as [string, string, string, number, string];
      table.set(id, { status, note, account_id, character_name });
    }
    return { affectedRows: 1, insertId: 0 };
  },
};

const LIST = {
  title: 'Test',
  sections: [
    { title: 'A', groups: [{ title: 'X', items: [{ id: 'p1', text: 'eins', done: false }, { id: 'p2', text: 'zwei', done: true }] }] },
    { title: 'B', groups: [{ title: '', items: [{ id: 'p3', text: 'drei', done: false }] }] },
  ],
};

let M: typeof import('../src/server/devtools/checklist');
let reg: typeof import('../src/server/chat/registry');
let playerMod: typeof import('../src/server/core/player');
let hooks: typeof import('../src/server/core/hooks').hooks;

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { header: string; text: string });

async function fire(name: string, src: number, ...args: unknown[]): Promise<void> {
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
  // onClient reiht je Spieler ein – kurz warten, bis die Schlange abgearbeitet ist
  await new Promise((r) => setTimeout(r, 0));
}
async function request(src: number): Promise<void> {
  const p = playerMod.players.get(src);
  await reg.commandHandler('/checkliste')!({ p, c: undefined as never, message: '/checkliste', words: ['/checkliste'], check: ['/checkliste'] });
}
/** /checkliste und Bestätigung durch das Fenster (mounted → checklist_opened, Gesamtprüfung 13.12.2026) */
async function open(src: number): Promise<void> {
  await request(src);
  await fire('checklist_opened', src);
}

beforeAll(async () => {
  const dbMod = await import('../src/server/core/db');
  dbMod.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const chars = await import('../src/server/character/character');
  playerMod = await import('../src/server/core/player');
  reg = await import('../src/server/chat/registry');
  hooks = (await import('../src/server/core/hooks')).hooks;
  M = await import('../src/server/devtools/checklist');
  M.registerChecklist();
  for (const [src, first, last] of [
    [1, 'Max', 'Muster'],
    [2, 'Anna', 'Admin'],
  ] as const) {
    const p = playerMod.players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = last;
    chars.characters.set(p.accountId, c);
  }
});
beforeEach(() => {
  testServer = true;
  failWrites = false;
  slowDb = false;
  emitted.length = 0;
  executed.length = 0;
  table.clear();
  M.resetChecklistForTests(LIST);
});

describe('Ingame-Testcheckliste', () => {
  it('ist ohne Testserver gesperrt (Befehl und Events)', async () => {
    testServer = false;
    await open(1);
    expect(to(1, 'window_show')).toHaveLength(0);
    expect(notes(1).at(-1)).toMatchObject({ header: 'Testcheckliste', text: 'Nur auf dem Testserver verfügbar.' });
    await fire('checklist_set', 1, 'p1', 'ok', '');
    await fire('checklist_refresh', 1);
    expect(executed).toHaveLength(0);
    expect(table.size).toBe(0);
    expect(to(1, 'checklist_setData')).toHaveLength(0);
  });

  it('öffnet auf dem Testserver mit Struktur und gespeichertem Stand', async () => {
    table.set('p1', { status: 'fehler', note: 'kaputt', account_id: 20, character_name: 'Anna Admin' });
    table.set('weg', { status: 'ok', note: '', account_id: 20, character_name: 'Anna Admin' });
    await open(1);
    const shown = to(1, 'window_show').at(-1)!;
    expect(shown.args[0]).toBe('TestChecklist');
    const data = JSON.parse(String(shown.args[1])) as { title: string; noteMax: number; sections: unknown[]; states: { id: string }[] };
    expect(data.title).toBe('Test');
    expect(data.noteMax).toBe(255);
    expect(data.sections).toEqual(LIST.sections);
    // unbekannte (aus der Doku entfernte) Punkte werden nicht angezeigt, aber auch nicht gelöscht
    expect(data.states).toEqual([{ id: 'p1', status: 'fehler', note: 'kaputt', by: 'Anna Admin', at: 1_797_170_700_000 }]);
    expect(table.has('weg')).toBe(true);
    expect(M.checklistViewers()).toEqual([1]);
  });

  it('Gesamtprüfung 13.12.2026: Viewer erst nach Bestätigung durch das Fenster; Speichern/Neu laden tragen nicht ein', async () => {
    await request(1);
    expect(M.checklistViewers()).toEqual([]); // Fenster evtl. vom Client verworfen
    await fire('checklist_opened', 2); // ohne /checkliste: nichts
    expect(M.checklistViewers()).toEqual([]);
    await fire('checklist_opened', 1);
    expect(M.checklistViewers()).toEqual([1]);
    expect(to(1, 'checklist_setData')).toHaveLength(1); // Stand nach der Bestätigung erneut
    await fire('checklist_close', 1);
    await fire('checklist_set', 1, 'p1', 'ok', '');
    await fire('checklist_refresh', 1);
    expect(M.checklistViewers()).toEqual([]);
    // Absender bekommt seine Bestätigung trotzdem
    expect(JSON.parse(String(to(1, 'checklist_update').at(-1)!.args[0]))).toMatchObject({ id: 'p1', status: 'ok' });
  });

  it('Gesamtprüfung 13.12.2026: Neu laden und Speichern laufen nacheinander – keine Änderung geht im Speicher verloren', async () => {
    await open(1);
    // Neu laden und Speichern gleichzeitig anstoßen
    const reload = M.reloadChecklist(playerMod.players.get(1));
    const save = M.setChecklistItem(playerMod.players.get(1), 'p3', 'fehler', 'neu');
    await Promise.all([reload, save]);
    expect(M.windowData()).toContain('"id":"p3"');
    slowDb = true; // SELECT des Neu-Ladens läuft, während das Speichern abschließt
    const save2 = M.setChecklistItem(playerMod.players.get(1), 'p1', 'ok', 'x');
    const reload2 = M.reloadChecklist(playerMod.players.get(1));
    await Promise.all([save2, reload2]);
    const states = (JSON.parse(M.windowData()) as { states: { id: string }[] }).states.map((e) => e.id).sort();
    expect(states).toEqual(['p1', 'p3']);
  });

  it('speichert parametrisiert mit Name und verteilt live an offene Fenster', async () => {
    await open(1);
    await open(2);
    await fire('checklist_set', 1, 'p3', 'fehler', '  Tür\u0007 klemmt\n  ');
    const ins = executed.find((e) => e.sql.startsWith('INSERT INTO `test_checklist`'))!;
    expect(ins.sql).toContain('ON DUPLICATE KEY UPDATE');
    expect(ins.params).toEqual(['p3', 'fehler', 'Tür klemmt', 10, 'Max Muster']);
    for (const src of [1, 2]) {
      const upd = JSON.parse(String(to(src, 'checklist_update').at(-1)!.args[0])) as Record<string, unknown>;
      expect(upd).toMatchObject({ id: 'p3', status: 'fehler', note: 'Tür klemmt', by: 'Max Muster' });
      expect(upd.at).toBeGreaterThan(0);
    }
    // Fenster von 2 geschlossen → keine Live-Änderung mehr
    await fire('checklist_close', 2);
    emitted.length = 0;
    await fire('checklist_set', 1, 'p3', 'ok', 'Tür klemmt');
    expect(to(1, 'checklist_update')).toHaveLength(1);
    expect(to(2, 'checklist_update')).toHaveLength(0);
    expect(table.get('p3')).toMatchObject({ status: 'ok', note: 'Tür klemmt' });
  });

  it('lehnt unbekannte Punkte, falschen Status und zu lange Notizen ab', async () => {
    await open(1);
    await fire('checklist_set', 1, 'gibtsnicht', 'ok', '');
    await fire('checklist_set', 1, 'p1', 'erledigt', '');
    await fire('checklist_set', 1, 'p1', 'ok', 'x'.repeat(256));
    await fire('checklist_set', 1, 'p1', 'ok', 'x'.repeat(5000)); // schon an der Event-Grenze verworfen
    expect(table.size).toBe(0);
    expect(notes(1).map((n) => n.text)).toEqual([
      'Unbekannter Punkt – bitte die Checkliste neu öffnen.',
      'Ungültiger Status.',
      'Die Notiz ist zu lang (höchstens 255 Zeichen).',
    ]);
    await fire('checklist_set', 1, 'p1', 'ok', 'x'.repeat(255));
    expect(table.get('p1')!.note).toHaveLength(255);
  });

  it('speichert Unverändertes nicht erneut und meldet DB-Fehler', async () => {
    await open(1);
    await fire('checklist_set', 1, 'p1', 'ok', '');
    const writes = executed.length;
    await fire('checklist_set', 1, 'p1', 'ok', '  ');
    expect(executed.length).toBe(writes);
    failWrites = true;
    await fire('checklist_set', 1, 'p1', 'fehler', '');
    expect(notes(1).at(-1)!.text).toBe('Speichern fehlgeschlagen – bitte erneut versuchen.');
    // Speicher-Stand bleibt beim letzten bestätigten Wert
    await fire('checklist_refresh', 1);
    const st = JSON.parse(String(to(1, 'checklist_setData').at(-1)!.args[0])) as { states: { id: string; status: string }[] };
    expect(st.states).toEqual([expect.objectContaining({ id: 'p1', status: 'ok' })]);
  });

  it('begrenzt die Änderungsrate je Spieler und räumt beim Verlassen auf', async () => {
    await open(1);
    for (let i = 0; i < 14; i++) await fire('checklist_set', 1, i % 2 ? 'p1' : 'p3', 'ok', String(i));
    expect(notes(1).some((n) => n.text === 'Zu viele Änderungen auf einmal – bitte kurz warten.')).toBe(true);
    expect(executed.filter((e) => e.sql.startsWith('INSERT')).length).toBeLessThanOrEqual(11);
    await hooks.playerLeaving.run(playerMod.players.get(1));
    expect(M.checklistViewers()).toEqual([]);
  });

  it('nur eingeloggte Spieler mit Charakter dürfen ändern', async () => {
    const p = playerMod.players.get(3);
    p.accountId = 30; // eingeloggt, aber ohne geladenen Charakter
    expect(await M.setChecklistItem(p, 'p1', 'ok', '')).toBe('Du bist nicht eingeloggt.');
    expect(table.size).toBe(0);
  });
});
