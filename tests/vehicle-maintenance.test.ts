import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** MAINT Fahrzeugwartung (13.12.2026): Kernlogik, Laden/Startwerte, Mechaniker-Auftrag, Selbstbedienung, Migration V075. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const inVeh = new Map<number, number>();
const vehBuckets = new Map<number, number>();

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
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: (src: string) => buckets.get(Number(src)) ?? 0,
  SetPlayerRoutingBucket: (src: string, b: number) => buckets.set(Number(src), b),
  GetEntityRoutingBucket: (e: number) => vehBuckets.get(e) ?? 0,
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  GetPedInVehicleSeat: (veh: number, seat: number) => (seat === -1 ? ([...inVeh].find(([, v]) => v === veh)?.[0] ?? 0) : 0),
  GetAllVehicles: () => [],
  DoesEntityExist: (e: number) => e > 0,
  SetVehicleDoorsLocked: () => undefined,
  DeleteEntity: () => undefined,
  Entity: () => ({ state: { set: () => undefined, get: () => undefined } }),
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});


/* Erfolge (ACH): Aufrufe mitschreiben */
const ach = vi.hoisted(() => ({ calls: [] as [number, string][] }));
vi.mock('../src/server/character/achievements', async (orig) => ({
  ...(await orig<typeof import('../src/server/character/achievements')>()),
  trackAchievementById: async (id: number, stat: string) => void ach.calls.push([id, stat]),
}));
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let maintRows: Row[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `vehicle_maintenance`')) return maintRows as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
type Veh = import('../src/server/vehicles/vehicle').IvVehicle;
let C: typeof import('../src/server/vehicles/maintenance-core');
let M: typeof import('../src/server/vehicles/maintenance');
let V: typeof import('../src/server/vehicles/vehicle');
let F: typeof import('../src/server/vehicles/fuel');
let T: typeof import('../src/server/vehicles/tuning');
let Pay: typeof import('../src/server/economy/payment');
let mech: Ch;
let owner: Ch;
let car: Veh;

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const sqls = (part: string) => executed.filter((e) => e.sql.includes(part));
const nativeOptions = (src: number) => {
  const w = to(src, 'window_show').filter((e) => e.args[0] === 'NativeUI').at(-1);
  return w ? (JSON.parse(String(w.args[1])) as { options: { function: string; description: string }[] }).options.map((o) => o.function) : [];
};
const paymentId = (src: number) => {
  const w = to(src, 'window_show').filter((e) => e.args[0] === 'PaymentSelection').at(-1);
  return w ? (JSON.parse(String(w.args[1])) as { transactionId: number; price: number }) : undefined;
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb({ ...fakeDb, transaction: async (fn: (q: Queryable) => Promise<unknown>) => fn(fakeDb) } as unknown as import('../src/server/core/db').Database);
  (await import('../src/server/core/tuning')).setQuickTest(false);
  C = await import('../src/server/vehicles/maintenance-core');
  M = await import('../src/server/vehicles/maintenance');
  V = await import('../src/server/vehicles/vehicle');
  F = await import('../src/server/vehicles/fuel');
  T = await import('../src/server/vehicles/tuning');
  Pay = await import('../src/server/economy/payment');
  M.registerVehicleMaintenance();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const p1 = players.get(1);
  p1.accountId = 10;
  mech = new chars.Character(p1, 10, 100);
  const p2 = players.get(2);
  p2.accountId = 20;
  owner = new chars.Character(p2, 20, 200);
  for (const c of [mech, owner]) {
    c.loaded = true;
    c.online = true;
    chars.characters.set(c.accountId, c);
  }
  car = new V.IvVehicle({ id: 11, typeId: 5, fuel: 10, fuelMax: 60, fuelType: 2, vehicleType: 0, vehicleName: 'sultan', displayName: 'Sultan', km: 2500, ownerCharacterID: 200 });
  car.entity = 55;
  V.addVehicle(car);
  V.indexEntity(car);
});
afterAll(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  ach.calls.length = 0;
  maintRows = [{ oil_km: 0, tyres_km: 1000 }];
  M.clearMaintenance();
  Pay.clearPayments();
  F.setFuel([]);
  T.setTuningData([], []);
  coords.set(1, [2, 0, 0]); // Mechaniker 2 m neben dem Auto
  coords.set(2, [6, 0, 0]); // Halter 6 m daneben
  coords.set(55, [0, 0, 0]);
  buckets.clear();
  vehBuckets.clear();
  inVeh.clear();
  car.km = 2500;
  car.engine = false;
  car.fuelType = 2;
  car.ownerCharacterId = 200;
  car.keys.clear();
  mech.jobId = 3;
  mech.businessId = 0;
  mech.itemUse = false;
  mech.moneyBank = 0;
  mech.moneyHand = 0;
  owner.jobId = 0;
  owner.itemUse = false;
  owner.moneyHand = 5000;
  owner.moneyBank = 0;
});

