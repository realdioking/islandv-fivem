import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** DUTY – Dienstzeiterfassung (13.12.2026, src/server/fraction/duty-time.ts, src/server/laptop/duty-time.ts) */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, [number, number, number]>();
const headings = new Map<number, number>();

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (ped: number) => coords.get(ped) ?? [0, 0, 0],
  SetEntityCoords: () => undefined,
  GetEntityHeading: (ped: number) => headings.get(ped) ?? 0,
  SetEntityHeading: () => undefined,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  GetVehiclePedIsIn: () => 0,
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});


/* Erfolge (ACH): Aufrufe mitschreiben */
const ach = vi.hoisted(() => ({ calls: [] as [number, string, number][] }));
vi.mock('../src/server/character/achievements', async (orig) => ({
  ...(await orig<typeof import('../src/server/character/achievements')>()),
  trackAchievement: (c: { characterId: number }, stat: string, amount = 1) => void ach.calls.push([c.characterId, stat, amount]),
}));
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let respond: (sql: string, params: readonly SqlParam[]) => Row[] = () => [];
let affected: (sql: string, params: readonly SqlParam[]) => number = () => 1;
let nextId = 1;
const fakeDb = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    return respond(sql, params) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: affected(sql, params), insertId: sql.startsWith('INSERT') ? nextId++ : 0 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb as unknown as Queryable);
  },
};

type Ch = import('../src/server/character/character').Character;
let chars: typeof import('../src/server/character/character');
let D: typeof import('../src/server/fraction/duty-time');
let L: typeof import('../src/server/laptop/duty-time');
let settings: typeof import('../src/server/core/server-settings');

const at = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s).getTime();
const sqlOf = (part: string) => executed.filter((e) => e.sql.includes(part));
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const lastData = (src: number) => {
  const e = emitted.filter((x) => x.target === src && x.name === 'laptop_dutytime_setData').at(-1);
  return e ? { win: String(e.args[0]), data: JSON.parse(String(e.args[1])) as Record<string, unknown> } : undefined;
};
const mk = async (src: number, first: string, fractionId: number, rank: number): Promise<Ch> => {
  const { players } = await import('../src/server/core/player');
  const p = players.get(src);
  p.accountId = src * 10;
  p.accountName = `${first}Acc`;
  const c = new chars.Character(p, p.accountId, src * 100);
  c.firstname = first;
  c.lastname = 'Test';
  c.loaded = true;
  c.online = true;
  c.fractionId = fractionId;
  c.fracRank = rank;
  chars.characters.set(p.accountId, c);
  return c;
};
const move = (c: Ch, x: number) => coords.set(c.player.ped, [x, 0, 0]);

let cop: Ch; // 1: SAPD Rang 3
let chief: Ch; // 2: SAPD Rang 11 (Leitung)
let gang: Ch; // 3: Gang 12
let medic: Ch; // 4: SAMD Rang 10 (Leitung einer anderen Fraktion)

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  settings = await import('../src/server/core/server-settings');
  D = await import('../src/server/fraction/duty-time');
  L = await import('../src/server/laptop/duty-time');
  L.registerLaptopDutyTime();
  cop = await mk(1, 'Cop', 2, 3);
  chief = await mk(2, 'Chief', 2, 11);
  gang = await mk(3, 'Gang', 12, 5);
  medic = await mk(4, 'Medic', 1, 10);
});

beforeEach(() => {
  executed.length = 0;
  ach.calls.length = 0;
  emitted.length = 0;
  respond = () => [];
  affected = () => 1;
  D.resetDutyTime();
  settings.resetSettingValues();
  for (const c of [cop, chief, gang, medic]) {
    c.duty = false;
    c.specialduty = false;
    c.online = true;
    c.loaded = true;
    move(c, 0);
    headings.set(c.player.ped, 0);
  }
});

