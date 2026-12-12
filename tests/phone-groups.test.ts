import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Phase 3 Gruppenchats: Rollen, Hinzufügen/Entfernen, Admin, Übertragen, Verlassen mit Nachfolge, Nachrichten. */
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

type Ch = import('../src/server/character/character').Character;
let GR: typeof import('../src/server/phone/groups');
let owner: Ch;
let admin: Ch;
let member: Ch;
let other: Ch;
let ids = 0;
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.includes('FROM `characters` WHERE `phoneNumber`') && params[0] === 9999) return [{ id: 777 }] as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: ++ids };
  },
};
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([{ itemID: 4, name: 'Handy', weight: 0.2 }]);
  GR = await import('../src/server/phone/groups');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, phone: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { loaded: true, online: true, phoneNumber: phone });
    c.inv.addItem(4);
    chars.characters.set(p.accountId, c);
    return c;
  };
  owner = mk(1, 1111);
  admin = mk(2, 2222);
  member = mk(3, 3333);
  other = mk(4, 4444);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  GR.resetGroups();
});

const setup = async () => {
  const r = await GR.createGroup(owner, ' Crew <3 ', [2222, 3333, 1111, 5555]);
  if ('error' in r) throw new Error(r.error);
  const g = r.group;
  await GR.setAdmin(owner, g.id, admin.characterId, true);
  return g;
};

describe('Handy-Gruppen', () => {
  it('Anlegen: Ersteller ist Main-Admin, Nummern werden Mitglieder (unbekannte nicht), Name bereinigt', async () => {
    const g = await setup();
    expect(g.name).toBe('Crew 3');
    expect(g.members.get(owner.characterId)!.role).toBe(GR.ROLE.owner);
    expect(g.members.get(admin.characterId)!.role).toBe(GR.ROLE.admin);
    expect(g.members.get(member.characterId)!.role).toBe(GR.ROLE.member);
    expect(g.members.size).toBe(3);
    expect(GR.groupList(member)[0]).toMatchObject({ name: 'Crew 3', role: 0, members: 3 });
  });
  it('Hinzufügen: nur Admins; offline-Nummer aus der Datenbank; keine Doppelten', async () => {
    const g = await setup();
    expect(await GR.addMember(member, g.id, 4444)).toBe('Nur Admins können Mitglieder hinzufügen.');
    expect(await GR.addMember(admin, g.id, 4444)).toBeNull();
    expect(await GR.addMember(admin, g.id, 4444)).toBe('Die Person ist schon in der Gruppe.');
    expect(await GR.addMember(admin, g.id, 9999)).toBeNull(); // offline
    expect(g.members.has(777)).toBe(true);
    expect(await GR.addMember(admin, g.id, 5555)).toBe('Die Nummer 5555 ist nicht vergeben.');
    expect(to(4, 'groups_changed')).toHaveLength(2);
  });
  it('Entfernen: Admin nur Mitglieder, Main-Admin alle; Admin-Rechte nur vom Main-Admin', async () => {
    const g = await setup();
    await GR.addMember(owner, g.id, 4444);
    expect(await GR.setAdmin(admin, g.id, member.characterId, true)).toBe('Nur der Main-Admin vergibt Admin-Rechte.');
    expect(await GR.removeMember(admin, g.id, owner.characterId)).toBe('Admins können nur Mitglieder entfernen.');
    expect(await GR.removeMember(member, g.id, other.characterId)).toBe('Nur Admins können Mitglieder entfernen.');
    expect(await GR.removeMember(admin, g.id, other.characterId)).toBeNull();
    expect(await GR.removeMember(owner, g.id, admin.characterId)).toBeNull();
    expect(g.members.has(admin.characterId)).toBe(false);
  });
  it('Main-Admin übertragen: neuer Main-Admin, alter wird Admin', async () => {
    const g = await setup();
    expect(await GR.transferOwner(admin, g.id, member.characterId)).toBe('Nur der Main-Admin kann die Gruppe übertragen.');
    expect(await GR.transferOwner(owner, g.id, member.characterId)).toBeNull();
    expect(g.members.get(member.characterId)!.role).toBe(GR.ROLE.owner);
    expect(g.members.get(owner.characterId)!.role).toBe(GR.ROLE.admin);
  });
  it('Verlassen: Main-Admin → dienstältester Admin; ohne Admin dienstältestes Mitglied; letzter löscht die Gruppe', async () => {
    const g = await setup();
    g.members.get(member.characterId)!.joined = 1; // ältestes Mitglied, aber kein Admin
    expect(await GR.leaveGroup(owner, g.id)).toBeNull();
    expect(g.members.get(admin.characterId)!.role).toBe(GR.ROLE.owner);
    expect(await GR.leaveGroup(admin, g.id)).toBeNull();
    expect(g.members.get(member.characterId)!.role).toBe(GR.ROLE.owner);
    expect(await GR.leaveGroup(member, g.id)).toBeNull();
    expect(GR.groupById(g.id)).toBeUndefined();
    expect(executed.some((e) => e.sql.startsWith('DELETE FROM `phone_group`'))).toBe(true);
  });
  it('Nachrichten: an alle anderen Mitglieder mit Handy, mit Ton; Nichtmitglied und Flugmodus abgelehnt', async () => {
    const g = await setup();
    await GR.groupView(member, g); // Verlauf geladen (Fake-DB: leer)
    emitted.length = 0;
    expect(await GR.sendGroupMessage(other, g.id, 'Hi')).toBe('Du bist nicht in dieser Gruppe.');
    member.flightMode = true;
    expect(await GR.sendGroupMessage(member, g.id, 'Hi')).toBe('Kein Netz.');
    member.flightMode = false;
    expect(await GR.sendGroupMessage(owner, g.id, '  Treffen um 8  ')).toBeNull();
    expect(to(2, 'groups_newMessage')[0]!.args).toEqual([g.id, '1111', 'Treffen um 8', expect.any(String), false]);
    expect(to(3, 'sound_play')).toHaveLength(1);
    expect(to(1, 'groups_newMessage')).toHaveLength(0);
    await GR.removeMember(owner, g.id, admin.characterId);
    const view = await GR.groupView(member, g);
    expect(view.messages[0]).toMatchObject({ self: false, system: false, name: '1111', text: 'Treffen um 8' });
    expect(view.messages[1]).toMatchObject({ system: true, text: '2222 wurde von 1111 entfernt.' });
    expect((await GR.groupView(owner, g)).messages[0]).toMatchObject({ self: true });
  });
});
