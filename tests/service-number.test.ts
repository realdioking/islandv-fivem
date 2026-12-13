import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** 13.12.2026: Dienstnummer im Verwaltungs-Tab der Fraktions-Laptops + gemeinsamer Weg mit /dienstnummer, V058. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
  GetHashKey: () => 1,
  Player: () => ({ state: { set: () => undefined } }),
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  DropPlayer: () => undefined,
  source: 0,
});

/** Offline-Charaktere je Account (Spalten wie in der DB) */
let offline: Map<number, Row>;
/** weitere Dienstnummern nur in der DB (Charakter-ID → Nummer, Name) */
let dbNumbers: { id: number; dienstnummer: string; firstname: string; lastname: string }[];
let logRows: Row[];
let indexExists: boolean;
let dupes: Row[];
let failUpdate: 'dup' | 'gone' | null;
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.includes('FROM `characters` WHERE `account_id` = ? AND `fractionID` = ?')) {
      const r = offline.get(Number(params[0]));
      return (r && r.fractionID === params[1] ? [r] : []) as T[];
    }
    if (sql.includes('WHERE `dienstnummer` = ? AND `id` <> ?')) return dbNumbers.filter((d) => d.dienstnummer === params[0] && d.id !== params[1]) as unknown as T[];
    if (sql.includes('FROM `log_service_number`')) return logRows.filter((r) => r.fraction_id === params[0]) as T[];
    if (sql.includes('information_schema.STATISTICS')) return (indexExists ? [{ 1: 1 }] : []) as unknown as T[];
    if (sql.includes('GROUP BY `dienstnummer`')) return dupes as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.startsWith('UPDATE `characters` SET `dienstnummer`')) {
      if (failUpdate === 'dup') throw Object.assign(new Error('Duplicate entry'), { code: 'ER_DUP_ENTRY', errno: 1062 });
      if (failUpdate === 'gone') return { affectedRows: 0, insertId: 0 };
    }
    return { affectedRows: 1, insertId: 1 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
};

type Ch = import('../src/server/character/character').Character;
let SN: typeof import('../src/server/fraction/service-number');
let L: typeof import('../src/server/laptop/service-number');
let lead: Ch;
let member: Ch;
let fibAgent: Ch;
const notes = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => String((JSON.parse(String(e.args[0])) as { text: string }).text));
const sqls = (part: string) => executed.filter((e) => e.sql.includes(part));

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  SN = await import('../src/server/fraction/service-number');
  L = await import('../src/server/laptop/service-number');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { loaded: true, online: true, firstname: first, lastname: 'Test', duty: true }); // Gesamtprüfung 13.12.2026: Verwaltung nur im Dienst
    chars.characters.set(p.accountId, c);
    return c;
  };
  lead = mk(1, 'Chef'); // Account 10, Charakter 100
  member = mk(2, 'Cop'); // Account 20, Charakter 200
  fibAgent = mk(3, 'Agent'); // Account 30, Charakter 300
  L.registerLaptopServiceNumber();
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  offline = new Map([[990, { id: 9900, firstname: 'Off', lastname: 'Line', fractionID: 2, dienstnummer: '55' }]]);
  dbNumbers = [];
  logRows = [];
  indexExists = true;
  dupes = [];
  failUpdate = null;
  Object.assign(lead, { fractionId: 2, fracRank: 10, dienstnummer: '1' });
  Object.assign(member, { fractionId: 2, fracRank: 3, dienstnummer: '17' });
  Object.assign(fibAgent, { fractionId: 3, fracRank: 5, dienstnummer: '300' });
});

describe('Format', () => {
  it('1–9999, nur Ziffern, keine führende Null; leer/none = entfernen', () => {
    expect(SN.parseServiceNumber('42')).toEqual({ value: '42' });
    expect(SN.parseServiceNumber(' 9999 ')).toEqual({ value: '9999' });
    expect(SN.parseServiceNumber('')).toEqual({ value: '' });
    expect(SN.parseServiceNumber('NONE')).toEqual({ value: '' });
    expect(SN.parseServiceNumber('1a')).toEqual({ error: SN.MSG_DIGITS });
    expect(SN.parseServiceNumber("1'--")).toEqual({ error: SN.MSG_DIGITS });
    expect(SN.parseServiceNumber('-5')).toEqual({ error: SN.MSG_DIGITS });
    expect(SN.parseServiceNumber('0123')).toEqual({ error: SN.MSG_RANGE });
    expect(SN.parseServiceNumber('0')).toEqual({ error: SN.MSG_RANGE });
    expect(SN.parseServiceNumber('10000')).toEqual({ error: SN.MSG_RANGE });
  });
  it('Fraktionen mit Dienstnummer: 1–10', () => {
    expect([0, 1, 2, 7, 10, 11, 31].map(SN.hasServiceNumbers)).toEqual([false, true, true, true, true, false, false]);
  });
});

