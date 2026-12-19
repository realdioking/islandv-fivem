import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** WRL-03 Türen, Jumppoints, Peds. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const inVeh = new Map<number, number>();
const drivers = new Map<number, number>();
const worldVehicles = new Set<number>();

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  SetEntityCoords: (e: number, x: number, y: number, z: number) => coords.set(e, [x, y, z]),
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: (src: string) => buckets.get(Number(src)) ?? 0,
  SetPlayerRoutingBucket: (src: string, b: number) => buckets.set(Number(src), b),
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  GetAllVehicles: () => [...worldVehicles],
  GetEntityRoutingBucket: () => 0,
  GetPedInVehicleSeat: (v: number) => drivers.get(v) ?? 0,
  NetworkGetNetworkIdFromEntity: (e: number) => e + 1000,
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const load = { storages: [] as Row[], inv: [] as Row[], keys: [] as Row[], points: [] as Row[], due: [] as Row[], spind: [] as Row[], fspind: [] as Row[] };
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `storage_upgrade`')) return load.due as T[];
    if (sql.includes('FROM `storage`')) return load.storages as T[];
    if (sql.includes('FROM `storage_inventory`')) return load.inv as T[];
    if (sql.includes('FROM `storage_key`')) return load.keys as T[];
    if (sql.includes('FROM `fraction_interaction`')) return load.points as T[];
    if (sql.includes('FROM `character_spind`')) return load.spind as T[];
    if (sql.includes('FROM `fraction_spind`')) return load.fspind as T[];
    if (sql.includes('FROM `characters`')) return [{ firstname: 'Anna', lastname: 'Test' }] as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
let a: Ch; // Spieler 1, charId 100
let o: Ch; // Spieler 2, charId 200
let D: typeof import('../src/server/world/doors');
let P: typeof import('../src/server/world/places');
let H: typeof import('../src/server/housing/houses');
let E: typeof import('../src/server/world/elevator');
let rdb: () => Queryable;
let pressE: typeof import('../src/server/keypress/press-e').pressE;
let pressL: typeof import('../src/server/keypress/press-l').pressL;
let dispatchItemUse: typeof import('../src/server/inventory/use/registry').dispatchItemUse;

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const changed = () => emitted.filter((e) => e.name === 'door_changedata').flatMap((e) => JSON.parse(String(e.args[0])) as { id: number; locked: boolean }[]);
const sqls = (part: string) => executed.filter((e) => e.sql.includes(part));
const realTimeout = globalThis.setTimeout;
const instantTimers = () => {
  (globalThis as { setTimeout: unknown }).setTimeout = (fn: () => void) => {
    fn();
    return 0;
  };
};

const doorRow = (over: Row = {}): Row => ({ id: 1, name: 'Tür', hashID: 0, objectName: 'v_ilev_door', locked: 1, x: 10, y: 10, z: 10, fraction_id: 1, distance: 2, breakable: 0, breaktime: 5, itemID: 0, isHouseDoor: 0, houseID: 0, ...over });

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  rdb = dbm.db;
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 65, name: 'Dietrich', type_id: 6, weight: 0.1, usable: true },
    { itemID: 66, name: 'Schweißbrenner', type_id: 6, weight: 0.1, usable: true },
    { itemID: 321, name: 'Karte', type_id: 6, weight: 0.1 },
  ]);
  D = await import('../src/server/world/doors');
  P = await import('../src/server/world/places');
  H = await import('../src/server/housing/houses');
  ({ pressE } = await import('../src/server/keypress/press-e'));
  ({ pressL } = await import('../src/server/keypress/press-l'));
  ({ dispatchItemUse } = await import('../src/server/inventory/use/registry'));
  (await import('../src/server/inventory')).registerInventory();
  D.registerDoors();
  P.registerPlaces();
  E = await import('../src/server/world/elevator');
  E.registerElevators();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 'Anna');
  o = mk(2, 'Olaf');
});

