import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** VEH-01 Fahrzeugkern. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const states = new Map<number, Record<string, unknown>>();
const seats = new Map<number, Map<number, number>>(); // Fahrzeug → Sitz → Ped
const inVeh = new Map<number, number>(); // Ped → Fahrzeug
const speeds = new Map<number, number>(); // Fahrzeug → m/s
const locks = new Map<number, number>();
const engineHealth = new Map<number, number>();
const leftVehicle: number[] = [];
let nextVeh = 1000;
const deleted = new Set<number>();
let listRows: Row[] = [];
let keyRows: Row[] = [];
let towedRows: Row[] = [];
let atomicOk = true;
/** Gesamtprüfung 13.12.2026: Rechte-Abfrage beim Ausparken aus der Hausgarage */
let houseAccessRows: Row[] = [];
let bikeEnt = -1;
const owned = { veh: [] as Row[], storage: [] as Row[] };
const buckets = new Map<number, number>();
/** BLITZER2: Dimension je Spieler nur für die Blitzer-Tests (sonst 0 wie bisher) */
const camDim = new Map<number, number>();
const dq = { sold: 0, owned: [] as Row[], frac: [] as Row[], biz: [] as Row[], member: [] as Row[] };
/** 12.12.2026: nächstes INSERT in character_vehicles scheitern lassen */
let failVehicleInsert = false;

const hashOf = (s: string) => {
  let h = 0;
  for (const ch of s.toUpperCase()) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return h;
};
const stateOf = (e: number) => {
  let s = states.get(e);
  if (!s) {
    s = {};
    states.set(e, s);
  }
  const st = s;
  return new Proxy(st, {
    get: (t, k) => (k === 'set' ? (key: string, v: unknown) => (t[key] = v) : t[k as string]),
  });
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
  GetEntityHealth: () => 200,
  GetPedArmour: () => 0,
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  GetEntitySpeed: (ent: number) => speeds.get(ent) ?? 0,
  GetPedInVehicleSeat: (veh: number, seat: number) => seats.get(veh)?.get(seat) ?? 0,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  SetEntityCoords: (e: number, x: number, y: number, z: number) => coords.set(e, [x, y, z]),
  GetEntityHeading: () => 90,
  GetPlayerRoutingBucket: (src: string) => camDim.get(Number(src)) ?? 0,
  SetEntityRoutingBucket: () => undefined,
  DropPlayer: () => undefined,
  GetHashKey: hashOf,
  SetCurrentPedWeapon: () => undefined,
  DoesEntityExist: (e: number) => e > 0,
  IsPedAPlayer: (e: number) => e < 100,
  CancelEvent: () => undefined,
  DeleteEntity: (e: number) => deleted.add(e),
  Player: () => ({ state: { set: () => undefined } }),
  Entity: (e: number) => ({ state: stateOf(e) }),
  CreateVehicleServerSetter: (_h: number, _t: string, x: number, y: number, z: number) => {
    const e = nextVeh++;
    coords.set(e, [x, y, z]);
    return e;
  },
  SetVehicleColours: () => undefined,
  SetVehicleNumberPlateText: () => undefined,
  SetVehicleDoorsLocked: (e: number, l: number) => locks.set(e, l),
  GetVehicleDoorLockStatus: (e: number) => locks.get(e) ?? 1,
  GetIsVehicleEngineRunning: () => false,
  GetVehicleEngineHealth: (e: number) => engineHealth.get(e) ?? 1000,
  GetEntityModel: () => 0xb779a091,
  TaskLeaveVehicle: (ped: number) => leftVehicle.push(ped),
  SetPedArmour: () => undefined,
  SetVehicleDirtLevel: () => undefined,
  GetVehicleType: (e: number) => (e === bikeEnt ? 'bike' : 'automobile'),
  IsVehicleSirenOn: (e: number) => sirenOn.has(e),
  GetEntityVelocity: () => [0, 0, 0],
  SetPlayerRoutingBucket: (src: string, b: number) => buckets.set(Number(src), b),
  SetPedIntoVehicle: (ped: number, veh: number, s: number) => seat(ped, veh, s),
  GetAllVehicles: () => [...coords.keys()].filter((e) => e >= 1000 && states.has(e) && !deleted.has(e)),
  CreatePed: () => 900,
  SetEntityOrphanMode: () => undefined,
  FreezeEntityPosition: () => undefined,
  SetEntityInvincible: () => undefined,
  SetBlockingOfNonTemporaryEvents: () => undefined,
  // 13.12.2026 Schließ-Rückmeldung (vehicles/lock-feedback.ts)
  NetworkGetNetworkIdFromEntity: (e: number) => e + 5000,
  GetEntityRoutingBucket: () => 0,
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let vehicleRows: Row[] = [];
let detailRows: Row[] = [];
/** Gesamtprüfung 13.12.2026: Detailzeilen je Fahrzeug-ID (Laden mehrerer Fahrzeuge) */
let perVehicle: { tuning: Record<number, Row[]>; trunk: Record<number, Row[]>; glove: Record<number, Row[]>; sync: Record<number, Row[]>; keys: Record<number, Row[]> } | null = null;
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.includes('`inGarage` = 0')) return vehicleRows as T[];
    if (sql.includes('FROM `vehicle_key` WHERE')) return (perVehicle ? perVehicle.keys[Number(params[0])] ?? [] : keyRows) as T[];
    // Gesamtprüfung 13.12.2026 (Perf.): loadVehicles fragt Stammzeilen blockweise per IN ab
    if (sql.includes('AS typeId')) return detailRows.filter((r) => params.includes(r.id as SqlParam)) as T[];
    if (perVehicle && sql.includes('FROM `character_vehicles_tuning` WHERE')) return (perVehicle.tuning[Number(params[0])] ?? []) as T[];
    if (perVehicle && sql.includes('FROM `vehicle_inventory` WHERE')) return (perVehicle.trunk[Number(params[0])] ?? []) as T[];
    if (perVehicle && sql.includes('FROM `vehicle_gloveboxinventory` WHERE')) return (perVehicle.glove[Number(params[0])] ?? []) as T[];
    if (perVehicle && sql.includes('FROM `character_vehicles_sync` WHERE')) return (perVehicle.sync[Number(params[0])] ?? []) as T[];
    if (sql.includes('AS n FROM `character_vehicles` WHERE `vehicleID`')) return [{ n: dq.sold }] as unknown as T[];
    if (sql.includes('SELECT `price` FROM `vehicles`')) return [{ price: 10000 }] as unknown as T[];
    if (sql.includes('SELECT `vehicleName` FROM `vehicles`')) return [{ vehicleName: 'sultan' }] as unknown as T[];
    if (sql.includes('FROM `character_vehicles` WHERE `vehicleID` = ? AND')) return dq.owned as T[];
    if (sql.includes('FROM `character_vehicles` WHERE `id` = ? AND `ownerCharacterID` = ?')) return owned.veh.filter((r) => r.id === params[0] && r.owner === params[1]) as T[];
    if (sql.includes('FROM `storage` WHERE `id` = ?')) return owned.storage.filter((r) => r.id === params[0] && r.owner === params[1]) as T[];
    if (sql.includes('FROM `fraction`')) return dq.frac as T[];
    if (sql.includes('FROM `business` WHERE')) return dq.biz as T[];
    if (sql.includes('`business_member`')) return dq.member as T[];
    if (sql.includes('vehicleshop_vehicles_rotation') && sql.includes('ORDER BY RAND()')) return [{ vehicleID: 3, amount: -1 }, { vehicleID: 4, amount: 2 }] as unknown as T[];
    if (sql.includes('`towed` = 1') && sql.includes('numberPlate')) return towedRows as T[];
    if (sql.includes('cv.`numberPlate`')) return listRows as T[];
    if (sql.includes('AS hasKey')) return houseAccessRows as T[];
    // Gesamtprüfung 13.12.2026: Hausgaragen-Zählung aus den bisher ausgeführten Einpark-UPDATEs (ohne das Fahrzeug selbst)
    if (sql.includes('WHERE `garageID` = ? AND `id` <> ?'))
      return [{ n: executed.filter((e) => e.sql.includes('`inGarage` = 1, `garageID` = ?') && e.params[0] === params[0] && e.params[1] !== params[1]).length }] as unknown as T[];
    if (sql.includes('COUNT(*)')) return [{ n: 0 }] as unknown as T[];
    if (sql.includes('`speedcap`')) return [{ vehicleHash: '0xB779A091', speedcap: 120 }, { vehicleHash: 'kaputt', speedcap: 50 }] as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (failVehicleInsert && sql.startsWith('INSERT INTO `character_vehicles`')) {
      failVehicleInsert = false;
      throw new Error('DB weg');
    }
    if (sql.includes('AND `inGarage` = 1 AND `towed` = 0') || sql.includes('AND `towed` = 1')) return { affectedRows: atomicOk ? 1 : 0, insertId: 0 };
    return { affectedRows: 1, insertId: 1 };
  },
  async transaction(fn) {
    return fn(fakeDb);
  },
};

type Ch = import('../src/server/character/character').Character;
let a: Ch;
let b: Ch;
let V: typeof import('../src/server/vehicles');
let VV: typeof import('../src/server/vehicles/vehicle');
let A: typeof import('../src/server/vehicles/access');
/** aufgezeichnete DB (setDb wird für npm run test:sql umhüllt) */
let rdb: () => Queryable;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { text: string });
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};

const row = (over: Row = {}): Row => ({
  id: 7, typeId: 50, vehicleName: 'sultan', alternative: 'blista', deactivated: 0, displayName: 'Sultan', ownerCharacterID: 100, fractionID: 0, businessID: 0,
  numberPlate: 'IV 7', primaryColor: 1, secondaryColor: 2, x: 10, y: 0, z: 30, r: 0, engineMultiplier: 1, fuel: 50, km: 100, fuelKm: 0.5, fuelMax: 60,
  fuelType: 1, vehiclePayment: 0, vehicleType: 0, maxWeight: 40, price: 10000, gps: 0, alarm: 0, sender: 0, nontradeable: 0, hasNeon: 0, neonRed: 0, neonGreen: 0, neonBlue: 0,
  colorHeadlights: 0, note: '',
  ...over,
});