describe('Kernlogik', () => {
  const base = { vehicleType: 0, maxFuel: 60, fuelType: 2, modelName: 'sultan' };
  it('Wartungsarten je Fahrzeug', () => {
    expect(C.kindsFor(base)).toEqual(['oil', 'tyres']);
    expect(C.kindsFor({ ...base, fuelType: 0 })).toEqual(['tyres']); // Elektro ohne Öl
    expect(C.kindsFor({ ...base, modelName: 'bati' })).toEqual(['oil', 'tyres']); // Motorrad
    expect(C.kindsFor({ ...base, vehicleType: 1, modelName: 'benson' })).toEqual(['oil', 'tyres']); // LKW
    expect(C.kindsFor({ ...base, maxFuel: 0, modelName: 'bmx' })).toEqual([]); // Fahrrad
    expect(C.kindsFor({ ...base, modelName: 'trailers' })).toEqual([]); // Anhänger
    expect(C.kindsFor({ ...base, vehicleType: 3, modelName: 'maverick' })).toEqual([]);
    expect(C.kindsFor({ ...base, vehicleType: 2, modelName: 'dinghy' })).toEqual([]);
  });
  it('Fälligkeit, Überfälligkeit und Klemmung bei kleinerem Kilometerstand', () => {
    const iv = { oil: 2000, tyres: 5000 };
    const [oil, tyres] = C.statusOf(2500, { oilKm: 0, tyresKm: 1000 }, ['oil', 'tyres'], iv);
    expect(oil).toMatchObject({ overdue: true, dueIn: -500, dueAt: 2000 });
    expect(tyres).toMatchObject({ overdue: false, dueIn: 3500, dueAt: 6000 });
    // letzte Wartung über dem aktuellen Stand (Admin-Korrektur) → ab aktuellem Stand
    expect(C.statusOf(100, { oilKm: 900, tyresKm: 900 }, ['oil'], iv)[0]).toMatchObject({ dueIn: 2000, overdue: false });
    expect(C.statusOf(2000, { oilKm: 0, tyresKm: 0 }, ['oil'], iv)[0]!.overdue).toBe(true); // genau erreicht = fällig
  });
  it('Mehrverbrauch, HUD-Text, Zeilen', () => {
    const s = C.statusOf(6000, { oilKm: 0, tyresKm: 0 }, ['oil', 'tyres'], { oil: 2000, tyres: 5000 });
    expect(C.fuelFactor(s, { oil: 10, tyres: 5 })).toBeCloseTo(1.15);
    expect(C.fuelFactor(s, { oil: 0, tyres: 0 })).toBe(1);
    expect(C.fuelFactor(C.statusOf(10, { oilKm: 0, tyresKm: 0 }, ['oil', 'tyres'], { oil: 2000, tyres: 5000 }), { oil: 10, tyres: 5 })).toBe(1);
    expect(C.hudText(s)).toBe('Öl/Reifen');
    expect(C.statusLine(s[0]!)).toBe('Ölwechsel: überfällig seit 4.000 km');
    expect(C.formatKm(12345.6)).toBe('12.346 km');
  });
  it('Aufteilung Mechaniker/Firma/Material, kaufmännisch gerundet', () => {
    expect(C.splitPayment(300, 40, 30, true)).toEqual({ mechanic: 120, business: 90, material: 90 });
    expect(C.splitPayment(300, 40, 30, false)).toEqual({ mechanic: 210, business: 0, material: 90 });
    // 2,5 + 2,5 aufgerundet ergäbe 6 > 5: Firmenanteil wird gekürzt, Material nie negativ
    expect(C.splitPayment(5, 50, 50, true)).toEqual({ mechanic: 3, business: 2, material: 0 });
    expect(C.splitPayment(100, 80, 50, true)).toEqual({ mechanic: 80, business: 20, material: 0 }); // auf 100 % begrenzt
    expect(C.splitPayment(0, 40, 30, true)).toEqual({ mechanic: 0, business: 0, material: 0 });
  });
});

