import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
  it('Audit 12.12.2026: gleichzeitiges Hinzufügen prüft nach dem await erneut (keine Doppelten)', async () => {
    const g = await setup();
    const res = await Promise.all([GR.addMember(admin, g.id, 4444), GR.addMember(owner, g.id, 4444)]);
    expect(res.filter((x) => x === null)).toHaveLength(1);
    expect(res).toContain('Die Person ist schon in der Gruppe.');
    expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `phone_group_member`') && e.params[1] === other.characterId)).toHaveLength(1);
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
    expect(to(2, 'groups_newMessage')[0]!.args).toEqual([g.id, '1111', 'Treffen um 8', expect.any(String), false, 'Crew 3']);
    expect(to(3, 'sound_play')).toHaveLength(1);
    expect(to(1, 'groups_newMessage')).toHaveLength(0);
    await GR.removeMember(owner, g.id, admin.characterId);
    const view = await GR.groupView(member, g);
    expect(view.messages[0]).toMatchObject({ self: false, system: false, name: '1111', text: 'Treffen um 8' });
    expect(view.messages[1]).toMatchObject({ system: true, text: '2222 wurde von 1111 entfernt.' });
    expect((await GR.groupView(owner, g)).messages[0]).toMatchObject({ self: true });
  });
});

describe('Gruppenanrufe', () => {
  let GC: typeof import('../src/server/phone/group-calls');
  let calls: typeof import('../src/server/phone/calls');
  beforeAll(async () => {
    GC = await import('../src/server/phone/group-calls');
    calls = await import('../src/server/phone/calls');
    GC.registerGroupCalls();
  });
  beforeEach(() => {
    vi.useFakeTimers();
    GC.resetGroupCalls();
    calls.resetCalls();
    member.flightMode = false;
    member.dead = false;
    admin.dead = false;
  });
  it('Audit 12.12.2026: Tote werden nicht angeklingelt und nehmen nicht an', async () => {
    const g = await setup();
    member.dead = true;
    expect(GC.startGroupCall(owner, g.id)).toBeNull();
    expect(GC.callInfo(g.id, member.characterId)).toMatchObject({ ringing: false });
    admin.dead = true;
    expect(GC.acceptGroupCall(admin, g.id)).toBe('Kein Netz.');
  });
  it('Audit 12.12.2026: hangupAllCalls beendet den Gruppenanruf', async () => {
    const CK = await import('../src/server/phone/call-keys');
    const g = await setup();
    GC.startGroupCall(owner, g.id);
    GC.acceptGroupCall(admin, g.id);
    CK.hangupAllCalls(admin);
    expect(GC.callInfo(g.id, admin.characterId)?.inCall ?? false).toBe(false);
  });
  afterEach(() => vi.useRealTimers());
  const voice = (src: number) => JSON.parse(String(to(src, 'voice_group').at(-1)?.args[0] ?? '[]')) as number[];

  it('Anrufen klingelt bei erreichbaren Mitgliedern; Annehmen verbindet alle Teilnehmer per Sprache', async () => {
    const g = await setup();
    member.flightMode = true;
    expect(GC.startGroupCall(other, g.id)).toBe('Du bist nicht in dieser Gruppe.');
    expect(GC.startGroupCall(owner, g.id)).toBeNull();
    expect(to(2, 'sound_play').at(-1)!.args[0]).toBe('call');
    expect(to(3, 'sound_play')).toHaveLength(0); // Flugmodus
    expect(GC.callInfo(g.id, admin.characterId)).toEqual({ participants: 1, inCall: false, ringing: true });
    expect(GC.acceptGroupCall(admin, g.id)).toBeNull();
    expect(voice(1)).toEqual([2]);
    expect(voice(2)).toEqual([1]);
    member.flightMode = false;
    expect(GC.startGroupCall(member, g.id)).toBeNull(); // beitreten
    expect(voice(1).sort()).toEqual([2, 3]);
    expect(GR.groupList(member)[0]!.call).toEqual({ participants: 3, inCall: true, ringing: false });
  });
  it('J/N am Gruppenanruf: J tritt bei, N lehnt ab (12.12.2026)', async () => {
    const CK = await import('../src/server/phone/call-keys');
    const g = await setup();
    expect(GC.startGroupCall(owner, g.id)).toBeNull();
    CK.answerByKey(admin, true);
    expect(GC.callInfo(g.id, admin.characterId)).toMatchObject({ inCall: true });
    CK.answerByKey(member, false);
    expect(GC.callInfo(g.id, member.characterId)).toMatchObject({ ringing: false, inCall: false });
  });
  it('GRPWIN2 15.12.2026: Abgelehnte treten später bei, solange zwei im Anruf sind; Teilnehmerliste fürs Fenster', async () => {
    const g = await setup();
    expect(GC.startGroupCall(owner, g.id)).toBeNull();
    expect(GC.acceptGroupCall(admin, g.id)).toBeNull();
    GC.declineGroupCall(member, g.id);
    expect(GC.callInfo(g.id, member.characterId)).toEqual({ participants: 2, inCall: false, ringing: false });
    expect(GC.startGroupCall(member, g.id)).toBeNull(); // später beitreten
    expect(GC.callInfo(g.id, member.characterId)).toMatchObject({ participants: 3, inCall: true });
    const list = JSON.parse(String(to(3, 'groups_callMembers').at(-1)!.args[0])) as { name: string; state: string }[];
    expect(list.map((m) => m.state)).toEqual(['active', 'active']);
    expect(list).toHaveLength(2);
  });
  it('Klingeln endet nach 30 s; ohne Annahme endet der Anruf', async () => {
    const g = await setup();
    GC.startGroupCall(owner, g.id);
    vi.advanceTimersByTime(30_000);
    expect(GC.callInfo(g.id, owner.characterId)).toBeNull();
    expect(to(1, 'voice_group').at(-1)!.args[0]).toBe('[]');
  });
  it('Auflegen: bleibt einer übrig, endet das Gespräch; 1:1-Anruf und Gruppenanruf schließen sich aus', async () => {
    const g = await setup();
    GC.startGroupCall(owner, g.id);
    GC.acceptGroupCall(admin, g.id);
    GC.declineGroupCall(member, g.id);
    // während des Gruppenanrufs ist der Teilnehmer für 1:1 besetzt
    other.inv.addItem(4);
    calls.startCall(other.player, other, 2222);
    expect(calls.callOf(admin)).toBeUndefined();
    GC.hangupGroupCall(admin);
    expect(GC.callInfo(g.id, owner.characterId)).toBeNull();
    expect(voice(1)).toEqual([]);
  });
  it('Lautsprecher: Umstehende gehen an die übrigen Teilnehmer, State-Bag speakerGroup, Auflegen räumt auf', async () => {
    const g = await setup();
    GC.startGroupCall(owner, g.id);
    expect(GC.toggleGroupSpeaker(member)).toBeNull(); // klingelt nur
    GC.acceptGroupCall(admin, g.id);
    GC.declineGroupCall(member, g.id);
    coords.set(4, [1, 0, 0]);
    expect(GC.toggleGroupSpeaker(owner)).toBe(true);
    expect(owner.player.serverShared('speakerGroup')).toEqual([2]);
    expect(to(1, 'groups_speaker').at(-1)!.args).toEqual([true]);
    GC.syncGroupSpeakers();
    GC.syncGroupSpeakers();
    expect(to(2, 'voice_speakerListeners').map((e) => e.args[0])).toEqual(['[3,4]']); // nur bei Änderung
    expect(to(1, 'voice_speakerListeners')).toHaveLength(0); // eigener Lautsprecher zählt nicht
    coords.set(4, [50, 0, 0]);
    coords.set(3, [50, 0, 0]);
    GC.syncGroupSpeakers();
    expect(to(2, 'voice_speakerListeners').at(-1)!.args).toEqual(['[]']);
    coords.clear();
    expect(GC.toggleGroupSpeaker(owner)).toBe(false);
    expect(owner.player.serverShared('speakerGroup')).toEqual([]);
    GC.toggleGroupSpeaker(owner);
    GC.hangupGroupCall(owner);
    expect(owner.player.serverShared('speakerGroup')).toEqual([]);
    expect(to(1, 'groups_speaker').at(-1)!.args).toEqual([false]);
  });
  it('Wer aus der Gruppe entfernt wird, fliegt aus dem Anruf', async () => {
    const g = await setup();
    GC.startGroupCall(owner, g.id);
    GC.acceptGroupCall(admin, g.id);
    GC.acceptGroupCall(member, g.id);
    await GR.removeMember(owner, g.id, member.characterId);
    expect(GC.callInfo(g.id, owner.characterId)).toMatchObject({ participants: 2 });
    expect(voice(3)).toEqual([]);
  });
});

