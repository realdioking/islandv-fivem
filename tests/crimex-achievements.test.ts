import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * CRIMEX (13.12.2026, docs/specs/CRIMEX-wertsachen-hehler.md): Erfolge für Einbruch, Schmuggel und Geldwäsche.
 * Zähler nur bei Erfolg (Einbruch nach Aufbrechen + Betreten, Schmuggel nur „delivered“, Geldwäsche erst nach Gutschrift
 * bzw. Abholung), keine Doppelzählung. Der echte Erfolgs-Stand wird geprüft (achievementEntryForTests); trackAchievementById
 * ist zusätzlich gespiegelt, um Offline-Gutschriften (Firmenkonto) ohne DB-Umweg zu sehen.
 */
const tracked = vi.hoisted(() => ({ byId: [] as [number, string, number][] }));
vi.mock('../src/server/character/achievements', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/server/character/achievements')>();
  return {
    ...actual,
    trackAchievementById: (id: number, stat: string, amount = 1) => {
      tracked.byId.push([id, stat, amount]);
      return Promise.resolve();
    },
  };
});

const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, [number, number, number]>();
const buckets = new Map<number, number>();
const seat = new Map<number, number>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (ped: number) => coords.get(ped) ?? [0, 0, 0],
  SetEntityCoords: (ped: number, x: number, y: number, z: number) => coords.set(ped, [x, y, z]),
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetEntityHealth: () => 200,
  GetPedArmour: () => 0,
  GetHashKey: () => 1,
  GetPlayerRoutingBucket: (src: string) => buckets.get(Number(src)) ?? 0,
  SetPlayerRoutingBucket: (src: string, b: number) => buckets.set(Number(src), b),
  GetEntityRoutingBucket: () => 0,
  GetVehiclePedIsIn: (ped: number) => seat.get(ped) ?? 0,
  GetVehicleType: () => 'boat',
  GetAllVehicles: () => [],
  DoesEntityExist: () => false,
  FreezeEntityPosition: () => undefined,
  ClearPedTasks: () => undefined,
  CancelEvent: () => undefined,
  DropPlayer: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let answer: (sql: string) => Row[] = () => [];
const fakeDb = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    return answer(sql) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 7 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb as unknown as Queryable);
  },
};

type Ch = import('../src/server/character/character').Character;
let A: typeof import('../src/server/character/achievements');
let chars: typeof import('../src/server/character/character');
let houses: typeof import('../src/server/housing/houses');
let B: typeof import('../src/server/crime/burglary');
let SM: typeof import('../src/server/economy/smuggling');
let L: typeof import('../src/server/economy/laundering');
let tuning: typeof import('../src/server/core/tuning');
let settings: typeof import('../src/server/core/server-settings');
let thief: Ch;
let smuggler: Ch;
let washer: Ch;

const stat = (c: Ch, s: string) => A.achievementEntryForTests(c.characterId)?.stats.get(s as never) ?? 0;
const mk = async (src: number): Promise<Ch> => {
  const { players } = await import('../src/server/core/player');
  const p = players.get(src);
  p.accountId = src * 10;
  const c = new chars.Character(p, p.accountId, src * 100);
  Object.assign(c, { loaded: true, online: true, fractionId: 0, duty: false, firstname: 'Test', lastname: String(src) });
  chars.characters.set(p.accountId, c);
  return c;
};
const INTERIOR = { id: 1, name: 'Haus', x: 100, y: 100, z: 10, r: 0, ipl: '' };
const house = () =>
  houses.newHouse({ id: 5, x: 0, y: 0, z: 0, price: 1000, rent: 0, renterLimit: 0, buildingLevel: 0, interior: 1, ownerCharacterID: 0, ownerBusinessID: 0, sold: 0, open: 0 });

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  A = await import('../src/server/character/achievements');
  chars = await import('../src/server/character/character');
  houses = await import('../src/server/housing/houses');
  B = await import('../src/server/crime/burglary');
  SM = await import('../src/server/economy/smuggling');
  L = await import('../src/server/economy/laundering');
  tuning = await import('../src/server/core/tuning');
  settings = await import('../src/server/core/server-settings');
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 65, name: 'Dietrich', type_id: 6, weight: 0.15, usable: true },
    { itemID: 710, name: 'Schwarzgeld', weight: 0.01 },
    { itemID: 711, name: 'Schmuggelkiste', weight: 5 },
  ]);
  houses.registerHouses();
  B.registerBurglary();
  thief = await mk(1);
  smuggler = await mk(5);
  washer = await mk(6);
  const V = await import('../src/server/vehicles/vehicle');
  const v = new V.IvVehicle({ id: 31, vehicleType: 2, fractionID: 0, vehicleName: 'Dinghy', displayName: 'Dinghy' } as unknown as Row);
  v.entity = 601;
  V.addVehicle(v);
});

