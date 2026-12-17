import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Phase 1c: benannte Rechte, Rechte-Panel, Zusatzrollen, Verwarnungen, Zeitbann, strukturiertes Admin-Log. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const kicked: { src: string; reason: string }[] = [];
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [11.111, 22.222, 33.333],
  DropPlayer: (src: string, reason: string) => kicked.push({ src, reason }),
  Player: () => ({ state: { set: () => undefined } }),
  SetPlayerRoutingBucket: () => undefined,
  GetPlayerRoutingBucket: () => 0,
  source: 0,
});

/* ---------- kleine In-Memory-DB ---------- */
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
/** RIGHTS 14.12.2026: Mindestrang je Recht (admin_right_min_rank) */
const minRankRows = new Map<string, number>();
const roles: { account_id: number; role: string }[] = [];
const warns: { id: number; account_id: number; admin_account: number; reason: string; created_at: Date; revoked_at: Date | null }[] = [];
const accounts: Record<number, { warns: number; timeban: string | null; teamver: number; frakver: number; username: string }> = {};
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.includes('FROM `admin_right_min_rank`')) return [...minRankRows].map(([right_key, min_rank]) => ({ right_key, min_rank })) as unknown as T[];
    if (sql.includes('FROM `account_roles` WHERE')) return roles.filter((r) => r.account_id === p[0]) as unknown as T[];
    if (sql.includes('GROUP_CONCAT')) {
      return Object.entries(accounts)
        .map(([id, a]) => ({ id: Number(id), username: a.username, teamver: a.teamver, frakver: a.frakver, roles: roles.filter((r) => r.account_id === Number(id)).map((r) => r.role).join(',') || null }))
        .filter((a) => a.teamver || a.frakver || a.roles) as unknown as T[];
    }
    if (sql.startsWith('SELECT COUNT(*) AS `n` FROM `account_warn`')) return [{ n: warns.filter((w) => w.account_id === p[0] && !w.revoked_at).length }] as unknown as T[];
    if (sql.startsWith('SELECT `account_id`, `reason` FROM `account_warn`')) return warns.filter((w) => w.id === p[0] && !w.revoked_at) as unknown as T[];
    if (sql.includes('FROM `account_warn` w')) return warns.filter((w) => w.account_id === p[0]).map((w) => ({ ...w, admin: 'Chef' })) as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.startsWith('INSERT INTO `admin_right_min_rank`')) minRankRows.set(String(params[0]), Number(params[1]));
    if (sql.startsWith('DELETE FROM `admin_right_min_rank` WHERE `right_key` = ?')) minRankRows.delete(String(params[0]));
    if (sql.startsWith('INSERT IGNORE INTO `account_roles`')) roles.push({ account_id: Number(params[0]), role: String(params[1]) });
    if (sql.startsWith('DELETE FROM `account_roles`')) roles.splice(roles.findIndex((r) => r.account_id === params[0] && r.role === params[1]), 1);
    if (sql.startsWith('INSERT INTO `account_warn`')) warns.push({ id: warns.length + 1, account_id: Number(params[0]), admin_account: Number(params[1]), reason: String(params[2]), created_at: new Date(), revoked_at: null });
    if (sql.startsWith('UPDATE `account_warn` SET `revoked_at`')) warns.find((w) => w.id === params[1])!.revoked_at = new Date();
    if (sql.startsWith('UPDATE `account` SET `warns`')) accounts[Number(params[1])]!.warns = Number(params[0]);
    if (sql.startsWith('UPDATE `account` SET `timeban`')) accounts[Number(params[1])]!.timeban = String(params[0]);
    if (sql.startsWith('UPDATE `account` SET `teamver`')) accounts[Number(params[1])]!.teamver = Number(params[0]);
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let rights: typeof import('../src/server/core/rights');
let perm: typeof import('../src/server/core/permissions');
let registry: typeof import('../src/server/chat/registry');
let accountsMod: typeof import('../src/server/auth/accounts');
let owner: Ch;
let mod: Ch;
let target: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const fire = async (name: string, src: number, ...args: unknown[]) => {
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
};
const run = async (c: Ch, message: string) => {
  const words = message.split(' ');
  await registry.commandHandler(words[0]!)!({ p: c.player, c, message, words, check: message.toLowerCase().split(' ') });
};
const logRows = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `log_admin`'));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  rights = await import('../src/server/core/rights');
  perm = await import('../src/server/core/permissions');
  registry = await import('../src/server/chat/registry');
  accountsMod = await import('../src/server/auth/accounts');
  (await import('../src/server/admin/rights-panel')).registerRightsPanel();
  (await import('../src/server/admin/commands/warn')).registerWarnCommands();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string, last: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = first;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.loaded = true;
    c.online = true;
    c.firstname = first;
    c.lastname = last;
    chars.characters.set(p.accountId, c);
    accounts[p.accountId] = { warns: 0, timeban: null, teamver: 0, frakver: 0, username: first };
    return c;
  };
  owner = mk(1, 'Pia', 'Leiter');
  mod = mk(2, 'Mo', 'Derator');
  target = mk(3, 'Tim', 'Ziel');
  perm.setAdminLevel(owner.player, 8);
  perm.setAdminLevel(mod.player, 4);
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
});