describe('Hilfsfunktionen', () => {
  it('Woche beginnt Montag 00:00, Mitternacht und Monatsanfang lokal', () => {
    // 13.12.2026 ist ein Sonntag
    expect(D.weekStart(at(2026, 12, 13, 18))).toBe(at(2026, 12, 7));
    expect(D.weekStart(at(2026, 12, 14, 0, 0, 1))).toBe(at(2026, 12, 14));
    expect(D.nextMidnight(at(2026, 12, 31, 23, 59))).toBe(at(2027, 1, 1));
    expect(D.monthStart(at(2026, 12, 13, 5))).toBe(at(2026, 12, 1));
    const w = D.windowsAt(at(2026, 12, 2, 10));
    expect(w.lastWeek).toBe(at(2026, 11, 23));
    expect(w.from).toBe(at(2026, 11, 23)); // früher als Monatsanfang
  });

  it('splitActive: bis zur AFK-Grenze gezählt, danach AFK; 0 = aus', () => {
    const t0 = at(2026, 12, 13, 10);
    expect(D.splitActive(t0, t0 + 60_000, t0, 15 * 60_000)).toEqual({ active: 60, afk: 0 });
    // letzte Bewegung vor 14,5 min → 30 s gezählt, 30 s AFK
    expect(D.splitActive(t0, t0 + 60_000, t0 - 14.5 * 60_000, 15 * 60_000)).toEqual({ active: 30, afk: 30 });
    expect(D.splitActive(t0, t0 + 60_000, t0 - 60 * 60_000, 15 * 60_000)).toEqual({ active: 0, afk: 60 });
    expect(D.splitActive(t0, t0 + 60_000, t0 - 60 * 60_000, 0)).toEqual({ active: 60, afk: 0 });
    expect(D.splitActive(t0, t0, t0, 1)).toEqual({ active: 0, afk: 0 });
  });

  it('hasMoved: Position > 2 m oder Drehung > 20°, erste Messung zählt', () => {
    const p = { x: 0, y: 0, z: 0 };
    expect(D.hasMoved(null, null, p, 0)).toBe(true);
    expect(D.hasMoved(p, 0, { x: 1.5, y: 0, z: 0 }, 0)).toBe(false);
    expect(D.hasMoved(p, 0, { x: 2.5, y: 0, z: 0 }, 0)).toBe(true);
    expect(D.hasMoved(p, 350, p, 5)).toBe(false); // 15° über 0 hinweg
    expect(D.hasMoved(p, 0, p, 90)).toBe(true);
  });

  it('Einstellungen: AFK, Aufbewahrung und Wochen-Mindeststunden je Staatsfraktion (Standard aus)', () => {
    expect(settings.settingSpec('dutyTime.afkMinutes')).toMatchObject({ default: 15, min: 0 });
    expect(settings.settingSpec('dutyTime.retentionDays')).toMatchObject({ default: 90 });
    for (const key of ['Samd', 'Sapd', 'Fib', 'Dmv', 'Doj', 'Army']) expect(settings.settingSpec(`dutyTime.minHours${key}`)).toMatchObject({ default: 0 });
    expect(D.minHoursOf(2)).toBe(0);
    expect(D.minHoursOf(12)).toBe(0);
    expect(D.isDutyTracked(5)).toBe(false); // Weazel News
    expect(D.isDutyTracked(12)).toBe(false);
  });
});

