import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** ACPEDIT 18.12.2026: Web-ACP-Verwaltung – Rechte je Aktion, Zielschutz, Offline-Buchungen, Prüfungen. */
const g = globalThis as Record<string, unknown>;
Object.assign(g, { on: () => undefined, onNet: () => undefined, emitNet: () => undefined, GetConvar: (_n: string, fb: string) => fb, GetPlayerName: () => 'x', source: 0 });

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const adminLevels: Record<number, number> = { 1: 8, 2: 3, 5: 5, 10: 0, 11: 6 };
const charsDb: Record<number, Row> = {
  100: { id: 100, account_id: 10, firstname: 'Max', lastname: 'Muster', level: 3, exp: 1, fractionID: 0, fracRank: 0, moneyHand: 500, moneyBank: 1000 },
};
let bizNames: Record<number, string> = {};

const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
    const out = (x: unknown[]) => x as T[];
    if (sql.startsWith('SELECT `adminLevel` FROM `account` WHERE `id` = ?')) return out([{ adminLevel: adminLevels[Number(p[0])] ?? 0 }]);
    if (sql.startsWith('SELECT `id`, `username` FROM `account` WHERE `id` = ?')) return out(Number(p[0]) in adminLevels ? [{ id: p[0], username: `acc${String(p[0])}` }] : []);
    if (sql.startsWith('SELECT `id`, `account_id`, `firstname`, `lastname`, `level`, `exp`, `fractionID`, `fracRank` FROM `characters` WHERE `id` = ? AND `account_id` = ?')) {
      const c = charsDb[Number(p[0])];
      return out(c && Number(c.account_id) === Number(p[1]) ? [c] : []);
    }
    if (sql.startsWith('SELECT `moneyBank` AS `v`') || sql.startsWith('SELECT `moneyHand` AS `v`')) {
      const c = charsDb[Number(p[0])]!;
      return out([{ v: sql.includes('moneyBank') ? c.moneyBank : c.moneyHand }]);
    }
    if (sql.startsWith('SELECT `id`, `name`, `money` FROM `business` WHERE `id` = ?')) return out(bizNames[Number(p[0])] ? [{ id: p[0], name: bizNames[Number(p[0])], money: 50 }] : []);
    if (sql.startsWith('SELECT `id` FROM `business` WHERE LOWER(`name`)')) return out(Object.entries(bizNames).some(([id, n]) => n.toLowerCase() === String(p[0]).toLowerCase() && Number(id) !== Number(p[1])) ? [{ id: 1 }] : []);
    if (sql.includes('FROM `character_vehicles` cv')) return out(Number(p[0]) === 77 ? [{ id: 77, numberPlate: 'IV 1', inGarage: 1, km: 10, fractionID: 0, businessID: 0, ownerCharacterID: 100, model: 'Asea', firstname: 'Max', lastname: 'Muster', account_id: 10 }] : []);
    return out([]);
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.startsWith('UPDATE `characters` SET `moneyBank` = ROUND(`moneyBank` + ?, 4)')) {
      const c = charsDb[Number(params[1])]!;
      if (Number(c.moneyBank) + Number(params[0]) < 0) return { affectedRows: 0, insertId: 0 };
      c.moneyBank = Number(c.moneyBank) + Number(params[0]);
    }
    if (sql.startsWith('UPDATE `business` SET `name`')) bizNames[Number(params[1])] = String(params[0]);
    return { affectedRows: 1, insertId: 0 };
  },
  async transaction(fn) {
    return fn(fakeDb);
  },
};

type Actor = import('../src/server/admin/actor').AdminActor;
const actor = (accountId: number, rank: number): Actor => ({ accountId, name: `acc${accountId}`, adminLevel: rank, subject: { rankId: rank, roles: [] }, player: null });
const chef = actor(1, 8);
const supporter = actor(2, 3);
const admin = actor(5, 5);

let M: typeof import('../src/server/acp/manage');
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  M = await import('../src/server/acp/manage');
});
beforeEach(() => {
  executed.length = 0;
  charsDb[100]!.moneyBank = 1000;
  bizNames = { 3: 'Autohaus', 4: 'Tankstelle' };
});

