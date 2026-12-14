import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';
import {
  activeOccurrences,
  lastEnd,
  occurrencesBetween,
  rangeText,
  resolveEffects,
  seasonAt,
  startingWithin,
  upcomingOccurrences,
  validateEntryInput,
  validateSeasonInput,
  type CalendarEntry,
  type EntryRules,
} from '../src/server/events/calendar-core';

/** CAL – Saison- und Event-Kalender (events/calendar*.ts), 13.12.2026 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  SetEntityCoords: (e: number, x: number, y: number, z: number) => coords.set(e, [x, y, z]),
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: (src: string) => (Number(src) === 3 ? 7 : 0),
  SetPlayerRoutingBucket: () => undefined,
  GetVehiclePedIsIn: () => 0,
  GetAllVehicles: () => [],
  GetHashKey: () => 1,
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined, stop: () => undefined }));
/** Event-Modus ohne das echte Halloween-Skript (EMP, Zombies) – nur Start/Stopp zählen */
const mode = vi.hoisted(() => ({ running: false, starts: 0, stops: 0 }));
vi.mock('../src/server/events/calendar-modes', () => ({
  CALENDAR_EVENT_MODES: {
    halloween: {
      label: 'Halloween',
      running: () => mode.running,
      start: () => {
        if (mode.running) return false;
        mode.running = true;
        mode.starts++;
        return true;
      },
      stop: () => {
        mode.running = false;
        mode.stops++;
      },
    },
  },
}));

/* ---------- Mini-Datenbank ---------- */
const t = { entries: [] as Row[], seasons: [] as Row[], prefs: new Map<number, Row>(), seq: 1 };
const n = (v: SqlParam | undefined) => Number(v);
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.includes('FROM `calendar_entries`')) return t.entries.filter((r) => r.deleted_at === null) as T[];
    if (sql.includes('FROM `calendar_seasons`')) return t.seasons.filter((r) => r.deleted_at === null) as T[];
    if (sql.includes('FROM `character_calendar_settings`')) return (t.prefs.has(n(params[0])) ? [t.prefs.get(n(params[0]))] : []) as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    const cols = ['title', 'description', 'category', 'starts_at', 'ends_at', 'recurrence', 'repeat_until', 'location', 'pos_x', 'pos_y', 'pos_z', 'effect', 'effect_factor', 'effect_mode'];
    if (sql.startsWith('INSERT INTO `calendar_entries`')) {
      const row: Row = { id: t.seq++, deleted_at: null };
      cols.forEach((c, i) => (row[c] = params[i] ?? null));
      t.entries.push(row);
      return { affectedRows: 1, insertId: row.id as number };
    }
    if (sql.startsWith('UPDATE `calendar_entries` SET `title`')) {
      const row = t.entries.find((r) => r.id === n(params[15]) && r.deleted_at === null);
      if (!row) return { affectedRows: 0, insertId: 0 };
      cols.forEach((c, i) => (row[c] = params[i] ?? null));
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `calendar_entries` SET `deleted_at`')) {
      const row = t.entries.find((r) => r.id === n(params[1]) && r.deleted_at === null);
      if (!row) return { affectedRows: 0, insertId: 0 };
      row.deleted_at = 'jetzt';
      row.deleted_by = params[0];
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('INSERT INTO `calendar_seasons`')) {
      const row: Row = { id: t.seq++, name: params[0], starts_at: params[1], ends_at: params[2], deleted_at: null };
      t.seasons.push(row);
      return { affectedRows: 1, insertId: row.id as number };
    }
    if (sql.startsWith('UPDATE `calendar_seasons` SET `deleted_at`')) {
      const row = t.seasons.find((r) => r.id === n(params[1]) && r.deleted_at === null);
      if (!row) return { affectedRows: 0, insertId: 0 };
      row.deleted_at = 'jetzt';
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.startsWith('INSERT INTO `character_calendar_settings`')) {
      t.prefs.set(n(params[0]), { remind: params[1], minutes: params[2] });
      return { affectedRows: 1, insertId: 0 };
    }
    return { affectedRows: 0, insertId: 0 };
  },
};

