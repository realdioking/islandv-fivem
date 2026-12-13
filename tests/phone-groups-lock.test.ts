import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Handy-Gruppen: Sperre je Gruppe gegen doppelte Main-Admins (13.12.2026). */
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
  mk(4, 4444);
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

const owners = (g: import('../src/server/phone/groups').PhoneGroup) => [...g.members.values()].filter((m) => m.role === GR.ROLE.owner);

describe('Handy-Gruppen: gleichzeitige Rollenänderungen', () => {
  it('zwei gleichzeitige Übertragungen: genau ein Main-Admin, die zweite wird abgelehnt', async () => {
    const g = await setup();
    const res = await Promise.all([GR.transferOwner(owner, g.id, admin.characterId), GR.transferOwner(owner, g.id, member.characterId)]);
    expect(res).toEqual([null, 'Nur der Main-Admin kann die Gruppe übertragen.']);
    expect(owners(g).map((m) => m.characterId)).toEqual([admin.characterId]);
    expect(g.members.get(owner.characterId)!.role).toBe(GR.ROLE.admin);
  });

  it('Übertragen und gleichzeitiges Verlassen des Main-Admins: nie zwei Main-Admins', async () => {
    const g = await setup();
    const res = await Promise.all([GR.transferOwner(owner, g.id, member.characterId), GR.leaveGroup(owner, g.id)]);
    expect(res).toEqual([null, null]);
    expect(g.members.has(owner.characterId)).toBe(false);
    expect(owners(g).map((m) => m.characterId)).toEqual([member.characterId]);
  });

  it('Verlassen: Nachfolger ist schon vor dem ersten await Main-Admin', async () => {
    const g = await setup();
    const p = GR.leaveGroup(owner, g.id);
    // Sperre startet über eine Microtask; danach läuft der Rumpf synchron bis zum ersten await
    await Promise.resolve();
    await Promise.resolve();
    expect(owners(g).map((m) => m.characterId)).toEqual([admin.characterId]);
    expect(await p).toBeNull();
    expect(owners(g).map((m) => m.characterId)).toEqual([admin.characterId]);
  });
});