describe('Web-ACP Verwaltung', () => {
  it('Rechte je Aktion: Supporter darf ansehen, aber kein Geld buchen; Rechte stehen unter /rechte', async () => {
    const r = M.manageRights(supporter);
    expect(r.playerView).toBe(true);
    expect(r.playerMoney).toBe(false);
    expect(M.manageRights(chef).vehicleDelete).toBe(true);
    expect(await M.playerAction(supporter, { targetAccountId: 10, action: 'money', characterId: 100, kind: 'bank', amount: 5, reason: 'Test' })).toEqual({ ok: false, error: 'Dazu fehlt dir das Recht.' });
    const { allRights } = await import('../src/server/core/rights');
    expect(allRights().filter((d) => d.category === 'Web-ACP Verwaltung').map((d) => d.key)).toContain('acp.playerMoney');
  });

  it('Zielschutz: kein Eingriff gegen gleich- oder höherrangige Teammitglieder', async () => {
    const r = await M.playerAction(admin, { targetAccountId: 11, action: 'warn', reason: 'Test Grund' });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining('höherrangiges') });
    expect(executed).toHaveLength(0);
  });

  it('Geld offline: Buchung in der DB, nie unter 0; Grund und Betrag Pflicht; Admin-Log', async () => {
    expect(await M.playerAction(chef, { targetAccountId: 10, action: 'money', characterId: 100, kind: 'bank', amount: 0, reason: 'x' })).toMatchObject({ ok: false });
    expect(await M.playerAction(chef, { targetAccountId: 10, action: 'money', characterId: 100, kind: 'bank', amount: -5000, reason: 'Rückbuchung' })).toMatchObject({ ok: false, error: 'Konto würde negativ.' });
    const r = await M.playerAction(chef, { targetAccountId: 10, action: 'money', characterId: 100, kind: 'bank', amount: 2500, reason: 'Erstattung Bug' });
    expect(r).toMatchObject({ ok: true, text: expect.stringContaining('3.500') });
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `log_admin`') && String(e.params.join(' ')).includes('Erstattung Bug'))).toBe(true);
  });

  it('Charakter muss zum Account gehören; Lizenzen nur aus der Liste', async () => {
    expect(await M.playerAction(chef, { targetAccountId: 2, action: 'level', characterId: 100, level: 5 })).toMatchObject({ ok: false, error: 'Charakter nicht gefunden.' });
    expect(await M.playerAction(chef, { targetAccountId: 10, action: 'license', characterId: 100, license: 'adminLevel', value: true })).toMatchObject({ ok: false, error: 'Unbekannte Lizenz.' });
    expect(await M.playerAction(chef, { targetAccountId: 10, action: 'license', characterId: 100, license: 'weapon', value: true })).toMatchObject({ ok: true });
    expect(executed.find((e) => e.sql.startsWith('UPDATE `characters` SET `weapon` = ?'))?.params).toEqual([1, 100]);
  });

  it('Business umbenennen: 3–32 Zeichen, eindeutig', async () => {
    expect(await M.businessAction(chef, { businessId: 3, action: 'rename', name: 'ab' })).toMatchObject({ ok: false });
    expect(await M.businessAction(chef, { businessId: 3, action: 'rename', name: 'tankstelle' })).toMatchObject({ ok: false, error: 'Diesen Namen gibt es schon.' });
    expect(await M.businessAction(chef, { businessId: 3, action: 'rename', name: 'Autohaus Süd' })).toMatchObject({ ok: true });
    expect(bizNames[3]).toBe('Autohaus Süd');
    expect(await M.businessAction(supporter, { businessId: 3, action: 'rename', name: 'Egal' })).toMatchObject({ ok: false, error: 'Dazu fehlt dir das Recht.' });
  });

  it('Fahrzeug löschen nur mit Grund und Bestätigung', async () => {
    expect(await M.vehicleAction(chef, { vehicleId: 77, action: 'delete', reason: 'Bugfahrzeug' })).toMatchObject({ ok: false, error: 'Bitte das Löschen bestätigen.' });
    expect(executed.some((e) => e.sql.startsWith('DELETE'))).toBe(false);
    expect(await M.vehicleAction(admin, { vehicleId: 77, action: 'delete', reason: 'Bugfahrzeug', confirm: true })).toMatchObject({ ok: false, error: 'Dazu fehlt dir das Recht.' });
  });
});