beforeEach(() => {
  (globalThis as { setTimeout: unknown }).setTimeout = realTimeout;
  emitted.length = 0;
  executed.length = 0;
  coords.set(1, [10, 10, 10]);
  coords.set(2, [50, 50, 10]);
  for (const c of [a, o]) {
    c.fractionId = 0;
    c.fracRank = 1; // RANKACCESS: öffentlicher Dienst erst ab Rang 1
    c.aduty = false;
    c.itemUse = false;
    c.policeCuffed = false;
    c.inv.items.clear();
  }
  D.setDoors([
    D.newDoor(doorRow()),
    D.newDoor(doorRow({ id: 2, x: 13 })), // Flügeltür, 3 m entfernt
    D.newDoor(doorRow({ id: 3, x: 30 })), // weiter weg
  ]);
  H.setHouses([]);
});

describe('Türen', () => {
  it('L schaltet alle Türen im 5-m-Umkreis mit Berechtigung zusammen', async () => {
    await pressL(a.player, a);
    expect(D.doorById(1)!.locked).toBe(true); // keine Fraktion
    a.fractionId = 1;
    await pressL(a.player, a);
    expect([1, 2, 3].map((i) => D.doorById(i)!.locked)).toEqual([false, false, true]);
    expect(notes(1).at(-1)).toBe('Du hast die Tür aufgeschlossen!');
    expect(changed().map((d) => d.id)).toEqual([1, 2]);
    expect(sqls('UPDATE `doors`').map((e) => e.params)).toEqual([[0, 1], [0, 2]]);
  });
  it('Rechte: Polizei-Türen, Karte 321, Haustüren, Admin im Dienst', () => {
    const d = (over: Row) => D.newDoor(doorRow(over));
    a.fractionId = 6;
    expect(D.canInteract(a, a.player, d({ fraction_id: 2 }))).toBe(true);
    // 19.12.2026: FIB-Türen nur FIB, von GOV/PD/Army nur die Leitung
    expect(D.canInteract(a, a.player, d({ fraction_id: 3 }))).toBe(false);
    a.fracRank = 10;
    expect(D.canInteract(a, a.player, d({ fraction_id: 3 }))).toBe(true);
    a.fracRank = 1;
    a.fractionId = 2;
    expect(D.canInteract(a, a.player, d({ fraction_id: 3 }))).toBe(false);
    a.fractionId = 12;
    expect(D.canInteract(a, a.player, d({ fraction_id: 99 }))).toBe(false);
    a.inv.addItem(321, 1);
    expect(D.canInteract(a, a.player, d({ fraction_id: 99 }))).toBe(true);
    a.player.data.set('adminlevel', 5);
    expect(D.canInteract(a, a.player, d({ fraction_id: 7 }))).toBe(false);
    a.aduty = true;
    expect(D.canInteract(a, a.player, d({ fraction_id: 7 }))).toBe(true);
    expect(D.canInteract(a, a.player, d({ fraction_id: 0 }))).toBe(false);
    a.player.data.set('adminlevel', 0);
    H.setHouses([H.newHouse({ id: 4, x: 0, y: 0, z: 0, price: 1, sold: 1, ownerCharacterID: 300 })]);
    expect(D.canInteract(a, a.player, d({ fraction_id: -2, isHouseDoor: 1, houseID: 4 }))).toBe(false);
    H.houseById(4)!.keys.add(100);
    expect(D.canInteract(a, a.player, d({ fraction_id: -2, isHouseDoor: 1, houseID: 4 }))).toBe(true);
  });
  it('Login-Bildschirm bekommt alle Türen', async () => {
    const { hooks } = await import('../src/server/core/hooks');
    await hooks.loginScreen.run(a.player);
    expect(JSON.parse(String(to(1, 'door_setdata').at(-1)!.args[0]))).toHaveLength(3);
  });
});

