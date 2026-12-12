import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Row, SqlParam } from '../src/server/core/db';

/**
 * ADM-01 – Testserver-Befehle /createdv und /refreshvehicles (Command/Admin/CreateVehicleShop.cs → admin/commands/build.ts).
 * Ablauftests mit nachgebildeten FiveM-Globals; ersetzen keinen Test auf einem FXServer.
 */
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const headings = new Map<number, number>();
const colours = new Map<number, [number, number]>();
const inVeh = new Map<number, number>(); // Ped → Fahrzeug
const deleted = new Set<number>();
let nextVeh = 1000;
let testServer = true;
let rotationRows: Row[] = [];
let failDealer = -1;

const hashOf = (s: string) => {
  let h = 0;
  for (const ch of s.toUpperCase()) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return h;
};

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (n: string, fb: string) => (n === 'islandv_testserver' ? String(testServer) : fb),
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  SetEntityCoords: (e: number, x: number, y: number, z: number) => coords.set(e, [x, y, z]),
  GetEntityHeading: (e: number) => headings.get(e) ?? 90,
  SetEntityHeading: (e: number, h: number) => headings.set(e, h),
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  GetVehicleColours: (e: number) => colours.get(e) ?? [0, 0],
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  SetEntityRoutingBucket: () => undefined,
  GetHashKey: hashOf,
  DoesEntityExist: (e: number) => e > 0 && !deleted.has(e),
  DeleteEntity: (e: number) => deleted.add(e),
  Player: () => ({ state: { set: () => undefined } }),
  Entity: () => ({ state: { set: () => undefined } }),
  CreateVehicleServerSetter: (_h: number, _t: string, x: number, y: number, z: number, h: number) => {
    const e = nextVeh++;
    coords.set(e, [x, y, z]);
    headings.set(e, h);
    return e;
  },
  SetVehicleColours: (e: number, a: number, b: number) => colours.set(e, [a, b]),
  SetVehicleNumberPlateText: () => undefined,
  SetVehicleDoorsLocked: () => undefined,
  GetPedArmour: () => 0,
  SetPedArmour: () => undefined,
  DropPlayer: () => undefined,
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const queried: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb = {
  async query(sql: string, params: readonly SqlParam[] = []): Promise<Row[]> {
    queried.push({ sql, params });
    if (sql.includes('FROM `vehicles` WHERE `vehicleName`')) return [{ vehicleType: 0 }];
    if (sql.includes('vehicleshop_vehicles_rotation') && sql.includes('ORDER BY RAND()')) {
      if (params[0] === failDealer) throw new Error('DB weg');
      return rotationRows;
    }
    if (sql.includes('FROM `vehicleshop_vehicles` t')) {
      return [{ amount: -1, id: 77, vehicleType: 0, displayName: 'Sultan', vehicleName: 'sultan', price: 1000, fuelType: 0, fuelMax: 60, maxWeight: 50, vehiclePayment: 10 }];
    }
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 42 };
  },
  async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
};

type Ch = import('../src/server/character/character').Character;
type Dealer = import('../src/server/vehicles/dealer').Dealer;
let handleChat: typeof import('../src/server/chat/chat').handleChat;
let dealer: typeof import('../src/server/vehicles/dealer');
let multiVehicleModel: typeof import('../src/server/admin/commands/vehicles').multiVehicleModel;
const C: Record<string, Ch> = {};

async function say(c: Ch, message: string): Promise<void> {
  await handleChat({ p: c.player, c, message });
  await vi.advanceTimersByTimeAsync(0);
}
const notes = (c: Ch) =>
  emitted.filter((e) => e.target === c.player.id && e.name === 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { color: string; header: string; text: string });
const sqls = (part: string) => executed.filter((e) => e.sql.includes(part));
const dataSql = () => executed.filter((e) => !e.sql.includes('`log_admin`'));
const mkDealer = (id: number, over: Partial<Dealer> = {}): Dealer => ({
  id,
  name: 'Händler ' + id,
  ped: 'a',
  x: 0,
  y: 0,
  z: 0,
  r: 0,
  money: 0,
  cam: { x: 0, y: 0, z: 0 },
  veh: { x: 0, y: 0, z: 0, r: 0 },
  maxVehicles: 3,
  ignoreReroll: false,
  nextRotate: new Date(0),
  offers: [],
  ...over,
});

/** Multi-Fahrzeug per /mveh (Level 5+) spawnen und den Admin hineinsetzen */
async function spawnMulti(c: Ch, model: string): Promise<number> {
  const before = nextVeh;
  await say(c, `/mveh ${model}`);
  const ent = before;
  expect(multiVehicleModel(ent)).toBe(model);
  inVeh.set(c.player.ped, ent);
  return ent;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const chars = await import('../src/server/character/character');
  dealer = await import('../src/server/vehicles/dealer');
  multiVehicleModel = (await import('../src/server/admin/commands/vehicles')).multiVehicleModel;
  handleChat = (await import('../src/server/chat/chat')).handleChat;
  (await import('../src/server/admin/commands')).registerAdminCommands();
  const { players } = await import('../src/server/core/player');
  const mk = (key: string, src: number, level: number) => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = 'Acc' + src;
    p.data.set('adminlevel', level);
    coords.set(src, [src * 100, 0, 0]);
    const c = new chars.Character(p, p.accountId, src * 7);
    c.firstname = 'Vor' + key;
    c.lastname = 'Nach' + key;
    c.loaded = true;
    chars.characters.set(p.accountId, c);
    C[key] = c;
  };
  mk('Super', 6, 6);
  mk('Mgr', 7, 7);
  mk('Owner', 8, 8);
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  queried.length = 0;
  inVeh.clear();
  testServer = true;
  rotationRows = [];
  failDealer = -1;
});