async function spawn(over: Row = {}) {
  detailRows = [row(over)];
  const v = (await V.spawnVehicleFromDb(rdb(), Number(over.id ?? 7)))!;
  return v;
}
function seat(ped: number, veh: number, s: number) {
  inVeh.set(ped, veh);
  const m = seats.get(veh) ?? new Map<number, number>();
  m.set(s, ped);
  seats.set(veh, m);
}

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  rdb = (await import('../src/server/core/db')).db;
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 20, name: 'Wasser', type_id: 2, weight: 0.5 },
    { itemID: 106, name: 'Fisch', type_id: 6, weight: 1 },
    { itemID: 67, name: 'Gesperrt', type_id: 6, weight: 1 },
  ]);
  V = await import('../src/server/vehicles');
  VV = await import('../src/server/vehicles/vehicle');
  A = await import('../src/server/vehicles/access');
  V.registerVehicles();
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
  a = mk(1, 'Anna'); // characterId 100 = Besitzer
  b = mk(2, 'Ben'); // characterId 200
});
beforeEach(() => {
  VV.clearVehicles();
  V.clearSeats();
  emitted.length = 0;
  executed.length = 0;
  inVeh.clear();
  seats.clear();
  leftVehicle.length = 0;
  coords.set(1, [10, 2, 30]);
  coords.set(2, [10, -2, 30]);
  for (const c of [a, b]) {
    c.fractionId = 0;
    c.specialduty = false;
    c.aduty = false;
    c.inv.items.clear();
  }
});

describe('Laden und Ausparken', () => {
  it('86 h für IDs 100–3200, sonst 20 h; Abgelaufene gehen in die Garage', async () => {
    expect(V.parkHours(100)).toBe(86);
    expect(V.parkHours(3200)).toBe(86);
    expect(V.parkHours(99)).toBe(20);
    const iso = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
    vehicleRows = [{ id: 7, lastUsed: iso(10) }, { id: 8, lastUsed: iso(30) }, { id: 150, lastUsed: iso(30) }, { id: 9, lastUsed: null }];
    detailRows = [row(), row({ id: 150 })];
    await V.loadVehicles(rdb());
    const up = executed.find((e) => e.sql.includes('`inGarage` = 1'))!;
    expect(up.params).toEqual([8, 9]);
    expect(VV.vehicleById(7)).toBeDefined();
    expect(VV.vehicleById(150)).toBeDefined();
  });
  it('Spawn: abgeschlossen, Motor aus, State Bags, deaktiviertes Modell → Alternative', async () => {
    const v = await spawn({ deactivated: 1 });
    expect(v.modelName).toBe('blista');
    expect(locks.get(v.entity)).toBe(2);
    const st = states.get(v.entity)!;
    expect(st.id).toBe(7);
    expect(st.engine).toBe(false);
    expect(st.window0).toBe(3);
    expect(VV.vehicleByEntity(v.entity)).toBe(v);
  });
  it('Audit 12.12.2026: Schlüssel werden für Privatfahrzeuge geladen (fractionID ist unsigned)', async () => {
    keyRows = [{ characterID: 200 }];
    const v = await spawn({ fractionID: 0 });
    keyRows = [];
    expect(v.keys.has(200)).toBe(true);
  });
  it('Tempolimit aus vehicles.speedcap (Hex-Hash)', async () => {
    vehicleRows = [];
    await V.loadVehicles(rdb());
    expect(V.speedCapFor(0xb779a091)).toBe(120);
    expect(V.speedCapFor(-1216765807)).toBe(120); // vorzeichenbehaftet aus GetEntityModel
    expect(V.speedCapFor(1)).toBe(0);
  });
});

