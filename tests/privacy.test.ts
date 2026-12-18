import { beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

(globalThis as Record<string, unknown>).GetConvar = (_n: string, fb: string) => fb;

/**
 * PRIVACY 18.12.2026: Datenauskunft und Löschauftrag (admin/privacy.ts) mit Fake-DB – Spaltenzuordnung, Schwärzung,
 * Reihenfolge der Löschung, Bann-Ausnahme, Protokolle bleiben, Serverstart-Lauf.
 */
const P = await import('../src/server/admin/privacy');

const SCHEMA: Record<string, string[]> = {
  account: ['id', 'username', 'password', 'code', 'discordID', 'banned', 'timeban', 'adminLevel', 'isInTeam'],
  characters: ['id', 'account_id', 'firstname', 'lastname', 'phoneNumber', 'marriedCharacterID', 'ownHouse'],
  character_inventory: ['character_id', 'item_ID', 'amount'],
  character_contacts: ['characterID', 'number', 'name'],
  warrants: ['id', 'target_character_id', 'issued_by_character_id'],
  account_warn: ['id', 'account_id', 'admin_account', 'reason'],
  log_money: ['id', 'characterID', 'amount'],
  house: ['id', 'ownerCharacterID', 'sold'],
  house_inventory: ['houseID', 'itemID'],
  vehicle_inventory: ['vehicle_ID', 'item_ID'],
  character_vehicles: ['id', 'ownerCharacterID', 'vehicleID', 'fractionID', 'businessID'],
  market_ads: ['id', 'character_id', 'account_id', 'phone_number'],
  web_session: ['id', 'account_id', 'expires_at'],
  discord_rules_accepted: ['discord_id', 'accepted_at'],
  privacy_erasure: ['id', 'account_id', 'status'],
};

interface State {
  banned: number;
  adminLevel: number;
  businessOwner: boolean;
  pending: Row[];
  missingErasure: boolean;
  bigTable: number;
}
let st: State;
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const queried: string[] = [];
const fake: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    queried.push(sql);
    const R = (rows: Row[]) => rows as T[];
    if (sql.includes('information_schema')) return R(Object.entries(SCHEMA).flatMap(([t, cols]) => cols.map((c) => ({ t, c }))));
    if (sql.includes('FROM `account` WHERE `id`')) return R([{ id: 7, username: 'Lena', discordID: '123456789012345678', banned: st.banned, timeban: null, adminLevel: st.adminLevel, isInTeam: 0 }]);
    if (sql.includes('FROM `characters` WHERE `account_id`')) return R([{ id: 11, firstname: 'Lena', lastname: 'Hoffmann', phoneNumber: 5551 }, { id: 12, firstname: 'Max', lastname: 'Hoffmann', phoneNumber: 0 }]);
    if (sql.includes('FROM `business_member`')) return R(st.businessOwner ? [{ cid: 11, name: 'Bean Machine' }] : []);
    if (sql.includes('FROM `character_vehicles` WHERE `ownerCharacterID`')) return R([{ id: 300 }]);
    if (sql.includes('FROM `character_vehicles` WHERE `id`')) return R([{ id: params[0], ownerCharacterID: 11, fractionID: null }]);
    if (sql.includes('FROM `house` WHERE `ownerCharacterID`')) return R([{ id: 40 }]);
    if (sql.includes('FROM `character_chats`')) return R([{ id: 9 }]);
    if (sql.includes('FROM `privacy_erasure` WHERE `status`') && sql.includes('ORDER BY')) return R(st.pending);
    if (sql.includes('FROM `privacy_erasure`')) {
      if (st.missingErasure) throw Object.assign(new Error('missing'), { code: 'ER_NO_SUCH_TABLE' });
      return R([]);
    }
    if (sql.includes('COUNT(*)')) return R([{ n: 2 }]);
    if (sql.startsWith('SELECT * FROM `account`')) return R([{ id: 7, username: 'Lena', password: 'geheim', code: '4711', discordID: '123456789012345678' }]);
    if (sql.startsWith('SELECT * FROM `character_inventory`')) return R(Array.from({ length: st.bigTable }, (_, i) => ({ character_id: 11, item_ID: i, amount: 1 })));
    if (sql.startsWith('SELECT * FROM `warrants`')) return R([{ id: 1, target_character_id: 11, issued_by_character_id: 99 }]);
    return R([]);
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: sql.startsWith('INSERT INTO `privacy_erasure`') ? (st.pending.length ? 0 : 1) : 1, insertId: 0 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fake);
  },
};

