import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** ECO-07 Tankstellen und Ölpumpen. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const inVeh = new Map<number, number>();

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
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  SetVehicleDoorsLocked: () => undefined,
  DeleteEntity: () => undefined,
  Entity: () => ({ state: { set: () => undefined, get: () => undefined } }),
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let member = false;
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `business_member`')) return (member ? [{ 1: 1 }] : []) as unknown as T[];
    if (sql.includes('FROM `business`')) return [{ name: 'Öl AG', money: 0 }] as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
type Veh = import('../src/server/vehicles/vehicle').IvVehicle;
let a: Ch;
let F: typeof import('../src/server/vehicles/fuel');
let V: typeof import('../src/server/vehicles/vehicle');
let pressE: typeof import('../src/server/keypress/press-e').pressE;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const sqls = (part: string) => executed.filter((e) => e.sql.includes(part));

let car: Veh;
let tanker: Veh;
const station = (): import('../src/server/vehicles/fuel').FuelStation => ({
  id: 3, x: 100, y: 0, z: 0, name: 'Tanke', price: 0, liters: 100, benzin: 2, diesel: 1.5, electro: 1, kerosin: 3, ownerBusinessId: 0, sellable: true,
  pumps: [{ x: 102, y: 0, z: 0, type: 0 }, { x: 110, y: 0, z: 0, type: 1 }],
});
const pump = (): import('../src/server/vehicles/fuel').OilPump => ({ id: 1, x: 500, y: 0, z: 0, amount: 100, price: 0, ownerBusinessId: 7 });

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb({ ...fakeDb, transaction: async (fn: (q: Queryable) => Promise<unknown>) => fn(fakeDb) } as unknown as import('../src/server/core/db').Database);
  F = await import('../src/server/vehicles/fuel');
  V = await import('../src/server/vehicles/vehicle');
  ({ pressE } = await import('../src/server/keypress/press-e'));
  F.registerFuel();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const p = players.get(1);
  p.accountId = 10;
  a = new chars.Character(p, 10, 100);
  a.loaded = true;
  a.online = true;
  chars.characters.set(10, a);
  car = new V.IvVehicle({ id: 11, typeId: 5, fuel: 10, fuelMax: 60, fuelType: 2, maxWeight: 50, displayName: 'Auto' });
  tanker = new V.IvVehicle({ id: 12, typeId: 795, fuel: 10, fuelMax: 60, fuelType: 1, maxWeight: 50, displayName: 'Tanker', numberPlate: 'OIL' });
  car.entity = 55;
  tanker.entity = 56;
  V.addVehicle(car);
  V.addVehicle(tanker);
  V.indexEntity(car);
  V.indexEntity(tanker);
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  member = false;
  F.setFuel([station()], [pump()]);
  coords.set(1, [101, 1, 0]);
  coords.set(55, [102, 1, 0]);
  coords.set(56, [503, 0, 0]);
  a.moneyHand = 1000;
  a.duty = false;
  a.fractionId = 0;
  car.fuel = 10;
  car.fuelType = 2;
  car.fractionId = 0;
  car.engine = false;
  car.locked = false;
  tanker.trunk.clear();
  inVeh.clear();
  a.player.data.delete('fuelWindow');
  a.player.data.delete('oilpumpWindow');
});