/* ---------- Reine Logik ---------- */
const entry = (over: Partial<CalendarEntry> = {}): CalendarEntry => ({
  id: 1,
  title: 'Rennen am Hafen',
  description: '',
  category: 'race',
  startsAt: new Date(2026, 11, 19, 20, 0),
  endsAt: new Date(2026, 11, 19, 22, 0),
  recurrence: 'once',
  repeatUntil: null,
  location: 'Hafen',
  pos: null,
  effect: 'none',
  factor: null,
  mode: null,
  ...over,
});
const rules = (over: Partial<EntryRules> = {}): EntryRules => ({
  now: new Date(2026, 11, 13, 12, 0),
  maxDurationMs: 72 * 3_600_000,
  maxAheadMs: 180 * 86_400_000,
  maxPaydayFactor: 2,
  maxJobFactor: 2,
  modes: ['halloween'],
  allowEffects: true,
  ...over,
});
const raw = (over: Record<string, unknown> = {}) => ({
  title: 'Rennen am Hafen',
  description: 'Treffpunkt am Kran',
  category: 'race',
  start: '2026-12-19T20:00',
  end: '2026-12-19T22:00',
  recurrence: 'once',
  until: '',
  location: 'Hafen',
  position: 'clear',
  effect: 'none',
  factor: '2',
  mode: '',
  ...over,
});

describe('Termine (calendar-core)', () => {
  it('einmalig: berührt nur Intervalle, die sich überschneiden; läuft von Beginn bis vor Ende', () => {
    const e = entry();
    expect(occurrencesBetween(e, new Date(2026, 11, 19, 0, 0), new Date(2026, 11, 20, 0, 0))).toHaveLength(1);
    expect(occurrencesBetween(e, new Date(2026, 11, 19, 22, 0), new Date(2026, 11, 20, 0, 0))).toHaveLength(0);
    expect(activeOccurrences([e], new Date(2026, 11, 19, 20, 0))).toHaveLength(1);
    expect(activeOccurrences([e], new Date(2026, 11, 19, 22, 0))).toHaveLength(0);
    expect(activeOccurrences([e], new Date(2026, 11, 19, 19, 59))).toHaveLength(0);
  });
  it('wöchentlich: gleiche Uhrzeit über die Zeitumstellung, Ende über „Wiederholen bis“', () => {
    const e = entry({ recurrence: 'weekly', startsAt: new Date(2027, 2, 20, 20, 0), endsAt: new Date(2027, 2, 20, 22, 0), repeatUntil: new Date(2027, 3, 3) });
    const occ = occurrencesBetween(e, new Date(2027, 2, 1), new Date(2027, 5, 1));
    expect(occ.map((o) => [o.start.getDate(), o.start.getMonth(), o.start.getHours()])).toEqual([
      [20, 2, 20],
      [27, 2, 20], // Sommerzeit ab 28.03. – trotzdem 20 Uhr
      [3, 3, 20],
    ]);
    expect(new Set(occ.map((o) => o.key)).size).toBe(3);
    expect(lastEnd(e)).toBe(new Date(2027, 3, 3, 22, 0).getTime());
    expect(lastEnd({ ...e, repeatUntil: null })).toBe(Number.POSITIVE_INFINITY);
    // ohne Enddatum: auch weit in der Zukunft
    expect(activeOccurrences([{ ...e, repeatUntil: null }], new Date(2028, 0, 1, 21, 0))).toHaveLength(new Date(2028, 0, 1).getDay() === 6 ? 1 : 0);
  });
  it('Vorschau sortiert, Erinnerungsfenster nur für bald beginnende Termine', () => {
    const a = entry({ id: 1 });
    const b = entry({ id: 2, startsAt: new Date(2026, 11, 14, 18, 0), endsAt: new Date(2026, 11, 14, 19, 0) });
    const now = new Date(2026, 11, 14, 17, 50);
    expect(upcomingOccurrences([a, b], now, 7).map((o) => o.entry.id)).toEqual([2, 1]);
    expect(startingWithin([a, b], now, 15).map((o) => o.entry.id)).toEqual([2]);
    expect(startingWithin([a, b], now, 5)).toHaveLength(0);
    expect(rangeText(b.startsAt, b.endsAt)).toBe('Mo 14.12. 18:00–19:00');
  });
  it('Effekte: größter Faktor gilt (kein Aufaddieren), Begrenzung auf Höchstwert, nur bekannte Event-Modi', () => {
    const now = new Date(2026, 11, 19, 21, 0);
    const list = [
      entry({ id: 1, effect: 'double_payday', factor: 1.5 }),
      entry({ id: 2, effect: 'double_payday', factor: 2 }),
      entry({ id: 3, effect: 'job_bonus', factor: 4 }),
      entry({ id: 4, effect: 'event_mode', mode: 'halloween' }),
      entry({ id: 5, effect: 'event_mode', mode: 'unbekannt' }),
    ];
    expect(resolveEffects(activeOccurrences(list, now), { payday: 3, job: 2.5 }, ['halloween'])).toEqual({ payday: 2, job: 2.5, modes: ['halloween'] });
    expect(resolveEffects([], { payday: 3, job: 3 }, ['halloween'])).toEqual({ payday: 1, job: 1, modes: [] });
  });
});

