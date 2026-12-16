import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Phase 3: Spielerfenster im Support-Laptop – Daten, Rechte je Rang, Geld geben/nehmen, Teleport an Position, Knast. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const g = globalThis as Record<string, unknown>;
const coords = new Map<number, [number, number, number]>();
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (ped: number) => coords.get(ped) ?? [0, 0, 0],
  SetEntityCoords: (ped: number, x: number, y: number, z: number) => coords.set(ped, [x, y, z]),
  GetEntityHeading: () => 0,
  GetHashKey: () => 1,
  Player: () => ({ state: { set: () => undefined } }),
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  GetEntityHealth: () => 200,
  GetPedArmour: () => 0,
  SetEntityHealth: () => undefined,
  SetPedArmour: () => undefined,
  DropPlayer: () => undefined,
  source: 0,
});

const rights: { character_id: number; fraction_id: number; right_key: string }[] = [];
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.includes('SELECT 1 FROM `fraction_member_rights`'))
      return rights.filter((r) => r.character_id === params[0] && r.fraction_id === params[1] && r.right_key === params[2]).map(() => ({ 1: 1 })) as unknown as T[];
    if (sql.includes('FROM `fraction_member_rights`')) return rights.filter((r) => r.fraction_id === params[0]) as unknown as T[];
    if (sql.includes('FROM `characters` WHERE `account_id`')) return params[0] === 990 ? ([{ id: 9900, firstname: 'Off', lastname: 'Line', fractionID: 4, fracRank: 2 }] as unknown as T[]) : [];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.startsWith('INSERT INTO `fraction_member_rights`')) rights.push({ character_id: Number(params[0]), fraction_id: Number(params[1]), right_key: String(params[2]) });
    if (sql.startsWith('DELETE FROM `fraction_member_rights`')) {
      const i = rights.findIndex((r) => r.character_id === params[0] && r.right_key === params[1]);
      if (i >= 0) rights.splice(i, 1);
    }
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let W: typeof import('../src/server/laptop/members');
let MR: typeof import('../src/server/fraction/member-rights');
let lead: Ch;
let member: Ch;
const notes = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => String((JSON.parse(String(e.args[0])) as { text: string }).text));

/** Phase 3: Einzelrechte im Verwalten-Fenster – nur Leitung, nur niedrigere Ränge, nur Rechte der eigenen Fraktion. */
beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  W = await import('../src/server/laptop/members');
  MR = await import('../src/server/fraction/member-rights');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fractionId: number, fracRank: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { loaded: true, online: true, firstname: 'T' + src, lastname: 'Test', fractionId, fracRank, duty: true }); // Gesamtprüfung 13.12.2026: Verwaltung nur im Dienst
    chars.characters.set(p.accountId, c);
    return c;
  };
  lead = mk(1, 4, 10); // DMV-Leitung
  member = mk(2, 4, 1);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  rights.length = 0;
  lead.fractionId = 4;
  lead.fracRank = 10;
  member.fractionId = 4;
  member.fracRank = 1;
  lead.duty = true;
  lead.suspend = null;
});