beforeEach(() => {
  st = { banned: 0, adminLevel: 0, businessOwner: false, pending: [], missingErasure: false, bigTable: 2 };
  executed.length = 0;
  queried.length = 0;
});

const schema = () => P.loadSchema(fake);
const idx = (re: RegExp) => executed.findIndex((e) => re.test(e.sql));

describe('Datenauskunft', () => {
  it('ordnet Spalten zu: Charakter, Beteiligter, Account, Nummer, Discord, Fahrzeug, Chat', async () => {
    const s = (await P.loadSubject(fake, 7))!;
    const r = { vehicles: [300], houses: [40], storages: [], chats: [9], posts: [], tickets: [], contracts: [] };
    const sqls = (t: string) => P.exportConditions(t, SCHEMA[t] ?? [], s, r).map((c) => c.sql);
    expect(sqls('warrants')).toEqual(['`target_character_id` IN (?, ?)', '`issued_by_character_id` IN (?, ?)']);
    expect(sqls('market_ads')).toEqual(['`character_id` IN (?, ?)', '`account_id` IN (?)', '`phone_number` IN (?, ?, ?)']);
    expect(sqls('discord_rules_accepted')).toEqual(['`discord_id` IN (?)']);
    expect(sqls('vehicle_inventory')).toEqual(['`vehicle_ID` IN (?)']);
    expect(sqls('house_inventory')).toEqual(['`houseID` IN (?)']);
    expect(sqls('character_vehicles')).toEqual(['`ownerCharacterID` IN (?, ?)', '`id` IN (?)']);
    expect(P.exportConditions('character_chats_msg', ['id', 'chatID', 'senderNumber'], s, r).map((c) => c.sql)).toEqual(['`senderNumber` IN (?, ?, ?)', '`chatID` IN (?)']);
    // Telefonnummern: gespeicherte Nummer + abgeleitete Nummer je Charakter
    expect(s.numbers).toContain(5551);
    expect(s.numbers.length).toBe(3);
  });

  it('schwärzt Passwort/Code, zählt Web-Sitzungen nur, kürzt große Tabellen', async () => {
    st.bigTable = P.EXPORT_ROW_LIMIT + 1;
    const d = (await P.exportAccountData(fake, 7, new Date('2026-12-18T10:00:00Z')))!;
    expect(d.account).toEqual({ id: 7, name: 'Lena' });
    expect(d.tabellen.account!.zeilen[0]).toMatchObject({ password: '<geschwärzt>', code: '<geschwärzt>', discordID: '123456789012345678' });
    expect(d.tabellen.web_session).toEqual({ zeilen: [], anzahl: 2 });
    expect(d.tabellen.character_inventory!.gekuerzt).toBe(true);
    expect(d.tabellen.character_inventory!.zeilen).toHaveLength(P.EXPORT_ROW_LIMIT);
    expect(d.tabellen.warrants!.zeilen).toHaveLength(1);
    expect(executed).toHaveLength(0);
  });
});

