import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * CHIPTUNE 19.12.2026 (vehicles/chiptuning.ts, Migration V129): Kauf nur mit Schwarzgeld am Händler, Einbau nur durch
 * Mechaniker im Fahrzeug, Speedcap-Bonus, OBD Scanner nur für Staatsfraktionen im Dienst.
 */
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, [number, number, number]>();
const inVeh = new Map<number, number>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (ent: number) => coords.get(ent) ?? [0, 0, 0],
  GetEntityHeading: () => 0,
  GetEntityHealth: () => 200,
  GetPedArmour: () => 0,
  GetHashKey: () => 1,
  GetPlayerRoutingBucket: () => 0,
  GetEntityRoutingBucket: () => 0,
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  GetPedInVehicleSeat: () => 0,
  FreezeEntityPosition: () => undefined,
  ClearPedTasks: () => undefined,
  DoesEntityExist: (ent: number) => ent === VEH_ENT,
  DropPlayer: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 42 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb as unknown as Queryable);
  },
};
const q = fakeDb as unknown as Queryable;

const VEH_ENT = 500;
type Ch = import('../src/server/character/character').Character;
let CT: typeof import('../src/server/vehicles/chiptuning');
let settings: typeof import('../src/server/core/server-settings');
let veh: import('../src/server/vehicles/vehicle').IvVehicle;
let civ: Ch;
let mech: Ch;
let cop: Ch;

const notes = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => JSON.parse(String(e.args[0])).text as string);

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  CT = await import('../src/server/vehicles/chiptuning');
  settings = await import('../src/server/core/server-settings');
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 710, name: 'Schwarzgeld', weight: 0.01 },
    { itemID: 740, name: 'Chip Tuning', weight: 0.2 },
    { itemID: 741, name: 'OBD Scanner', weight: 0.5 },
  ]);
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fractionId: number, duty: boolean, jobId = 0): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { loaded: true, online: true, fractionId, duty, jobId, firstname: 'Max', lastname: `Nummer${src}` });
    chars.characters.set(p.accountId, c);
    return c;
  };
  civ = mk(1, 0, false);
  mech = mk(2, 0, false, 3);
  cop = mk(3, 2, true); // SAPD im Dienst
  const V = await import('../src/server/vehicles/vehicle');
  veh = new V.IvVehicle({ id: 77, numberPlate: 'IV 123', chip_tuning: 0 });
  veh.entity = VEH_ENT;
  V.addVehicle(veh);
});

beforeEach(() => {
  vi.useFakeTimers();
  emitted.length = 0;
  executed.length = 0;
  settings.resetSettingValues();
  CT.setChipPoints([{ id: 1, name: 'Garage', pos: { x: 100, y: 100, z: 30 }, pedId: 9 }]);
  inVeh.clear();
  veh.chipTuning = false;
  coords.set(VEH_ENT, [100, 103, 30]);
  for (const [src, c] of [[1, civ], [2, mech], [3, cop]] as const) {
    c.inv.removeItems();
    c.inv.removeBackpackItems();
    c.itemUse = false;
    c.dead = false;
    coords.set(src, [100, 101, 30]);
  }
});
afterEach(() => vi.useRealTimers());

describe('CHIPTUNE Kauf', () => {
  it('nur mit genug Schwarzgeld; Preis in vollen Bündeln, Bargeld zählt nicht', () => {
    expect(CT.chipPriceBundles()).toBe(250);
    civ.moneyHand = 1_000_000;
    civ.inv.addItem(710, 249);
    expect(CT.buyChip(civ).ok).toBe(false);
    expect(civ.inv.getItemAmount(740)).toBe(0);
    expect(civ.inv.getItemAmount(710)).toBe(249);
    civ.inv.addItem(710, 1);
    expect(CT.buyChip(civ).ok).toBe(true);
    expect(civ.inv.getItemAmount(740)).toBe(1);
    expect(civ.inv.getItemAmount(710)).toBe(0);
    expect(civ.moneyHand).toBe(1_000_000);
  });
  it('Preis aus /settings, wird aufgerundet', async () => {
    await settings.setSetting(q, 'chiptuning.price', 1_050, 1);
    expect(CT.chipPriceBundles()).toBe(11);
  });
  it('nicht am Händler bzw. Staat im Dienst: kein Kauf', () => {
    cop.inv.addItem(710, 300);
    expect(CT.buyChip(cop).ok).toBe(false);
    civ.inv.addItem(710, 300);
    coords.set(1, [200, 200, 30]);
    expect(CT.buyChip(civ).ok).toBe(false);
    expect(civ.inv.getItemAmount(710)).toBe(300);
  });
});