describe('Erfassung', () => {
  it('Dienstbeginn legt einen Abschnitt an, Minutentakt zählt mit Bewegung, Dienstende schließt', async () => {
    const t0 = at(2026, 12, 13, 10);
    cop.duty = true;
    await D.syncDutyTime(cop, t0);
    const ins = sqlOf('INSERT INTO `duty_session`');
    expect(ins).toHaveLength(1);
    expect(ins[0]!.params).toEqual([cop.characterId, 2, 3, 0, '2026-12-13 10:00:00', '2026-12-13 10:00:00']);
    move(cop, 50);
    await D.dutyTimeTick(t0 + 60_000);
    const upd = sqlOf('SET `last_seen` = ?, `active_seconds`');
    expect(upd.at(-1)!.params).toEqual(['2026-12-13 10:01:00', 60, 0, 1]);
    cop.duty = false;
    await D.syncDutyTime(cop, t0 + 90_000);
    const end = sqlOf('SET `ended_at` = ?');
    expect(end).toHaveLength(1);
    expect(end[0]!.params).toEqual(['2026-12-13 10:01:30', '2026-12-13 10:01:30', 90, 0, 'off', 1]);
    expect(D.openDutySession(cop.characterId)).toBeUndefined();
  });

  it('ohne Bewegung über der AFK-Grenze zählt die Zeit nicht', async () => {
    await settings.setSetting(fakeDb as unknown as Queryable, 'dutyTime.afkMinutes', 2, 1);
    const t0 = at(2026, 12, 13, 10);
    cop.duty = true;
    await D.syncDutyTime(cop, t0);
    for (let i = 1; i <= 5; i++) await D.dutyTimeTick(t0 + i * 60_000);
    const s = D.openDutySession(cop.characterId)!;
    expect(Math.round(s.active)).toBe(120);
    expect(Math.round(s.afk)).toBe(180);
    expect(ach.calls).toEqual([[cop.characterId, 'dutyMinutes', 1], [cop.characterId, 'dutyMinutes', 1]]); // Erfolge (ACH): nur aktive Minuten
    move(cop, 100); // wieder bewegt → zählt wieder
    await D.dutyTimeTick(t0 + 6 * 60_000);
    expect(Math.round(s.active)).toBe(180);
    expect(Math.round(s.afk)).toBe(180);
  });

  it('Gangs und Weazel News werden nicht erfasst', async () => {
    gang.duty = true;
    await D.syncDutyTime(gang, at(2026, 12, 13, 10));
    await D.dutyTimeTick(at(2026, 12, 13, 10, 1));
    expect(sqlOf('INSERT INTO `duty_session`')).toHaveLength(0);
  });

  it('Spezialdienst ist ein eigener Abschnitt (special = 1), Wechsel schließt mit „switch“', async () => {
    const t0 = at(2026, 12, 13, 10);
    chief.duty = true;
    await D.syncDutyTime(chief, t0);
    chief.specialduty = true;
    await D.syncDutyTime(chief, t0 + 120_000);
    expect(sqlOf('SET `ended_at` = ?')[0]!.params.at(-2)).toBe('switch');
    const ins = sqlOf('INSERT INTO `duty_session`');
    expect(ins).toHaveLength(2);
    expect(ins[1]!.params[3]).toBe(1);
    expect(D.openDutySession(chief.characterId)!.special).toBe(true);
  });

  it('Flags direkt gesetzt (Kündigung, /sf): Minutentakt beginnt/beendet trotzdem', async () => {
    const t0 = at(2026, 12, 13, 10);
    cop.duty = true; // ohne syncDutyTime
    await D.dutyTimeTick(t0);
    expect(D.openDutySession(cop.characterId)).toBeDefined();
    cop.fractionId = 0; // entlassen
    cop.duty = false;
    await D.dutyTimeTick(t0 + 60_000);
    expect(D.openDutySession(cop.characterId)).toBeUndefined();
    expect(sqlOf('SET `ended_at` = ?')[0]!.params.at(-2)).toBe('off');
    cop.fractionId = 2;
  });

  it('Mitternacht teilt den Abschnitt (Woche/Monat exakt)', async () => {
    cop.duty = true;
    await D.syncDutyTime(cop, at(2026, 12, 13, 23, 59));
    move(cop, 10);
    await D.dutyTimeTick(at(2026, 12, 14, 0, 1));
    const end = sqlOf('SET `ended_at` = ?');
    expect(end).toHaveLength(1);
    expect(end[0]!.params[0]).toBe('2026-12-14 00:00:00');
    expect(end[0]!.params.at(-2)).toBe('midnight');
    expect(end[0]!.params[2]).toBe(60);
    const ins = sqlOf('INSERT INTO `duty_session`');
    expect(ins[1]!.params[4]).toBe('2026-12-14 00:00:00');
    expect(Math.round(D.openDutySession(cop.characterId)!.active)).toBe(60);
  });

  it('Verlassen schließt mit „leave“; Neustart schließt alle; Start schließt Absturz-Reste am letzten Herzschlag', async () => {
    const t0 = at(2026, 12, 13, 10);
    cop.duty = true;
    chief.duty = true;
    await D.syncDutyTime(cop, t0);
    await D.syncDutyTime(chief, t0);
    await D.endDutyTimeOnLeave(cop, t0 + 30_000);
    expect(sqlOf('SET `ended_at` = ?')[0]!.params.at(-2)).toBe('leave');
    expect(await D.closeAllDutySessions('shutdown', t0 + 60_000)).toBe(1);
    expect(sqlOf('SET `ended_at` = ?')[1]!.params.at(-2)).toBe('shutdown');
    affected = () => 3;
    expect(await D.closeStaleDutySessions(fakeDb as unknown as Queryable)).toBe(3);
    expect(executed.at(-1)!.sql).toContain("SET `ended_at` = `last_seen`, `end_reason` = 'restart' WHERE `ended_at` IS NULL");
  });

  it('Charakter verschwindet ohne Verlassen-Hook: Abschnitt endet am letzten Takt', async () => {
    const t0 = at(2026, 12, 13, 10);
    cop.duty = true;
    await D.syncDutyTime(cop, t0);
    await D.dutyTimeTick(t0 + 60_000);
    cop.loaded = false;
    await D.dutyTimeTick(t0 + 10 * 60_000);
    const end = sqlOf('SET `ended_at` = ?');
    expect(end[0]!.params[0]).toBe('2026-12-13 10:01:00');
    expect(end[0]!.params.at(-2)).toBe('leave');
  });
});

