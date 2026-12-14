import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** PLY-02 Tod, Koma, Krankenhaus, Medic-Aktionen. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<string, number[]>();
const health = new Map<number, number>();
const bucket = new Map<string, number>();
let clock = Date.now();

const hashOf = (s: string) => {
  let h = 0;
  for (const ch of s.toUpperCase()) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return h;
};

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetPlayerPing: () => 30,
  GetEntityHealth: (ped: number) => health.get(ped) ?? 200,
  GetPedArmour: () => 0,
  SetPedArmour: () => undefined,
  GetVehiclePedIsIn: () => 0,
  GetEntityCoords: (ped: number) => coords.get(String(ped)) ?? [0, 0, 0],
  SetEntityCoords: (ped: number, x: number, y: number, z: number) => coords.set(String(ped), [x, y, z]),
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetPlayerRoutingBucket: (src: string) => bucket.get(String(src)) ?? 0,
  SetPlayerRoutingBucket: () => undefined,
  DropPlayer: () => undefined,
  GetHashKey: hashOf,
  GiveWeaponToPed: () => undefined,
  SetPedAmmo: () => undefined,
  RemoveWeaponFromPed: () => undefined,
  RemoveAllPedWeapons: () => undefined,
  SetCurrentPedWeapon: () => undefined,
  GetSelectedPedWeapon: () => hashOf('WEAPON_PISTOL'),
  NetworkGetEntityFromNetworkId: (id: number) => id,
  DoesEntityExist: (e: number) => e > 0,
  IsPedAPlayer: (e: number) => e < 100,
  NetworkGetEntityOwner: (e: number) => e,
  CancelEvent: () => undefined,
  CreateObjectNoOffset: () => 500,
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  DeleteEntity: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let interactionRows: Row[] = [];
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    return (sql.includes('fraction_interaction') ? interactionRows : []) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
  async transaction(fn) {
    return fn(fakeDb);
  },
};

type Ch = import('../src/server/character/character').Character;
let a: Ch; // Opfer
let b: Ch; // Täter / Medic
let D: typeof import('../src/server/death');
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { text: string });
const sql = (part: string) => executed.filter((e) => e.sql.includes(part));

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 4, name: 'Smartphone', type_id: 6, weight: 0.1 },
    { itemID: 7, name: 'Defibrilator', type_id: 6, weight: 1 },
    { itemID: 13, name: 'Pistol', type_id: 3, value_one: 'Pistol', value_two: '0' },
  ]);
  D = await import('../src/server/death');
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
  D.setDeathReasons(new Map([[hashOf('WEAPON_KNIFE'), 120]]));
  (await import('../src/server/death/hospital')).setHospitals([], [{ id: 1, x: 300, y: -580, z: 43, r: 0, hospitalId: 1 }]);
});
beforeEach(async () => {
  clock += 60_000;
  vi.useFakeTimers({ now: clock });
  emitted.length = 0;
  executed.length = 0;
  interactionRows = [];
  health.clear();
  bucket.clear();
  for (const c of [a, b]) {
    Object.assign(c, {
      dead: false, respawn: false, revived: false, deathTime: 0, respawnTime: 0, deathLocation: null, smgKnockdown: false, lsmdTreatment: false,
      fracFight: false, fractionId: 0, fmedic: false, firstAid: false, duty: false, healthInsurance: false, moneyHand: 0, inPrison: false,
      adminJail: false, flightMode: false, phoneNumber: 0, itemUse: false, task: 0, pedId: 0, cuffed: false, policeCuffed: false, isZombie: false,
    });
    c.inv.removeItems();
    c.inv.removeBackpackItems();
  }
  coords.set('1', [100, -500, 30]);
  coords.set('2', [100.5, -500, 30]);
  (await import('../src/server/core/world')).world.eventName = '';
  (await import('../src/server/death/medic-calls')).clearMedicCalls();
});
afterEach(() => {
  D.clearDeathTimers();
  vi.useRealTimers();
});