describe('Laden und Startwerte', () => {
  it('neues Fahrzeug ohne Zeile: Startwert = aktueller Kilometerstand (nicht sofort überfällig)', async () => {
    maintRows = [];
    const st = await M.ensureLoaded(car);
    expect(st).toEqual({ oilKm: 2500, tyresKm: 2500 });
    expect(sqls('INSERT IGNORE INTO `vehicle_maintenance`')[0]!.params).toEqual([11, 2500, 2500]);
    expect(M.maintenanceFuelFactor(car)).toBe(1);
    expect(M.maintenanceHud(car)).toBe('');
  });
  it('vorhandene Zeile: überfälliger Ölwechsel → Hinweis und Mehrverbrauch', async () => {
    expect(M.maintenanceFuelFactor(car)).toBe(1); // noch nicht geladen → normal, lädt nach
    await M.ensureLoaded(car);
    expect(M.maintenanceFuelFactor(car)).toBeCloseTo(1.1);
    expect(M.maintenanceHud(car)).toBe('Öl');
    expect(M.maintenanceInfo(car)).toBe('Kilometerstand: 2.500 km · Wartung: Ölwechsel überfällig');
  });
  it('Hinweis beim Fahren nur einmal je Stand', async () => {
    await M.ensureLoaded(car);
    inVeh.set(1, 55);
    M.hintTick();
    M.hintTick();
    expect(notes(1).filter((t) => t.includes('überfällig'))).toHaveLength(1);
  });
});