beforeEach(async () => {
  vi.useFakeTimers();
  emitted.length = 0;
  executed.length = 0;
  tracked.byId.length = 0;
  answer = () => [];
  coords.clear();
  buckets.clear();
  seat.clear();
  A.resetAchievementsForTests();
  settings.resetSettingValues();
  for (const c of [thief, smuggler, washer]) {
    await A.loadAchievements(c.characterId, fakeDb as unknown as Queryable);
    c.inv.removeItems();
    c.inv.removeBackpackItems();
    c.moneyHand = 0;
    c.itemUse = false;
    c.inHouseId = -1;
  }
  tuning.setQuickTest(true);
});
afterEach(() => {
  vi.useRealTimers();
  tuning.setQuickTest(null);
});

describe('Definitionen', () => {
  it('Kategorie „Untergrund“: je drei Stufen Einbruch, Schmuggel, Geldwäsche (in $), ohne Belohnung', () => {
    const by = (s: string) => A.ACHIEVEMENTS.filter((a) => a.stat === s);
    expect(by('burglaries').map((a) => a.target)).toEqual([1, 10, 50]);
    expect(by('smuggleDeliveries').map((a) => a.target)).toEqual([1, 10, 50]);
    expect(by('launderedAmount').map((a) => a.target)).toEqual([10_000, 100_000, 1_000_000]);
    for (const a of [...by('burglaries'), ...by('smuggleDeliveries'), ...by('launderedAmount')]) expect(a.category).toBe('Untergrund');
    const view = A.achievementList(washer).list.find((x) => x.id === 'launder_10k')!;
    expect(view).toMatchObject({ target: 10_000, unit: '$', progress: 0 });
  });
});

describe('Einbruch', () => {
  beforeEach(() => {
    B.resetBurglary();
    houses.setHouses([house()], [INTERIOR]);
    for (const c of chars.characters.values()) if (c !== thief) chars.characters.delete(c.accountId);
    thief.inv.addItem(65, 1);
  });
  afterEach(() => {
    chars.characters.set(smuggler.accountId, smuggler);
    chars.characters.set(washer.accountId, washer);
  });
  it('zählt genau einmal nach erfolgreichem Aufbrechen und Betreten – Durchsuchen zählt nicht mit', async () => {
    expect(B.interceptHouseLockpick(thief.player, thief, () => 0)).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(thief.inHouseId).toBe(5);
    expect(stat(thief, 'burglaries')).toBe(1);
    coords.set(1, [100, 100, 10]);
    B.searchSpot(thief.player, thief, () => 0.5);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(stat(thief, 'burglaries')).toBe(1);
  });
  it('Fehlschlag beim Aufbrechen zählt nicht', async () => {
    B.interceptHouseLockpick(thief.player, thief, () => 0.99);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(thief.inHouseId).toBe(-1);
    expect(stat(thief, 'burglaries')).toBe(0);
  });
});

