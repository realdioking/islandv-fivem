import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * ECO2 (14.12.2026): Kontoauszug aus log_money (economy/bank-statement.ts) – nur eigene Daten, Filter, Keyset-Seiten,
 * Zeitraum ≤ Aufbewahrung, Texte ohne Accountnamen, Ort (Handy/Geldautomat), Event.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<string, number[]>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: () => 'Anzeige',
  GetPlayerPing: () => 30,
  GetEntityCoords: (ped: number) => coords.get(String(ped)) ?? [0, 0, 0],
  GetPlayerRoutingBucket: () => 0,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const queries: { sql: string; params: readonly SqlParam[] }[] = [];
let rows: Row[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    queries.push({ sql, params });
    return rows as T[];
  },
  async execute() {
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
let S: typeof import('../src/server/economy/bank-statement');
let settings: typeof import('../src/server/core/server-settings');
let atm: typeof import('../src/server/economy/atm');
let a: Ch;
let b: Ch;
const fire = async (src: number, name: string, ...args: unknown[]) => {
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
  await new Promise((r) => setTimeout(r, 0));
};
const row = (id: number, ts: number, amount: number, text: string, bank = 1) => ({ id, ts, amount, text, bank });

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  (await import('../src/server/inventory/catalog')).setItemCatalog([{ itemID: 4, name: 'Smartphone', weight: 0.2 }]);
  S = await import('../src/server/economy/bank-statement');
  settings = await import('../src/server/core/server-settings');
  atm = await import('../src/server/economy/atm');
  S.registerBankStatement();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = 'Acc' + src;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 'Anna');
  b = mk(2, 'Ben');
});
beforeEach(() => {
  queries.length = 0;
  emitted.length = 0;
  rows = [];
  settings.resetSettingValues();
  a.inv.removeItems();
  atm.setAtms([{ id: 1, name: 'ATM', x: 100, y: 0, z: 0 }]);
  coords.set('1', [0, 0, 0]);
});

describe('Abfrage', () => {
  it('nur eigene Charakter-ID, Zeitraum, Filter, Keyset und Seitengröße + 1', () => {
    const q = S.statementQuery(100, { dir: 'out', kind: 'bank', cursor: { ts: 1_700_000_000, id: 55 }, days: 30, limit: 25 });
    expect(q.sql).toContain('WHERE `characterID` = ? AND `date` >= NOW() - INTERVAL ? DAY AND `amount` < 0 AND `isBankTransaction` = ?');
    expect(q.sql).toContain('(`date` < FROM_UNIXTIME(?) OR (`date` = FROM_UNIXTIME(?) AND `id` < ?))');
    expect(q.sql).toContain('ORDER BY `date` DESC, `id` DESC LIMIT ?');
    expect(q.params).toEqual([100, 30, 1, 1_700_000_000, 1_700_000_000, 55, 26]);
    const all = S.statementQuery(7, { dir: 'in', kind: 'all', cursor: null, days: 7, limit: 25 });
    expect(all.sql).toContain('`amount` > 0');
    expect(all.sql).not.toContain('isBankTransaction` = ?');
    expect(all.params).toEqual([7, 7, 26]);
  });

  it('Cursor und Filterwerte streng geprüft', () => {
    expect(S.parseCursor('1700000000:42')).toEqual({ ts: 1_700_000_000, id: 42 });
    for (const bad of ['', 'x', '1:0', '0:1', '1700000000:42;DROP', '-1:5', '1.5:2']) expect(S.parseCursor(bad)).toBeNull();
    expect(S.toDir('in')).toBe('in');
    expect(S.toDir('sonstwas')).toBe('all');
    expect(S.toKind('cash')).toBe('cash');
    expect(S.toKind("bank' OR 1=1")).toBe('bank');
  });

  it('Zeitraum: 30 Tage, aber nie länger als die Aufbewahrung von log_money', async () => {
    expect(S.statementDays()).toBe(30);
    await settings.setSetting(fakeDb, 'logs.supportDays', 7, 1);
    expect(S.statementDays()).toBe(7);
    await settings.setSetting(fakeDb, 'logs.supportDays', 90, 1);
    expect(S.statementDays()).toBe(30);
  });

  it('Texte: eigener Vorsatz weg, fremde Accountnamen ausgeblendet, Klammern mit Leerzeichen bleiben', () => {
    expect(S.statementText('Anna Test(Acc1)Bargeld vom Konto abgehoben', 'Anna Test(Acc1)')).toBe('Bargeld vom Konto abgehoben');
    expect(S.statementText('Geld an Ben Test(Acc2) gegeben!', 'Anna Test(Acc1)')).toBe('Geld an Ben Test gegeben!');
    expect(S.statementText('Vermietung Faggio LS 1 (2 h)', 'x')).toBe('Vermietung Faggio LS 1 (2 h)');
    expect(S.statementText('Businessgründung (Erstattung)', 'x')).toBe('Businessgründung (Erstattung)');
  });
});

describe('Seiten', () => {
  it('liefert 25 Einträge und den Cursor der letzten Zeile, wenn es mehr gibt', async () => {
    rows = Array.from({ length: 26 }, (_, i) => row(1000 - i, 1_700_000_000 - i * 60, i % 2 ? 10 : -5, `Anna Test(Acc1)Buchung ${i}`));
    const page = await S.loadStatement(fakeDb, a, 'all', 'bank', '');
    expect(page.items).toHaveLength(25);
    expect(page.items[0]).toMatchObject({ id: 1000, title: 'Buchung 0', amount: -5, bank: true });
    expect(page.next).toBe(`${1_700_000_000 - 24 * 60}:976`);
    expect(page.more).toBe(false);
    expect(queries[0]!.params[0]).toBe(a.characterId);
    rows = [row(975, 1_699_990_000, 3, 'Rest')];
    const next = await S.loadStatement(fakeDb, a, 'all', 'bank', page.next!);
    expect(next).toMatchObject({ more: true, next: null });
    expect(queries[1]!.params.slice(-4)).toEqual([1_700_000_000 - 24 * 60, 1_700_000_000 - 24 * 60, 976, 26]);
  });

  it('Event: Charakter-ID kommt vom Server, Ort wird geprüft (Handy bzw. Geldautomat)', async () => {
    rows = [row(1, 1_700_000_000, 50, 'Gehalt')];
    await fire(1, 'bank_statement', 'phone', 'all', 'bank', '');
    expect(queries).toHaveLength(0); // kein Handy
    a.inv.addItem(4, 1);
    await fire(1, 'bank_statement', 'phone', 'in', 'cash', '');
    expect(queries.at(-1)!.params[0]).toBe(a.characterId);
    const res = emitted.filter((e) => e.target === 1 && e.name === 'bank_statementResult').at(-1)!;
    expect(res.args[0]).toBe('phone');
    expect(JSON.parse(String(res.args[1]))).toMatchObject({ dir: 'in', kind: 'cash', items: [{ title: 'Gehalt', amount: 50 }] });
    queries.length = 0;
    await fire(1, 'bank_statement', 'atm', 'all', 'bank', '');
    expect(queries).toHaveLength(0); // nicht am Automaten
    coords.set('1', [100, 1, 0]);
    await fire(1, 'bank_statement', 'atm', 'all', 'bank', '');
    expect(queries).toHaveLength(1);
    expect(emitted.filter((e) => e.target === 1 && e.name === 'bank_statementResult').at(-1)!.args[0]).toBe('atm');
    // fremde Daten sind nicht anforderbar: kein Argument trägt eine Charakter-ID
    expect(queries[0]!.params[0]).not.toBe(b.characterId);
  });
});