describe('Aufbewahrung', () => {
  it('ohne Sicherung < 24 h wird nichts gelöscht', async () => {
    const r = await D.runDutyRetention({ now: at(2026, 12, 13, 5), backupAt: async () => null, q: fakeDb as unknown as Queryable });
    expect(r.skipped).toBeDefined();
    expect(sqlOf('DELETE')).toHaveLength(0);
  });

  it('löscht abgeschlossene Abschnitte älter als dutyTime.retentionDays in Stapeln', async () => {
    let calls = 0;
    affected = (sql) => (sql.startsWith('DELETE') ? (++calls === 1 ? 5000 : 12) : 1);
    const now = at(2026, 12, 13, 5);
    const r = await D.runDutyRetention({ now, backupAt: async () => new Date(now - 3_600_000), q: fakeDb as unknown as Queryable });
    expect(r).toEqual({ deleted: 5012 });
    const del = sqlOf('DELETE FROM `duty_session`');
    expect(del).toHaveLength(2);
    expect(del[0]!.sql).toContain('`ended_at` IS NOT NULL');
    expect(del[0]!.params).toEqual(['2026-09-14 00:00:00']); // 90 Tage vor dem 13.12.
  });
});

describe('Laptop-Reiter „Dienstzeiten“', () => {
  const totalsRow = (id: number, week: number, lastWeek: number, month: number): Row => ({ character_id: id, week, last_week: lastWeek, month, last_seen: '2026-12-13 09:00:00' });

  it('Mitglied sieht nur eigene Stunden, keine Mitgliederliste', async () => {
    respond = (sql) => (sql.includes('SUM(CASE') ? [totalsRow(cop.characterId, 3600, 7200, 9000)] : []);
    await call('laptop_dutytime_open', 1);
    const d = lastData(1)!;
    expect(d.win).toBe('overview');
    expect(d.data).toMatchObject({ isLeader: false, fractionLabel: 'SAPD/LSPD', own: { week: 60, lastWeek: 120, month: 150 }, members: [] });
  });

  it('Leitung sieht alle Mitglieder mit Woche/letzte Woche/Monat und Mindeststunden', async () => {
    await settings.setSetting(fakeDb as unknown as Queryable, 'dutyTime.minHoursSapd', 5, 1);
    respond = (sql, params) => {
      if (sql.includes('SUM(CASE')) {
        expect(params).toContain(2); // nur eigene Fraktion
        return [totalsRow(cop.characterId, 3600, 0, 3600), totalsRow(900, 36000, 18000, 54000)];
      }
      if (sql.includes('FROM `characters` WHERE `fractionID` = ?')) return [{ id: 900, firstname: 'Off', lastname: 'Line', fracRank: 5 }];
      return [];
    };
    await call('laptop_dutytime_open', 2);
    const d = lastData(2)!;
    expect(d.data.isLeader).toBe(true);
    expect(d.data.minHours).toBe(5);
    const members = d.data.members as { id: number; week: number; online: boolean }[];
    expect(members.map((m) => m.id)).toEqual([900, cop.characterId, chief.characterId]);
    expect(members[0]).toMatchObject({ week: 600, online: false });
    expect(members.find((m) => m.id === chief.characterId)!.week).toBe(0);
    expect(members.every((m) => m.id !== medic.characterId)).toBe(true);
  });

  it('Detail: Leitung für Mitglieder der eigenen Fraktion, sonst nur sich selbst', async () => {
    respond = (sql) =>
      sql.includes('FROM `duty_session` WHERE `character_id`')
        ? [{ id: 4, fraction_rank: 3, special: 0, started_at: '2026-12-13 08:00:00', ended_at: '2026-12-13 09:30:00', last_seen: '2026-12-13 09:30:00', active_seconds: 5100, afk_seconds: 300, end_reason: 'off' }]
        : [];
    await call('laptop_dutytime_detail', 2, cop.characterId);
    const d = lastData(2)!;
    expect(d.win).toBe('detail');
    expect(d.data).toMatchObject({ id: cop.characterId, name: 'Cop Test' });
    expect((d.data.sessions as unknown[])[0]).toMatchObject({ start: '13.12.2026 08:00', end: '13.12.2026 09:30', active: 85, afk: 5, running: false });

    await call('laptop_dutytime_detail', 1, chief.characterId);
    expect(lastData(1)).toMatchObject({ win: 'error' });
    await call('laptop_dutytime_detail', 1, cop.characterId);
    expect(lastData(1)!.win).toBe('detail');
    // SAMD-Leitung darf SAPD-Mitglied nicht sehen
    await call('laptop_dutytime_detail', 4, cop.characterId);
    expect(lastData(4)).toMatchObject({ win: 'error', data: { message: 'Diese Person gehört nicht zu deiner Fraktion.' } });
    // offline, nicht in der Fraktion
    respond = () => [];
    await call('laptop_dutytime_detail', 2, 999);
    expect(lastData(2)!.win).toBe('error');
  });

  it('Gang: keine Dienstzeiterfassung', async () => {
    await call('laptop_dutytime_open', 3);
    expect(lastData(3)).toMatchObject({ win: 'error', data: { message: 'Deine Fraktion hat keine Dienstzeiterfassung.' } });
  });

  it('laufender Abschnitt: noch nicht gespeicherte Sekunden fließen in die Anzeige ein', async () => {
    const t0 = Date.now();
    cop.duty = true;
    await D.syncDutyTime(cop, t0 - 5 * 60_000);
    move(cop, 99);
    D.openDutySession(cop.characterId)!.active = 300; // 5 min gezählt, nichts gespeichert
    respond = () => [];
    const t = await D.characterDutyTotals(cop.characterId, 2, t0);
    // Abschnitt kann je nach Uhrzeit des Testlaufs in Woche/Monat fallen – gezählt mindestens im Monat oder der Woche
    expect(t.week + t.lastWeek + t.month).toBeGreaterThanOrEqual(300);
  });
});