describe('Tanken', () => {
  it('OPEN-E1: Jobfahrzeug (−1002) und −1003 können nicht getankt werden', async () => {
    const sp = await import('../src/server/vehicles/special');
    sp.addSpecialVehicle({ entity: 777, id: -1002, accountId: a.accountId, locked: false, engine: false, info: '', lockLabel: '' });
    await call('menu_veh_fillFuel', 1, -1002);
    expect(notes(1).at(-1)).toBe('Der Fahrzeug kann nicht getankt werden!');
    sp.removeSpecialVehicle(777);
    const before = notes(1).length;
    await call('menu_veh_fillFuel', 1, -1002); // kein eigenes Jobfahrzeug → still (Bestand)
    expect(notes(1).length).toBe(before);
  });
  it('Säulenart, Motor und Tür werden geprüft', async () => {
    car.fuelType = 0;
    await call('menu_veh_fillFuel', 1, 11);
    expect(notes(1).at(-1)).toBe('Du steht an der falschen Tanksäule!');
    car.fuelType = 2;
    car.engine = true;
    await call('menu_veh_fillFuel', 1, 11);
    expect(notes(1).at(-1)).toBe('Der Motor vom Fahrzeug muss ausgemacht werden!');
    car.engine = false;
    await call('menu_veh_fillFuel', 1, 11);
    const w = JSON.parse(String(to(1, 'window_show').at(-1)!.args[1]));
    expect(w).toMatchObject({ id: 3, type: 'Benzin', company: 'Staat', price: 2, maxFuel: 50, vehicleID: 11 });
  });
  it('SEC-56: Bezahlen nur mit Fenster, Art aus dem Fahrzeug, keine negative Menge', async () => {
    await call('fuelStation_pay', 1, 10, 11, 3, 'Elektro');
    expect(car.fuel).toBe(10);
    await call('menu_veh_fillFuel', 1, 11);
    await call('fuelStation_pay', 1, -10, 11, 3, 'Benzin');
    expect(a.moneyHand).toBe(1000);
    await call('fuelStation_pay', 1, 20, 11, 3, 'Elektro');
    expect(car.fuel).toBe(30);
    expect(a.moneyHand).toBe(960);
    expect(notes(1).at(-1)).toBe('Du hast $40 bezahlt!');
    await call('fuelStation_pay', 1, 5, 11, 3, 'Benzin'); // Fenster verbraucht
    expect(car.fuel).toBe(30);
  });
  it('Tankstelle im Business-Besitz: Vorrat sinkt, Einnahmen gebucht, leer = Abbruch', async () => {
    F.stationById(3)!.ownerBusinessId = 9;
    await call('menu_veh_fillFuel', 1, 11);
    await call('fuelStation_pay', 1, 200, 11, 3, '');
    expect(notes(1).at(-1)).toBe('Die Tankstelle ist leer!');
    await call('fuelStation_pay', 1, 40, 11, 3, '');
    expect(F.stationById(3)!.liters).toBe(60);
    expect(sqls('UPDATE `business`')[0]!.params).toEqual([80, 9]);
    expect(sqls('UPDATE `fuelstation`')[0]!.params).toEqual([60, 3]);
  });
  it('Dienstfahrzeug: Arbeitgeber zahlt, nur im Dienst', async () => {
    car.fractionId = 2;
    await call('menu_veh_fillFuel', 1, 11);
    await call('fuelStation_pay', 1, 10, 11, 3, '');
    expect(notes(1).at(-1)).toBe('Du bist nicht im Dienst!');
    a.duty = true;
    a.fractionId = 2;
    await call('fuelStation_pay', 1, 10, 11, 3, '');
    expect(a.moneyHand).toBe(1000);
    expect(car.fuel).toBe(20);
    expect(notes(1).at(-1)).toBe('Kosten fürs Tanken $20 vom Arbeitgeber übernommen!');
  });
});

describe('Ölpumpe und Tanklaster', () => {
  it('SEC-56: Befüllen nur mit Berechtigung und nur Tanklaster an der Pumpe', async () => {
    coords.set(1, [501, 0, 0]);
    await pressE(a.player, a);
    const w = JSON.parse(String(to(1, 'window_show').at(-1)!.args[1]));
    expect(w).toMatchObject({ id: 1, owner: 'Öl AG', liters: 100, permission: false, vehicles: [{ id: 12, displayName: 'Tanker', numplate: 'OIL' }] });
    await call('oilpump_fill', 1, 12);
    expect(F.fillingJobs().size).toBe(0);
    member = true;
    await call('oilpump_fill', 1, 11); // kein Tanklaster
    expect(F.fillingJobs().size).toBe(0);
    await call('oilpump_fill', 1, 12);
    expect(F.fillingJobs().get(12)).toBe(1);
    await call('oilpump_fill', 1, 12);
    expect(notes(1).at(-1)).toBe('Der Tanklaster wird schon befüllt!');
  });
  it('BUG-71: Befüllen endet, wenn der Laster wegfährt – die Pumpe bleibt', async () => {
    F.fillingJobs().set(12, 1);
    await F.fillTick();
    expect(tanker.trunk.amount(212)).toBe(1);
    expect(F.oilPumpById(1)!.amount).toBe(99);
    coords.set(56, [600, 0, 0]);
    await F.fillTick();
    expect(F.fillingJobs().size).toBe(0);
    expect(F.oilPumpById(1)).toBeDefined();
  });
  it('Entladen an der Tankstelle per E, ein Fass = 1,6912 Liter', async () => {
    tanker.trunk.add(212, 2);
    coords.set(56, [100, 5, 0]);
    coords.set(1, [100, 5, 0]);
    inVeh.set(a.player.ped, 56);
    await pressE(a.player, a);
    expect(notes(1).at(-1)).toBe('Der Tanklaster wird entladen!');
    await F.unloadTick();
    await F.unloadTick();
    await F.unloadTick();
    expect(F.stationById(3)!.liters).toBeCloseTo(103.3824, 4);
    expect(F.unloadingJobs().size).toBe(0);
  });
  it('Förderung nur in Business-Besitz, max. 4800', async () => {
    F.oilPumpById(1)!.amount = 4790;
    await F.pumpOil(() => 0); // +35 würde überlaufen
    expect(F.oilPumpById(1)!.amount).toBe(4790);
    F.oilPumpById(1)!.amount = 100;
    await F.pumpOil(() => 0.999);
    expect(F.oilPumpById(1)!.amount).toBe(183);
    F.oilPumpById(1)!.ownerBusinessId = 0;
    await F.pumpOil(() => 0);
    expect(F.oilPumpById(1)!.amount).toBe(183);
  });
});