const die = async (c: Ch, cause = 0) => {
  health.set(c.player.ped, 0);
  await D.handleDeathReport(c.player, cause);
};

describe('Tod melden', () => {
  it('ignoriert die Meldung, solange der Ped laut Server lebt (SEC-34)', async () => {
    await D.handleDeathReport(a.player, 0);
    expect(a.dead).toBe(false);
  });

  it('Standard-Tod: Deathscreen, Godmode, Zeiten aus deathreason bzw. 6 min, DB, Log', async () => {
    await die(a, hashOf('WEAPON_KNIFE'));
    expect(a.dead).toBe(true);
    expect(a.deathTime).toBe(120);
    expect(a.respawnTime).toBe(960 - 120);
    expect(to(1, 'window_show')[0]!.args).toEqual(['Deathscreen']);
    expect(to(1, 'player_setDeath')[0]!.args).toEqual([true]);
    expect(to(1, 'death_godmode')[0]!.args).toEqual([true]);
    expect(to(1, 'death_requestEnvironmentCheck')).toHaveLength(1);
    expect(sql('UPDATE `characters` SET `dead` = 1')[0]!.params).toEqual([120, 840, 100]);
    expect(sql('log_death')[0]!.params.slice(0, 2)).toEqual([100, 100]);
    // zweite Meldung ändert nichts
    executed.length = 0;
    await die(a);
    expect(sql('UPDATE `characters`')).toHaveLength(0);
  });

  it('Täter und Waffe kommen aus dem Server-Trefferprotokoll; jeder Kill in der normalen Welt hinterlässt eine Patrone', async () => {
    b.weapons.giveGun('Pistol', 50, false);
    const { handleWeaponDamage } = await import('../src/server/weapons/damage');
    handleWeaponDamage(b.player, { hitGlobalId: 1, weaponType: hashOf('WEAPON_PISTOL'), weaponDamage: 300 });
    await die(a, hashOf('WEAPON_KNIFE')); // Client behauptet Messer – Server weiß es besser
    expect(a.deathTime).toBe(360);
    const { ammunitionDrops } = await import('../src/server/weapons/evidence');
    expect(ammunitionDrops().at(-1)).toMatchObject({ killerCharacterId: 200, weaponHash: hashOf('WEAPON_PISTOL') >>> 0 });
    expect(sql('log_death')[0]!.params.slice(0, 2)).toEqual([100, 200]);
  });

  it('keine Patrone außerhalb der normalen Welt (andere Dimension)', async () => {
    bucket.set('2', 5);
    b.weapons.giveGun('Pistol', 50, false);
    const { handleWeaponDamage } = await import('../src/server/weapons/damage');
    const { ammunitionDrops } = await import('../src/server/weapons/evidence');
    const before = ammunitionDrops().length;
    handleWeaponDamage(b.player, { hitGlobalId: 1, weaponType: hashOf('WEAPON_PISTOL'), weaponDamage: 300 });
    await die(a);
    expect(ammunitionDrops()).toHaveLength(before);
    expect(sql('log_death')[0]!.params.slice(0, 2)).toEqual([100, 200]);
  });

  it('Notruf an Medics nur mit Smartphone', async () => {
    b.fractionId = 1;
    b.duty = true;
    a.inv.addItem(4, 1);
    await die(a);
    const { medicCalls } = await import('../src/server/death/medic-calls');
    expect(medicCalls()).toHaveLength(1);
    expect(notes(2).at(-1)!.text).toBe('Es gibt einen Verletzten!');
  });

  it('SMG: kein Tod, 30 s Liegen', async () => {
    await die(a, 736523883);
    expect(a.dead).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(to(1, 'iv:death:resurrect')).toHaveLength(1);
    expect(to(1, 'player_setSmgKnockdown')[0]!.args).toEqual([true, 30000]);
    await vi.advanceTimersByTimeAsync(30000);
    expect(a.smgKnockdown).toBe(false);
    expect(to(1, 'player_freeze').at(-1)!.args).toEqual([false]);
  });

  it('am Boden liegend tötet eine andere Waffe richtig (BUG-42)', async () => {
    await die(a, 736523883);
    await vi.advanceTimersByTimeAsync(100);
    expect(a.smgKnockdown).toBe(true);
    await vi.advanceTimersByTimeAsync(7000);
    await die(a, hashOf('WEAPON_PISTOL'));
    expect(a.dead).toBe(true);
    expect(to(1, 'window_show')[0]!.args).toEqual(['Deathscreen']);
    expect(a.smgKnockdown).toBe(false);
    emitted.length = 0;
    await vi.advanceTimersByTimeAsync(30000);
    expect(to(1, 'player_freeze').filter((e) => e.args[0] === false)).toHaveLength(0);
  });

  it('Fraktionskampf: nach 6 s am Fraktionspunkt wieder da', async () => {
    a.fractionId = 12;
    a.fracFight = true;
    interactionRows = [{ x: 10, y: 20, z: 30 }];
    await die(a);
    expect(a.dead).toBe(false);
    await vi.advanceTimersByTimeAsync(6000);
    expect(a.fracFight).toBe(false);
    expect(coords.get('1')).toEqual([10, 20, 30]);
  });

  it('Halloween: Zombie statt Tod', async () => {
    (await import('../src/server/core/world')).world.eventName = 'halloween';
    await die(a);
    await vi.advanceTimersByTimeAsync(6000);
    expect(a.isZombie).toBe(true);
    expect(to(1, 'player_setZombie')[0]!.args).toEqual([true]);
  });
});