describe('Gesamtprüfung 13.12.2026 (Perf.): Laden mehrerer Fahrzeuge gebündelt', () => {
  it('Stammzeilen per IN in Blöcken, Details je Fahrzeug korrekt zugeordnet (Kofferraum, Handschuhfach, Tuning, Schlüssel, Zustand)', async () => {
    const iso = new Date(Date.now() - 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
    const ids = Array.from({ length: 205 }, (_, i) => i + 1000);
    vehicleRows = ids.map((id) => ({ id, lastUsed: iso }));
    detailRows = ids.filter((id) => id !== 1003).map((id) => row({ id, numberPlate: `IV ${id}`, ownerCharacterID: id * 2 })); // 1003 fehlt in der DB
    perVehicle = { tuning: {}, trunk: {}, glove: {}, sync: {}, keys: {} };
    for (const id of ids) {
      perVehicle.tuning[id] = [{ type: 0, value: id % 7 }];
      perVehicle.trunk[id] = [{ id: 20, n: id % 5 + 1 }];
      perVehicle.glove[id] = [{ id: 106, n: id % 3 + 1 }];
      perVehicle.keys[id] = [{ characterID: id + 1 }];
      perVehicle.sync[id] = [{ health: 900 - (id % 10), wheel0: 0, wheel1: 0, wheel2: 0, wheel3: 0, door0: 0, door1: 0, door2: 0, door3: 0, window0: 3, window1: 3, window2: 3, window3: 3 }];
    }
    const blocks: number[] = [];
    const origQuery = fakeDb.query;
    fakeDb.query = (async (sql: string, params: readonly SqlParam[] = []) => {
      if (sql.includes('AS typeId')) blocks.push(params.length);
      return origQuery.call(fakeDb, sql, params);
    }) as typeof fakeDb.query;
    try {
      await V.loadVehicles(rdb());
    } finally {
      fakeDb.query = origQuery;
      perVehicle = null;
    }
    expect(blocks).toEqual([200, 5]);
    expect(VV.vehicleById(1003)).toBeUndefined();
    for (const id of ids.filter((x) => x !== 1003)) {
      const v = VV.vehicleById(id)!;
      expect(v.plate).toBe(`IV ${id}`);
      expect(v.ownerCharacterId).toBe(id * 2);
      expect(v.tuning.get(0)).toBe(id % 7);
      expect(v.trunk.amount(20)).toBe(id % 5 + 1);
      expect(v.gloveBox.amount(106)).toBe(id % 3 + 1);
      expect([...v.keys]).toEqual([id + 1]);
      expect(v.health).toBe(900 - (id % 10));
      expect(v.exists()).toBe(true);
    }
  });
});

describe('Gesamtprüfung 13.12.2026 (Perf.): Fahrzeug-Shutdown', () => {
  it('speichert alle Fahrzeuge begrenzt parallel; DB-Ausfall bricht nach einer globalen Prüfung ab', async () => {
    const { hooks } = await import('../src/server/core/hooks');
    for (let id = 2000; id < 2012; id++) await spawn({ id });
    let inflight = 0;
    let max = 0;
    let down = false;
    let attempts = 0;
    const orig = { execute: fakeDb.execute, query: fakeDb.query };
    fakeDb.execute = async (sql: string, params: readonly SqlParam[] = []) => {
      if (!sql.startsWith('UPDATE `character_vehicles')) return orig.execute.call(fakeDb, sql, params);
      attempts++;
      if (down) throw new Error('DB weg');
      inflight++;
      max = Math.max(max, inflight);
      await new Promise((r) => setTimeout(r, 5));
      inflight--;
      return orig.execute.call(fakeDb, sql, params);
    };
    fakeDb.query = (async (sql: string, params: readonly SqlParam[] = []) => {
      if (sql === 'SELECT 1' && down) throw new Error('DB weg');
      return orig.query.call(fakeDb, sql, params);
    }) as typeof fakeDb.query;
    try {
      await hooks.serverShutdown.run();
      const saved = new Set(executed.filter((e) => e.sql.startsWith('UPDATE `character_vehicles` SET `engine`')).map((e) => e.params.at(-1)));
      for (let id = 2000; id < 2012; id++) expect(saved.has(id)).toBe(true);
      expect(max).toBeGreaterThan(3); // mehrere Fahrzeuge gleichzeitig (je Fahrzeug 3 Anweisungen)
      expect(max).toBeLessThanOrEqual(3 * V.VEHICLE_SHUTDOWN_CONCURRENCY);
      down = true;
      attempts = 0;
      await hooks.serverShutdown.run();
      expect(attempts).toBeLessThanOrEqual(3 * V.VEHICLE_SHUTDOWN_CONCURRENCY); // nicht 12 × 3 Fehlversuche
    } finally {
      fakeDb.execute = orig.execute;
      fakeDb.query = orig.query;
    }
  });
});

describe('Zugriff', () => {
  it('Staatsfraktionen teilen sich nur in eine Richtung (Bestand)', async () => {
    const v = await spawn({ ownerCharacterID: 0, fractionID: 2 });
    a.fractionId = 3;
    expect(A.canUseInside(a, v)).toBe('fraction');
    v.fractionId = 3;
    a.fractionId = 2;
    expect(A.canUseInside(a, v)).toBeNull();
  });
  it('Schlüssel, Spezialdienst und Admin im Dienst', async () => {
    const v = await spawn();
    expect(A.canUseInside(b, v)).toBeNull();
    v.keys.add(200);
    expect(A.canUseInside(b, v)).toBe('key');
    v.keys.clear();
    v.fractionId = 7;
    b.specialduty = true;
    expect(A.canStartEngine(b, v, 0)).toBe(true);
    b.specialduty = false;
    b.aduty = true;
    expect(A.canStartEngine(b, v, 3)).toBe(false);
    expect(A.canStartEngine(b, v, 4)).toBe(true);
  });
});

describe('L und O', () => {
  it('außen: nächstes eigenes Fahrzeug in 4 m, ohne Speichern', async () => {
    const v = await spawn();
    expect(V.lockKey(a.player, a)).toBe(true);
    expect(v.locked).toBe(false);
    expect(locks.get(v.entity)).toBe(1);
    expect(executed.some((e) => e.sql.includes('SET `door`'))).toBe(false);
    coords.set(1, [30, 0, 30]);
    expect(V.lockKey(a.player, a)).toBe(false);
    coords.set(2, [10, 1, 30]);
    expect(V.lockKey(b.player, b)).toBe(false); // kein Schlüssel
  });
  it('innen als Fahrer: speichert; ohne Schlüssel nur die Anzeige', async () => {
    const v = await spawn();
    seat(1, v.entity, -1);
    V.lockKey(a.player, a);
    expect(v.locked).toBe(false);
    expect(executed.find((e) => e.sql.includes('SET `door`'))!.params).toEqual([0, 7]);
    seat(2, v.entity, -1);
    inVeh.set(1, 0);
    V.lockKey(b.player, b);
    expect(v.locked).toBe(false);
    expect(to(2, 'vehicleGui_changeDoor').at(-1)!.args[0]).toBe(false);
  });
  it('13.12.2026 Schließ-Rückmeldung: außen mit Hupe an alle in der Nähe, innen ohne Hupe, ohne Schlüssel keine', async () => {
    const v = await spawn();
    V.lockKey(a.player, a); // außen aufschließen
    for (const src of [1, 2]) expect(to(src, 'veh_lockFeedback').map((e) => e.args)).toEqual([[v.entity + 5000, false, true]]);
    const w = await spawn({ id: 8 });
    coords.set(2, [500, 0, 30]);
    seat(1, w.entity, -1);
    emitted.length = 0;
    V.lockKey(a.player, a); // innen als Fahrer aufschließen
    expect(to(1, 'veh_lockFeedback').map((e) => e.args)).toEqual([[w.entity + 5000, false, false]]);
    expect(to(2, 'veh_lockFeedback')).toEqual([]); // 490 m entfernt
    emitted.length = 0;
    seat(2, w.entity, -1);
    inVeh.set(1, 0);
    V.lockKey(b.player, b); // kein Schlüssel → Schloss bleibt, keine Rückmeldung
    expect(emitted.some((e) => e.name === 'veh_lockFeedback')).toBe(false);
  });
  it('Motor: ohne Sprit kein Start, Business-Schlüssel ohne Tankprüfung', async () => {
    const v = await spawn({ fuel: 0 });
    seat(1, v.entity, -1);
    V.engineKey(a.player, a);
    expect(v.engine).toBe(false);
    v.fuel = 10;
    V.engineKey(a.player, a);
    expect(v.engine).toBe(true);
    expect(states.get(v.entity)!.engine).toBe(true);
    const v2 = await spawn({ id: 8, fuel: 0, ownerCharacterID: 999 });
    seat(2, v2.entity, -1);
    b.inBusiness = true;
    b.businessId = 4;
    A.setBusinessKeyLookup((bid) => (bid === 4 ? [8] : []));
    V.engineKey(b.player, b);
    expect(v2.engine).toBe(true);
    v2.health = 0;
    V.engineKey(b.player, b);
    expect(v2.engine).toBe(true); // defekt: keine Änderung
  });
});

describe('Fahren (SEC-41)', () => {
  it('Strecke vom Server, Faktor wie im Bestand, Teleports zählen nicht', async () => {
    const v = await spawn({ fuel: 10, km: 0, fuelKm: 0.5 });
    V.driveStep(v, a); // erste Position
    coords.set(v.entity, [110, 0, 30]); // 100 m
    V.driveStep(v, a);
    const km = 0.1 * ((2 * 4.8) / 3600 / 0.0025);
    expect(v.km).toBeCloseTo(km, 6);
    expect(v.fuel).toBeCloseTo(10 - km * 0.5, 6);
    coords.set(v.entity, [2000, 0, 30]); // Teleport
    V.driveStep(v, a);
    expect(v.km).toBeCloseTo(km, 6);
  });
  it('Tank leer → Motor aus und speichern', async () => {
    const v = await spawn({ fuel: 0.01, fuelKm: 1 });
    v.setEngine(true, false);
    V.driveStep(v, a);
    coords.set(v.entity, [200, 0, 30]);
    V.driveStep(v, a);
    expect(v.fuel).toBe(0);
    expect(v.engine).toBe(false);
    expect(executed.some((e) => e.sql.includes('SET `engine` = ?, `km` = ?, `fuel` = ?'))).toBe(true);
  });
  it('DROWN: Motor-Gesundheit 0 (ertrunken) → Motor aus, Zustand 0, nur einmal gemeldet', async () => {
    const v = await spawn({ fuel: 10 });
    v.setEngine(true, false);
    engineHealth.set(v.entity, 0);
    V.driveStep(v, a);
    expect(v.engine).toBe(false);
    expect(v.health).toBe(0);
    const sent = to(1, 'vehicleGui_changeMotor').length;
    expect(sent).toBe(1);
    V.driveStep(v, a);
    expect(to(1, 'vehicleGui_changeMotor').length).toBe(1);
    engineHealth.delete(v.entity);
  });
  it('vehicle_drivenKilometers nimmt nur gültige Tür-/Fensterwerte vom Fahrer', async () => {
    const v = await spawn();
    seat(1, v.entity, -1);
    await call('vehicle_drivenKilometers', 1, -50, 999, 5000, 2, 0, 0, 2, 3, 2, 3, 3);
    expect(v.doors).toEqual([2, 0, 0, 2]);
    expect(v.windows).toEqual([3, 2, 3, 3]);
    expect(v.km).toBe(100);
    expect(v.fuel).toBe(50);
    await call('vehicle_drivenKilometers', 1, 1, 1, 1, 9, 0, 0, 0, 3, 3, 3, 3);
    expect(v.doors).toEqual([2, 0, 0, 2]); // ungültig → verworfen
  });
});

describe('Ein-/Aussteigen', () => {
  it('HUD, Log, Tempolimit; Fahrer steigt aus → Position und Schäden speichern', async () => {
    vehicleRows = [];
    await V.loadVehicles(rdb());
    const v = await spawn();
    seat(1, v.entity, -1);
    await V.pollSeats();
    expect(to(1, 'hud_show').at(-1)!.args[0]).toBe('VehicleGui');
    expect(to(1, 'setVehicleSpeedCap').at(-1)!.args[0]).toBe(120);
    expect(executed.some((e) => e.sql.includes('log_vehicleenterexit') && e.params[2] === 1)).toBe(true);
    inVeh.set(1, 0);
    await V.pollSeats();
    expect(to(1, 'hud_close').at(-1)!.args[0]).toBe('VehicleGui');
    expect(executed.some((e) => e.sql.includes('log_vehicleenterexit') && e.params[2] === 0)).toBe(true);
    expect(executed.some((e) => e.sql.includes('`lastUsed` = CURRENT_TIMESTAMP()'))).toBe(true);
    expect(executed.some((e) => e.sql.includes('character_vehicles_sync'))).toBe(true);
  });
});

describe('Kofferraum und Handschuhfach', () => {
  it('nur offener Kofferraum in 5 m, typeId muss passen; Fischerboot nur Fische', async () => {
    const { moveItem } = await import('../src/server/inventory');
    const v = await spawn();
    a.inv.items.add(20, 2);
    expect(moveItem(a.player, a, 0, 2, 20, 1, 7)).toBe(false); // Klappe zu
    v.locked = false;
    await call('menu_veh_openTrunk', 1, 7);
    expect(v.trunkOpen).toBe(true);
    expect(states.get(v.entity)!.trunkOpen).toBe(true);
    expect(moveItem(a.player, a, 0, 2, 20, 1, 99)).toBe(false); // falsches Fahrzeug
    expect(moveItem(a.player, a, 0, 2, 20, 1, 7)).toBe(true);
    expect(v.trunk.amount(20)).toBe(1);
    // unter dem Fahrzeug herausnehmen → Anti-Cheat, nichts passiert
    coords.set(1, [10, 2, 28]);
    expect(moveItem(a.player, a, 2, 0, 20, 1, 7)).toBe(false);
    expect(executed.some((e) => e.sql.includes('log_anticheat'))).toBe(true);
    coords.set(1, [10, 2, 30]);
    expect(moveItem(a.player, a, 2, 0, 20, 1, 7)).toBe(true);
    v.typeId = 20;
    expect(moveItem(a.player, a, 0, 2, 20, 1, 7)).toBe(false);
    expect(notes(1).at(-1)!.text).toBe('Du kannst nur Fische laden!');
  });
  it('Handschuhfach: nur im offenen Fahrzeug, max. 3 kg', async () => {
    const { moveItem } = await import('../src/server/inventory');
    const v = await spawn();
    a.inv.items.add(20, 10);
    seat(1, v.entity, 0);
    expect(moveItem(a.player, a, 0, 12, 20, 1, 7)).toBe(false); // abgeschlossen
    v.locked = false;
    expect(moveItem(a.player, a, 0, 12, 20, 6, 7)).toBe(true);
    expect(moveItem(a.player, a, 0, 12, 20, 1, 7)).toBe(false); // 3,5 kg
    expect(v.gloveBox.amount(20)).toBe(6);
  });
});

describe('Fahrzeug-X-Menü (SEC-42)', () => {
  it('außen nur in Reichweite; Info nennt ID und Namen', async () => {
    const v = await spawn();
    coords.set(1, [100, 0, 30]);
    await call('menu_veh_openCar', 1, 7);
    expect(v.locked).toBe(true);
    coords.set(1, [12, 0, 30]);
    await call('menu_veh_openCar', 1, 7);
    expect(v.locked).toBe(false);
    expect(to(1, 'veh_lockFeedback').map((e) => e.args)).toEqual([[v.entity + 5000, false, true]]); // 13.12.2026
    await call('menu_veh_information', 1, 7);
    expect(notes(1).at(-1)!.text).toMatch(/^ID: 7 Name: Sultan · Kilometerstand: \d/); // 13.12.2026 MAINT: Kilometer-/Wartungsstand angehängt
    await call('menu_veh_openCar', 2, 7);
    expect(notes(2).at(-1)!.text).toBe('Du hast keinen Schlüssel für dieses Fahrzeug!');
  });
  it('Abschließen schließt den Kofferraum; Kofferraum bei abgeschlossenem Fahrzeug nicht', async () => {
    const v = await spawn();
    await call('menu_veh_openTrunk', 1, 7);
    expect(notes(1).at(-1)!.text).toBe('Das Fahrzeug ist abgeschlossen!');
    await call('menu_veh_openCar', 1, 7);
    await call('menu_veh_openTrunk', 1, 7);
    expect(v.trunkOpen).toBe(true);
    await call('menu_veh_openCar', 1, 7);
    expect(v.trunkOpen).toBe(false);
  });
  it('Audit 12.12.2026: L außen schließt den Kofferraum auch im State Bag', async () => {
    const v = await spawn({ x: 11, y: 0, z: 30 });
    v.setLocked(false, false);
    (await import('../src/server/vehicles/menu')).setTrunk(v, true);
    expect(V.lockKey(a.player, a)).toBe(true);
    expect(v.trunkOpen).toBe(false);
    expect(states.get(v.entity)!.trunkOpen).toBe(false);
  });
  it('Audit 12.12.2026: Asservaten-Verbrennung einmal je Fahrzeug, nur der Inhalt beim Start', async () => {
    vi.useFakeTimers();
    try {
      const M = await import('../src/server/vehicles/menu');
      const v = await spawn({ id: 262 });
      v.trunk.add(20, 3);
      expect(M.startBurn(v, 1000)).toBe(true);
      expect(M.startBurn(v, 1000)).toBe(false);
      v.trunk.add(20, 2);
      v.trunk.add(106, 1);
      await vi.advanceTimersByTimeAsync(1000);
      expect([v.trunk.amount(20), v.trunk.amount(106)]).toEqual([2, 1]);
      // neu geladene Instanz: der Timer der alten greift nicht
      expect(M.startBurn(v, 1000)).toBe(true);
      const v2 = await spawn({ id: 262 });
      v2.trunk.add(20, 5);
      await vi.advanceTimersByTimeAsync(1000);
      expect(v2.trunk.amount(20)).toBe(5);
    } finally {
      vi.useRealTimers();
    }
  });
  it('Rauswerfen nur nach dem Menü und nur als Fahrer', async () => {
    const v = await spawn();
    seat(1, v.entity, -1);
    seat(2, v.entity, 0);
    await call('eject_player', 1, 1);
    expect(leftVehicle).toEqual([]);
    await call('menu_in_veh_eject', 1);
    expect(to(1, 'window_show').at(-1)!.args[0]).toBe('Eject');
    await call('eject_player', 1, 1);
    expect(leftVehicle).toEqual([2]);
    expect(notes(2).at(-1)!.text).toBe('Du wurdest aus dem Fahrzeug geworfen!');
  });
  it('Fenster und Motorhaube als State Bag', async () => {
    const v = await spawn();
    seat(1, v.entity, -1);
    seat(2, v.entity, 0);
    await call('menu_in_veh_openWindow', 2);
    expect(states.get(v.entity)!.windowDown1).toBe(true);
    await call('menu_in_veh_motor', 1);
    expect(states.get(v.entity)!.hoodOpen).toBe(true);
    await call('menu_in_veh_motor', 2); // kein Fahrer
    expect(states.get(v.entity)!.hoodOpen).toBe(true);
  });
});
describe('Garagen (VEH-02)', () => {
  let G: typeof import('../src/server/vehicles/garage');
  const pub = { id: 5, x: 0, y: 0, z: 30, r: 0, name: 'Würfelpark', type: 0, fractionId: 0, fractionGarage: false, invisible: false, ped: 'x', spawns: [{ x: 50, y: 0, z: 30, r: 90 }, { x: 60, y: 0, z: 30, r: 90 }] };
  beforeEach(async () => {
    G = await import('../src/server/vehicles/garage');
    G.setGarages([
      pub,
      { ...pub, id: 9, name: 'LSPD Leader', fractionId: 2, fractionGarage: true },
      { ...pub, id: 10, name: 'SWAT Garage', fractionId: 3, fractionGarage: true },
      { ...pub, id: 66, name: 'Tuning Garage' },
    ]);
    G.clearOpenGarages();
    listRows = [];
    towedRows = [];
    atomicOk = true;
    a.fracRank = 0;
    a.moneyHand = 0;
    coords.set(1, [0.5, 0, 30]);
  });
  it('Laden: Garagen und Stellplätze (Abfragen gehen in die SQL-Prüfung)', async () => {
    await G.loadGarages(rdb());
    expect(G.garageById(5)).toBeUndefined();
  });
  it('Zugang: Leader nur eigene Fraktion ab Rang 10, SWAT-Garage für Spezialdienst anderer Staatsfraktionen', () => {
    const leader = G.garageById(9)!;
    a.fractionId = 2;
    expect(G.canOpenGarage(a, leader)).toBe(false);
    a.fracRank = 10;
    expect(G.canOpenGarage(a, leader)).toBe(true);
    const swat = G.garageById(10)!;
    a.fracRank = 1;
    a.specialduty = false;
    expect(G.canOpenGarage(a, swat)).toBe(false);
    a.specialduty = true;
    a.gtf = true;
    expect(G.canOpenGarage(a, swat)).toBe(true);
    // RANKACCESS 19.12.2026: R0 im öffentlichen Dienst keine Fraktionsgarage (Vorgabe ab Rang 1)
    a.fracRank = 0;
    expect(G.canOpenGarage(a, swat)).toBe(false);
    a.fracRank = 1;
    a.fractionId = 0;
    expect(G.canOpenGarage(a, swat)).toBe(false);
    expect(G.canOpenGarage(a, G.garageById(5)!)).toBe(true);
  });
  it('FRAKRECHTE 16.12.2026: Leitungs-/Spezialgarage per Einzelrecht oder abgesenkter Fraktions-Schwelle (leaderGarage)', async () => {
    const MR = await import('../src/server/fraction/member-rights');
    const leader = G.garageById(9)!;
    const swat = G.garageById(10)!;
    a.fractionId = 2;
    a.fracRank = 9;
    a.gtf = false;
    a.specialduty = false;
    expect(G.canOpenGarage(a, leader)).toBe(false);
    expect(G.canOpenGarage(a, swat)).toBe(false); // Querzugang anderer Staatsfraktion ab Rang 10
    try {
      await MR.loadMemberRights(rdb());
      await MR.setMemberRight(2, a.characterId, 'leaderGarage', true, 1);
      expect(G.canOpenGarage(a, leader)).toBe(true);
      expect(G.canOpenGarage(a, swat)).toBe(true);
      MR.resetMemberRightsCache();
      expect(G.canOpenGarage(a, leader)).toBe(false);
      await MR.setRankRight(2, 'leaderGarage', 9, 1);
      expect(G.canOpenGarage(a, leader)).toBe(true);
      a.fracRank = 8;
      expect(G.canOpenGarage(a, leader)).toBe(false);
    } finally {
      MR.resetRankRights();
      MR.resetMemberRightsCache();
    }
  });
  it('SEC-43: Ausparken nur an der geöffneten Garage und nur aus der eigenen Liste; atomar', async () => {
    detailRows = [row({ id: 7 })];
    expect(await G.getVehicle(a.player, a, 5, 7)).toBe(false); // Fenster nicht geöffnet
    listRows = [{ id: 7, numberPlate: 'IV 7', note: null, displayName: 'Sultan' }];
    await G.openGarageWindow(a.player, a, 5);
    const w = JSON.parse(String(to(1, 'window_show').at(-1)!.args[1]));
    expect(w).toEqual({ garageID: 5, vehicles: [{ id: 7, displayName: 'Sultan', plate: 'IV 7', note: '' }] });
    expect(await G.getVehicle(a.player, a, 5, 8)).toBe(false); // fremdes Fahrzeug
    expect(await G.getVehicle(a.player, a, 5, 7)).toBe(true);
    const v = VV.vehicleById(7)!;
    expect(coords.get(v.entity)).toEqual([50, 0, 30]);
    atomicOk = false; // schon ausgeparkt
    expect(await G.getVehicle(a.player, a, 5, 7)).toBe(false);
    atomicOk = true;
    coords.set(1, [30, 0, 30]);
    expect(await G.getVehicle(a.player, a, 5, 7)).toBe(false); // zu weit weg
  });
  it('Audit 12.12.2026: Fehler beim Spawnen → inGarage zurück, kein Fahrzeug', async () => {
    listRows = [{ id: 7, numberPlate: 'IV 7', note: '', displayName: 'Sultan' }];
    detailRows = [row({ id: 7 })];
    await G.openGarageWindow(a.player, a, 5);
    const orig = g.CreateVehicleServerSetter;
    g.CreateVehicleServerSetter = () => {
      throw new Error('kaputt');
    };
    try {
      expect(await G.getVehicle(a.player, a, 5, 7)).toBe(false);
    } finally {
      g.CreateVehicleServerSetter = orig;
    }
    expect(VV.vehicleById(7)).toBeUndefined();
    expect(executed.at(-1)!.sql).toContain('SET `inGarage` = 1 WHERE');
    expect(notes(1).at(-1)!.text).toBe('Das Fahrzeug konnte nicht ausgeparkt werden!');
  });
  it('kein freier Stellplatz', async () => {
    listRows = [{ id: 7, numberPlate: 'IV 7', note: '', displayName: 'Sultan' }];
    detailRows = [row({ id: 7 })];
    await G.openGarageWindow(a.player, a, 5);
    for (const sp of pub.spawns) {
      const e = nextVeh++;
      coords.set(e, [sp.x, sp.y, sp.z]);
      states.set(e, {});
    }
    expect(await G.getVehicle(a.player, a, 5, 7)).toBe(false);
    expect(notes(1).at(-1)!.text).toBe('Es ist kein Parkplatz frei!');
  });
  it('Einparken aus dem Fenster: nur eigene Fahrzeuge in 25 m, passender Typ', async () => {
    const v = await spawn({ x: 10, y: 0, z: 30 });
    const other = await spawn({ id: 8, ownerCharacterID: 999, x: 12, y: 0, z: 30 });
    await G.openGarageWindow(a.player, a, 5);
    expect(G.parkableList(a.player, a, 5).map((x) => x.id)).toEqual([7]);
    await G.parkFromWindow(a.player, a, 5, 8);
    expect(VV.vehicleById(8)).toBe(other);
    const ent = v.entity;
    await G.parkFromWindow(a.player, a, 5, 7);
    expect(VV.vehicleById(7)).toBeUndefined();
    expect(deleted.has(ent)).toBe(true);
    expect(executed.find((e) => e.sql.includes('`inGarage` = 1, `garageID` = ?'))!.params).toEqual([5, 7]);
  });
  it('Einparken per X-Menü: Fraktionsfahrzeug, Typ, Tuning-Garage', async () => {
    const f = await spawn({ ownerCharacterID: 0, fractionID: 2 });
    a.fractionId = 2;
    await G.parkFromMenu(a.player, a, f, false);
    expect(notes(1).at(-1)!.text).toBe('Fraktionsfahrzeuge müssen in der eigenen Fraktionsgarage geparkt werden!');
    a.fractionId = 0;
    const boat = await spawn({ id: 8, vehicleType: 2 });
    await G.parkFromMenu(a.player, a, boat, true);
    expect(notes(1).at(-1)!.text).toBe('Dieser Fahrzeugtyp passt hier nicht rein!');
    G.setGarages([{ ...pub, id: 66 }]);
    const car = await spawn({ id: 9 });
    await G.parkFromMenu(a.player, a, car, false);
    expect(notes(1).at(-1)!.text).toBe('Du kannst hier nichts einparken');
    coords.set(1, [500, 0, 30]);
    await G.parkFromMenu(a.player, a, car, false);
    expect(notes(1).at(-1)!.text).toBe('Keine Garage in der Nähe!');
  });
  it('Einparken per X-Menü (Phase 3): nur zu Fuß bzw. im stehenden Fahrzeug, Fahrzeug selbst nah an der Garage', async () => {
    const car = await spawn({ id: 9 });
    inVeh.set(1, 4242); // sitzt in einem anderen Fahrzeug
    await G.parkFromMenu(a.player, a, car, false);
    expect(notes(1).at(-1)!.text).toBe('Steig zuerst aus, um dieses Fahrzeug einzuparken!');
    inVeh.delete(1);
    speeds.set(car.entity, 8);
    await G.parkFromMenu(a.player, a, car, true);
    expect(notes(1).at(-1)!.text).toBe('Das Fahrzeug muss stehen, um eingeparkt zu werden!');
    speeds.delete(car.entity);
    const far = await spawn({ id: 10, x: 300, y: 0, z: 30 });
    await G.parkFromMenu(a.player, a, far, false);
    expect(notes(1).at(-1)!.text).toBe('Das Fahrzeug steht zu weit von der Garage entfernt!');
    await G.parkFromMenu(a.player, a, car, false);
    expect(VV.vehicleById(9)).toBeUndefined();
  });
  describe('Gesamtprüfung 13.12.2026: Hausgarage', () => {
    const houseGarage = (vehLimit: number) => ({
      houseId: 1,
      position: { x: 3, y: 0, z: 30 },
      spawns: [{ x: 80, y: 0, z: 30, r: 0 }],
      vehLimit,
      parkedVehicles: async () => [{ id: 7, displayName: 'Sultan', plate: 'IV 7', note: '' }],
      canOpen: () => true,
    });
    afterEach(() => {
      G.setHouseGarages(() => []);
      houseAccessRows = [];
    });
    it('Ausparken nur mit Recht am Fahrzeug (Eigentümer, Schlüssel, Fraktion)', async () => {
      G.setHouseGarages(() => [houseGarage(2)]);
      await G.openGarageWindow(a.player, a, 1001);
      detailRows = [row({ id: 7, ownerCharacterID: 999 })];
      houseAccessRows = [{ owner: 999, fraction: 0, business: 0, hasKey: 0 }];
      expect(await G.getVehicle(a.player, a, 1001, 7)).toBe(false);
      expect(notes(1).at(-1)!.text).toBe('Du hast keinen Schlüssel für dieses Fahrzeug!');
      expect(VV.vehicleById(7)).toBeUndefined();
      houseAccessRows = [{ owner: 999, fraction: 2, business: 0, hasKey: 0 }];
      a.fractionId = 2;
      expect(await G.getVehicle(a.player, a, 1001, 7)).toBe(true);
      const clearSpot = () => {
        deleted.add(VV.vehicleById(7)!.entity); // Stellplatz wieder frei (wie nach dem Einparken)
        VV.clearVehicles();
      };
      clearSpot();
      a.fractionId = 0;
      houseAccessRows = [{ owner: 999, fraction: 0, business: 0, hasKey: 1 }];
      expect(await G.getVehicle(a.player, a, 1001, 7)).toBe(true);
      clearSpot();
      houseAccessRows = [{ owner: 100, fraction: 0, business: 0, hasKey: 0 }];
      expect(await G.getVehicle(a.player, a, 1001, 7)).toBe(true);
    });
    it('Haushaltsmitglieder (Eigentümer/Hausschlüssel) dürfen Autos des Haushalts ausparken, Fremde nicht', async () => {
      for (const e of coords.keys()) if (e >= 1000) deleted.add(e); // Stellplatz aus vorigen Tests freigeben
      VV.clearVehicles();
      const residents = new Set([555]);
      G.setHouseGarages(() => [{ ...houseGarage(2), isResident: (id: number) => residents.has(id) }]);
      await G.openGarageWindow(a.player, a, 1001);
      detailRows = [row({ id: 7, ownerCharacterID: 555 })];
      houseAccessRows = [{ owner: 555, fraction: 0, business: 0, hasKey: 0 }];
      expect(await G.getVehicle(a.player, a, 1001, 7)).toBe(true);
      deleted.add(VV.vehicleById(7)!.entity);
      VV.clearVehicles();
      residents.delete(555); // z. B. Vorbesitzer nach dem Verkauf
      expect(await G.getVehicle(a.player, a, 1001, 7)).toBe(false);
      expect(notes(1).at(-1)!.text).toBe('Du hast keinen Schlüssel für dieses Fahrzeug!');
    });
    it('eigenes ausgeparktes Fahrzeug zählt beim Zurückparken nicht mit; Limit gilt für andere', async () => {
      G.setHouseGarages(() => [houseGarage(1)]);
      await G.openGarageWindow(a.player, a, 1001);
      await spawn({ id: 7, x: 10, y: 0, z: 30 });
      await G.parkFromWindow(a.player, a, 1001, 7);
      expect(VV.vehicleById(7)).toBeUndefined();
      await spawn({ id: 7, x: 10, y: 0, z: 30 }); // wieder ausgeparkt – garageID bleibt 1001
      await G.parkFromWindow(a.player, a, 1001, 7);
      expect(VV.vehicleById(7)).toBeUndefined();
      expect(notes(1).map((n) => n.text)).not.toContain('Die Garage ist voll!');
      const other = await spawn({ id: 8, x: 12, y: 0, z: 30 });
      await G.parkFromWindow(a.player, a, 1001, 8);
      expect(VV.vehicleById(8)).toBe(other);
      expect(notes(1).at(-1)!.text).toBe('Die Garage ist voll!');
    });
    it('zwei gleichzeitige Einparkvorgänge überschreiten das Limit nicht (Sperre je Hausgarage)', async () => {
      G.setHouseGarages(() => [houseGarage(1)]);
      await G.openGarageWindow(a.player, a, 1001);
      await spawn({ id: 7, x: 10, y: 0, z: 30 });
      await spawn({ id: 8, x: 12, y: 0, z: 30 });
      await Promise.all([G.parkFromWindow(a.player, a, 1001, 7), G.parkFromWindow(a.player, a, 1001, 8)]);
      expect(executed.filter((e) => e.sql.includes('`inGarage` = 1, `garageID` = ?'))).toHaveLength(1);
      expect(notes(1).at(-1)!.text).toBe('Die Garage ist voll!');
    });
  });
  describe('Abschleppen und Verwahrstelle', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());
    it('nur Fraktion 4 ab Rang 3; nach 25 s abgeschleppt und protokolliert', async () => {
      const v = await spawn({ sender: 1 });
      G.tow(a.player, a, v);
      expect(a.itemUse).toBe(false);
      a.fractionId = 4;
      a.fracRank = 3;
      G.tow(a.player, a, v);
      expect(a.itemUse).toBe(true);
      await vi.advanceTimersByTimeAsync(25_000);
      expect(VV.vehicleById(7)).toBeUndefined();
      expect(executed.some((e) => e.sql.includes('`towed` = 1 WHERE'))).toBe(true);
      expect(executed.some((e) => e.sql.includes('SET \`sender\` = 0'))).toBe(true);
      expect(executed.some((e) => e.sql.includes('log_tow'))).toBe(true);
      expect(a.itemUse).toBe(false);
    });
    it('FRAKRECHTE 16.12.2026: Rang 2 nur mit Recht towService (Einzelrecht bzw. Fraktions-Schwelle)', async () => {
      const MR = await import('../src/server/fraction/member-rights');
      const v = await spawn({ sender: 1 });
      a.fractionId = 4;
      a.fracRank = 2;
      G.tow(a.player, a, v);
      expect(a.itemUse).toBe(false);
      try {
        await MR.setRankRight(4, 'towService', 2, 1);
        G.tow(a.player, a, v);
        expect(a.itemUse).toBe(true);
        await vi.advanceTimersByTimeAsync(25_000);
        expect(a.itemUse).toBe(false);
        MR.resetRankRights();
        const v2 = await spawn({ id: 8 });
        G.tow(a.player, a, v2);
        expect(a.itemUse).toBe(false);
        await MR.loadMemberRights(rdb());
        await MR.setMemberRight(4, a.characterId, 'towService', true, 1);
        G.tow(a.player, a, v2);
        expect(a.itemUse).toBe(true);
        await vi.advanceTimersByTimeAsync(25_000);
      } finally {
        MR.resetRankRights();
        MR.resetMemberRightsCache();
      }
    });
    it('12.12.2026: Sperre je Fahrzeug – paralleles Einparken/Abschleppen läuft nur einmal', async () => {
      const v = await spawn({});
      a.fractionId = 4;
      a.fracRank = 3;
      G.tow(a.player, a, v);
      await vi.advanceTimersByTimeAsync(24_999);
      // Einparken beginnt (awaits beim Speichern), Abschleppen endet währenddessen
      const parking = G.park(a.player, v, 5);
      await vi.advanceTimersByTimeAsync(1);
      await parking;
      await vi.advanceTimersByTimeAsync(10);
      expect(VV.vehicleById(7)).toBeUndefined();
      expect(executed.filter((e) => e.sql.includes('`inGarage` = 1, `garageID` = ?'))).toHaveLength(1);
      expect(executed.some((e) => e.sql.includes('`towed` = 1 WHERE'))).toBe(false);
      expect(executed.some((e) => e.sql.includes('log_tow'))).toBe(false);
      expect(a.itemUse).toBe(false);
      // zweimal gleichzeitig einparken → nur ein UPDATE
      const w = await spawn({ id: 8 });
      await Promise.all([G.park(a.player, w, 5), G.park(a.player, w, 5)]);
      expect(executed.filter((e) => e.sql.includes('`inGarage` = 1, `garageID` = ?') && e.params[1] === 8)).toHaveLength(1);
      expect(notes(1).some((n) => n.text.includes('passiert gerade schon etwas'))).toBe(true);
    });
    it('Freikaufen (BUG-52): Geld, Stellplatz der nächsten Garage, 500 $ an Fraktion 4 nur bei Erfolg', async () => {
      coords.set(1, [-351.81357, -56.9197, 54.42265]);
      G.setGarages([{ ...pub, x: -340, y: -50, spawns: [{ x: -345, y: -60, z: 54, r: 0 }] }]);
      towedRows = [{ id: 7, numberPlate: 'IV 7', displayName: 'Sultan' }];
      detailRows = [row({ id: 7 })];
      a.moneyHand = 4000;
      await G.freeTowed(a.player, a, 7);
      expect(notes(1).at(-1)!.text).toBe('Du hast nicht genug Geld dabei!');
      expect(executed.some((e) => e.sql.includes('UPDATE \`fraction\`'))).toBe(false);
      await G.freeTowed(a.player, a, 99); // nicht in der eigenen Liste
      a.moneyHand = 6000;
      await G.freeTowed(a.player, a, 7);
      expect(a.moneyHand).toBe(1000);
      expect(VV.vehicleById(7)).toBeDefined();
      expect(executed.find((e) => e.sql.includes('UPDATE \`fraction\`'))!.params).toEqual([500, 4]);
    });
    it('13.12.2026: gestohlen abgeschleppt → Eigentümer holt gebührenfrei ab (ohne Fraktionsanteil), danach wieder Gebühr', async () => {
      const v = await spawn({});
      a.fractionId = 4;
      a.fracRank = 3;
      G.setStolenCheck((x) => x.id === 7);
      G.tow(a.player, a, v);
      await vi.advanceTimersByTimeAsync(25_000);
      expect(VV.vehicleById(7)).toBeUndefined();
      expect(G.towFeeWaived(a, 7)).toBe(true); // a = Eigentümer (characterId 100)
      expect(G.towFeeWaived(b, 7)).toBe(false); // nur der Eigentümer
      a.fractionId = 0;
      a.fracRank = 0;
      coords.set(1, [-351.81357, -56.9197, 54.42265]);
      G.setGarages([{ ...pub, x: -340, y: -50, spawns: [{ x: -310, y: -90, z: 54, r: 0 }] }]);
      towedRows = [{ id: 7, numberPlate: 'IV 7', displayName: 'Sultan' }];
      detailRows = [row({ id: 7 })];
      a.moneyHand = 0;
      const before = executed.length;
      await G.freeTowed(a.player, a, 7);
      expect(a.moneyHand).toBe(0);
      expect(VV.vehicleById(7)).toBeDefined();
      expect(executed.slice(before).some((e) => e.sql.includes('UPDATE \`fraction\`'))).toBe(false);
      expect(notes(1).at(-1)!.text).toContain('kostenlos');
      expect(G.towFeeWaived(a, 7)).toBe(false); // Markierung endet mit der Abholung
    });
    it('Audit 12.12.2026: Freikaufen mit Spawn-Fehler → Geld zurück, wieder abgeschleppt', async () => {
      coords.set(1, [-351.81357, -56.9197, 54.42265]);
      G.setGarages([{ ...pub, x: -340, y: -50, spawns: [{ x: -330, y: -70, z: 54, r: 0 }] }]);
      towedRows = [{ id: 7, numberPlate: 'IV 7', displayName: 'Sultan' }];
      detailRows = [row({ id: 7 })];
      a.moneyHand = 6000;
      const orig = g.CreateVehicleServerSetter;
      g.CreateVehicleServerSetter = () => 0;
      try {
        await G.freeTowed(a.player, a, 7);
      } finally {
        g.CreateVehicleServerSetter = orig;
      }
      expect(a.moneyHand).toBe(6000);
      expect(VV.vehicleById(7)).toBeUndefined();
      expect(executed.some((e) => e.sql.includes('SET \`inGarage\` = 1, \`towed\` = 1 WHERE'))).toBe(true);
      expect(executed.some((e) => e.sql.includes('UPDATE \`fraction\`'))).toBe(false);
      expect(notes(1).at(-1)!.text).toBe('Das Auto konnte nicht abgeholt werden!');
    });
  });
});