describe('CHIPTUNE Einbau', () => {
  it('nur Mechaniker, nur im Fahrzeug, nicht doppelt', () => {
    inVeh.set(1, VEH_ENT);
    expect(CT.installTarget(civ.player, civ)).toMatch(/Nur ein Mechaniker/);
    expect(CT.installTarget(mech.player, mech)).toMatch(/im Fahrzeug sitzen/);
    inVeh.set(2, VEH_ENT);
    expect(CT.installTarget(mech.player, mech)).toBe(veh);
    veh.chipTuning = true;
    expect(CT.installTarget(mech.player, mech)).toMatch(/bereits/);
  });
  it('nach Ablauf: Item verbraucht, Fahrzeug markiert und gespeichert, Bonus wirkt', async () => {
    inVeh.set(2, VEH_ENT);
    mech.inv.addItem(740, 1);
    expect(CT.chipBonusFor(VEH_ENT)).toBe(0);
    expect(CT.useChipTuning(mech.player, mech)).toBe(true);
    await vi.advanceTimersByTimeAsync(46_000);
    expect(mech.inv.getItemAmount(740)).toBe(0);
    expect(veh.chipTuning).toBe(true);
    expect(executed.some((e) => e.sql.includes('SET `chip_tuning` = 1') && e.params[0] === 77)).toBe(true);
    expect(CT.chipBonusFor(VEH_ENT)).toBe(5);
    await settings.setSetting(q, 'chiptuning.bonusKmh', 8, 1);
    expect(CT.chipBonusFor(VEH_ENT)).toBe(8);
  });
});

describe('CHIPTUNE OBD Scanner', () => {
  it('nur Staatsfraktion im Dienst', () => {
    expect(CT.canUseScanner(cop)).toBe(true);
    expect(CT.canUseScanner(civ)).toBe(false);
    cop.duty = false;
    expect(CT.canUseScanner(cop)).toBe(false);
    cop.duty = true;
  });
  it('meldet Chip-Tuning mit Kennzeichen und verbraucht den Scanner nicht', async () => {
    cop.inv.addItem(741, 1);
    veh.chipTuning = true;
    expect(CT.useObdScanner(cop.player, cop)).toBe(true);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(notes(3).some((t) => t.includes('IV 123') && t.includes('Chip-Tuning gefunden'))).toBe(true);
    expect(cop.inv.getItemAmount(741)).toBe(1);
    veh.chipTuning = false;
    emitted.length = 0;
    expect(CT.useObdScanner(cop.player, cop)).toBe(true);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(notes(3).some((t) => t.includes('kein Chip-Tuning'))).toBe(true);
  });
});

describe('CHIPTUNE Migration V129', () => {
  it('Items 740/741, Fahrzeugspalte in VEHICLE_SELECT', async () => {
    const M = await import('../src/server/migrations/v129-chiptuning');
    expect(M.CHIPTUNE_ITEMS.map((x) => x[0])).toEqual([740, 741]);
    expect(M.OBD_FRACTIONS).toEqual([2, 3, 6, 7]);
    const V = await import('../src/server/vehicles/vehicle');
    expect(V.VEHICLE_SELECT).toContain('cv.`chip_tuning`');
  });
});