describe('Löschung', () => {
  it('Plan: Zähler, Blocker (Team, Business-Inhaber), offener Auftrag', async () => {
    const p = (await P.planErasure(fake, 7))!;
    expect(p.counts).toMatchObject({ vehicles: 1, houses: 1, chats: 1 });
    expect(p.blockers).toEqual([]);
    expect(p.keepAccount).toBe(false);
    st.adminLevel = 3;
    st.businessOwner = true;
    const b = (await P.planErasure(fake, 7))!;
    expect(b.blockers.join(' ')).toMatch(/Team/);
    expect(b.blockers.join(' ')).toMatch(/Bean Machine/);
  });

  it('Reihenfolge: Haus freigeben vor Charakteren, Fahrzeug mit Kofferraum, Besitzer-Spalten, Account zuletzt; Logs bleiben', async () => {
    const r = await P.eraseAccount(fake, 7, await schema());
    expect(r.keptAccount).toBe(false);
    const house = idx(/^UPDATE `house` SET `ownerCharacterID` = NULL/);
    const chars = idx(/^DELETE FROM `characters`/);
    const account = idx(/^DELETE FROM `account` WHERE/);
    expect(house).toBeGreaterThanOrEqual(0);
    expect(house).toBeLessThan(chars);
    expect(chars).toBeLessThan(account);
    expect(idx(/^DELETE FROM `house_inventory`/)).toBeLessThan(house);
    expect(idx(/^DELETE FROM `vehicle_inventory` WHERE `vehicle_ID` = \?/)).toBeGreaterThanOrEqual(0);
    expect(idx(/^DELETE FROM `character_chats_msg`/)).toBeGreaterThanOrEqual(0);
    const inv = executed.find((e) => e.sql.startsWith('DELETE FROM `character_inventory`'))!;
    expect(inv.params).toEqual([11, 12]);
    expect(executed.find((e) => e.sql.startsWith('DELETE FROM `market_ads`'))!.sql).toBe('DELETE FROM `market_ads` WHERE `character_id` IN (?, ?) OR `account_id` = ?');
    expect(idx(/`account_warn`/)).toBeGreaterThanOrEqual(0);
    expect(idx(/^DELETE FROM `discord_rules_accepted` WHERE `discord_id` = \?/)).toBeGreaterThanOrEqual(0);
    // nicht angefasst: Protokolle, Beteiligten-Einträge (Haftbefehl), der Auftrag selbst
    expect(executed.some((e) => /`log_money`|`warrants`|`privacy_erasure`/.test(e.sql))).toBe(false);
  });

  it('gebannt: Account und Verwarnungen bleiben, Charaktere und Inhalte gehen', async () => {
    st.banned = 1;
    const r = await P.eraseAccount(fake, 7, await schema());
    expect(r.keptAccount).toBe(true);
    expect(idx(/^DELETE FROM `account` WHERE/)).toBe(-1);
    expect(idx(/`account_warn`/)).toBe(-1);
    expect(idx(/^DELETE FROM `characters`/)).toBeGreaterThanOrEqual(0);
  });

  it('Blocker bei der Ausführung → Fehler (Transaktion rollt zurück)', async () => {
    st.businessOwner = true;
    await expect(P.eraseAccount(fake, 7, await schema())).rejects.toThrow(/blockiert/);
  });

  it('Auftrag: einmal offen, Verbindungsprüfung, fehlende Tabelle zählt als „kein Auftrag“', async () => {
    expect(await P.requestErasure(fake, 7, 1, 'Ticket #12')).toBe('ok');
    st.pending = [{ id: 1, account_id: 7 }];
    expect(await P.requestErasure(fake, 7, 1, 'Ticket #12')).toBe('exists');
    expect(await P.anyErasurePending(fake, [0])).toBe(false);
    st.missingErasure = true;
    expect(await P.anyErasurePending(fake, [7])).toBe(false);
  });

  it('Serverstart: ohne Sicherung nichts, mit Sicherung erledigt und vermerkt', async () => {
    st.pending = [{ id: 5, account_id: 7 }];
    expect(await P.runPendingErasures(fake, async () => null)).toBe(0);
    expect(executed).toHaveLength(0);
    expect(await P.runPendingErasures(fake, async () => 'backup.sql.gz')).toBe(1);
    const done = executed.find((e) => e.sql.startsWith("UPDATE `privacy_erasure` SET `status` = 'done'"))!;
    expect(done.params[2]).toBe(5);
    st.businessOwner = true;
    executed.length = 0;
    expect(await P.runPendingErasures(fake, async () => 'backup.sql.gz')).toBe(0);
    expect(executed.at(-1)!.sql).toBe('UPDATE `privacy_erasure` SET `result` = ? WHERE `id` = ?');
  });
});