describe('Eingabeprüfung', () => {
  it('gültiger Termin wird bereinigt übernommen', () => {
    const r = validateEntryInput(raw({ title: '  Rennen\u0000 am   Hafen ' }), rules());
    expect('ok' in r && r.ok.title).toBe('Rennen am Hafen');
  });
  it('lehnt ungültige Daten ab', () => {
    const err = (o: Record<string, unknown>, r = rules()) => {
      const v = validateEntryInput(raw(o), r);
      return 'error' in v ? v.error : null;
    };
    expect(err({ title: 'ab' })).toMatch(/mindestens 3/);
    expect(err({ category: 'drop table' })).toMatch(/Art/);
    expect(err({ start: '2026-02-31T20:00' })).toMatch(/Beginn und Ende/);
    expect(err({ end: '2026-12-19T19:00' })).toMatch(/nach dem Beginn/);
    expect(err({ end: '2026-12-23T20:00' })).toMatch(/höchstens 72 Stunden/);
    expect(err({ start: '2027-12-19T20:00', end: '2027-12-19T22:00' })).toMatch(/im Voraus/);
    expect(err({ start: '2026-12-01T20:00', end: '2026-12-01T22:00' })).toMatch(/Vergangenheit/);
    expect(err({ recurrence: 'daily' })).toMatch(/einmalig/);
    expect(err({ recurrence: 'weekly', until: '2026-12-01' })).toMatch(/vor dem ersten/);
    expect(err({ position: 'teleport' })).toMatch(/Ortsangabe/);
    expect(err({ effect: 'run_command' })).toMatch(/Unbekannter Effekt/);
    expect(err({ effect: 'double_payday', factor: '1' })).toMatch(/größer als 1/);
    expect(err({ effect: 'double_payday', factor: '2,5' })).toMatch(/höchstens 2/);
    expect(err({ effect: 'job_bonus', factor: 'NaN' })).toMatch(/größer als 1/);
    expect(err({ effect: 'event_mode', mode: 'purge' })).toMatch(/Event-Modus/);
    // wöchentlich mit Dauer ≥ 1 Woche
    expect(err({ recurrence: 'weekly', end: '2026-12-26T20:00' }, rules({ maxDurationMs: 30 * 86_400_000 }))).toMatch(/kürzer als eine Woche/);
  });
  it('Effekte nur mit Recht; ohne Recht bleibt ein vorhandener Effekt beim Bearbeiten unverändert erlaubt', () => {
    const noFx = rules({ allowEffects: false });
    expect(validateEntryInput(raw({ effect: 'double_payday', factor: '2' }), noFx)).toEqual({ error: expect.stringMatching(/nicht setzen/) });
    expect('ok' in validateEntryInput(raw(), noFx)).toBe(true);
    const existing = entry({ effect: 'double_payday', factor: 2 });
    expect('ok' in validateEntryInput(raw({ effect: 'double_payday', factor: '2', title: 'Neuer Titel' }), { ...noFx, existing })).toBe(true);
    expect('error' in validateEntryInput(raw({ effect: 'double_payday', factor: '1.5' }), { ...noFx, existing })).toBe(true);
    expect('error' in validateEntryInput(raw({ effect: 'none' }), { ...noFx, existing })).toBe(true);
  });
  it('Gesamtprüfung 13.12.2026: ohne Effekt-Recht Zeiten/Wiederholung eines Effekt-Termins unverändert', () => {
    const noFx = rules({ allowEffects: false });
    const existing = entry({ effect: 'double_payday', factor: 2 });
    const fx = { effect: 'double_payday', factor: '2' };
    const err = (o: Record<string, unknown>) => validateEntryInput(raw({ ...fx, ...o }), { ...noFx, existing });
    expect('ok' in err({ title: 'Doppel-Payday am Hafen', location: 'Pier' })).toBe(true); // Text/Ort weiter erlaubt
    expect(err({ end: '2026-12-20T22:00' })).toEqual({ error: expect.stringMatching(/Zeiten und Wiederholung/) });
    expect(err({ start: '2026-12-19T19:00' })).toEqual({ error: expect.stringMatching(/Zeiten und Wiederholung/) });
    expect(err({ recurrence: 'weekly' })).toEqual({ error: expect.stringMatching(/Zeiten und Wiederholung/) });
    const weekly = entry({ effect: 'event_mode', mode: 'halloween', recurrence: 'weekly', repeatUntil: new Date(2026, 11, 31) });
    const wk = (o: Record<string, unknown>) => validateEntryInput(raw({ effect: 'event_mode', mode: 'halloween', recurrence: 'weekly', ...o }), { ...noFx, existing: weekly });
    expect('ok' in wk({ until: '2026-12-31' })).toBe(true);
    expect(wk({ until: '2027-03-31' })).toEqual({ error: expect.stringMatching(/Zeiten und Wiederholung/) });
    expect(wk({ until: '' })).toEqual({ error: expect.stringMatching(/Zeiten und Wiederholung/) });
    // mit Effekt-Recht weiter frei; Termine ohne Effekt ohne Recht frei verschiebbar
    expect('ok' in validateEntryInput(raw({ ...fx, end: '2026-12-20T22:00' }), rules({ existing }))).toBe(true);
    expect('ok' in validateEntryInput(raw({ end: '2026-12-20T22:00' }), { ...noFx, existing: entry() })).toBe(true);
  });
  it('Saison: Name, Reihenfolge, Länge; laufende Saison = zuletzt begonnene', () => {
    expect(validateSeasonInput('Wintersaison', '2026-12-01', '2027-02-28')).toMatchObject({ ok: { name: 'Wintersaison' } });
    expect(validateSeasonInput('W', '2026-12-01', '2027-02-28')).toMatchObject({ error: expect.stringMatching(/mindestens/) });
    expect(validateSeasonInput('Winter', '2027-02-28', '2026-12-01')).toMatchObject({ error: expect.stringMatching(/vor dem Beginn/) });
    expect(validateSeasonInput('Winter', '2026-01-01', '2027-06-01')).toMatchObject({ error: expect.stringMatching(/366/) });
    const a = { id: 1, name: 'Winter', startsAt: new Date(2026, 11, 1), endsAt: new Date(2027, 1, 28) };
    const b = { id: 2, name: 'Weihnachten', startsAt: new Date(2026, 11, 20), endsAt: new Date(2026, 11, 26) };
    expect(seasonAt([a, b], new Date(2026, 11, 13))?.id).toBe(1);
    expect(seasonAt([a, b], new Date(2026, 11, 26, 23, 59))?.id).toBe(2); // letzter Tag gilt ganz
    expect(seasonAt([a, b], new Date(2026, 11, 27))?.id).toBe(1);
    expect(seasonAt([a, b], new Date(2027, 2, 1))).toBeNull();
  });
});