describe('Autohaus (VEH-03)', () => {
  let D: typeof import('../src/server/vehicles/dealer');
  const offer = (vehId: number, over = {}) => ({ vehId, displayName: 'Wagen' + vehId, model: 'sultan', price: 10000, fuelType: 1, maxFuel: 60, weight: 40, tax: 0, vehType: 0, limit: -1, ...over });
  const dealer = () => ({
    id: 3, name: 'PDM', ped: 'x', x: 0, y: 0, z: 30, r: 0, money: 0, cam: { x: 1, y: 1, z: 31 }, veh: { x: 5, y: 5, z: 30, r: 0 },
    maxVehicles: 10, ignoreReroll: false, nextRotate: new Date(0),
    offers: [offer(7), offer(8, { vehType: 2, limit: 3 })],
  });
  beforeAll(async () => {
    D = await import('../src/server/vehicles/dealer');
    const P = await import('../src/server/economy/payment');
    P.registerPayment();
  });
  beforeEach(() => {
    D.setDealers([dealer()]);
    D.clearDealerSessions();
    Object.assign(dq, { sold: 0, owned: [], frac: [], biz: [], member: [] });
    coords.set(1, [1, 0, 30]);
    a.moneyHand = 20000;
    a.moneyBank = 20000;
    a.fractionId = 0;
    a.fracRank = 0;
    a.inVehicleTest = false;
  });
  const lastPayment = () => JSON.parse(String(to(1, 'window_show').filter((e) => e.args[0] === 'PaymentSelection').at(-1)!.args[1])) as { transactionId: number; price: number };
  const open = async () => D.openDealer(a.player, a, D.dealerById(3)!);

  it('Rotation: altes Angebot weg, neue Auswahl, nächster Wechsel in 10–17 Tagen', async () => {
    const d = D.dealerById(3)!;
    const now = new Date('2026-12-11T12:00:00');
    await D.rotate(rdb(), d, now, () => 0);
    expect(executed.some((e) => e.sql.startsWith('DELETE FROM `vehicleshop_vehicles`'))).toBe(true);
    expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `vehicleshop_vehicles`')).map((e) => e.params)).toEqual([[3, 3, -1], [3, 4, 2]]);
    expect((d.nextRotate.getTime() - now.getTime()) / 86_400_000).toBe(10);
    await D.rotate(rdb(), d, now, () => 0.999);
    expect((d.nextRotate.getTime() - now.getTime()) / 86_400_000).toBe(17);
  });
  it('Öffnen: Bestand bei limitierten Fahrzeugen, Vorschau im eigenen Bucket', async () => {
    dq.sold = 1;
    V.setSpeedCaps([{ vehicleHash: '0x' + (hashOf('sultan') >>> 0).toString(16), speedcap: 120 }]);
    await open();
    const w = JSON.parse(String(to(1, 'window_show').at(-1)!.args[1]));
    expect(w.id).toBe(3);
    expect(w.vehicles.map((v: { onStorage: number }) => v.onStorage)).toEqual([-1, 2]);
    expect(w.vehicles[0].speedcap).toBe(120);
    expect(buckets.get(1)).toBe(60010);
  });
  it('SEC-44: ohne geöffneten Händler oder mit fremdem Fahrzeug kein Kauf', async () => {
    await D.buyPrivate(a.player, a, 3, 7);
    await open();
    await D.buyPrivate(a.player, a, 3, 99);
    expect(to(1, 'window_show').filter((e) => e.args[0] === 'PaymentSelection')).toHaveLength(0);
  });
  it('Kauf mit 30-%-Gutschein: Garage nach Typ vom Server, 3 % an den Händler', async () => {
    a.inv.items.add(117, 1);
    await open();
    await D.buyPrivate(a.player, a, 3, 8);
    const pay = lastPayment();
    expect(pay.price).toBe(7000);
    await call('paymentSelection_trigger', 1, 'cash', pay.transactionId);
    expect(a.moneyHand).toBe(13000);
    expect(a.inv.getItemAmount(117)).toBe(0);
    const ins = executed.find((e) => e.sql.startsWith('INSERT INTO `character_vehicles`'))!;
    expect(ins.params).toEqual([8, 100, 35]);
    expect(D.dealerById(3)!.money).toBe(300);
  });
  it('12.12.2026: INSERT scheitert → Käufer erstattet, Gutschein zurück, Händler ohne Gutschrift', async () => {
    a.inv.items.add(117, 1);
    await open();
    await D.buyPrivate(a.player, a, 3, 8);
    const before = D.dealerById(3)!.money;
    failVehicleInsert = true;
    await call('paymentSelection_trigger', 1, 'cash', lastPayment().transactionId);
    expect(a.moneyHand).toBe(20000);
    expect(a.inv.getItemAmount(117)).toBe(1);
    expect(D.dealerById(3)!.money).toBe(before);
    expect(executed.some((e) => e.sql.startsWith('UPDATE `vehicleshop` SET `money`'))).toBe(false);
    a.inv.items.clear();
  });
  it('BUG-54: Gutschein vor der Zahlung abgelegt → Geld zurück, kein Fahrzeug', async () => {
    a.inv.items.add(118, 1);
    await open();
    await D.buyPrivate(a.player, a, 3, 7);
    a.inv.items.clear();
    await call('paymentSelection_trigger', 1, 'cash', lastPayment().transactionId);
    expect(a.moneyHand).toBe(20000);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `character_vehicles`'))).toBe(false);
  });
  it('Fraktion: nur Rang 12, +10 %, kein Limit-Fahrzeug, Camper nie', async () => {
    a.fractionId = 12;
    dq.frac = [{ name: 'Vagos', money: 50000, fractionGarage: 44 }];
    await open();
    await D.buyFraction(a.player, a, 3, 7);
    expect(notes(1).at(-1)!.text).toBe('Du kannst das Fahrzeug nicht kaufen!');
    await D.buyFraction(a.player, a, 3, 8);
    expect(notes(1).at(-1)!.text).toBe('Du kannst keine limitierten Fahrzeuge fürs Unternehmen kaufen!');
    a.fracRank = 12;
    await D.buyFraction(a.player, a, 3, 7);
    expect(executed.find((e) => e.sql.includes('UPDATE `fraction`'))!.params).toEqual([11000, 12, 11000]); // nur bei Deckung (Audit 12.12.2026)
    expect(executed.find((e) => e.sql.startsWith('INSERT INTO `character_vehicles`'))!.params).toEqual([7, 44, 12]);
  });
  it('FRAKRECHTE 16.12.2026: Gang-Kauf unter Rang 12 nur mit Recht gangDealer; Staat unverändert fest Rang 12', async () => {
    const MR = await import('../src/server/fraction/member-rights');
    const bought = () => executed.some((e) => e.sql.startsWith('INSERT INTO `character_vehicles`'));
    a.fractionId = 12;
    a.fracRank = 11;
    dq.frac = [{ name: 'Vagos', money: 50000, fractionGarage: 44 }];
    await open();
    expect(JSON.parse(String(to(1, 'window_show').find((e) => e.args[0] === 'Vehicleshop')!.args[1])).fractionLeader).toBe(false);
    await D.buyFraction(a.player, a, 3, 7);
    expect(bought()).toBe(false);
    try {
      await MR.loadMemberRights(rdb());
      await MR.setMemberRight(12, a.characterId, 'gangDealer', true, 1);
      await D.buyFraction(a.player, a, 3, 7);
      expect(bought()).toBe(true);
      MR.resetMemberRightsCache();
      executed.length = 0;
      await MR.setRankRight(12, 'gangDealer', 11, 1);
      await D.buyFraction(a.player, a, 3, 7);
      expect(bought()).toBe(true);
      // Staatsfraktion: Schwelle der Gang-Rechte greift nicht, weiterhin fest Rang 12
      executed.length = 0;
      a.fractionId = 2;
      await D.buyFraction(a.player, a, 3, 7);
      expect(bought()).toBe(false);
    } finally {
      MR.resetRankRights();
      MR.resetMemberRightsCache();
    }
  });
  it('Unternehmen: nur Inhaber/Mitinhaber, Besitzer 0 + businessID (BUG-55), Fenster schließt', async () => {
    a.businessId = 9;
    a.inBusiness = true;
    dq.biz = [{ money: 50000 }];
    await open();
    await D.buyBusiness(a.player, a, 3, 7);
    expect(notes(1).at(-1)!.text).toBe('Du hast keine Berechtigung Fahrzeuge zu kaufen!');
    dq.member = [{ businessID: 9 }];
    await D.buyBusiness(a.player, a, 3, 7);
    expect(executed.find((e) => e.sql.includes('UPDATE `business`'))!.params).toEqual([10000, 9, 10000]); // nur bei Deckung
    const ins = executed.find((e) => e.sql.startsWith('INSERT INTO `character_vehicles`'))!;
    expect(ins.sql).toContain('VALUES (?, 0,');
    expect(ins.params).toEqual([7, 6, 9]);
    expect(to(1, 'carshop_destroy')).toHaveLength(1);
    expect(buckets.get(1)).toBe(0);
    a.businessId = 0;
    a.inBusiness = false;
  });
  it('Audit 12.12.2026: Probefahrt – Fahrzeug nicht erzeugt → nichts abgebucht', async () => {
    await open();
    const orig = g.CreateVehicleServerSetter;
    g.CreateVehicleServerSetter = () => 0;
    try {
      await D.startTestDrive(a.player, a, 7);
    } finally {
      g.CreateVehicleServerSetter = orig;
    }
    expect(a.moneyBank).toBe(20000);
    expect(a.inVehicleTest).toBe(false);
    expect(notes(1).at(-1)!.text).toBe('Das Fahrzeug für die Probefahrt konnte nicht erzeugt werden.');
  });
  it('Audit 12.12.2026: Kaufsperre je Schlüssel – gleichzeitiger Kauf wird abgewiesen', async () => {
    let release!: () => void;
    const first = D.withPurchaseLocks(['limited:8'], () => new Promise<void>((r) => (release = r)));
    await expect(D.withPurchaseLocks(['char:100:8', 'limited:8'], async () => 1)).rejects.toThrow('Kauf läuft bereits');
    // Unternehmenskauf desselben limitierten Modells wartet nicht, sondern wird abgewiesen
    a.businessId = 9;
    a.inBusiness = true;
    dq.member = [{ businessID: 9 }];
    dq.biz = [{ money: 50000 }];
    await open();
    await D.buyBusiness(a.player, a, 3, 8);
    expect(notes(1).at(-1)!.text).toBe('Dieses Fahrzeug wird gerade gekauft – versuche es gleich erneut.');
    release();
    await first;
    expect(await D.withPurchaseLocks(['char:100:8', 'limited:8'], async () => 1)).toBe(1);
    a.businessId = 0;
    a.inBusiness = false;
  });
  it('Probefahrt: 5000 $ von der Bank, Aussteigen beendet sie und bringt zurück', async () => {
    await open();
    await D.startTestDrive(a.player, a, 7);
    expect(a.moneyBank).toBe(15000);
    expect(a.inVehicleTest).toBe(true);
    expect(buckets.get(1)).toBe(50010);
    expect(coords.get(1)).toEqual([-980.0716, -3348.6865, 14.793616]);
    vehicleRows = [];
    await V.loadVehicles(rdb());
    const veh = [...states.entries()].find(([, st]) => st.id === -1003)![0];
    seat(1, veh, -1);
    await V.pollSeats();
    inVeh.set(1, 0);
    await V.pollSeats();
    expect(a.inVehicleTest).toBe(false);
    expect(buckets.get(1)).toBe(0);
    expect(coords.get(1)).toEqual([1, 0, 30]);
    expect(deleted.has(veh)).toBe(true);
  });
});