describe('Laptop-Verwaltung', () => {
  it('Leitung ändert die Nummer eines Online-Mitglieds: DB + Protokoll in einer Transaktion, Speicher aktuell, Meldungen', async () => {
    expect(await L.setServiceNumber(lead.player, lead, 20, '42')).toBeNull();
    expect(member.dienstnummer).toBe('42');
    expect(executed[0]).toEqual({ sql: 'UPDATE `characters` SET `dienstnummer` = ? WHERE `id` = ? AND `fractionID` = ?', params: ['42', 200, 2] });
    expect(executed[1]!.sql).toContain('INSERT INTO `log_service_number`');
    expect(executed[1]!.params).toEqual([2, 200, 'Cop Test', '17', '42', 100, 'Chef Test', 'laptop']);
    expect(notes(1).at(-1)).toBe('Die Dienstnummer 42 wurde Cop Test zugewiesen.');
    expect(notes(2).at(-1)).toBe('Dir wurde von Chef Test die Dienstnummer 42 zugewiesen.');
  });
  it('leere Eingabe entfernt die Nummer (gespeichert als leerer Text)', async () => {
    expect(await L.setServiceNumber(lead.player, lead, 20, '')).toBeNull();
    expect(member.dienstnummer).toBe('');
    expect(executed[0]!.params).toEqual(['', 200, 2]);
    expect(notes(2).at(-1)).toBe('Deine Dienstnummer wurde von Chef Test entfernt.');
  });
  it('Offline-Mitglied über die DB (mit Fraktionsbedingung)', async () => {
    expect(await L.setServiceNumber(lead.player, lead, 990, '56')).toBeNull();
    expect(executed[0]!.params).toEqual(['56', 9900, 2]);
    expect(executed[1]!.params).toEqual([2, 9900, 'Off Line', '55', '56', 100, 'Chef Test', 'laptop']);
  });
  it('abgelehnt: unter Rang 10, fremde Fraktion, Gang-Fraktion, ungültiges Format – nichts gespeichert', async () => {
    lead.fracRank = 9;
    expect(await L.setServiceNumber(lead.player, lead, 20, '42')).toBe('Nur die Leitung (ab Rang 10) kann Dienstnummern ändern.');
    lead.fracRank = 10;
    expect(await L.setServiceNumber(lead.player, lead, 30, '42')).toBe(SN.MSG_NOT_MEMBER); // FIB-Agent online
    expect(await L.setServiceNumber(lead.player, lead, 777, '42')).toBe(SN.MSG_NOT_MEMBER); // unbekannt
    Object.assign(lead, { fractionId: 12, fracRank: 12 });
    Object.assign(member, { fractionId: 12 });
    expect(await L.setServiceNumber(lead.player, lead, 20, '42')).toBe('Nur die Leitung (ab Rang 10) kann Dienstnummern ändern.');
    Object.assign(lead, { fractionId: 2, fracRank: 10 });
    Object.assign(member, { fractionId: 2 });
    expect(await L.setServiceNumber(lead.player, lead, 20, '012')).toBe(SN.MSG_RANGE);
    expect(executed).toHaveLength(0);
    expect(member.dienstnummer).toBe('17');
  });
  it('Gesamtprüfung 13.12.2026: außer Dienst → keine Änderung', async () => {
    lead.duty = false;
    try {
      expect(await L.setServiceNumber(lead.player, lead, 20, '42')).toBe('Du musst im Dienst sein, um die Fraktion zu verwalten!');
    } finally {
      lead.duty = true;
    }
    expect(executed).toHaveLength(0);
  });
  it('serverweit eindeutig: online in anderer Fraktion, offline in der DB, gleichzeitige Vergabe (UNIQUE-Index)', async () => {
    expect(await L.setServiceNumber(lead.player, lead, 20, '300')).toBe('Die Dienstnummer 300 ist bereits an Agent Test vergeben.');
    dbNumbers = [{ id: 4711, dienstnummer: '88', firstname: 'Army', lastname: 'Offline' }];
    expect(await L.setServiceNumber(lead.player, lead, 20, '88')).toBe('Die Dienstnummer 88 ist bereits an Army Offline vergeben.');
    expect(executed).toHaveLength(0);
    failUpdate = 'dup';
    expect(await L.setServiceNumber(lead.player, lead, 20, '89')).toBe('Die Dienstnummer 89 ist bereits an einen anderen Beamten vergeben.');
    expect(member.dienstnummer).toBe('17');
    expect(sqls('log_service_number')).toHaveLength(0);
  });
  it('eigene Nummer erneut setzen ist kein Konflikt und schreibt nichts', async () => {
    expect(await L.setServiceNumber(lead.player, lead, 20, '17')).toBeNull();
    expect(executed).toHaveLength(0);
    expect(notes(1).at(-1)).toBe('Cop Test hat bereits die Dienstnummer 17.');
  });
  it('Ziel hat die Fraktion inzwischen verlassen (UPDATE trifft keine Zeile) → kein Protokoll, Speicher unverändert', async () => {
    failUpdate = 'gone';
    expect(await L.setServiceNumber(lead.player, lead, 20, '42')).toBe(SN.MSG_NOT_MEMBER);
    expect(sqls('log_service_number')).toHaveLength(0);
    expect(member.dienstnummer).toBe('17');
  });
  it('Fenster: aktuelle Nummer + letzte Änderungen der eigenen Fraktion; ohne Leitung ausgeblendet', async () => {
    logRows = [
      { fraction_id: 2, created_at: '2026-12-13 14:05:00', target_name: 'Cop Test', old_value: '', new_value: '17', actor_name: 'Chef Test', source: 'command' },
      { fraction_id: 3, created_at: '2026-12-13 14:00:00', target_name: 'Agent Test', old_value: '', new_value: '300', actor_name: 'X', source: 'laptop' },
    ];
    const w = await L.serviceNumberWindow(lead, 20);
    if (typeof w === 'string') throw new Error(w);
    expect(w).toMatchObject({ accountId: 20, name: 'Cop Test', dienstnummer: '17', maxLength: 4 });
    expect(w.history).toEqual([{ time: '13.12.2026 14:05', target: 'Cop Test', old: '', value: '17', actor: 'Chef Test', source: 'Befehl' }]);
  });
  it('Events: setzen über laptop_serviceNumber_set, Antwort laptop_serviceNumber_setData; Nicht-Leitung → notLeader', async () => {
    const fire = async (name: string, src: number, ...args: unknown[]) => {
      g.source = src;
      for (const h of handlers.get(name) ?? []) await h(...args);
      for (let i = 0; i < 10; i++) await Promise.resolve();
    };
    const data = (src: number) => emitted.filter((e) => e.target === src && e.name === 'laptop_serviceNumber_setData').map((e) => JSON.parse(String(e.args[0])) as Record<string, unknown>);
    await fire('laptop_serviceNumber_set', 1, 20, '4242');
    expect(member.dienstnummer).toBe('4242');
    expect(data(1).at(-1)).toMatchObject({ accountId: 20, dienstnummer: '4242' });
    await fire('laptop_serviceNumber_set', 1, 20, '12345678901234567'); // zu lang für die Event-Prüfung → verworfen
    expect(member.dienstnummer).toBe('4242');
    await fire('laptop_serviceNumber_open', 2, 10);
    expect(data(2).at(-1)).toMatchObject({ accountId: 10, notLeader: true });
    await fire('laptop_serviceNumber_set', 2, 10, '5');
    expect(lead.dienstnummer).toBe('1');
  });
});