describe('Aufbrechen', () => {
  it('Schweißbrenner öffnet passende Tür; BUG-69 itemUse wird zurückgesetzt', async () => {
    D.setDoors([D.newDoor(doorRow({ itemID: 66 }))]);
    a.inv.addItem(66, 1);
    instantTimers();
    await dispatchItemUse(a.player, a, 66);
    expect(D.doorById(1)!.locked).toBe(false);
    expect(changed()).toEqual([expect.objectContaining({ id: 1, locked: false })]);
    expect(a.itemUse).toBe(false);
    expect(notes(1).at(-1)).toBe('Schloss geknackt!');
  });
  it('Dietrich an Sicherheitstür meldet Fraktionen 2/3/6/7', async () => {
    D.setDoors([D.newDoor(doorRow({ itemID: 65, fraction_id: 2, name: 'Mission Row' }))]);
    o.fractionId = 7;
    a.inv.addItem(65, 1);
    instantTimers();
    await dispatchItemUse(a.player, a, 65);
    expect(notes(2).at(-1)).toBe('Es wurde ein Sicherheitsvorfall bei Mission Row gemeldet!');
  });
  it('Dietrich ohne Tür befreit eine gefesselte Person', async () => {
    D.setDoors([]);
    o.policeCuffed = true;
    coords.set(2, [11, 10, 10]);
    a.inv.addItem(65, 1);
    instantTimers();
    await dispatchItemUse(a.player, a, 65);
    expect(o.policeCuffed).toBe(false);
    expect(a.inv.getItemAmount(65)).toBe(0);
    expect(to(2, 'player_setCuffed').at(-1)!.args).toEqual([false]);
  });
  // 13.12.2026 (F3): Ziel wird am Ende der Wartezeit erneut geprüft
  it.each([
    ['entfernt sich', () => coords.set(2, [20, 10, 10])],
    ['wurde inzwischen entfesselt', () => (o.policeCuffed = false)],
  ])('Dietrich: Ziel %s → Abbruch ohne Befreien und ohne Verbrauch', async (_name, change) => {
    D.setDoors([]);
    o.policeCuffed = true;
    coords.set(2, [11, 10, 10]);
    a.inv.addItem(65, 1);
    const pending: (() => void)[] = [];
    (globalThis as { setTimeout: unknown }).setTimeout = (fn: () => void) => (pending.push(fn), 0);
    await dispatchItemUse(a.player, a, 65);
    change();
    for (const fn of pending.splice(0)) fn();
    expect(to(2, 'player_setCuffed')).toHaveLength(0);
    expect(a.inv.getItemAmount(65)).toBe(1);
    expect(a.itemUse).toBe(false);
    expect(notes(1).at(-1)).toBe('Die Person ist nicht mehr in deiner Nähe oder nicht mehr gefesselt.');
  });
});

describe('Jumppoints', () => {
  beforeEach(() => {
    P.setPlaces(
      [P.newJumpPoint({ id: 8, x: 100, y: 100, z: 10, xx: 200, yy: 200, zz: 20, fractionID: 3, locked: 0, reset_locked_on_start: 1 })],
      [{ a: { x: 300, y: 300, z: 10 }, b: { x: 400, y: 400, z: 10 }, ipl: 'ipl_test' }],
    );
  });
  it('E springt hin und zurück, abgeschlossen nicht', async () => {
    coords.set(1, [100, 100, 10]);
    await pressE(a.player, a);
    expect(coords.get(1)).toEqual([200, 200, 20]);
    await pressE(a.player, a);
    expect(coords.get(1)).toEqual([100, 100, 10]);
    P.jumpPointList()[0]!.locked = true;
    await pressE(a.player, a);
    expect(notes(1).at(-1)).toBe('Die Tür ist abgeschlossen!');
  });
  it('BUG-68: L nur für die eigene Fraktion', async () => {
    coords.set(1, [101, 100, 10]);
    a.fractionId = 2;
    await pressL(a.player, a);
    expect(P.jumpPointList()[0]!.locked).toBe(false);
    a.fractionId = 3;
    await pressL(a.player, a);
    expect(P.jumpPointList()[0]!.locked).toBe(true);
    expect(sqls('UPDATE `jumppoint`')[0]!.params).toEqual([1, 8]);
  });
  it('IPL-Jumppoint lädt die IPL und setzt inInterior', async () => {
    coords.set(1, [300, 300, 10]);
    await pressE(a.player, a);
    expect(to(1, 'house_setIPL').at(-1)!.args).toEqual(['ipl_test']);
    expect(a.inInterior).toBe(true);
    await pressE(a.player, a);
    expect(coords.get(1)).toEqual([300, 300, 10]);
    expect(a.inInterior).toBe(false);
  });
  it('Laden (für die SQL-Prüfung), Objekt-Hash als 32 Bit', async () => {
    await P.loadPlaces(rdb(), false);
    expect(P.toHash(4294967295)).toBe(-1);
  });
});