describe('Zeitablauf und Krankenhaus', () => {
  it('Gesamtprüfung 13.12.2026 (Takt-Drift): Verletzt- und Komazeit sinken um die gemessenen Sekunden', async () => {
    await die(a);
    a.deathTime = 12;
    await D.deathTick(a, 5); // Takt kam unter Last erst nach 5 s
    expect(a.deathTime).toBe(7);
    await D.deathTick(a, 5);
    await D.deathTick(a, 5);
    expect(a.respawn).toBe(true);
    expect(a.deathTime).toBe(0);
    a.respawnTime = 100;
    await D.deathTick(a, 4);
    expect(a.respawnTime).toBe(96);
    expect(a.dead).toBe(true);
    a.respawnTime = 0;
    a.dead = false;
    a.respawn = false;
  });
  it('verletzt → Koma → Krankenhaus mit Versicherung (50 % Bargeld), Items und Waffen weg, Handy bleibt', async () => {
    await die(a);
    a.healthInsurance = true;
    a.moneyHand = 1000;
    a.inv.addItem(4, 1);
    a.inv.addItem(13, 1);
    a.deathTime = 1;
    await D.deathTick(a);
    expect(a.respawn).toBe(true);
    a.respawnTime = 1;
    await D.deathTick(a);
    expect(a.dead).toBe(false);
    expect(a.moneyHand).toBe(500);
    expect(coords.get('1')).toEqual([298.63123, -584.54846, 43.260834]);
    expect(a.inv.getItemAmount(13)).toBe(0);
    expect(a.inv.getItemAmount(4)).toBe(1);
    expect([a.foodLevel, a.thirstLevel]).toEqual([50, 50]);
    expect(to(1, 'iv:core:setHealth').at(-1)!.args).toEqual([100]);
    expect(notes(1).at(-1)!.text).toBe('Du wurdest behandelt und bist aus dem Koma erwacht!');
    expect(to(1, 'player_setDeath').at(-1)!.args).toEqual([false]);
  });

  it('ohne Versicherung ist das Bargeld weg; Krankenhaus nach Lage (Norden)', async () => {
    coords.set('1', [0, 6000, 30]);
    await die(a);
    a.moneyHand = 300;
    a.respawn = true;
    a.respawnTime = 1;
    await D.deathTick(a);
    expect(a.moneyHand).toBe(0);
    expect([a.foodLevel, a.thirstLevel]).toEqual([10, 10]);
    expect(coords.get('1')).toEqual([-255.66638, 6322.395, 32.4089]);
  });

  it('bleibt an der Todesstelle liegen (≥ 2 m weg → zurück)', async () => {
    await die(a);
    coords.set('1', [110, -500, 30]);
    await D.deathTick(a);
    expect(coords.get('1')).toEqual([100, -500, 30]);
  });

  it('korrigierte Todesposition nur in der Nähe und nicht höher (SEC-35)', async () => {
    await die(a);
    await handlers.get('death_environmentResult')?.[0]?.(5000, 5000, 30);
    const { characterOf } = await import('../src/server/character/character');
    expect(characterOf(a.player)!.deathLocation).toEqual({ x: 100, y: -500, z: 30 });
  });
});