describe('Rechte-Kern', () => {
  it('Standard entspricht der bisherigen Rangschwelle, Rang 8 darf immer, Rang 0 nie', () => {
    const k = rights.defineRight({ key: 'test.ab5', label: 'Test', category: 'Test', minRank: 5 });
    expect([0, 1, 4, 5, 7, 8].map((r) => rights.rankAllowed(k, r))).toEqual([false, false, false, true, true, true]);
    const only7 = rights.defineRight({ key: 'test.only7', label: 'Test', category: 'Test', minRank: 7, defaultRanks: [7] });
    expect([6, 7, 8].map((r) => rights.rankAllowed(only7, r))).toEqual([false, true, true]);
  });

  it('gleicher Schlüssel mit anderem Standard ist ein Fehler', () => {
    expect(() => rights.defineRight({ key: 'test.ab5', label: 'x', category: 'Test', minRank: 3 })).toThrow(/doppelt/);
  });

  it('RIGHTS: Mindestrang vererbt nach oben, speichert nur Abweichungen, „niemand“ = nur Rang 8', async () => {
    await rights.setMinRank(fakeDb, 'test.ab5', 3, 10);
    expect(minRankRows.get('test.ab5')).toBe(3);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((r) => rights.rankAllowed('test.ab5', r))).toEqual([false, false, true, true, true, true, true, true]);
    expect(rights.minRankOf('test.ab5')).toBe(3);
    await rights.setMinRank(fakeDb, 'test.ab5', rights.NOBODY_RANK);
    expect([1, 7, 8].map((r) => rights.rankAllowed('test.ab5', r))).toEqual([false, false, true]);
    await rights.setMinRank(fakeDb, 'test.ab5', 5); // = Standard → Zeile entfernt
    expect(minRankRows.has('test.ab5')).toBe(false);
    expect([4, 5].map((r) => rights.rankAllowed('test.ab5', r))).toEqual([false, true]);
    await expect(rights.setMinRank(fakeDb, 'test.ab5', 0)).rejects.toThrow();
    await expect(rights.setMinRank(fakeDb, 'test.ab5', 9)).rejects.toThrow();
    await expect(rights.setMinRank(fakeDb, 'test.gibtsnicht', 3)).rejects.toThrow();
  });

  it('RIGHTS: defaultRanks zählt als Mindestrang (niedrigster Rang), laden ignoriert ungültige Werte', async () => {
    expect(rights.minRankOf('test.only7')).toBe(7);
    minRankRows.set('test.ab5', 2);
    minRankRows.set('test.only7', 42);
    await rights.loadRankRights(fakeDb);
    expect(rights.minRankOf('test.ab5')).toBe(2);
    expect(rights.minRankOf('test.only7')).toBe(7);
    minRankRows.clear();
    await rights.loadRankRights(fakeDb);
    expect(rights.minRankOf('test.ab5')).toBe(5);
  });

  it('Zusatzrolle gibt das Recht unabhängig vom Rang', () => {
    const k = rights.defineRight({ key: 'test.event', label: 'Event', category: 'Test', minRank: 6, roles: ['eventver'] });
    expect(rights.can(target.player, k)).toBe(false);
    target.player.data.set('roles', ['eventver']);
    expect(rights.can(target.player, k)).toBe(true);
    target.player.data.set('roles', []);
  });
});