describe('LOCKACCESS / DOUBLEDOOR / DOORSTATE (19.12.2026)', () => {
  it('Staatsfraktionen: Zugriff laut Betreiber-Matrix', async () => {
    const { mayUseFractionLock } = await import('../src/shared/fractions');
    const may = (owner: number, member: number, leader = false) => mayUseFractionLock(owner, member, leader);
    // SAMD-Türen: PD, FIB, GOV, Army
    expect([2, 3, 6, 7, 1, 4, 12].map((m) => may(1, m))).toEqual([true, true, true, true, true, false, false]);
    // SAPD: FIB, Army, GOV
    expect([3, 7, 6, 1].map((m) => may(2, m))).toEqual([true, true, true, false]);
    // Army: GOV, FIB, PD
    expect([6, 3, 2, 1].map((m) => may(7, m))).toEqual([true, true, true, false]);
    // GOV: FIB, PD, Army
    expect([3, 2, 7, 1].map((m) => may(6, m))).toEqual([true, true, true, false]);
    // DMV: FIB
    expect([3, 2, 4].map((m) => may(4, m))).toEqual([true, false, true]);
    // FIB: nur FIB; PD, GOV, Army nur als Leitung
    expect([2, 6, 7, 1].map((m) => may(3, m))).toEqual([false, false, false, false]);
    expect([2, 6, 7, 1].map((m) => may(3, m, true))).toEqual([true, true, true, false]);
    expect(may(0, 2)).toBe(false);
    const d = (over: Row) => D.newDoor(doorRow(over));
    a.fractionId = 7;
    expect(D.canInteract(a, a.player, d({ fraction_id: 2 }))).toBe(true);
    expect(D.canInteract(a, a.player, d({ fraction_id: 1 }))).toBe(true);
    expect(D.canInteract(a, a.player, d({ fraction_id: 3 }))).toBe(false);
    // RANKACCESS: R0 kein Zugriff; Leitung stellt „ab Rang 0“ ein → Zugriff
    a.fracRank = 0;
    expect(D.canInteract(a, a.player, d({ fraction_id: 7 }))).toBe(false);
    const MR = await import('../src/server/fraction/member-rights');
    await MR.setRankRight(7, 'locks', 0, 1);
    expect(D.canInteract(a, a.player, d({ fraction_id: 7 }))).toBe(true);
    MR.resetRankRights();
    // Gangs: keine Rangschwelle
    a.fractionId = 12;
    expect(D.canInteract(a, a.player, d({ fraction_id: 12 }))).toBe(true);
  });
  it('Doppeltür: beide Flügel gemeinsam (auch Flügel ohne Fraktion), nie die Tür einer fremden Fraktion', async () => {
    D.setDoors([D.newDoor(doorRow({ fraction_id: 2 })), D.newDoor(doorRow({ id: 2, x: 11.5, fraction_id: 0 })), D.newDoor(doorRow({ id: 3, x: 14, fraction_id: 0 })), D.newDoor(doorRow({ id: 4, y: 11, fraction_id: 5 }))]);
    a.fractionId = 2;
    await pressL(a.player, a);
    expect([1, 2, 3, 4].map((i) => D.doorById(i)!.locked)).toEqual([false, false, true, true]);
  });
  it('Aufbrechen öffnet beide Flügel und speichert den Zustand (bleibt über Neustart)', async () => {
    D.setDoors([D.newDoor(doorRow({ itemID: 66 })), D.newDoor(doorRow({ id: 2, x: 12 }))]);
    a.inv.addItem(66, 1);
    instantTimers();
    await dispatchItemUse(a.player, a, 66);
    expect([1, 2].map((i) => D.doorById(i)!.locked)).toEqual([false, false]);
    await new Promise((r) => realTimeout(r, 0));
    expect(sqls('UPDATE `doors`').map((e) => e.params)).toEqual([[0, 1], [0, 2]]);
  });
});