/* ---------- Modul mit Spielern, DB und Events ---------- */
type Ch = import('../src/server/character/character').Character;
let K: typeof import('../src/server/events/calendar');
let FX: typeof import('../src/server/events/calendar-effects');
let SS: typeof import('../src/server/core/server-settings');
let perms: typeof import('../src/server/core/permissions');
let W: typeof import('../src/server/core/world-entities');
let team: Ch;
let player: Ch;
let other: Ch;
let clock = new Date(2026, 11, 13, 12, 0);

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => String((JSON.parse(String(e.args[0])) as { text: string }).text));
const announces = () => emitted.filter((e) => e.name === 'announce_send').map((e) => String((JSON.parse(String(e.args[0])) as { text: string }).text));
const call = async (name: string, src: number, ...args: unknown[]) => {
  last.delete(src);
  g.source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
/** Termin direkt über das Modul speichern (das Event-Ratenlimit greift sonst bei vielen Aufrufen im selben Test) */
const last = new Map<number, unknown[]>();
const charOf = (src: number) => (src === 1 ? team : src === 2 ? player : other);
const save = async (src: number, id: number, o: Record<string, unknown> = {}) => {
  const r = await K.saveEntry(charOf(src), id, raw(o), fakeDb);
  last.set(src, ['entry', 'ok' in r, 'ok' in r ? r.ok : r.error]);
};
const lastDone = (src: number) => (last.has(src) ? last.get(src) : to(src, 'smartphone_calendarDone').at(-1)?.args);

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([{ itemID: 4, name: 'Handy', weight: 0.2, usable: true }]);
  SS = await import('../src/server/core/server-settings');
  perms = await import('../src/server/core/permissions');
  W = await import('../src/server/core/world-entities');
  FX = await import('../src/server/events/calendar-effects');
  K = await import('../src/server/events/calendar');
  K.registerCalendar();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { firstname: first, lastname: 'Muster', loaded: true, online: true });
    chars.characters.set(p.accountId, c);
    c.inv.addItem(4, 1);
    return c;
  };
  team = mk(1, 'Tina');
  player = mk(2, 'Paul');
  other = mk(3, 'Olga');
  perms.setAdminLevel(team.player, 7);
  perms.setAdminLevel(other.player, 6);
});

