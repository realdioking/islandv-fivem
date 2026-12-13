import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * Geldfluss-Auswertung im Support-Laptop (13.12.2026): Recht support.moneyflow, Zeitraum 1/24/72 h, Abfragen mit
 * Zeitgrenze und LIMIT, Gruppierung nach Grund, Top-10 serverweit, Admin-Log bei jedem Abruf.
 */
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
  GetEntityHeading: () => 0,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  GetVehiclePedIsIn: () => 0,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const queried: { sql: string; params: readonly SqlParam[] }[] = [];
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    queried.push({ sql, params });
    const rows = (r: Row[]) => r as unknown as T[];
    if (sql.includes('FROM `characters` c LEFT JOIN `account` a ON a.`id` = c.`account_id` WHERE c.`id` = ? LIMIT 1')) {
      if (sql.includes('`account_id`,')) return params[0] === 100 ? rows([{ id: 100, firstname: 'Anna', lastname: 'Muster', account_id: 10, username: 'AnnaAcc' }]) : [];
      return params[0] === 100 ? rows([{ id: 100, firstname: 'Anna', lastname: 'Muster', username: 'AnnaAcc' }]) : [];
    }
    if (sql.includes('CONCAT(c.`firstname`')) return rows([{ id: 100, firstname: 'Anna', lastname: 'Muster', username: 'AnnaAcc' }]);
    if (sql.includes('COALESCE(SUM(CASE')) return rows([{ inSum: 5000, outSum: 1200, n: 7 }]);
    if (sql.includes('FROM `log_money`') && sql.includes('`amount` > 0 GROUP BY')) {
      return rows([
        { reason: 'Payday', bank: 1, total: 3000, n: 2, last: '2026-12-13 10:00:00' },
        { reason: 'Verkauf Fisch', bank: 0, total: 2000, n: 5, last: '2026-12-13 09:00:00' },
      ]);
    }
    if (sql.includes('FROM `log_money`') && sql.includes('`amount` < 0 GROUP BY')) return rows([{ reason: 'Tankstelle', bank: 0, total: -1200, n: 3, last: '2026-12-13 08:00:00' }]);
    if (sql.includes('FROM `log_fraction_money`')) return rows([{ fractionID: 1, reason: 'Einzahlung', total: 500, n: 1, last: '2026-12-13 07:00:00' }]);
    if (sql.includes('FROM `log_business_money`')) return [];
    if (sql.includes('GROUP BY `characterID` ORDER BY `net` DESC')) {
      return rows([{ characterID: 100, net: 90000, gross: 95000, n: 12, firstname: 'Anna', lastname: 'Muster', username: 'AnnaAcc' }]);
    }
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let supporter: Ch; // src 3, Teamlevel 3
let player: Ch; // src 1, kein Team
let M: typeof import('../src/server/laptop/support-moneyflow');
let E: typeof import('../src/server/core/events');

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const texts = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const data = (src: number, what: string) => {
  const e = to(src, 'laptop_support_setData').filter((x) => x.args[0] === what).at(-1);
  return e ? (JSON.parse(String(e.args[1])) as Record<string, unknown>) : undefined;
};
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const adminLogs = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `log_admin`'));
const logQueries = () => queried.filter((q) => /FROM `log_(money|fraction_money|business_money)`/.test(q.sql));

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  M = await import('../src/server/laptop/support-moneyflow');
  E = await import('../src/server/core/events');
  M.registerSupportMoneyflow();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const { setAdminLevel } = await import('../src/server/core/permissions');
  const mk = (src: number, first: string, level: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = `${first}Acc`;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    setAdminLevel(p, level);
    return c;
  };
  player = mk(1, 'Paul', 0);
  supporter = mk(3, 'Sara', 3);
});

beforeEach(() => {
  emitted.length = 0;
  queried.length = 0;
  executed.length = 0;
  for (const c of [player, supporter]) E.clearPlayerEventState(c.player);
});