describe('ELEVATOR: gekoppelte Jumppoints', () => {
  // Lobby (z 10) ↔ Dach (z 50) und Lobby ↔ Keller (z 0): drei Stockwerke
  const jp = (over: Row) => P.newJumpPoint({ id: 1, x: 100, y: 100, z: 10, xx: 100, yy: 100, zz: 50, fractionID: 2, locked: 0, reset_locked_on_start: 1, elevator: 4, floor_a: '', floor_b: '', ...over });
  beforeEach(() => {
    P.setPlaces([jp({}), jp({ id: 2, x: 101, xx: 100, yy: 100, zz: 0, floor_b: 'Tiefgarage' }), P.newJumpPoint({ id: 3, x: 300, y: 300, z: 10, xx: 400, yy: 400, zz: 10, fractionID: 2, locked: 0, reset_locked_on_start: 1, elevator: null })]);
  });
  it('Stockwerke werden zusammengefasst, sortiert und benannt', () => {
    expect(E.elevatorFloors(4).map((f) => f.name)).toEqual(['Tiefgarage', 'Ebene 2', 'Ebene 3']);
    expect(P.isCoupled(P.jumpPointList()[2]!)).toBe(false);
  });
  it('E öffnet das Stockwerk-Menü (oben zuerst), Auswahl springt', async () => {
    coords.set(1, [100, 100, 10]);
    await pressE(a.player, a);
    const menu = JSON.parse(String(to(1, 'window_show').at(-1)!.args[1])) as { options: { title: string; function: string }[] };
    expect(menu.options.map((o) => o.title)).toEqual(['Exit', 'Ebene 3', 'Ebene 2 (hier)', 'Tiefgarage']);
    expect(menu.options[3]!.function).toBe('elevator_floor_1');
    expect(E.chooseFloor(a.player, a, 1)).toBe('');
    expect(coords.get(1)).toEqual([100, 100, 0]);
    // Angebot verbraucht: zweite Auswahl ohne Menü tut nichts
    expect(E.chooseFloor(a.player, a, 0)).toBeNull();
  });
  it('einzelner Jumppoint springt ohne Menü direkt', async () => {
    coords.set(1, [300, 300, 10]);
    await pressE(a.player, a);
    expect(coords.get(1)).toEqual([400, 400, 10]);
    expect(to(1, 'window_show')).toHaveLength(0);
  });
  it('L am Dach schließt nur das Dach; abgeschlossen = nicht wählbar; fremde Fraktion darf nicht', async () => {
    coords.set(1, [100, 100, 50]);
    a.fractionId = 12;
    await pressL(a.player, a);
    expect(P.jumpPointList()[0]!.locked).toBe(false);
    a.fractionId = 7; // Army darf SAPD-Schlösser
    await pressL(a.player, a);
    expect(P.jumpPointList().map((j) => j.locked)).toEqual([true, false, false]);
    expect(sqls('UPDATE `jumppoint`')[0]!.params).toEqual([1, 1]);
    await pressE(a.player, a);
    expect(notes(1).at(-1)).toBe('Der Aufzug ist hier abgeschlossen!');
    coords.set(1, [100, 100, 0]);
    await pressE(a.player, a);
    const menu = JSON.parse(String(to(1, 'window_show').at(-1)!.args[1])) as { options: { title: string; function: string }[] };
    expect(menu.options[1]).toMatchObject({ title: 'Ebene 3 – abgeschlossen', function: 'nativeUI_close' });
  });
  it('Auswahl wird erneut geprüft: inzwischen abgeschlossen oder weggegangen', async () => {
    coords.set(1, [100, 100, 10]);
    await pressE(a.player, a);
    P.jumpPointList()[1]!.locked = true;
    expect(E.chooseFloor(a.player, a, 1)).toBe('Dieses Stockwerk ist abgeschlossen.');
    P.jumpPointList()[1]!.locked = false;
    await pressE(a.player, a);
    coords.set(1, [120, 100, 10]);
    expect(E.chooseFloor(a.player, a, 0)).toBe('Du stehst nicht mehr am Aufzug.');
  });
  it('koppeln: neuer Aufzug bzw. Zusammenlegen mit bestehendem', async () => {
    const r = await E.couple([3, 1]);
    expect(r).toEqual({ elevator: 4 });
    expect(P.jumpPointList().map((j) => j.elevator)).toEqual([4, 4, 4]);
    expect(await E.couple([3])).toHaveProperty('error');
  });
});

