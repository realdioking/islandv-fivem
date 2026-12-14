import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * OPS2 2a (14.12.2026): Item-Fluss-Auswertung im Support-Laptop – Recht support.itemflow, Zeitraum, optionales Item,
 * Abfragen mit Zeitgrenze und LIMIT, Admin-Log je Abruf. Nachgebildete DB, kein Ingame-Test.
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
    if (sql.includes('WHERE c.`id` = ? LIMIT 1')) return params[0] === 100 ? rows([{ id: 100, firstname: 'Anna', lastname: 'Muster', account_id: 10, username: 'AnnaAcc' }]) : [];
    if (sql.includes('CONCAT(c.`firstname`')) return rows([{ id: 100, firstname: 'Anna', lastname: 'Muster', username: 'AnnaAcc' }]);
    if (sql.includes('FROM `log_itemsgiven` WHERE `givenCharacterName` = ?')) return rows([{ who: 'Bernd Bote', itemID: 5, total: 40, n: 2, last: '2026-12-14 10:00:00' }]);
    if (sql.includes('FROM `log_itemmove` WHERE `charID` = ?')) return rows([{ fromInventory: 2, toInventory: 0, iaID: 77, itemID: 5, total: 10, n: 1, last: '2026-12-14 11:00:00' }]);
    if (sql.includes('FROM `log_itemdelete` WHERE `characterID` = ?')) return rows([{ itemID: 5, iA: 300, isPlayer: 1, total: 2, n: 1, last: '2026-12-14 12:00:00' }]);
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let supporter: Ch;
let player: Ch;
let M: typeof import('../src/server/laptop/support-itemflow');
let E: typeof import('../src/server/core/events');

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const data = (src: number, what: string) => {
  const e = to(src, 'laptop_support_setData').filter((x) => x.args[0] === what).at(-1);
  return e ? (JSON.parse(String(e.args[1])) as Record<string, unknown>) : undefined;
};
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  M = await import('../src/server/laptop/support-itemflow');
  E = await import('../src/server/core/events');
  M.registerSupportItemflow();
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

describe('Item-Fluss', () => {
  it('ohne Teamlevel keine Abfrage und keine Daten', async () => {
    await call('laptop_support_itemflow_load', 1, 100, 24, 0);
    await call('laptop_support_itemflow_top', 1, 24);
    await call('laptop_support_itemflow_search', 1, 'Anna');
    expect(queried).toHaveLength(0);
    expect(to(1, 'laptop_support_setData')).toHaveLength(0);
  });

  it('Spieler-Auswertung mit Item-Filter: Zeitgrenze, LIMIT, Bezeichnungen, Admin-Log mit Ziel-Account', async () => {
    await call('laptop_support_itemflow_load', 3, 100, 72, 5);
    const r = data(3, 'itemflow') as unknown as import('../src/server/laptop/support-itemflow').ItemflowResult;
    expect(r.itemId).toBe(5);
    expect(r.received[0]).toMatchObject({ via: 'Bernd Bote', amount: 40, count: 2, last: '14.12.2026 10:00:00' });
    expect(r.moved[0]!.via).toBe('Kofferraum → Tasche (Kennung 77)');
    expect(r.removed[0]!.via).toBe('bei Charakter #300');
    const logs = queried.filter((q) => /FROM `log_item/.test(q.sql));
    expect(logs).toHaveLength(6);
    for (const q of logs) {
      expect(q.sql).toMatch(/INTERVAL \? HOUR AND `itemID` = \? GROUP BY/);
      expect(q.params.slice(-3)).toEqual([72, 5, M.ITEMFLOW_LIMITS.rows]);
    }
    expect(queried.find((q) => q.sql.includes('WHERE `givenCharacterName` = ?'))!.params[0]).toBe('Anna Muster');
    const adm = executed.filter((e) => e.sql.startsWith('INSERT INTO `log_admin`'));
    expect(adm).toHaveLength(1);
    expect(String(adm[0]!.params[2])).toContain('Item-Fluss von Anna Muster');
    expect(adm[0]!.params[4]).toBe(10);
  });

  it('ohne Item alle Items; ungültiger Zeitraum und unbekannter Charakter abgelehnt; Top und Suche', async () => {
    await call('laptop_support_itemflow_load', 3, 100, 24, 0);
    expect(queried.filter((q) => q.sql.includes('`itemID` = ?'))).toHaveLength(0);
    queried.length = 0;
    await call('laptop_support_itemflow_load', 3, 100, 5, 0);
    expect(queried).toHaveLength(0);
    await call('laptop_support_itemflow_load', 3, 999, 24, 0);
    expect(data(3, 'itemflow')).toBeDefined(); // nur der frühere Abruf
    await call('laptop_support_itemflow_top', 3, 168);
    expect(data(3, 'itemflowTop')).toMatchObject({ hours: 168, amountThreshold: 500, movesThreshold: 1000 });
    await call('laptop_support_itemflow_search', 3, 'Anna');
    expect(data(3, 'itemflowSearch')).toEqual([{ id: 100, name: 'Anna Muster', account: 'AnnaAcc' }]);
  });
});