describe('V058 Migration', () => {
  const run = async () => {
    const { createContext } = await import('../src/server/core/migrations');
    const { SERVICE_NUMBER_MIGRATIONS } = await import('../src/server/migrations/v058-service-numbers');
    await SERVICE_NUMBER_MIGRATIONS[0]!.up(createContext(fakeDb, false));
  };
  it('ohne Dubletten: Log-Tabelle, virtuelle Spalte, UNIQUE-Index', async () => {
    indexExists = false;
    await run();
    expect(executed[0]!.sql).toContain('CREATE TABLE IF NOT EXISTS `log_service_number`');
    expect(executed[0]!.sql).toContain('KEY `idx_service_number_created` (`created_at`)');
    expect(executed[1]!.sql).toBe("ALTER TABLE `characters` ADD COLUMN `dienstnummer_unique` VARCHAR(4) AS (NULLIF(`dienstnummer`, '')) VIRTUAL COMMENT 'nur für den eindeutigen Index (V058), wird von MariaDB berechnet'");
    expect(executed[2]!.sql).toBe('ALTER TABLE `characters` ADD UNIQUE INDEX `uq_characters_dienstnummer` (`dienstnummer_unique`)');
  });
  it('mit Dubletten: kein Index, keine Datenänderung', async () => {
    indexExists = false;
    dupes = [{ dienstnummer: '12', c: 2 }];
    await run();
    expect(executed.some((e) => e.sql.includes('ADD UNIQUE INDEX'))).toBe(false);
    expect(executed.some((e) => /^UPDATE|^DELETE/.test(e.sql))).toBe(false);
    expect(await SN.checkServiceNumberIndex()).toBe(false);
  });
  it('Index schon vorhanden: nicht erneut anlegen', async () => {
    await run();
    expect(executed.some((e) => e.sql.includes('ADD UNIQUE INDEX'))).toBe(false);
    expect(await SN.checkServiceNumberIndex()).toBe(true);
  });
  it('Log-Aufbewahrung: log_service_number 30 Tage (support)', async () => {
    const R = await import('../src/server/core/log-retention');
    expect(R.LOG_TABLES.log_service_number!.category).toBe('support');
  });
});