describe('JUMPVEH: Jumppoints mit Fahrzeug', () => {
  const CAR = 500;
  const jp = (over: Row) => P.newJumpPoint({ id: 8, x: 100, y: 100, z: 10, xx: 200, yy: 200, zz: 20, fractionID: 3, locked: 0, vehicle: 1, vehicle_r_a: null, vehicle_r_b: 90, ...over });
  const jumps = (src: number) => to(src, 'iv:jump:vehicle').map((e) => e.args);
  beforeEach(() => {
    P.setPlaces([jp({})]);
    inVeh.set(1, CAR);
    drivers.set(CAR, 1);
    worldVehicles.add(CAR);
    coords.set(CAR, [103, 100, 10]);
    coords.set(1, [103, 100, 10]);
  });
  afterEach(() => {
    inVeh.clear();
    drivers.clear();
    worldVehicles.clear();
  });
  it('mit Flag: Fahrzeug springt samt Ankunftsrichtung, der Ped wird nicht herausgezogen', async () => {
    await pressE(a.player, a);
    expect(jumps(1)).toEqual([[CAR + 1000, 200, 200, 20, 90]]);
    expect(coords.get(1)).toEqual([103, 100, 10]);
    coords.set(1, [200, 200, 20]);
    await pressE(a.player, a);
    expect(jumps(1)[1]).toEqual([CAR + 1000, 100, 100, 10, null]);
  });
  it('Mitfahrer gelten als vom Server versetzt', async () => {
    inVeh.set(2, CAR);
    o.player.lastServerMove = 0;
    await pressE(a.player, a);
    expect(o.player.lastServerMove).toBeGreaterThan(0);
    expect(o.exitPoint).toBe(true);
  });
  it('ohne Flag: im Fahrzeug gesperrt, zu Fuß wie bisher', async () => {
    P.setPlaces([jp({ vehicle: 0 })]);
    coords.set(1, [100, 100, 10]);
    await pressE(a.player, a);
    expect(jumps(1)).toHaveLength(0);
    expect(coords.get(1)).toEqual([100, 100, 10]);
    expect(notes(1).at(-1)).toBe('Hier kommst du nur zu Fuß durch.');
    inVeh.clear();
    await pressE(a.player, a);
    expect(coords.get(1)).toEqual([200, 200, 20]);
  });
  it('Standard der Datenbank ist „nur zu Fuß“', () => {
    expect(P.newJumpPoint({ id: 1 })).toMatchObject({ vehicle: false, headingA: null, headingB: null });
  });
  it('Beifahrer, Schloss und blockierte Ausfahrt verhindern den Sprung', async () => {
    drivers.set(CAR, 2);
    await pressE(a.player, a);
    expect(notes(1).at(-1)).toBe('Das kann nur der Fahrer.');
    drivers.set(CAR, 1);
    worldVehicles.add(501);
    coords.set(501, [201, 200, 20]);
    await pressE(a.player, a);
    expect(notes(1).at(-1)).toBe('Die andere Seite ist durch ein Fahrzeug blockiert.');
    worldVehicles.delete(501);
    P.jumpPointList()[0]!.locked = true;
    await pressE(a.player, a);
    expect(notes(1).at(-1)).toBe('Die Tür ist abgeschlossen!');
    expect(jumps(1)).toHaveLength(0);
  });
  it('Autoaufzug: Menü zeigt im Fahrzeug nur freigegebene Stockwerke', async () => {
    P.setPlaces([jp({ elevator: 4, xx: 100, yy: 100, zz: 50, floor_b: 'Parkdeck' }), jp({ id: 9, elevator: 4, xx: 100, yy: 100, zz: 80, floor_b: 'Büro', vehicle: 0 })]);
    await pressE(a.player, a);
    const menu = JSON.parse(String(to(1, 'window_show').at(-1)!.args[1])) as { options: { title: string }[] };
    expect(menu.options.map((x) => x.title)).toEqual(['Exit', 'Parkdeck', 'Ebene 1 (hier)']);
    expect(E.chooseFloor(a.player, a, 0)).toBe('');
    expect(jumps(1)).toEqual([[CAR + 1000, 100, 100, 50, 90]]);
    // Aussteigen zwischen Menü und Auswahl bricht ab
    await pressE(a.player, a);
    inVeh.clear();
    expect(E.chooseFloor(a.player, a, 0)).toBe('Ein- oder Aussteigen hat die Fahrt abgebrochen.');
  });
  it('/jumppoint: Freigabe und Ankunftsrichtung werden gespeichert und gelten sofort', async () => {
    (await import('../src/server/world/jumppoint-admin')).registerJumppointAdmin();
    const { commandHandler } = await import('../src/server/chat/registry');
    const run = (line: string) => {
      const words = line.split(' ');
      return commandHandler('/jumppoint')!({ p: a.player, c: a, words, check: words } as unknown as Parameters<NonNullable<ReturnType<typeof commandHandler>>>[0]);
    };
    a.player.data.set('adminlevel', 0);
    P.setPlaces([jp({ vehicle: 0 })]);
    await run('/jumppoint fahrzeug 8 an');
    expect(P.jumpPointList()[0]!.vehicle).toBe(false); // ohne Recht
    a.player.data.set('adminlevel', 8);
    await run('/jumppoint fahrzeug 8 an');
    expect(P.jumpPointList()[0]!.vehicle).toBe(true);
    expect(sqls('SET `vehicle` =').at(-1)!.params).toEqual([1, 8]);
    await run('/jumppoint richtung 8');
    expect(P.jumpPointList()[0]!.headingA).toBe(0);
    expect(sqls('`vehicle_r_a` =').at(-1)!.params).toEqual([0, 8]);
    await run('/jumppoint richtung 8 aus');
    expect(P.jumpPointList()[0]!.headingA).toBeNull();
    await run('/jumppoint aufbrechen 8 schweissbrenner 90');
    expect(P.jumpPointList()[0]).toMatchObject({ breakItem: 66, breakSeconds: 90 });
    await run('/jumppoint aufbrechen 8 hammer');
    expect(P.jumpPointList()[0]!.breakItem).toBe(66);
    a.player.data.set('adminlevel', 0);
  });
});