describe('Rechte-Panel (/rechte)', () => {
  it('nur der Projektleiter öffnet das Panel', async () => {
    await run(mod, '/rechte');
    expect(to(2, 'window_show')).toHaveLength(0);
    await run(owner, '/rechte');
    const data = JSON.parse(String(to(1, 'window_show')[0]!.args[1]));
    expect(data.ranks).toHaveLength(7);
    expect(data.nobodyRank).toBe(8);
    expect(data.rights.find((r: { key: string }) => r.key === 'moderation.warn')).toMatchObject({ minRank: 3, defaultMinRank: 3 });
  });

  it('RIGHTS: Mindestrang setzen wirkt sofort für diesen und alle höheren Ränge, wird geloggt; Rang 4 kann es nicht', async () => {
    await fire('rights_setMinRank', 2, 'moderation.tban', 2);
    expect(rights.rankAllowed('moderation.tban', 2)).toBe(false);
    await fire('rights_setMinRank', 1, 'moderation.tban', 2);
    expect([1, 2, 3, 4, 7].map((r) => rights.rankAllowed('moderation.tban', r))).toEqual([false, true, true, true, true]);
    expect(logRows().at(-1)!.params[2]).toMatch(/Zeitbann.*von ab Moderator \(Stufe 3\) auf ab Einreisebeamter \(Stufe 1\)/); // ADMINLEITER: Stufen
    expect(to(1, 'rights_setData')).toHaveLength(1);
    // die Befehlsprüfung (chat/registry canUse → can) nutzt dasselbe Modell
    perm.setAdminLevel(target.player, 3);
    expect(rights.can(target.player, 'moderation.tban')).toBe(true);
    perm.setAdminLevel(target.player, 0);
    await fire('rights_reset', 1, 'moderation.tban');
    expect(rights.rankAllowed('moderation.tban', 2)).toBe(false);
    expect(rights.minRankOf('moderation.tban')).toBe(4);
  });

  it('RIGHTS: „niemand“ und Kategorie zurücksetzen; ungültige Ränge verworfen', async () => {
    await fire('rights_setMinRank', 1, 'moderation.warn', 8);
    expect(rights.rankAllowed('moderation.warn', 7)).toBe(false);
    expect(rights.can(owner.player, 'moderation.warn')).toBe(true);
    expect(logRows().at(-1)!.params[2]).toMatch(/niemand \(nur Projektleiter\)/);
    await fire('rights_setMinRank', 1, 'moderation.warns', 9); // Validierung im Event (1–8)
    expect(rights.minRankOf('moderation.warns')).toBe(3);
    await fire('rights_setMinRank', 1, 'moderation.warns', 6);
    await fire('rights_resetCategory', 1, 'Moderation');
    expect([rights.minRankOf('moderation.warn'), rights.minRankOf('moderation.warns')]).toEqual([3, 3]);
    expect(minRankRows.size).toBe(0);
  });

  it('Zusatzrolle vergeben/entziehen: Online-Spieler sofort, Teamverwaltung in der bestehenden Spalte', async () => {
    await fire('rights_role', 1, 'Tim Ziel', 'eventver', true);
    expect(roles).toContainEqual({ account_id: 30, role: 'eventver' });
    expect(rights.hasRole(target.player, 'eventver')).toBe(true);
    await fire('rights_role', 1, 'Tim Ziel', 'teamver', true);
    expect(accounts[30]!.teamver).toBe(1);
    expect(perm.isTeamVer(target.player)).toBe(true);
    const data = JSON.parse(String(to(1, 'rights_setData').at(-1)!.args[0]));
    expect(data.holders).toContainEqual({ accountId: 30, username: 'Tim', roles: ['teamver', 'eventver'] });
    await fire('rights_role', 1, 'Tim Ziel', 'eventver', false);
    expect(rights.hasRole(target.player, 'eventver')).toBe(false);
    await fire('rights_role', 2, 'Tim Ziel', 'gamedesign', true);
    expect(roles).toHaveLength(0);
  });
});

describe('Verwarnungen und Zeitbann', () => {
  it('/warn speichert, zählt und informiert; strukturiertes Log mit Ziel, Rang und Ort', async () => {
    await run(mod, '/warn Tim Ziel Beleidigung im OOC');
    expect(warns[0]).toMatchObject({ account_id: 30, admin_account: 20, reason: 'Beleidigung im OOC' });
    expect(accounts[30]!.warns).toBe(1);
    expect(notes(3).at(-1)).toMatch(/verwarnt.*Beleidigung im OOC/);
    const [acc, type, , rank, targetAcc, x, , , , before, after] = logRows().at(-1)!.params;
    expect([acc, type, rank, targetAcc, x, before, after]).toEqual([20, 'Verwarnung', 4, 30, 11.11, '0', '1']);
  });

  it('ohne Recht keine Verwarnung; /unwarn nimmt zurück und zählt neu', async () => {
    await run(target, '/warn Mo Derator Test');
    expect(warns).toHaveLength(1);
    await run(mod, '/unwarn 1');
    expect(warns[0]!.revoked_at).not.toBeNull();
    expect(accounts[30]!.warns).toBe(0);
  });

  it('/tban setzt das Ablaufdatum, kickt nach 10 s, Login lehnt bis zum Ablauf ab', async () => {
    await run(mod, '/tban Tim Ziel 0 Test');
    expect(accounts[30]!.timeban).toBeNull();
    await run(mod, '/tban Tim Ziel 24 Cheaten');
    const until = accounts[30]!.timeban!;
    expect(accountsMod.evaluateBan({ banned: false, timeban: until }).banned).toBe(true);
    expect(accountsMod.evaluateBan({ banned: false, timeban: until }, new Date(Date.now() + 25 * 3_600_000)).banned).toBe(false);
    vi.advanceTimersByTime(10_000);
    expect(kicked.at(-1)!.reason).toMatch(/Du hast noch einen Bann! Ablauf:/);
  });
});