describe('Dynamic Island', () => {
  let IS: typeof import('../src/server/phone/island');
  beforeAll(async () => {
    IS = await import('../src/server/phone/island');
  });
  it('meldet „Handy dabei“ nur bei Änderung', () => {
    IS.resetIslands();
    emitted.length = 0;
    IS.syncIslands();
    expect(to(1, 'smartphone_island').map((e) => e.args)).toEqual([[true]]);
    IS.syncIslands();
    expect(to(1, 'smartphone_island')).toHaveLength(1);
    owner.inv.removeItem(4);
    IS.syncIslands();
    expect(to(1, 'smartphone_island').at(-1)!.args).toEqual([false]);
    owner.inv.addItem(4);
  });
  it('Gruppenanruf meldet Klingeln, Aktiv und Ende an die Insel', async () => {
    const GC = await import('../src/server/phone/group-calls');
    GC.resetGroupCalls();
    const g = await setup();
    emitted.length = 0;
    GC.startGroupCall(owner, g.id);
    // GRPCALL 15.12.2026: Gruppen-ID als 3. Wert (Klick auf die Island öffnet die Gruppe), beim Ende 0
    expect(to(2, 'smartphone_islandCall').at(-1)!.args).toEqual(['ringing', 'Crew 3', g.id]);
    expect(to(1, 'smartphone_islandCall').at(-1)!.args).toEqual(['active', 'Crew 3', g.id]);
    GC.acceptGroupCall(admin, g.id);
    expect(to(2, 'smartphone_islandCall').at(-1)!.args).toEqual(['active', 'Crew 3', g.id]);
    GC.hangupGroupCall(admin);
    expect(to(1, 'smartphone_islandCall').at(-1)!.args[0]).toBe('active'); // Mitglied 3 klingelt noch
    GC.declineGroupCall(member, g.id);
    expect(to(3, 'smartphone_islandCall').at(-1)!.args[0]).toBe('');
    expect(to(1, 'smartphone_islandCall').at(-1)!.args[0]).toBe('');
    expect(to(2, 'smartphone_islandCall').at(-1)!.args).toEqual(['', '', 0]);
    GC.resetGroupCalls();
  });
});