describe('Mechaniker-Auftrag', () => {
  it('Menü zeigt Aufträge, Arbeit → Zahlung des Halters → Wartung gespeichert, Anteile ausgezahlt', async () => {
    mech.businessId = 7;
    await call('menu_veh_maintenance', 1, 11);
    expect(nativeOptions(1)).toEqual(['nativeUI_close', 'maintenance_order_oil', 'maintenance_order_tyres']);
    await call('maintenance_order_oil', 1);
    expect(paymentId(2)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(20_000);
    const pay = paymentId(2)!;
    expect(pay.price).toBe(300);
    await Pay.settlePayment(owner, 'cash', pay.transactionId);
    expect(owner.moneyHand).toBe(4700);
    expect(mech.moneyBank).toBe(120);
    expect(M.maintenanceStateOf(11)).toEqual({ oilKm: 2500, tyresKm: 1000 });
    const up = sqls('INSERT INTO `vehicle_maintenance`')[0]!;
    expect(up.sql).toContain('`oil_km` = VALUES(`oil_km`)');
    expect(up.params).toEqual([11, 2500, 1000]);
    expect(sqls('INSERT INTO `log_vehicle_maintenance`')[0]!.params).toEqual([11, 'oil', 'mechanic', 2500, 300, 200, 100, 7]);
    expect(sqls('UPDATE `business` SET `money`')[0]!.params).toEqual([90, 7]);
    expect(M.maintenanceHud(car)).toBe('');
    expect(notes(2).some((t) => t.includes('nächster Ölwechsel bei 4.500 km'))).toBe(true);
    expect(ach.calls).toEqual([[100, 'maintenanceJobs']]); // Erfolge (ACH): erst nach bezahlter, gespeicherter Wartung
  });
  it('ohne Menüfreigabe wird das Aktions-Event verworfen', async () => {
    await call('maintenance_order_oil', 1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(paymentId(2)).toBeUndefined();
  });
  it('Nicht-Mechaniker ohne Tankstelle: kein Auftragsmenü', async () => {
    mech.jobId = 0;
    await call('menu_veh_maintenance', 1, 11);
    expect(nativeOptions(1)).toEqual([]);
    expect(notes(1).some((t) => t.includes('Ölwechsel: überfällig'))).toBe(true);
  });
  it('Motor an / Halter fehlt / Halter zu arm: kein Start', async () => {
    await call('menu_veh_maintenance', 1, 11);
    car.engine = true;
    await call('maintenance_order_oil', 1);
    expect(notes(1)).toContain('Der Motor muss ausgeschaltet sein!');
    car.engine = false;
    await call('menu_veh_maintenance', 1, 11);
    coords.set(2, [100, 0, 0]);
    await call('maintenance_order_oil', 1);
    expect(notes(1)).toContain('Der Fahrzeughalter (Eigentümer oder Schlüsselinhaber) muss in der Nähe sein!');
    coords.set(2, [6, 0, 0]);
    owner.moneyHand = 10;
    await call('menu_veh_maintenance', 1, 11);
    await call('maintenance_order_oil', 1);
    expect(notes(1)).toContain('Der Fahrzeughalter hat nicht genug Geld für den Auftrag!');
    expect(mech.itemUse).toBe(false);
  });
  it('Mechaniker geht während der Arbeit weg: keine Zahlung, keine Wartung', async () => {
    await call('menu_veh_maintenance', 1, 11);
    await call('maintenance_order_tyres', 1);
    coords.set(1, [30, 0, 0]);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(paymentId(2)).toBeUndefined();
    expect(M.maintenanceStateOf(11)).toEqual({ oilKm: 0, tyresKm: 1000 });
    expect(mech.itemUse).toBe(false);
  });
  it('Halter lehnt ab: nichts gespeichert, Mechaniker informiert', async () => {
    await call('menu_veh_maintenance', 1, 11);
    await call('maintenance_order_oil', 1);
    await vi.advanceTimersByTimeAsync(20_000);
    await Pay.settlePayment(owner, 'cancel', paymentId(2)!.transactionId);
    expect(sqls('vehicle_maintenance` (`vehicle_id`, `oil_km`')).toHaveLength(0);
    expect(notes(1)).toContain('Der Fahrzeughalter hat den Ölwechsel nicht bezahlt.');
    expect(owner.moneyHand).toBe(5000);
    expect(ach.calls).toEqual([]); // Erfolge (ACH): abgelehnt → kein Zähler
  });
  it('andere Dimension: kein Menü', async () => {
    vehBuckets.set(55, 5);
    await call('menu_veh_maintenance', 1, 11);
    expect(notes(1)).toHaveLength(0);
  });
});

describe('Selbstbedienung', () => {
  const station = { id: 3, x: 10, y: 0, z: 0, name: 'Tanke', price: 0, liters: 100, benzin: 2, diesel: 1.5, electro: 1, kerosin: 3, ownerBusinessId: 0, sellable: true, pumps: [] };
  it('an der Tankstelle mit Schlüssel: höherer Preis, Geld verlässt den Kreislauf', async () => {
    F.setFuel([station]);
    coords.set(2, [2, 0, 0]);
    await call('menu_veh_maintenance', 2, 11);
    expect(nativeOptions(2)).toEqual(['nativeUI_close', 'maintenance_self_oil', 'maintenance_self_tyres']);
    await call('maintenance_self_tyres', 2);
    await vi.advanceTimersByTimeAsync(45_000);
    const pay = paymentId(2)!;
    expect(pay.price).toBe(1500);
    await Pay.settlePayment(owner, 'cash', pay.transactionId);
    expect(owner.moneyHand).toBe(3500);
    expect(M.maintenanceStateOf(11)).toEqual({ oilKm: 0, tyresKm: 2500 });
    expect(sqls('INSERT INTO `log_vehicle_maintenance`')[0]!.params).toEqual([11, 'tyres', 'self', 2500, 1500, 200, null, null]);
    expect(ach.calls).toEqual([]); // Erfolge (ACH): Selbstbedienung zählt nicht als Mechaniker-Wartung
  });
  it('ohne Tankstelle/Werkstatt oder ohne Schlüssel: keine Selbstbedienung', async () => {
    coords.set(2, [2, 0, 0]);
    await call('menu_veh_maintenance', 2, 11);
    expect(nativeOptions(2)).toEqual([]);
    F.setFuel([station]);
    car.ownerCharacterId = 999;
    await call('menu_veh_maintenance', 2, 11);
    expect(nativeOptions(2)).toEqual([]);
  });
  it('Werkstatt zählt als Servicepunkt; Elektroauto nur Reifen', async () => {
    T.setTuningData([], [{ id: 1, name: 'LSC', x: 500, y: 0, z: 0, distance: 5, price: 0, businessOwnerId: 0, positions: [{ x: 5, y: 0, z: 0 }] }]);
    car.fuelType = 0;
    coords.set(2, [2, 0, 0]);
    await call('menu_veh_maintenance', 2, 11);
    expect(nativeOptions(2)).toEqual(['nativeUI_close', 'maintenance_self_tyres']);
    expect(M.atServicePoint({ x: 0, y: 0, z: 0 })).toBe(true);
    expect(M.atServicePoint({ x: 200, y: 0, z: 0 })).toBe(false);
  });
});

describe('Mechaniker geht vor der Zahlung', () => {
  it('Firmenanteil wird gebucht; Mechanikeranteil (Gesamtprüfung 13.12.2026) offline aufs Bankkonto in der DB', async () => {
    const chars = await import('../src/server/character/character');
    mech.businessId = 7;
    await call('menu_veh_maintenance', 1, 11);
    await call('maintenance_order_oil', 1);
    await vi.advanceTimersByTimeAsync(20_000);
    chars.characters.delete(10);
    try {
      await Pay.settlePayment(owner, 'card', paymentId(2)?.transactionId ?? -1);
    } finally {
      chars.characters.set(10, mech);
    }
    expect(owner.moneyBank).toBe(0); // Karte ohne Guthaben → abgelehnt
    owner.moneyBank = 1000;
    await call('menu_veh_maintenance', 1, 11);
    await call('maintenance_order_oil', 1);
    await vi.advanceTimersByTimeAsync(20_000);
    chars.characters.delete(10);
    try {
      await Pay.settlePayment(owner, 'card', paymentId(2)!.transactionId);
    } finally {
      chars.characters.set(10, mech);
    }
    expect(owner.moneyBank).toBe(700);
    expect(mech.moneyBank).toBe(0);
    expect(sqls('UPDATE `business` SET `money`').at(-1)!.params).toEqual([90, 7]);
    // Gesamtprüfung 13.12.2026: Anteil verfällt nicht mehr – DB-Gutschrift an den Charakter mit log_money
    expect(sqls('UPDATE `characters` SET `moneyBank` = `moneyBank` + ?').map((e) => e.params)).toEqual([[120, 100]]);
    expect(sqls('INSERT INTO `log_money`').some((e) => e.params[0] === 100 && e.params[2] === 120 && e.params[4] === 1)).toBe(true);
    expect(ach.calls).toEqual([[100, 'maintenanceJobs']]); // Erfolge (ACH): Mechaniker offline → trotzdem gezählt (nur die bezahlte)
  });
});

describe('Migration V075', () => {
  it('additiv, idempotent, Startwerte aus character_vehicles', async () => {
    const { VEHICLE_MAINTENANCE_MIGRATIONS } = await import('../src/server/migrations/v075-vehicle-maintenance');
    const [m] = VEHICLE_MAINTENANCE_MIGRATIONS;
    expect(m!.version).toBe(75);
    for (const hasVehicles of [true, false]) {
      const run: string[] = [];
      await m!.up({
        db: { query: async () => [], execute: async (sql: string) => (run.push(sql), { affectedRows: 0, insertId: 0 }) },
        allowStructural: true,
        columnExists: async () => false,
        tableExists: async (t: string) => t === 'character_vehicles' && hasVehicles,
        rowCount: async () => 0,
        addColumnIfMissing: async () => false,
        log: () => undefined,
      } as unknown as import('../src/server/core/migrations').MigrationContext);
      expect(run.filter((s) => s.startsWith('CREATE TABLE IF NOT EXISTS'))).toHaveLength(2);
      expect(run.some((s) => s.includes('INSERT IGNORE INTO `vehicle_maintenance` (`vehicle_id`, `oil_km`, `tyres_km`) SELECT `id`, `km`, `km` FROM `character_vehicles`'))).toBe(hasVehicles);
      expect(run.every((s) => !/DROP|DELETE|UPDATE|ALTER/i.test(s))).toBe(true);
    }
    const { MIGRATIONS } = await import('../src/server/migrations');
    expect(MIGRATIONS.filter((x) => x.version === 75)).toHaveLength(1);
  });
});

describe('Erfolge (ACH): Mechaniker-Wartung am eigenen Fahrzeug', () => {
  it('Mechaniker zahlt selbst (eigenes Fahrzeug) → kein Zähler', async () => {
    car.ownerCharacterId = 100;
    mech.moneyHand = 5000;
    coords.set(2, [100, 0, 0]); // Halter weit weg → der Mechaniker selbst ist Zahler
    await call('menu_veh_maintenance', 1, 11);
    await call('maintenance_order_oil', 1);
    await vi.advanceTimersByTimeAsync(20_000);
    const pay = paymentId(1)!;
    await Pay.settlePayment(mech, 'cash', pay.transactionId);
    expect(sqls('INSERT INTO `log_vehicle_maintenance`')).toHaveLength(1);
    expect(ach.calls).toEqual([]);
  });
});