describe('JUMPBREAK / SECALARM: Aufbrechen mit Notruf', () => {
  let svc: typeof import('../src/server/phone/service');
  const calls = () => [...svc.serviceCalls('lspd').values()].map((x) => ({ name: x.name, text: x.text, x: x.x, y: x.y, z: x.z }));
  const jp = (over: Row = {}) => P.newJumpPoint({ id: 8, x: 100, y: 100, z: 10, xx: 200, yy: 200, zz: 20, fractionID: 3, locked: 1, description: 'FIB Lobby', ...over });
  beforeAll(async () => {
    svc = await import('../src/server/phone/service');
    (await import('../src/server/world/jumppoint-break')).registerJumppointBreak();
  });
  beforeEach(() => {
    svc.clearServiceCalls();
    D.setDoors([]);
    P.setPlaces([jp()]);
    o.fractionId = 2;
    o.duty = true;
    coords.set(1, [200, 200, 20]);
    a.inv.addItem(65, 1);
  });
  afterEach(() => {
    o.duty = false;
  });
  it('Jumppoint: öffnet, wird gespeichert, Notruf mit Standort des benutzten Endes', async () => {
    instantTimers();
    await dispatchItemUse(a.player, a, 65);
    expect(P.jumpPointList()[0]!.locked).toBe(false);
    expect(sqls('UPDATE `jumppoint`')[0]!.params).toEqual([8]);
    expect(calls()).toEqual([{ name: 'FIB Lobby', text: 'Es wurde ein Sicherheitsalarm gemeldet', x: 200, y: 200, z: 20 }]);
    expect(notes(2)).toEqual(['Es wurde ein Sicherheitsalarm gemeldet: FIB Lobby']);
    // bereits offen: kein zweiter Alarm
    a.inv.addItem(65, 1);
    await dispatchItemUse(a.player, a, 65);
    expect(calls()).toHaveLength(1);
  });
  it('Notruf erst nach Erfolg: während des Aufbrechens und bei Abbruch keiner', async () => {
    const pending: (() => void)[] = [];
    (globalThis as { setTimeout: unknown }).setTimeout = (fn: () => void) => (pending.push(fn), 0);
    await dispatchItemUse(a.player, a, 65);
    expect(pending.length).toBeGreaterThan(0);
    expect(calls()).toHaveLength(0);
    a.task += 1; // E gedrückt
    for (const fn of pending.splice(0)) fn();
    expect(P.jumpPointList()[0]!.locked).toBe(true);
    expect(calls()).toHaveLength(0);
    a.itemUse = false;
  });
  it('break_item: falsches Werkzeug und „nicht aufbrechbar“ bleiben zu', async () => {
    instantTimers();
    for (const item of [66, 0]) {
      P.setPlaces([jp({ break_item: item })]);
      await dispatchItemUse(a.player, a, 65);
      expect(P.jumpPointList()[0]!.locked).toBe(true);
    }
    expect(calls()).toHaveLength(0);
  });
  it('ohne Fraktion: schließt von selbst wieder, offener Zustand wird nicht gespeichert', async () => {
    const pending: (() => void)[] = [];
    (globalThis as { setTimeout: unknown }).setTimeout = (fn: () => void) => (pending.push(fn), 0);
    P.setPlaces([jp({ fractionID: -1 })]);
    await dispatchItemUse(a.player, a, 65);
    for (const fn of pending.splice(0)) fn();
    expect(P.jumpPointList()[0]!.locked).toBe(false);
    expect(sqls('UPDATE `jumppoint`')).toHaveLength(0);
    for (const fn of pending.splice(0)) fn();
    expect(P.jumpPointList()[0]!.locked).toBe(true);
  });
  it('Aufzug: nur das abgeschlossene Stockwerk wird geöffnet', async () => {
    P.setPlaces([jp({ elevator: 4, floor_b: 'Dach' }), jp({ id: 9, elevator: 4, xx: 100, yy: 100, zz: 0 })]);
    instantTimers();
    await dispatchItemUse(a.player, a, 65);
    expect(P.jumpPointList().map((j) => j.locked)).toEqual([false, true]);
    expect(calls()[0]).toMatchObject({ name: 'Aufzug Dach', z: 20 });
  });
  it('Tür: Notruf zum Standort der Tür, keine doppelte Meldung an das PD', async () => {
    P.setPlaces([]);
    coords.set(1, [10, 10, 10]);
    D.setDoors([D.newDoor(doorRow({ itemID: 65, fraction_id: 2, name: 'Mission Row' }))]);
    instantTimers();
    await dispatchItemUse(a.player, a, 65);
    expect(calls()).toEqual([{ name: 'Mission Row', text: 'Es wurde ein Sicherheitsalarm gemeldet', x: 10, y: 10, z: 10 }]);
    expect(notes(2)).toEqual(['Es wurde ein Sicherheitsalarm gemeldet: Mission Row']);
  });
});