describe('Medics', () => {
  it('stabilisieren: +3 min verletzt, −3 min Koma, nur einmal', async () => {
    b.fractionId = 1;
    await die(a);
    D.stabilize(b, a);
    await vi.advanceTimersByTimeAsync(15000);
    expect(a.revived).toBe(true);
    expect(a.deathTime).toBe(360 + 180);
    expect(a.respawnTime).toBe(600 - 180);
    expect(notes(2).at(-1)!.text).toBe('Du hast die Person stabilisiert!');
    D.stabilize(b, a);
    await vi.advanceTimersByTimeAsync(15000);
    expect(notes(2).at(-1)!.text).toBe('Die Person wurde bereits stabilisiert!');
  });

  it('behandeln am OP-Platz mit Defibrilator, 300 $ an das SAMD', async () => {
    b.fractionId = 1;
    coords.set('1', [301, -580, 43]);
    coords.set('2', [302, -580, 43]);
    await die(a);
    await D.revive(b, a);
    expect(notes(2).at(-1)!.text).toBe('Du hast keinen Defibrilator!');
    b.inv.addItem(7, 1);
    await D.revive(b, a);
    expect(a.dead).toBe(false);
    expect(to(1, 'player_setDeath').at(-1)!.args).toEqual([false]);
    expect(sql('UPDATE `fraction` SET `money`')[0]!.params).toEqual([300, 1]);
  });

  it('Gesamtprüfung 13.12.2026: kein Selbst-Behandeln (Live), kein toter/gefesselter Medic, keine andere Dimension', async () => {
    b.fractionId = 1;
    b.inv.addItem(7, 1);
    coords.set('1', [301, -580, 43]);
    coords.set('2', [302, -580, 43]);
    // toter Medic an sich selbst
    await die(b);
    await D.revive(b, b);
    expect(b.dead).toBe(true);
    // toter Medic an anderem Toten
    await die(a);
    await D.revive(b, a);
    expect(a.dead).toBe(true);
    b.dead = false;
    b.cuffed = true;
    await D.revive(b, a);
    expect(a.dead).toBe(true);
    b.cuffed = false;
    bucket.set('2', 7); // Medic in einer anderen Dimension (z. B. Hausinterior)
    await D.revive(b, a);
    D.stabilize(b, a);
    expect(b.itemUse).toBe(false);
    expect(a.dead).toBe(true);
    bucket.delete('2');
    expect(sql('UPDATE `fraction` SET `money`')).toHaveLength(0);
    await D.revive(b, a);
    expect(a.dead).toBe(false);
  });

  it('Gesamtprüfung 13.12.2026: Testserver-Selbstziel bleibt möglich (auch als Toter)', async () => {
    const orig = g.GetConvar;
    g.GetConvar = (n: string, fb: string) => (n === 'islandv_testserver' ? 'true' : fb);
    try {
      b.fractionId = 1;
      b.inv.addItem(7, 1);
      coords.set('2', [302, -580, 43]);
      await die(b);
      await D.revive(b, b);
      expect(b.dead).toBe(false);
    } finally {
      g.GetConvar = orig;
    }
  });
});