describe('Schmuggel', () => {
  const ROUTE = { id: 1, name: 'Hafen → Bucht', kind: 'sea' as const, start: { x: 0, y: 0, z: 1 }, drop: { x: 1000, y: 0, z: 1 }, enabled: true };
  beforeEach(async () => {
    vi.useRealTimers();
    SM.resetSmuggling();
    SM.setSmuggleData([{ ...ROUTE }], []);
    await settings.setSetting(fakeDb as unknown as Queryable, 'smuggling.minArmyOnDuty', 0, 1);
    await settings.setSetting(fakeDb as unknown as Queryable, 'smuggling.minStateOnDuty', 0, 1);
    smuggler.player.lastServerMove = -1e12;
    coords.set(5, [0, 2, 1]);
  });
  const drive = (x0: number, x1: number, t0: number) => {
    seat.set(5, 601);
    let t = t0;
    for (let x = x0; x <= x1; x += 200) {
      coords.set(5, [x, 0, 1]);
      t += 2000;
      SM.tickSmuggling(t);
    }
    return t;
  };
  it('nur abgelieferte Ware zählt (je Lieferung einmal)', () => {
    expect(SM.startSmuggle(smuggler, 0).ok).toBe(true);
    drive(0, 1000, 0);
    expect(SM.activeSmuggle(smuggler.characterId)).toBeUndefined();
    expect(stat(smuggler, 'smuggleDeliveries')).toBe(1);
    SM.tickSmuggling(30_000); // kein zweiter Abschluss
    expect(stat(smuggler, 'smuggleDeliveries')).toBe(1);
  });
  it('ungültige Lieferung (unplausible Bewegung) und Abbruch zählen nicht', () => {
    SM.startSmuggle(smuggler, 0);
    const t = drive(0, 400, 0);
    coords.set(5, [990, 0, 1]);
    SM.tickSmuggling(t + 2000);
    expect(SM.activeSmuggle(smuggler.characterId)).toBeUndefined();
    expect(stat(smuggler, 'smuggleDeliveries')).toBe(0);
    SM.resetSmuggling();
    SM.setSmuggleData([{ ...ROUTE }], []);
    coords.set(5, [0, 2, 1]);
    seat.clear();
    SM.startSmuggle(smuggler, 10_000_000);
    expect(SM.endSmuggle(smuggler, 'cancelled')).toBe(true);
    expect(stat(smuggler, 'smuggleDeliveries')).toBe(0);
  });
});

describe('Geldwäsche', () => {
  const POINT = { id: 5, name: 'Hinterhof', pos: { x: 100, y: 100, z: 30 }, pedId: 77 };
  beforeEach(() => {
    vi.useRealTimers();
    L.resetLaundering();
    L.setLaunderPoints([POINT]);
    coords.set(6, [100, 101, 30]);
  });
  it('Auftrag anlegen zählt nicht, erst die Abholung – mit dem Schwarzgeld-Betrag aller abgeholten Aufträge', async () => {
    washer.inv.addItem(710, 20);
    expect((await L.startLaundering(washer, 2000, Date.now(), () => 1, fakeDb as unknown as Queryable)).ok).toBe(true);
    expect(stat(washer, 'launderedAmount')).toBe(0);
    answer = (sql) => (sql.includes('FOR UPDATE') ? [{ id: 3, dirty_amount: 1000, clean_amount: 700 }, { id: 4, dirty_amount: 2000, clean_amount: 1400 }] : []);
    expect((await L.collectLaundering(washer, Date.now(), fakeDb)).ok).toBe(true);
    expect(washer.moneyHand).toBe(2100);
    expect(stat(washer, 'launderedAmount')).toBe(3000);
    // nichts mehr abzuholen → keine zweite Zählung
    answer = () => [];
    expect((await L.collectLaundering(washer, Date.now(), fakeDb)).ok).toBe(false);
    expect(stat(washer, 'launderedAmount')).toBe(3000);
  });
  it('Firmenkonto: zählt nur bei erfolgreicher Gutschrift; aufgelöste Firma erst bei der späteren Abholung', async () => {
    let businessExists = true;
    const exec = fakeDb.execute;
    fakeDb.execute = async (sql: string, params: readonly SqlParam[] = []) => {
      executed.push({ sql, params });
      if (sql.startsWith('UPDATE `business` SET `money`')) return { affectedRows: businessExists ? 1 : 0, insertId: 0 };
      return { affectedRows: 1, insertId: 0 };
    };
    try {
      answer = (sql) =>
        sql.includes("WHERE `status` = 'pending' AND `ready_at`")
          ? [
              { id: 1, character_id: 600, business_id: null, dirty_amount: 5000, clean_amount: 3500 },
              { id: 2, character_id: 600, business_id: 9, dirty_amount: 4000, clean_amount: 3000 },
            ]
          : [];
      await L.processLaunderingOrders(Date.now(), fakeDb as unknown as Queryable);
      // NPC-Auftrag nur „abholbereit“ → keine Zählung; Firma gebucht → 4.000 $
      expect(tracked.byId).toEqual([[600, 'launderedAmount', 4000]]);
      tracked.byId.length = 0;
      businessExists = false;
      answer = (sql) => (sql.includes("WHERE `status` = 'pending' AND `ready_at`") ? [{ id: 2, character_id: 600, business_id: 9, dirty_amount: 4000, clean_amount: 3000 }] : []);
      await L.processLaunderingOrders(Date.now(), fakeDb as unknown as Queryable);
      expect(tracked.byId).toEqual([]);
    } finally {
      fakeDb.execute = exec;
    }
  });
});