describe('Recht und Eingaben', () => {
  it('ohne Teamlevel keine Daten, keine Abfrage', async () => {
    await call('laptop_support_moneyflow_load', 1, 100, 24);
    await call('laptop_support_moneyflow_top', 1, 24);
    await call('laptop_support_moneyflow_search', 1, 'Anna');
    expect(to(1, 'laptop_support_setData')).toHaveLength(0);
    expect(queried).toHaveLength(0);
  });

  it('Standard: support.moneyflow ab Teamlevel 3 (wie support.use)', async () => {
    const { can } = await import('../src/server/core/rights');
    const { SUPPORT_RIGHTS } = await import('../src/server/laptop/support');
    expect(SUPPORT_RIGHTS.moneyflow).toBe('support.moneyflow');
    expect(can(supporter.player, SUPPORT_RIGHTS.moneyflow)).toBe(true);
    expect(can(player.player, SUPPORT_RIGHTS.moneyflow)).toBe(false);
  });

  it('nur Zeitraum 1, 24 oder 72 Stunden', async () => {
    await call('laptop_support_moneyflow_load', 3, 100, 5);
    expect(texts(3)).toContain('Zeitraum 1, 24 oder 72 Stunden.');
    expect(logQueries()).toHaveLength(0);
    expect(M.isMoneyflowHours(72)).toBe(true);
  });

  it('Suche: mindestens 2 Zeichen; Zahl = Charakter-ID; sonst Account exakt oder Name (LIKE maskiert)', async () => {
    expect(await M.searchCharacters(' a ')).toEqual({ error: 'Mindestens 2 Zeichen eingeben.' });
    await M.searchCharacters('100');
    expect(queried.at(-1)!.params).toEqual([100]);
    await call('laptop_support_moneyflow_search', 3, 'An_na%');
    expect(queried.at(-1)!.params).toEqual(['An_na%', '%An\\_na\\%%', 20]);
    expect(queried.at(-1)!.sql).toContain('LIMIT ?');
    expect(data(3, 'moneyflowSearch')).toEqual([{ id: 100, name: 'Anna Muster', account: 'AnnaAcc' }]);
  });
});

describe('Auswertung', () => {
  it('Spieler: Summen, größte Zu-/Abgänge gruppiert, Kassen; jede Log-Abfrage mit Zeitgrenze und LIMIT; Admin-Log', async () => {
    await call('laptop_support_moneyflow_load', 3, 100, 24);
    const r = data(3, 'moneyflow') as unknown as import('../src/server/laptop/support-moneyflow').MoneyflowResult;
    expect(r.character).toEqual({ id: 100, name: 'Anna Muster', account: 'AnnaAcc', accountId: 10 });
    expect(r.hours).toBe(24);
    expect(r.totals).toEqual({ in: 5000, out: 1200, net: 3800, count: 7 });
    expect(r.incoming.map((x) => [x.reason, x.source, x.total, x.count])).toEqual([
      ['Payday', 'Bank', 3000, 2],
      ['Verkauf Fisch', 'Bar', 2000, 5],
    ]);
    expect(r.outgoing[0]).toMatchObject({ reason: 'Tankstelle', source: 'Bar', total: -1200 });
    expect(r.fraction[0]).toMatchObject({ reason: 'Einzahlung', total: 500 });
    expect(r.business).toEqual([]);
    for (const q of logQueries()) {
      expect(q.sql).toMatch(/`(date|dateTime)` >= NOW\(\) - INTERVAL \? HOUR/);
      expect(q.params).toContain(24);
      expect(q.params[0]).toBe(100);
      if (q.sql.includes('GROUP BY')) expect(q.sql).toContain('LIMIT ?');
    }
    const logEntry = adminLogs().at(-1)!;
    expect(String(logEntry.params[2])).toContain('hat den Geldfluss von Anna Muster(AnnaAcc, Charakter #100) der letzten 24 h abgerufen');
    expect(logEntry.params[4]).toBe(10);
  });

  it('unbekannter Charakter: Hinweis, kein Admin-Log', async () => {
    await call('laptop_support_moneyflow_load', 3, 555, 1);
    expect(texts(3)).toContain('Charakter nicht gefunden.');
    expect(adminLogs()).toHaveLength(0);
  });

  it('Top 10 serverweit nach Netto-Zuwachs, mit Zeitgrenze, LIMIT 10 und Admin-Log', async () => {
    await call('laptop_support_moneyflow_top', 3, 72);
    const d = data(3, 'moneyflowTop') as { hours: number; top: Row[] };
    expect(d.hours).toBe(72);
    expect(d.top).toEqual([{ characterId: 100, name: 'Anna Muster', account: 'AnnaAcc', net: 90000, gross: 95000, count: 12 }]);
    const q = logQueries().at(-1)!;
    expect(q.sql).toContain('WHERE `date` >= NOW() - INTERVAL ? HOUR');
    expect(q.params).toEqual([72, 10]);
    expect(String(adminLogs().at(-1)!.params[2])).toContain('Top-10 Geldzuwächse der letzten 72 h');
  });
});