describe('Tuning & Optik (VEH-04)', () => {
  let T: typeof import('../src/server/vehicles/tuning');
  let R: typeof import('../src/server/inventory/use/registry');
  beforeAll(async () => {
    T = await import('../src/server/vehicles/tuning');
    R = await import('../src/server/inventory/use/registry');
    (await import('../src/server/inventory/catalog')).setItemCatalog([
      { itemID: 76, name: 'Sprühdose', type_id: 6, weight: 0.1 },
      { itemID: 211, name: 'Nummernschild', type_id: 6, weight: 0.1 },
      { itemID: 277, name: 'Neon Kit', type_id: 6, weight: 0.1 },
      { itemID: 317, name: 'Scheinwerfer', type_id: 6, weight: 0.1 },
    ]);
    if (!handlers.has('paymentSelection_trigger')) (await import('../src/server/economy/payment')).registerPayment();
  });
  beforeEach(() => {
    T.clearTuningState();
    T.setTuningData(
      [
        { id: 0, name: 'Spoiler', img: '', text: '', min: -1, max: 41 },
        { id: 11, name: 'Motor', img: '', text: '', min: -1, max: 4 },
      ],
      [
        { id: 1, name: 'LSC', x: 10, y: 0, z: 30, distance: 8, price: 0, businessOwnerId: 5, positions: [{ x: 10, y: 0, z: 30 }] },
        { id: 4, name: 'Boote', x: 500, y: 0, z: 0, distance: 8, price: 0, businessOwnerId: 6, positions: [{ x: 500, y: 0, z: 0 }] },
      ],
    );
    a.jobId = 3;
    a.businessId = 5;
    b.jobId = 0;
    b.businessId = 0;
    a.moneyBank = 0;
    b.moneyHand = 50000;
  });
  const inCar = async (over: Row = {}) => {
    const v = await spawn(over);
    seat(1, v.entity, -1);
    return v;
  };
  const bill = (src: number) => JSON.parse(String(to(src, 'window_show').filter((e) => e.args[0] === 'Payment').at(-1)!.args[1])) as { accept: string; val: number; input: string };
  const pay = async (src: number) => {
    const w = JSON.parse(String(to(src, 'window_show').filter((e) => e.args[0] === 'PaymentSelection').at(-1)!.args[1])) as { transactionId: number; price: number };
    await call('paymentSelection_trigger', src, 'cash', w.transactionId);
    return w.price;
  };

  it('Arbeitszeit: Minuten je Teil, Format mit führender Null (BUG-56), Teile min…max−1', () => {
    expect(T.tuningMinutes([{ categoryID: 0, tuningID: 1 }, { categoryID: 5, tuningID: -1 }, { categoryID: 99, tuningID: 2 }])).toBe(40);
    expect(T.formatDuration(65)).toBe('01:05');
    expect(T.formatDuration(5)).toBe('00:05');
    expect(T.partsOf({ id: 11, name: 'Motor', img: '', text: '', min: -1, max: 4 }).map((x) => x.tuningID)).toEqual([-1, 0, 1, 2, 3]);
  });
  it('F10: nur Mechaniker der eigenen Werkstatt, Motor aus, Fahrzeugtyp passend', async () => {
    const v = await inCar();
    v.engine = true;
    T.pressF10Tuning(a.player, a);
    expect(to(1, 'window_show')).toHaveLength(0);
    v.engine = false;
    expect(T.pressF10Tuning(a.player, a)).toBe(true);
    const w = JSON.parse(String(to(1, 'window_show').at(-1)!.args[1]));
    expect(w).toMatchObject({ price: 10000, isAdmin: false });
    a.businessId = 6;
    coords.set(1, [500, 0, 0]);
    T.pressF10Tuning(a.player, a);
    expect(notes(1).at(-1)!.text).toBe('Du kannst dieses Fahrzeug nicht tunen!');
  });
  it('SEC-45: Vorschau nur mit Sitzung und gültigen Teilen; Verwerfen setzt zurück', async () => {
    const v = await inCar();
    T.showPart(a.player, a, 0, 5);
    expect(states.get(v.entity)!.mods).toEqual([]);
    T.pressF10Tuning(a.player, a);
    T.showPart(a.player, a, 11, 9);
    T.showPart(a.player, a, 0, 5);
    expect(states.get(v.entity)!.mods).toEqual([[0, 5]]);
    T.removeParts(a.player, a);
    expect(states.get(v.entity)!.mods).toEqual([]);
  });
  it('Kostenvoranschlag: Preis vom Server, Annahme nur durch den Zahler, danach beim Tuner', async () => {
    await inCar();
    T.pressF10Tuning(a.player, a);
    const parts = JSON.stringify([{ categoryID: 0, tuningID: 5, name: 'Spoiler 5' }, { categoryID: 11, tuningID: 2 }, { categoryID: 999, tuningID: 1 }]);
    vi.useFakeTimers();
    await T.addParts(a.player, a, parts, 'ben test', 1000);
    vi.advanceTimersByTime(800);
    vi.useRealTimers();
    const w = bill(2);
    expect(w).toMatchObject({ accept: 'tuning_accept', val: 7 });
    expect(w.input).toContain('Gesamtpreis: <b> 1200 $');
    expect(w.input).toContain('Arbeitsaufwand: <b> 00:40 Stunden'); // Spoiler 15 + Motor (11, ohne Eintrag) 25
    await T.acceptTuning(a.player, a, 7);
    expect(to(1, 'window_show').filter((e) => e.args[0] === 'PaymentSelection')).toHaveLength(0);
    await T.acceptTuning(b.player, b, 7);
    expect(await pay(2)).toBe(1200);
    expect(b.moneyHand).toBe(48800);
    expect(a.moneyBank).toBe(250);
    expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `character_vehicles_tuning`')).map((e) => e.params)).toEqual([[7, 0, 5], [7, 11, 2]]);
    expect(executed.some((e) => e.sql.includes('SET `inGarage` = 1, `tuning` = 1'))).toBe(true);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `vehicle_tuningtime`'))).toBe(true);
    expect(VV.vehicleById(7)).toBeUndefined();
  });
  it('Fraktionsfahrzeug: nur Mitglieder dieser Fraktion nehmen an, Fraktion zahlt', async () => {
    await inCar({ ownerCharacterID: 0, fractionID: 3 });
    T.pressF10Tuning(a.player, a);
    await T.addParts(a.player, a, JSON.stringify([{ categoryID: 0, tuningID: 1 }]), 'Ben Test', 0);
    await T.acceptTuning(b.player, b, 7);
    expect(executed.some((e) => e.sql.includes('UPDATE `fraction`'))).toBe(false);
    b.fractionId = 3;
    dq.frac = [{ money: 1000 }];
    await T.acceptTuning(b.player, b, 7);
    expect(executed.find((e) => e.sql.includes('UPDATE `fraction`'))!.params).toEqual([100, 3, 100]); // nur bei Deckung
    dq.frac = [];
  });
  it('Neon: Kit öffnet nur mit laufendem Motor an der Werkstatt; Ablehnen (ohne ID) räumt auf (BUG-57)', async () => {
    const v = await inCar();
    a.inv.items.add(277, 1);
    await R.dispatchItemUse(a.player, a, 277);
    expect(notes(1).at(-1)!.text).toBe('Der Motor muss an sein!');
    v.engine = true;
    await R.dispatchItemUse(a.player, a, 277);
    expect(to(1, 'window_show').at(-1)!.args[0]).toBe('NeonWindow');
    await call('neon_show', 1, 255, 0, 0);
    expect(states.get(v.entity)!.neon).toEqual([255, 0, 0]);
    vi.useFakeTimers();
    await call('neon_set', 1, 255, 0, 0, 'Ben Test');
    vi.advanceTimersByTime(800);
    vi.useRealTimers();
    expect(states.get(v.entity)!.neon).toBe(false);
    expect(bill(2).input).toContain('Gesamtpreis: <b> 30102.3 $');
    await call('tuning_neon_deny', 2);
    expect(notes(1).at(-1)!.text).toBe('Das Tuning Angebot wurde abgelehnt!');
    await call('tuning_neon_accept', 2, 7);
    expect(to(2, 'window_show').filter((e) => e.args[0] === 'PaymentSelection')).toHaveLength(0);
  });
  it('Neon annehmen: Kit wird verbraucht, Fahrzeug an den Tuner, K schaltet später', async () => {
    const v = await inCar();
    v.engine = true;
    a.inv.items.add(277, 1);
    await R.dispatchItemUse(a.player, a, 277);
    await call('neon_set', 1, 0, 0, 255, 'Ben Test');
    await call('tuning_neon_accept', 2, 7);
    await pay(2);
    expect(a.inv.getItemAmount(277)).toBe(0);
    expect(executed.find((e) => e.sql.includes('`hasNeon` = 1'))!.params).toEqual([0, 0, 255, 7]);
    expect(a.moneyBank).toBe(25510); // 25000 + 510,23 → 510 $ (Phase 3)
    const v2 = await inCar({ hasNeon: 1, neonBlue: 255 });
    await call('press_k', 1);
    expect(states.get(v2.entity)!.neon).toEqual([0, 0, 255]);
    await call('press_k', 1);
    expect(states.get(v2.entity)!.neon).toBe(false);
  });
  it('Kennzeichen: Fraktion 4, Wunschkennzeichen kostet 10.000 $ auch mit „generiert“ vom Client (SEC-45)', async () => {
    const v = await inCar();
    a.fractionId = 4;
    a.inv.items.add(211, 1);
    seat(2, v.entity, 0);
    b.characterId = 100;
    a.characterId = 999;
    await R.dispatchItemUse(a.player, a, 211);
    await call('carplates_changePlate', 1, 'abc!', true);
    expect(notes(1).at(-1)!.text).toBe('Das Kennzeichen muss zwischen 1 und 8 Zeichen lang sein.');
    vi.useFakeTimers();
    await call('carplates_changePlate', 1, 'wunsch', true);
    vi.advanceTimersByTime(700);
    expect(bill(2).input).toContain('Gesamtpreis: <b>10000 $');
    await call('carplates_sendPlateRequest', 1);
    const plate = String(to(1, 'carplates_setPlate').at(-1)!.args[0]);
    await call('carplates_changePlate', 1, plate, true);
    vi.advanceTimersByTime(700);
    vi.useRealTimers();
    expect(bill(2).input).toContain('Gesamtpreis: <b>3000 $');
    await call('carplate_accept', 2, 7);
    await pay(2);
    expect(v.plate).toBe(plate.toLowerCase());
    expect(T.plateTaken(plate)).toBe(true);
    expect(T.plateTaken('IV 7')).toBe(false);
    expect(a.moneyBank).toBe(600);
    b.characterId = 200;
    a.characterId = 100;
  });
  it('Abmelden: nur Fraktion 4, zahlt der Besitzer, Fraktion 4 erhält 60 %', async () => {
    const v = await inCar({ ownerCharacterID: 200 });
    await T.requestUnplate(a.player, a, 7);
    expect(to(2, 'window_show')).toHaveLength(0);
    a.fractionId = 4;
    await T.requestUnplate(a.player, a, 7);
    await call('vehUnplate_accept', 1, 7);
    expect(to(1, 'window_show').filter((e) => e.args[0] === 'PaymentSelection')).toHaveLength(0);
    await call('vehUnplate_accept', 2, 7);
    expect(await pay(2)).toBe(1000);
    expect(v.plate).toBe('');
    expect(executed.find((e) => e.sql.includes('UPDATE `fraction`'))!.params).toEqual([600, 4]);
  });
  it('Laden (SQL-Prüfung) und fertige Tunings freigeben (SaveThreads.checkTuning)', async () => {
    await T.loadTuning(rdb());
    expect(await T.releaseFinishedTuning()).toBe(0);
  });
});