beforeEach(async () => {
  emitted.length = 0;
  last.clear();
  t.entries = [];
  t.seasons = [];
  t.prefs.clear();
  t.seq = 1;
  mode.running = false;
  mode.starts = 0;
  mode.stops = 0;
  SS.resetSettingValues();
  K.resetCalendar();
  clock = new Date(2026, 11, 13, 12, 0);
  K.setCalendarClock(() => clock);
  coords.set(1, [100, 200, 30]);
  await K.loadCalendar(fakeDb);
  K.calendarTick(clock); // erster Takt (Wiederherstellung) – ab jetzt wird angekündigt
});

describe('Team: Termine anlegen, bearbeiten, löschen', () => {
  it('Spieler ohne Recht kann nichts anlegen; Team legt an, mit Blip an der eigenen Position', async () => {
    await call('calendar_saveEntry', 2, 0, JSON.stringify(raw()));
    expect(t.entries).toHaveLength(0);
    await call('calendar_saveEntry', 1, 0, JSON.stringify(raw({ position: 'set' })));
    expect(lastDone(1)).toEqual(['entry', true, 'Termin angelegt.']);
    expect(t.entries).toHaveLength(1);
    expect(t.entries[0]).toMatchObject({ title: 'Rennen am Hafen', starts_at: '2026-12-19 20:00:00', pos_x: 100, pos_y: 200, pos_z: 30, effect: 'none' });
    expect(to(1, 'smartphone_setCalendarManage')).toHaveLength(1);
  });
  it('Position nur in der normalen Welt; Effekte nur mit Effekt-Recht (Rang 6 ohne, Rang 7 mit)', async () => {
    await save(3, 0, { position: 'set' });
    expect(lastDone(3)?.[2]).toMatch(/normalen Welt/);
    await save(3, 0, { effect: 'double_payday', factor: '2' });
    expect(lastDone(3)?.[2]).toMatch(/nicht setzen/);
    await save(3, 0);
    expect(lastDone(3)?.[1]).toBe(true);
    await save(1, 0, { effect: 'double_payday', factor: '2' });
    expect(lastDone(1)?.[1]).toBe(true);
    // Rang 6 darf den Termin mit Effekt nicht löschen
    const fxId = Number(t.entries[1]!.id);
    await call('calendar_deleteEntry', 3, fxId);
    expect(lastDone(3)?.[2]).toMatch(/mit Effekt/);
  });
  it('Höchstzahl laufender/kommender Termine', async () => {
    await SS.setSetting(fakeDb, 'calendar.maxEntries', 1, 1);
    await save(1, 0);
    await save(1, 0);
    expect(lastDone(1)?.[2]).toMatch(/Höchstzahl/);
    expect(t.entries).toHaveLength(1);
  });
  it('Bearbeiten und Soft Delete; gelöschte Termine sind weg, bleiben aber in der DB', async () => {
    await save(1, 0);
    const id = Number(t.entries[0]!.id);
    await save(1, id, { title: 'Großes Rennen' });
    expect(t.entries[0]!.title).toBe('Großes Rennen');
    await call('calendar_deleteEntry', 1, id);
    expect(lastDone(1)).toEqual(['delete', true, 'Termin gelöscht.']);
    expect(t.entries[0]!.deleted_at).toBe('jetzt');
    expect(K.calendarState().entries.size).toBe(0);
    await save(1, id, { title: 'Wieder da?' });
    expect(lastDone(1)?.[2]).toMatch(/gibt es nicht mehr/);
  });
});