describe('Erfolge (ACH): Dienstminuten', () => {
  it('zählt volle aktive Minuten nach erfolgreichem Speichern, Rest bleibt für den nächsten Takt; Speicherfehler zählt nicht', async () => {
    const t0 = at(2026, 12, 13, 10);
    cop.duty = true;
    await D.syncDutyTime(cop, t0);
    move(cop, 10);
    await D.dutyTimeTick(t0 + 90_000); // 1,5 min → 1 Minute
    expect(ach.calls).toEqual([[cop.characterId, 'dutyMinutes', 1]]);
    move(cop, 20);
    await D.dutyTimeTick(t0 + 150_000); // 2,5 min → +1
    expect(ach.calls.map((x) => x[2])).toEqual([1, 1]);
    affected = () => {
      throw new Error('DB weg');
    };
    move(cop, 30);
    await D.dutyTimeTick(t0 + 300_000);
    expect(ach.calls).toHaveLength(2); // Speichern fehlgeschlagen → kein Zähler
    affected = () => 1;
    move(cop, 40);
    await D.dutyTimeTick(t0 + 330_000); // 5,5 min → +3 nachgeholt
    expect(ach.calls.map((x) => x[2])).toEqual([1, 1, 3]);
    expect(D.openDutySession(cop.characterId)!.trackedMinutes).toBe(5);
  });
  it('kein Dienst (Gang) → keine Dienstminuten', async () => {
    gang.duty = true;
    await D.syncDutyTime(gang, at(2026, 12, 13, 10));
    await D.dutyTimeTick(at(2026, 12, 13, 10, 5));
    expect(ach.calls).toEqual([]);
  });
});