describe('Schlüssel (VEH-05)', () => {
  let K: typeof import('../src/server/vehicles/keys');
  beforeAll(async () => {
    K = await import('../src/server/vehicles/keys');
  });
  beforeEach(() => {
    K.clearKeyTargets();
    owned.veh = [{ id: 7, owner: 100 }];
    owned.storage = [{ id: 3, owner: 100 }];
    a.ownHouse = 12;
  });
  it('SEC-46: nur eigene Fahrzeuge/Häuser/Lager, nur an die gewählte Person in Reichweite', async () => {
    const v = await spawn();
    // ohne Personenmenü
    await call('keySystem_giveKey', 1, 20, 1, 7);
    // fremdes Fahrzeug
    await call('menu_ped_giveKey', 1, 20);
    await call('keySystem_giveKey', 1, 20, 1, 8);
    // sich selbst
    await call('keySystem_giveKey', 1, 10, 1, 7);
    expect(executed.filter((e) => e.sql.startsWith('INSERT IGNORE'))).toHaveLength(0);
    await call('keySystem_giveKey', 1, 20, 1, 7);
    expect(executed.find((e) => e.sql.startsWith('INSERT IGNORE INTO `vehicle_key`'))!.params).toEqual([7, 200]);
    expect(v.keys.has(200)).toBe(true);
    expect(notes(2).at(-1)!.text).toBe('Du hast einen Schlüssel erhalten!');
    await call('keySystem_giveKey', 1, 20, 2, 12);
    await call('keySystem_giveKey', 1, 20, 2, 13);
    await call('keySystem_giveKey', 1, 20, 3, 3);
    expect(executed.filter((e) => e.sql.startsWith('INSERT IGNORE')).map((e) => e.sql.split('`')[1])).toEqual(['vehicle_key', 'house_key', 'storage_key']);
    coords.set(2, [100, 100, 30]);
    await call('keySystem_giveKey', 1, 20, 3, 3);
    expect(executed.filter((e) => e.sql.startsWith('INSERT IGNORE'))).toHaveLength(3);
  });
  it('Wegwerfen löscht nur den eigenen Schlüssel; Fenster listet eigene bzw. erhaltene', async () => {
    const v = await spawn();
    v.keys.add(200);
    await call('keySystem_dropKey', 2, 1, 7);
    expect(executed.find((e) => e.sql.startsWith('DELETE FROM `vehicle_key`'))!.params).toEqual([7, 200]);
    expect(v.keys.has(200)).toBe(false);
    await call('inventory_open_keymenu', 2);
    const w = JSON.parse(String(to(2, 'window_show').at(-1)!.args[1]));
    expect(w).toMatchObject({ giveKey: false, vehicleKeys: [], houseKeys: [], storageKeys: [] });
  });
});

