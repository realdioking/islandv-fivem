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
/** CHECKAUTO 14.12.2026: Tabellen aus V097 (automatische Erkennung, Pins) */
const autoTable = new Map<string, { trigger_key: string; account_id: number; character_name: string }>();
const pinTable: { account_id: number; item_id: string }[] = [];
let noAutoTable = false;
const fakeDb = {
  async query(sql: string, params: readonly SqlParam[] = []): Promise<Row[]> {
    if (sql.includes('FROM `test_checklist_auto`')) {
      if (noAutoTable) throw new Error("Table 'test_checklist_auto' doesn't exist");
      return [...autoTable].map(([item_id, r]) => ({ item_id, trigger_key: r.trigger_key, character_name: r.character_name, ts: 1_797_170_800 }));
    }
    if (sql.includes('FROM `test_checklist_pin`')) return pinTable.filter((r) => r.account_id === params[0]).map((r) => ({ item_id: r.item_id }));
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
    if (sql.startsWith('INSERT IGNORE INTO `test_checklist_auto`')) {
      const [id, trigger_key, account_id, character_name] = params as [string, string, number, string];
      if (!autoTable.has(id)) autoTable.set(id, { trigger_key, account_id, character_name });
    }
    if (sql.startsWith('INSERT IGNORE INTO `test_checklist_pin`')) {
      const [account_id, item_id] = params as [number, string];
      if (!pinTable.some((r) => r.account_id === account_id && r.item_id === item_id)) pinTable.push({ account_id, item_id });
    }
    if (sql.startsWith('DELETE FROM `test_checklist_pin`')) {
      const keep = pinTable.filter((r) => (params.length === 2 ? !(r.account_id === params[0] && r.item_id === params[1]) : r.item_id !== params[0]));
      pinTable.splice(0, pinTable.length, ...keep);
    }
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
  autoTable.clear();
  pinTable.length = 0;
  noAutoTable = false;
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

/**
 * CHECKAUTO 14.12.2026: Befehle aus der Checkliste ausführen (Whitelist, Platzhalter, Rechte über handleChat),
 * automatische Erkennung (Befehl/Event/Hook, nur Testserver), Pins fürs HUD (max. 3, Lösen bei Abhaken), Migration V097.
 * Nachgebildete FiveM-Globals und DB – ersetzt keinen Ingame-Test.
 */
describe('Ingame-Testcheckliste – CHECKAUTO', () => {
  const LIST2 = {
    title: 'Auto',
    sections: [
      {
        title: 'S',
        groups: [
          {
            title: '',
            items: [
              { id: 'a1', text: 'Befehl', done: false, auto: ['cmd:/ckt'], run: ['/ckt <ID> an|aus', '/ckt fest', '/gibtsnicht 1', '/ckt <Grund>'] },
              { id: 'a2', text: 'Event', done: false, auto: ['event:checklist_refresh'] },
              { id: 'a3', text: 'Hook', done: false, auto: ['hook:characterRespawned'] },
              { id: 'a4', text: 'Verboten', done: false, run: ['/cknope'] },
              { id: 'a5', text: 'Pin **eins**', done: false },
              { id: 'a6', text: 'Pin `zwei`', done: false },
              { id: 'a7', text: 'Pin drei', done: false },
              { id: 'a8', text: 'Doku', done: true },
              { id: 'a9', text: 'Scheitert', done: false, auto: ['cmd:/ckfail'], run: ['/ckfail'] },
            ],
          },
        ],
      },
    ],
  };
  const ran: string[] = [];
  let activity: typeof import('../src/server/core/activity');

  beforeAll(async () => {
    activity = await import('../src/server/core/activity');
    reg.command('/ckt', ({ message }) => {
      ran.push(message);
    });
    reg.command('/cknope', () => {
      ran.push('NOPE');
    }, { group: 'Team', allow: () => false });
    // CHECKLIST3: Befehl, der mit Fehlermeldung abbricht (wie im Bestand: rote Notification)
    const { notify } = await import('../src/server/core/notify');
    reg.command('/ckfail', ({ p }) => {
      notify(p, 'red', 'Fehler', 'Das hat nicht geklappt.');
    });
  });
  beforeEach(() => {
    ran.length = 0;
    M.resetChecklistForTests(LIST2);
  });
  const p1 = () => playerMod.players.get(1);
  const autoSent = (src: number) => to(src, 'checklist_auto').map((e) => JSON.parse(String(e.args[0])) as { id: string; by: string });
  const settle = () => new Promise((r) => setTimeout(r, 5));

  it('Fenster bekommt nur registrierte, erlaubte Befehle mit Bausteinen, eigene ID und Pins', async () => {
    await open(1);
    const d = JSON.parse(String(to(1, 'window_show').at(-1)!.args[1])) as {
      runs: Record<string, { i: number; cmd: string; tokens: { kind: string }[] }[]>;
      selfId: number;
      pins: string[];
      pinMax: number;
      autoAvailable: boolean;
    };
    expect(d.selfId).toBe(1);
    expect(d.pinMax).toBe(3);
    expect(d.autoAvailable).toBe(true);
    // /gibtsnicht nicht registriert, /cknope nicht erlaubt → nicht angeboten
    expect(d.runs.a1!.map((r) => r.i)).toEqual([0, 1, 3]);
    expect(d.runs.a1![0]!.tokens.map((t) => t.kind)).toEqual(['text', 'id', 'choice']);
    expect(d.runs.a4).toBeUndefined();
  });

  it('führt nur Whitelist-Befehle mit geprüften Werten über die Befehlsverarbeitung aus', async () => {
    await fire('checklist_run', 1, 'a1', 0, '7\naus');
    expect(ran).toEqual(['/ckt 7 aus']);
    expect(notes(1).at(-1)!.text).toBe('Befehl gesendet: /ckt 7 aus');
    await fire('checklist_run', 1, 'a1', 1, '');
    expect(ran.at(-1)).toBe('/ckt fest');
    const cases = [
      ['a1', 0, '7; /kill\naus', 'ID: nur eine Zahl erlaubt.'],
      ['a1', 0, '7\nvielleicht', 'Ungültige Auswahl (erlaubt: an, aus).'],
      ['a1', 0, '7', 'Falsche Anzahl an Werten.'],
      ['a1', 3, 'zwei Worte', 'Grund: ein Wort ohne Leer- und Sonderzeichen (höchstens 32 Zeichen).'],
      ['a1', 3, '/kill', 'Grund: ein Wort ohne Leer- und Sonderzeichen (höchstens 32 Zeichen).'],
      ['a1', 2, '', 'Dieser Befehl ist hier nicht ausführbar.'], // nicht registriert
      ['a1', 9, '', 'Dieser Befehl ist hier nicht ausführbar.'], // keine Vorlage
      ['zz', 0, '', 'Unbekannter Punkt – bitte die Checkliste neu öffnen.'],
    ] as const;
    for (const [id, i, v, msg] of cases) {
      M.resetChecklistForTests(LIST2); // Ratenlimit zurücksetzen – hier geht es nur um die Prüfung
      expect(await M.runChecklistCommand(p1(), id, i, v)).toBe(msg);
    }
    expect(ran).toHaveLength(2);
  });

  it('Rechte bleiben: verbotener Befehl wird nicht ausgeführt; ohne Testserver gar nichts', async () => {
    expect(await M.runChecklistCommand(p1(), 'a4', 0, '')).toBe('Diesen Befehl darfst du nicht benutzen.');
    testServer = false;
    expect(await M.runChecklistCommand(p1(), 'a1', 1, '')).toBe('Nur auf dem Testserver verfügbar.');
    expect(ran).toEqual([]);
  });

  it('begrenzt das Ausführen je Spieler', async () => {
    const results: (string | null)[] = [];
    for (let i = 0; i < 8; i++) results.push(await M.runChecklistCommand(p1(), 'a1', 1, ''));
    expect(results.filter((r) => r === 'Zu viele Befehle auf einmal – bitte kurz warten.').length).toBeGreaterThan(0);
    expect(ran.length).toBeLessThanOrEqual(6);
  });

  it('erkennt Befehl, Client-Event und Hook automatisch – einmal, parametrisiert, live an offene Fenster', async () => {
    await open(2);
    await fire('checklist_run', 1, 'a1', 1, ''); // Befehl über handleChat
    await fire('checklist_refresh', 1); // Client-Event über onClient
    await hooks.characterRespawned.run(p1()); // Server-Hook
    await settle();
    expect([...autoTable.keys()].sort()).toEqual(['a1', 'a2', 'a3']);
    expect(autoTable.get('a1')).toEqual({ trigger_key: 'cmd:/ckt', account_id: 10, character_name: 'Max Muster' });
    expect(autoSent(2).map((a) => a.id).sort()).toEqual(['a1', 'a2', 'a3']);
    // zweites Auslösen schreibt nichts mehr
    const before = executed.filter((e) => e.sql.includes('test_checklist_auto')).length;
    activity.reportActivity('cmd', '/ckt', p1());
    await settle();
    expect(executed.filter((e) => e.sql.includes('test_checklist_auto')).length).toBe(before);
    // manueller Status bleibt unberührt
    expect(table.size).toBe(0);
    const d = JSON.parse(M.windowData(p1())) as { autos: { id: string; by: string }[] };
    expect(d.autos.map((a) => a.id).sort()).toEqual(['a1', 'a2', 'a3']);
  });

  it('CHECKLIST3: Befehl mit Fehlermeldung zählt nicht als erkannt; ohne Fehlermeldung schon', async () => {
    await open(2);
    await fire('checklist_run', 1, 'a9', 0, '');
    await settle();
    expect(autoTable.has('a9')).toBe(false);
    expect(notes(1).some((n) => n.text === 'Das hat nicht geklappt.')).toBe(true);
    // Meldestelle mit Fehlerzähler: rote Meldung dazwischen → nichts, sonst erkannt
    const mark = activity.failureMark(p1());
    activity.markFailure(p1());
    activity.reportActivity('cmd', '/ckfail', p1(), mark);
    await settle();
    expect(autoTable.has('a9')).toBe(false);
    activity.reportActivity('cmd', '/ckfail', p1(), activity.failureMark(p1()));
    await settle();
    expect(autoTable.has('a9')).toBe(true);
  });

  it('erkennt nichts ohne Testserver, ohne Marker oder ohne Charakter', async () => {
    testServer = false;
    activity.reportActivity('cmd', '/ckt', p1());
    testServer = true;
    activity.reportActivity('cmd', '/andere', p1());
    const p3 = playerMod.players.get(3); // ohne Charakter
    activity.reportActivity('event', 'checklist_refresh', p3);
    await settle();
    expect(autoTable.size).toBe(0);
  });

  it('fehlt Tabelle V097, läuft die Checkliste ohne Erkennung und Pins weiter', async () => {
    noAutoTable = true;
    await open(1);
    const d = JSON.parse(String(to(1, 'window_show').at(-1)!.args[1])) as { autoAvailable: boolean };
    expect(d.autoAvailable).toBe(false);
    activity.reportActivity('cmd', '/ckt', p1());
    await settle();
    expect(autoTable.size).toBe(0);
    expect(await M.setChecklistPin(p1(), 'a5', true)).toBe('Anpinnen ist noch nicht verfügbar (Datenbank-Migration V097 fehlt).');
  });

  it('Pins: höchstens 3 je Account, Lösen jederzeit, HUD bekommt Liste ohne Markdown', async () => {
    for (const id of ['a5', 'a6', 'a7']) expect(await M.setChecklistPin(p1(), id, true)).toBeNull();
    expect(await M.setChecklistPin(p1(), 'a2', true)).toBe('Du kannst höchstens 3 Punkte anpinnen – löse zuerst einen anderen.');
    expect(await M.setChecklistPin(p1(), 'a8', false)).toBeNull(); // nicht angepinnt → nichts
    expect(pinTable.map((r) => r.item_id)).toEqual(['a5', 'a6', 'a7']);
    const hud = JSON.parse(String(to(1, 'checklist_pins').at(-1)!.args[0])) as { id: string; text: string; section: string }[];
    expect(hud).toEqual([
      { id: 'a5', text: 'Pin eins', section: 'S' },
      { id: 'a6', text: 'Pin zwei', section: 'S' },
      { id: 'a7', text: 'Pin drei', section: 'S' },
    ]);
    await fire('checklist_pin', 1, 'a6', false);
    expect(pinTable.map((r) => r.item_id)).toEqual(['a5', 'a7']);
    expect(await M.setChecklistPin(p1(), 'a8', true)).toBe('Dieser Punkt ist bereits abgehakt.');
    expect(await M.setChecklistPin(p1(), 'xx', true)).toBe('Unbekannter Punkt – bitte die Checkliste neu öffnen.');
    testServer = false;
    expect(await M.setChecklistPin(p1(), 'a6', true)).toBe('Nur auf dem Testserver verfügbar.');
  });

  it('Pins verschwinden, wenn der Punkt abgehakt wird (manuell ok oder automatisch); überleben Relog', async () => {
    await M.setChecklistPin(p1(), 'a5', true);
    await M.setChecklistPin(p1(), 'a1', true);
    await M.setChecklistPin(p1(), 'a7', true);
    // Relog: Cache weg, nach dem Spawn kommt die Liste aus der Tabelle
    await hooks.playerLeaving.run(p1());
    emitted.length = 0;
    await hooks.characterSpawned.run(p1());
    expect((JSON.parse(String(to(1, 'checklist_pins').at(-1)!.args[0])) as { id: string }[]).map((x) => x.id)).toEqual(['a5', 'a1', 'a7']);
    // manuell „Fehler“ löst nicht, „ok“ schon
    await M.setChecklistItem(p1(), 'a5', 'fehler', '');
    expect(pinTable.map((r) => r.item_id)).toContain('a5');
    await M.setChecklistItem(p1(), 'a5', 'ok', '');
    expect(pinTable.map((r) => r.item_id)).toEqual(['a1', 'a7']);
    // automatisch erkannt löst ebenfalls
    activity.reportActivity('cmd', '/ckt', p1());
    await settle();
    expect(pinTable.map((r) => r.item_id)).toEqual(['a7']);
    expect((JSON.parse(String(to(1, 'checklist_pins').at(-1)!.args[0])) as { id: string }[]).map((x) => x.id)).toEqual(['a7']);
    expect(notes(1).some((n) => n.text === 'Angepinnter Punkt ist abgehakt und wurde aus dem HUD entfernt.')).toBe(true);
  });

  it('core/activity: ohne Beobachter nichts, Fehler des Beobachters brechen nicht ab', async () => {
    activity.setActivityObserver(() => {
      throw new Error('kaputt');
    });
    expect(() => activity.reportActivity('cmd', '/ckt', p1())).not.toThrow();
    activity.setActivityObserver(null);
    activity.reportActivity('cmd', '/ckt', p1());
    await settle();
    expect(autoTable.size).toBe(0);
    activity.setActivityObserver(M.observeActivity); // wie registerChecklist auf dem Testserver
    expect(activity.isPlayerLike(p1())).toBe(true);
    expect(activity.isPlayerLike({ id: 1 })).toBe(false);
  });

  it('Migration V097 legt nur die zwei Tabellen an (additiv)', async () => {
    const { TEST_CHECKLIST_AUTO_MIGRATIONS } = await import('../src/server/migrations/v097-test-checklist-auto');
    expect(TEST_CHECKLIST_AUTO_MIGRATIONS[0]!.version).toBe(97);
    const sql: string[] = [];
    await TEST_CHECKLIST_AUTO_MIGRATIONS[0]!.up({ db: { query: async () => [], execute: async (s: string) => (sql.push(s), { affectedRows: 0, insertId: 0 }) } } as never);
    expect(sql).toHaveLength(2);
    expect(sql.every((s) => /^CREATE TABLE IF NOT EXISTS `test_checklist_(auto|pin)`/.test(s.trim()))).toBe(true);
    expect(sql.join('\n')).not.toMatch(/DROP|DELETE|UPDATE `|ALTER/);
  });
});

describe('Testcheckliste – gesperrte Befehle (14.12.2026)', () => {
  it('gefährliche Admin-Befehle haben keinen Ausführen-Knopf und werden serverseitig abgelehnt', async () => {
    const M = await import('../src/server/devtools/checklist');
    for (const c of ['/ban', '/tban', '/recreatechar', '/reviveall', '/givepayday', '/giveitem', '/rechte', '/settings', '/wartung', '/restart']) {
      expect(M.CHECKLIST_RUN_BLOCKED.has(c), c).toBe(true);
    }
    const src = (await import('node:fs')).readFileSync(new URL('../src/server/devtools/checklist.ts', import.meta.url), 'utf8');
    expect(src).toContain('CHECKLIST_RUN_BLOCKED.has(name)) return;');
    expect(src).toContain("if (CHECKLIST_RUN_BLOCKED.has(name)) return 'Dieser Befehl ist aus der Checkliste gesperrt");
  });
});