/*
 * SPECIAL-Verwaltung 15.12.2026 (docs/specs/SPECIAL-verwaltung-einsatz.md): Special-Duty-Zeiten (Special Units › Verwaltung)
 * – nur Zeit im Special Duty (`special` = 1), ab specialUnit.recordsMinRank (10), Chief oder Commander der eigenen Unit.
 */
describe('Special-Duty-Zeiten (SPECIAL-Verwaltung)', () => {
  const queries: string[] = [];
  const lastSpecial = (src: number) => {
    const e = emitted.filter((x) => x.target === src && x.name === 'laptop_specialtime_setData').at(-1);
    return e ? { win: String(e.args[0]), data: JSON.parse(String(e.args[1])) as Record<string, unknown> } : undefined;
  };
  beforeEach(() => {
    queries.length = 0;
    respond = (sql) => (queries.push(sql), []);
    cop.gtf = true;
    cop.swatchief = false;
    cop.unitCommander = false;
  });

  it('ohne Recht Fehlermeldung, ohne Special Unit eigener Hinweis', async () => {
    await call('laptop_specialtime_open', 1); // Rang 3 ohne Rolle
    expect(lastSpecial(1)).toEqual({ win: 'error', data: { message: 'Nur ab Rang 10, Chief oder Commander sehen die Special-Duty-Zeiten.' } });
    expect(queries).toEqual([]);
    await call('laptop_specialtime_open', 3); // Gang: keine Unit
    expect(lastSpecial(3)!.data.message).toBe('Deine Fraktion hat keine Special Unit.');
  });

  it('Rang ≥ 10 / Chief / Commander: Übersicht nur aus Special-Duty-Abschnitten, Unit-Mitglieder (gtf)', async () => {
    await call('laptop_specialtime_open', 2); // Rang 11
    const r = lastSpecial(2)!;
    expect(r.win).toBe('overview');
    expect(r.data).toMatchObject({ label: 'Special-Duty-Zeiten', isLeader: true, minHours: 0 });
    expect((r.data.members as { name: string }[]).map((m) => m.name)).toEqual(['Cop Test']); // nur gtf
    const dutyQueries = queries.filter((q) => q.includes('duty_session'));
    expect(dutyQueries.length).toBeGreaterThan(0);
    expect(dutyQueries.every((q) => q.includes('`special` = 1'))).toBe(true);
    cop.swatchief = true; // Chief mit Rang 3
    await call('laptop_specialtime_detail', 1, 200);
    expect(lastSpecial(1)!.win).toBe('detail');
    cop.swatchief = false;
    cop.unitCommander = true;
    await call('laptop_specialtime_detail', 1, 400); // andere Fraktion (SAMD)
    expect(lastSpecial(1)!.data.message).toBe('Diese Person gehört nicht zu deiner Fraktion.');
  });

  it('normale Dienstzeiten unverändert ohne Special-Filter', async () => {
    await call('laptop_dutytime_open', 2);
    expect(queries.filter((q) => q.includes('duty_session')).some((q) => q.includes('`special` = 1'))).toBe(false);
  });
});