const sirenOn = new Set<number>();
describe('Blitzer (VEH-06)', () => {
  let S: typeof import('../src/server/vehicles/speedcam');
  beforeAll(async () => {
    S = await import('../src/server/vehicles/speedcam');
  });
  beforeEach(() => {
    S.clearSpeedCooldown();
    S.setCameras([{ x: 10, y: 0, z: 30, distance: 20, kmh: 50 }]);
    a.duty = false;
    a.aduty = false;
    b.fractionId = 0;
    sirenOn.clear();
  });
  it('Bußgeldstufen', () => {
    expect(S.fineFor(0)).toBeNull();
    expect(S.fineFor(20)).toEqual({ paragraph: 0, fine: 500 });
    expect(S.fineFor(21)).toEqual({ paragraph: 1, fine: 1500 });
    expect(S.fineFor(100)).toEqual({ paragraph: 2, fine: 3000 });
    expect(S.fineFor(101)).toEqual({ paragraph: 3, fine: 5000 });
  });
  it('SEC-47: Limit vom Blitzer, nicht vom Client; Akte, Mail und 6-s-Sperre', async () => {
    const v = await spawn();
    seat(1, v.entity, -1);
    await call('speedCamera_sendShot', 1, 300, 80, false);
    expect(executed.find((e) => e.sql.includes('`character_crime`'))!.params).toEqual([100, 1, 1, 'Staat']);
    const mail = executed.find((e) => e.sql.includes('`character_emails`'))!;
    expect(mail.params[4]).toBe(1500);
    expect(to(1, 'speedCamera_setFlash')).toHaveLength(1);
    await call('speedCamera_sendShot', 1, 50, 120, false);
    expect(executed.filter((e) => e.sql.includes('`character_crime`'))).toHaveLength(1);
  });
  it('kein Blitz: fern vom Blitzer, Beifahrer, Motorrad, zu langsam', async () => {
    const v = await spawn();
    seat(1, v.entity, -1);
    await call('speedCamera_sendShot', 1, 50, 60, false);
    coords.set(1, [500, 0, 30]);
    await call('speedCamera_sendShot', 1, 50, 120, false);
    coords.set(1, [10, 2, 30]);
    bikeEnt = v.entity;
    await call('speedCamera_sendShot', 1, 50, 120, false);
    bikeEnt = -1;
    seat(2, v.entity, 0);
    await call('speedCamera_sendShot', 2, 50, 120, false);
    expect(executed.filter((e) => e.sql.includes('`character_crime`'))).toHaveLength(0);
  });
  it('BLITZER2: Blaulicht befreit jeden, andere Dimension befreit, Admin im Dienst befreit, Beamte im Dienst ohne Blaulicht zahlen', async () => {
    const v = await spawn();
    seat(1, v.entity, -1);
    sirenOn.add(v.entity);
    await call('speedCamera_sendShot', 1, 50, 120, false); // Zivilist mit Blaulicht
    expect(to(1, 'speedCamera_setFlash')).toHaveLength(0);
    sirenOn.clear();
    camDim.set(1, 5); // andere Dimension: kein Blitzer
    await call('speedCamera_sendShot', 1, 50, 120, false);
    expect(to(1, 'speedCamera_setFlash')).toHaveLength(0);
    camDim.clear();
    a.aduty = true;
    await call('speedCamera_sendShot', 1, 50, 120, false);
    expect(executed.filter((e) => e.sql.includes('`character_crime`'))).toHaveLength(0);
    a.aduty = false;
    a.duty = true;
    b.fractionId = 2;
    await call('speedCamera_sendShot', 1, 50, 120, false);
    expect(executed.filter((e) => e.sql.includes('`character_crime`'))).toHaveLength(1);
    expect(to(1, 'speedCamera_setFlash')).toHaveLength(1);
    expect(notes(2).some((n) => n.text.includes('hätte geblitzt'))).toBe(false);
  });
  it('Laden (SQL-Prüfung)', async () => {
    await S.loadSpeedCameras(rdb());
  });
});