describe('/createdv', () => {
  it('legt aus dem Multi-Fahrzeug ein Ausstellungsfahrzeug an (parametrisiert, gerundet, Farben)', async () => {
    const mgr = C.Mgr!;
    const ent = await spawnMulti(mgr, 'sultan');
    coords.set(ent, [-57.029612345, -1097.239004, 25.997461]);
    headings.set(ent, 118.717049);
    colours.set(ent, [12, 34]);
    executed.length = 0;
    await say(mgr, '/createdv');
    const ins = sqls('INSERT INTO `vehicleshop_displayvehicle`');
    expect(ins).toHaveLength(1);
    expect(ins[0]!.sql).toBe(
      'INSERT INTO `vehicleshop_displayvehicle` (`model`, `x`, `y`, `z`, `r`, `primaryColor`, `secondaryColor`) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    expect(ins[0]!.params).toEqual(['sultan', -57.02961, -1097.239, 25.99746, 118.717, 12, 34]);
    expect(notes(mgr).at(-1)).toMatchObject({ color: 'green', header: 'Vehicle Shop', text: 'Du hast ein Fahrzeug angelegt!' });
    const log = sqls('`log_admin`');
    expect(log).toHaveLength(1);
    expect(log[0]!.params.slice(0, 3)).toEqual([70, 'Vehicle Shop', expect.stringContaining('Ausstellungsfahrzeug (sultan)')]);
  });

  it('nur Testserver und Level 7+', async () => {
    const ent = await spawnMulti(C.Super!, 'banshee');
    executed.length = 0;
    await say(C.Super!, '/createdv'); // Level 6
    inVeh.set(C.Mgr!.player.ped, ent);
    testServer = false;
    await say(C.Mgr!, '/createdv');
    expect(dataSql()).toHaveLength(0);
    inVeh.set(C.Owner!.player.ped, ent);
    testServer = true;
    await say(C.Owner!, '/createdv'); // Level 8 (Bestand: >= 7)
    expect(sqls('INSERT INTO `vehicleshop_displayvehicle`')).toHaveLength(1);
  });

  it('still ohne Fahrzeug bzw. in einem Fahrzeug, das kein Multi-Fahrzeug ist', async () => {
    await say(C.Mgr!, '/createdv');
    inVeh.set(C.Mgr!.player.ped, 999_999);
    await say(C.Mgr!, '/createdv');
    expect(executed).toHaveLength(0);
    expect(notes(C.Mgr!)).toHaveLength(0);
  });
});

describe('/refreshvehicles', () => {
  it('rotiert Händler ohne ignoreReroll, lädt alle Angebote neu und protokolliert', async () => {
    const rot = mkDealer(1);
    const fixed = mkDealer(2, { ignoreReroll: true, maxVehicles: 5 });
    dealer.setDealers([rot, fixed]);
    rotationRows = [{ vehicleID: 77, amount: -1 }];
    await say(C.Mgr!, '/refreshvehicles');
    // Händler 1: DELETE + INSERT aus der Rotation + nextRotate
    expect(executed[0]).toEqual({ sql: 'DELETE FROM `vehicleshop_vehicles` WHERE `vehicleshopID` = ?', params: [1] });
    expect(sqls('INSERT INTO `vehicleshop_vehicles`')[0]!.params).toEqual([1, 77, -1]);
    expect(sqls('UPDATE `vehicleshop` SET `nextRotate`')).toHaveLength(1);
    expect(rot.nextRotate.getTime()).toBeGreaterThan(Date.now());
    expect(rot.offers.map((o) => o.vehId)).toEqual([77]);
    // Händler 2 (ignoreReroll): keine Rotation, Angebot direkt aus der Rotationstabelle
    expect(sqls('DELETE FROM `vehicleshop_vehicles`').every((e) => e.params[0] !== 2)).toBe(true);
    expect(queried.some((q) => q.sql.includes('FROM `vehicleshop_vehicles_rotation` t') && q.params[0] === 2 && q.params[1] === 5)).toBe(true);
    expect(notes(C.Mgr!).at(-1)?.text).toBe('Angebot von 2 Autohäusern neu geladen.');
    expect(sqls('`log_admin`')[0]!.params.slice(0, 3)).toEqual([70, 'Rotation', expect.stringMatching(/ hat die Rotation der Fahrzeuge ausgeführt!$/)]);
  });

  it('Fehler bei einem Händler bricht die übrigen nicht ab', async () => {
    const a = mkDealer(3);
    const b = mkDealer(4);
    dealer.setDealers([a, b]);
    failDealer = 3;
    await say(C.Mgr!, '/refreshvehicles');
    expect(sqls('UPDATE `vehicleshop` SET `nextRotate`').map((e) => e.params[1])).toEqual([4]);
    expect(notes(C.Mgr!).at(-1)?.text).toBe('Angebot von 1 Autohäusern neu geladen.');
  });

  it('nur Testserver und Level 7+', async () => {
    dealer.setDealers([mkDealer(5)]);
    await say(C.Super!, '/refreshvehicles');
    testServer = false;
    await say(C.Mgr!, '/refreshvehicles');
    expect(executed).toHaveLength(0);
    testServer = true;
    await say(C.Owner!, '/refreshvehicles'); // /refreshveh wäre für Level 8 gesperrt (== 7)
    expect(sqls('DELETE FROM `vehicleshop_vehicles`')).toHaveLength(1);
  });
});