describe('Ablauf: Ankündigung, Blip, Effekte, Neustart', () => {
  it('Beginn: Ankündigung an alle und Blip; Ende: Blip weg, Effekt zurück', async () => {
    await save(1, 0, { position: 'set', effect: 'double_payday', factor: '2' });
    expect(FX.calendarPaydayFactor()).toBe(1);
    clock = new Date(2026, 11, 19, 20, 0, 5);
    K.calendarTick(clock);
    expect(announces().some((x) => x.startsWith('Rennen am Hafen hat begonnen – Hafen. Doppel-Payday ×2 bis 22:00 Uhr'))).toBe(true);
    expect(FX.calendarPaydayFactor()).toBe(2);
    expect(W.worldItems().filter((w) => w.kind === 'blip' && (w as { name: string }).name === 'Event: Rennen am Hafen')).toHaveLength(1);
    // zweiter Takt: keine zweite Ankündigung
    const count = announces().length;
    K.calendarTick(new Date(2026, 11, 19, 20, 1));
    expect(announces()).toHaveLength(count);
    clock = new Date(2026, 11, 19, 22, 0);
    K.calendarTick(clock);
    expect(FX.calendarPaydayFactor()).toBe(1);
    expect(W.worldItems().filter((w) => (w as { name?: string }).name === 'Event: Rennen am Hafen')).toHaveLength(0);
    expect(announces().at(-1)).toBe('Rennen am Hafen ist beendet.');
  });
  it('Überlappung: größter Faktor; Höchstwert aus den Einstellungen begrenzt auch bestehende Termine', async () => {
    await SS.setSetting(fakeDb, 'calendar.maxJobFactor', 3, 1);
    await save(1, 0, { effect: 'job_bonus', factor: '1.5' });
    await save(1, 0, { effect: 'job_bonus', factor: '3', start: '2026-12-19T21:00', end: '2026-12-19T23:00' });
    K.calendarTick(new Date(2026, 11, 19, 20, 30));
    expect(FX.calendarJobFactor()).toBe(1.5);
    K.calendarTick(new Date(2026, 11, 19, 21, 30));
    expect(FX.calendarJobFactor()).toBe(3);
    await SS.setSetting(fakeDb, 'calendar.maxJobFactor', 2, 1);
    K.calendarTick(new Date(2026, 11, 19, 21, 31));
    expect(FX.calendarJobFactor()).toBe(2);
    K.calendarTick(new Date(2026, 11, 19, 22, 30));
    expect(FX.calendarJobFactor()).toBe(2); // nur noch ×3 (begrenzt auf 2)
    K.calendarTick(new Date(2026, 11, 19, 23, 0));
    expect(FX.calendarJobFactor()).toBe(1);
  });
  it('Löschen eines laufenden Termins setzt den Effekt sofort zurück', async () => {
    await save(1, 0, { effect: 'double_payday', factor: '2', start: '2026-12-13T11:00', end: '2026-12-13T14:00' });
    expect(FX.calendarPaydayFactor()).toBe(2); // sofort nach dem Speichern aktiv
    await call('calendar_deleteEntry', 1, Number(t.entries[0]!.id));
    expect(FX.calendarPaydayFactor()).toBe(1);
  });
  it('Neustart: laufender Effekt wird aus der DB wiederhergestellt, ohne erneute Ankündigung', async () => {
    await save(1, 0, { effect: 'job_bonus', factor: '2', start: '2026-12-13T11:00', end: '2026-12-13T14:00' });
    K.resetCalendar(); // „Serverneustart“
    K.setCalendarClock(() => clock);
    expect(FX.calendarJobFactor()).toBe(1);
    emitted.length = 0;
    await K.loadCalendar(fakeDb);
    K.calendarTick(clock);
    expect(FX.calendarJobFactor()).toBe(2);
    expect(announces()).toHaveLength(0);
  });
  it('Event-Modus: Kalender startet und stoppt sein Event; ein Admin-Stopp wird nicht überstimmt; fremd gestartetes bleibt', async () => {
    await save(1, 0, { effect: 'event_mode', mode: 'halloween' });
    K.calendarTick(new Date(2026, 11, 19, 20, 0));
    expect(mode).toMatchObject({ running: true, starts: 1 });
    mode.running = false; // Admin: /event stop halloween
    K.calendarTick(new Date(2026, 11, 19, 20, 5));
    expect(mode.starts).toBe(1);
    K.calendarTick(new Date(2026, 11, 19, 22, 0));
    expect(mode.stops).toBe(0); // lief nicht mehr → kein zweites Stoppen
    // Admin hat Halloween selbst gestartet: Kalender lässt es am Ende laufen
    await save(1, 0, { effect: 'event_mode', mode: 'halloween', start: '2026-12-20T20:00', end: '2026-12-20T22:00' });
    mode.running = true;
    K.calendarTick(new Date(2026, 11, 20, 20, 0));
    K.calendarTick(new Date(2026, 11, 20, 22, 0));
    expect(mode).toMatchObject({ running: true, starts: 1, stops: 0 });
    mode.running = false;
    // normales Ende eines vom Kalender gestarteten Events
    await save(1, 0, { effect: 'event_mode', mode: 'halloween', start: '2026-12-21T20:00', end: '2026-12-21T22:00' });
    K.calendarTick(new Date(2026, 11, 21, 20, 0));
    K.calendarTick(new Date(2026, 11, 21, 22, 0));
    expect(mode).toMatchObject({ running: false, starts: 2, stops: 1 });
  });
});