describe('Uhrzeit (WRL-04)', () => {
  it('Login-Bildschirm bekommt die Serverzeit in Sekunden seit Mitternacht', async () => {
    const clock = await import('../src/server/world/clock');
    expect(clock.serverSecondOfDay(new Date(2026, 11, 12, 17, 30, 15))).toBe(63_015);
    clock.registerClock();
    const { hooks } = await import('../src/server/core/hooks');
    await hooks.loginScreen.run(a.player);
    const sec = Number(to(1, 'iv:clock').at(-1)!.args[0]);
    expect(Math.abs(sec - clock.serverSecondOfDay())).toBeLessThanOrEqual(1);
  });
});

describe('DEFCON-Automatik (OPEN-W3)', () => {
  it('23:00 → 3 und 17:00 → 4, je einmal mit Durchsage', async () => {
    const clock = await import('../src/server/world/clock');
    const { world } = await import('../src/server/core/world');
    world.defconLevel = 1;
    clock.checkDefcon(new Date(2026, 11, 12, 16, 59, 30));
    expect(world.defconLevel).toBe(1);
    clock.checkDefcon(new Date(2026, 11, 12, 17, 0, 10));
    expect(world.defconLevel).toBe(4);
    const announces = () => emitted.filter((e) => e.name === 'announce_send' || e.name.includes('announce')).length;
    const n = announces();
    world.defconLevel = 2;
    clock.checkDefcon(new Date(2026, 11, 12, 17, 0, 40)); // gleiche Minute: nicht nochmal
    expect(world.defconLevel).toBe(2);
    expect(announces()).toBe(n);
    clock.checkDefcon(new Date(2026, 11, 12, 23, 0, 5));
    expect(world.defconLevel).toBe(3);
    expect(n).toBeGreaterThan(0);
  });
});