describe('Einzelrechte (Fraktionsverwaltung)', () => {
  it('Fenster zeigt die Rechte der Fraktion; Ränge über der bisherigen Schwelle haben sie automatisch', async () => {
    const d = await W.memberWindow(lead, 20);
    if (typeof d === 'string') throw new Error(d);
    expect(d.editable).toBe(true);
    const keys = d.rights.map((r) => r.key);
    expect(keys.filter((k) => k.startsWith('dmv'))).toEqual(['dmvCar', 'dmvTruck', 'dmvBike', 'dmvBoat', 'dmvPlaneA', 'dmvPlaneB', 'dmvTransport', 'dmvHunting']);
    // FRAKRECHTE 16.12.2026: Verwaltungsrechte (laptop/management-rights.ts) gibt es in jeder Fraktion, F-Medic nicht im DMV
    expect(keys).toEqual(expect.arrayContaining(['memberInvite', 'memberKick', 'memberRank']));
    expect(keys).not.toContain('fmedic');
    expect(d.rights.find((r) => r.key === 'dmvCar')!.byRank).toBe(true);
    expect(d.rights.find((r) => r.key === 'dmvTruck')!.byRank).toBe(false);
  });
  it('Leitung vergibt LKW-Schein an Rang 1 → hasMemberRight; Entzug wirkt sofort', async () => {
    expect(await MR.hasMemberRight(member, 'dmvTruck')).toBe(false);
    expect(await W.setRight(lead.player, lead, 20, 'dmvTruck', true)).toBeNull();
    expect(await MR.hasMemberRight(member, 'dmvTruck')).toBe(true);
    expect(notes(2).at(-1)).toContain('LKW-Führerschein');
    expect(await W.setRight(lead.player, lead, 20, 'dmvTruck', false)).toBeNull();
    expect(await MR.hasMemberRight(member, 'dmvTruck')).toBe(false);
  });
  it('Gesamtprüfung 13.12.2026: außer Dienst oder suspendiert → keine Rechtevergabe (Ansehen bleibt)', async () => {
    lead.duty = false;
    expect(await W.setRight(lead.player, lead, 20, 'dmvTruck', true)).toBe('Du musst im Dienst sein, um die Fraktion zu verwalten!');
    expect(typeof (await W.memberWindow(lead, 20))).toBe('object');
    lead.duty = true;
    lead.suspend = new Date(2099, 0, 2, 3, 4);
    expect(await W.setRight(lead.player, lead, 20, 'dmvTruck', true)).toBe('Du bist bis 02.01.2099 03:04 Uhr suspendiert und kannst die Fraktion nicht verwalten!');
    expect(rights).toHaveLength(0);
  });
  it('abgelehnt: kein Leiter, sich selbst, gleicher Rang, fremde Fraktion, fremdes Recht', async () => {
    expect(await W.setRight(member.player, member, 10, 'dmvTruck', true)).toBe('Nur die Leitung (ab Rang 10) kann Rechte vergeben');
    expect(await W.setRight(lead.player, lead, 10, 'dmvTruck', true)).toBe('Du kannst dir selbst keine Rechte vergeben');
    member.fracRank = 10;
    expect(await W.setRight(lead.player, lead, 20, 'dmvTruck', true)).toBe('Nur für Mitglieder mit niedrigerem Rang');
    member.fracRank = 1;
    member.fractionId = 1;
    expect(await W.setRight(lead.player, lead, 20, 'dmvTruck', true)).toBe('Kein Mitglied deiner Fraktion');
    member.fractionId = 4;
    expect(await W.setRight(lead.player, lead, 20, 'weaponLicense', true)).toBe('Dieses Recht gibt es in deiner Fraktion nicht');
    expect(await W.setRight(lead.player, lead, 20, 'toString', true)).toBe('Dieses Recht gibt es in deiner Fraktion nicht');
    expect(executed.length).toBe(0);
  });
  it('offline-Mitglied wird über die DB gefunden', async () => {
    expect(await W.setRight(lead.player, lead, 990, 'dmvBoat', true)).toBeNull();
    expect(rights).toEqual([{ character_id: 9900, fraction_id: 4, right_key: 'dmvBoat' }]);
  });
  it('Gang-Lager: Rang 10 automatisch, darunter nur mit Recht; Cache folgt Vergabe und Fraktionswechsel', async () => {
    await MR.loadMemberRights(fakeDb);
    const gangLead = { characterId: 500, fractionId: 12, fracRank: 10 };
    const gangMember = { characterId: 501, fractionId: 12, fracRank: 3 };
    expect(MR.memberRight(gangLead, 'storageTake')).toBe(true);
    expect(MR.memberRight(gangMember, 'storageTake')).toBe(false);
    await MR.setMemberRight(12, 501, 'storageTake', true, 500);
    expect(MR.memberRight(gangMember, 'storageTake')).toBe(true);
    expect(MR.memberRight({ ...gangMember, fractionId: 13 }, 'storageTake')).toBe(false); // andere Gang zählt nicht
    expect(MR.memberRight({ characterId: 501, fractionId: 2, fracRank: 3 }, 'storageTake')).toBe(false); // keine Gang
    await MR.setMemberRight(12, 501, 'storageTake', false, 500);
    expect(MR.memberRight(gangMember, 'storageTake')).toBe(false);
    MR.resetMemberRightsCache();
  });
});