describe('Spieler: App, Erinnerung, Saison', () => {
  it('Wochenansicht nur mit Handy; zeigt kommende Termine und die Saison', async () => {
    await save(1, 0);
    await call('calendar_saveSeason', 1, 0, 'Wintersaison', '2026-12-01', '2027-02-28');
    expect(lastDone(1)?.[1]).toBe(true);
    expect(K.currentSeason(clock)).toMatchObject({ name: 'Wintersaison', start: '2026-12-01', end: '2027-02-28', daysLeft: 78 });
    player.inv.removeItem(4);
    await call('calendar_request', 2);
    expect(to(2, 'smartphone_setCalendarData')).toHaveLength(0);
    player.inv.addItem(4, 1);
    await call('calendar_request', 2);
    const d = JSON.parse(String(to(2, 'smartphone_setCalendarData').at(-1)!.args[0])) as { season: { name: string }; items: { title: string; system: boolean }[]; canManage: boolean };
    expect(d.season.name).toBe('Wintersaison');
    expect(d.canManage).toBe(false);
    expect(d.items.filter((x) => !x.system).map((x) => x.title)).toEqual(['Rennen am Hafen']);
    // Saison löschen (Soft Delete)
    await call('calendar_deleteSeason', 1, Number(t.seasons[0]!.id));
    expect(K.currentSeason(clock)).toBeNull();
    expect(t.seasons[0]!.deleted_at).toBe('jetzt');
  });
  it('Erinnerung: gespeichert je Charakter, Grenze aus den Einstellungen, genau einmal je Termin', async () => {
    await save(1, 0, { start: '2026-12-13T12:20', end: '2026-12-13T13:00', location: 'Würfelpark' });
    await call('calendar_setReminder', 2, true, 500);
    expect(lastDone(2)?.[2]).toMatch(/zwischen 1 und 120/);
    await call('calendar_setReminder', 2, true, 15);
    expect(t.prefs.get(200)).toEqual({ remind: 1, minutes: 15 });
    K.calendarTick(new Date(2026, 11, 13, 12, 0)); // 20 min vorher → noch nicht
    expect(notes(2).filter((x) => x.includes('Rennen'))).toHaveLength(0);
    K.calendarTick(new Date(2026, 11, 13, 12, 6));
    K.calendarTick(new Date(2026, 11, 13, 12, 7));
    expect(notes(2).filter((x) => x.includes('Rennen'))).toEqual(['In 14 Minuten: Rennen am Hafen (Würfelpark)']);
    expect(notes(3).filter((x) => x.includes('Rennen'))).toHaveLength(0); // ohne Erinnerung
  });
  it('Route nur für Termine mit Ort; /kalender zeigt die nächsten Termine', async () => {
    await save(1, 0, { position: 'set' });
    await call('calendar_locate', 2, Number(t.entries[0]!.id));
    expect(to(2, 'smartphone_locate').at(-1)?.args).toEqual([100, 200]);
    await save(1, 0, { title: 'Ohne Ort' });
    await call('calendar_locate', 2, Number(t.entries[1]!.id));
    expect(notes(2).at(-1)).toMatch(/kein Ort/);
  });
});
