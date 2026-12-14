import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Makler (Item 96) und Export-Händler. */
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
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
/** Gesamtprüfung 13.12.2026: Fahrzeuge mit garageID der Hausgarage (houseId + 1000) */
let houseGarageVehicles: Row[] = [];
const load = { storages: [] as Row[], inv: [] as Row[], keys: [] as Row[], points: [] as Row[], due: [] as Row[], spind: [] as Row[], fspind: [] as Row[] };
/** Gesamtprüfung 13.12.2026: Export löscht in einer Transaktion (deleteVehicleRecords) – Fahrzeugzeile vorhanden? */
let cvRowExists = true;
let inTx = false;
const txSqls: string[] = [];
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    inTx = true;
    try {
      return await fn(fakeDb);
    } finally {
      inTx = false;
    }
  },
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.startsWith('SELECT `id` FROM `character_vehicles` WHERE `id` = ?') && sql.endsWith('FOR UPDATE')) {
      if (inTx) txSqls.push(sql);
      return (cvRowExists ? [{ id: params[0] }] : []) as unknown as T[];
    }
    if (sql.includes('SELECT `id`, `ownerCharacterID` FROM `character_vehicles` WHERE `garageID` = ?'))
      return houseGarageVehicles.filter((r) => r.garageID === params[0] && r.ownerCharacterID !== params[1]) as T[];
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
    if (inTx) txSqls.push(sql);
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
type Veh = import('../src/server/vehicles/vehicle').IvVehicle;
let seller: Ch; // charId 100, Spieler 1
let buyer: Ch; // charId 200, Spieler 2
let broker: Ch; // charId 300, Spieler 3
let H: typeof import('../src/server/housing/houses');
let St: typeof import('../src/server/housing/storage');
let B: typeof import('../src/server/housing/broker');
let V: typeof import('../src/server/vehicles/vehicle');
let rdb: () => Queryable;
let pressE: typeof import('../src/server/keypress/press-e').pressE;
let dispatchItemUse: typeof import('../src/server/inventory/use/registry').dispatchItemUse;

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const win = (src: number) => JSON.parse(String(to(src, 'window_show').at(-1)?.args[1] ?? 'null')) as Record<string, unknown> | null;
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const sqls = (part: string) => executed.filter((e) => e.sql.includes(part));
let car: Veh;
let flushed = 0;
let Bag: typeof import('../src/server/inventory/bag');
let DR: typeof import('../src/server/vehicles/delete-records');

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  rdb = dbm.db;
  (await import('../src/server/inventory/catalog')).setItemCatalog([{ itemID: 96, name: 'Vertrag', type_id: 6, weight: 0.1, usable: true }]);
  H = await import('../src/server/housing/houses');
  St = await import('../src/server/housing/storage');
  B = await import('../src/server/housing/broker');
  V = await import('../src/server/vehicles/vehicle');
  Bag = await import('../src/server/inventory/bag');
  DR = await import('../src/server/vehicles/delete-records');
  ({ pressE } = await import('../src/server/keypress/press-e'));
  ({ dispatchItemUse } = await import('../src/server/inventory/use/registry'));
  (await import('../src/server/inventory')).registerInventory();
  B.registerBroker();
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
  seller = mk(1, 'Sam');
  buyer = mk(2, 'Bea');
  broker = mk(3, 'Max');
});

beforeEach(async () => {
  emitted.length = 0;
  executed.length = 0;
  houseGarageVehicles = [];
  cvRowExists = true;
  flushed = 0;
  txSqls.length = 0;
  inVeh.clear();
  B.clearBroker();
  V.clearVehicles();
  coords.set(1, [300, 300, 30]);
  coords.set(2, [900, 900, 30]);
  coords.set(3, [300, 301, 30]);
  for (const c of [seller, buyer, broker]) {
    c.moneyHand = 1_000_000;
    c.jobId = 0;
    c.ownHouse = 0;
    c.inv.items.clear();
  }
  broker.jobId = 4;
  seller.ownHouse = 5;
  H.setHouses([H.newHouse({ id: 5, x: 300, y: 300, z: 30, price: 200_000, sold: 1, ownerCharacterID: 100 })]);
  load.storages = [{ id: 7, x: 300, y: 300, z: 30, price: 100_000, tax: 0, storageLevel: 1, open: 0, inUpgrade: 0, ownerCharacterID: 100 }];
  await St.loadStorages(rdb());
  car = { id: 11, entity: 55, ownerCharacterId: 100, price: 40_000, nontradeable: false, keys: new Set<number>(), despawn: () => undefined, trunk: new Bag.PersistentBag('trunk', 11), gloveBox: new Bag.PersistentBag('gloveBox', 11), camper: null, flushStorage: async () => { flushed++; } } as unknown as Veh;
  V.addVehicle(car);
});

const contract = async () => {
  broker.inv.addItem(96, 1);
  await dispatchItemUse(broker.player, broker, 96);
};

describe('Vertrag (Item 96)', () => {
  it('nur Makler (Job 4) beim Eigentümer; Haus vor Lager; Vertrag wird verbraucht', async () => {
    broker.jobId = 0;
    await contract();
    expect(win(3)).toBeNull();
    broker.jobId = 4;
    coords.set(1, [0, 0, 0]);
    await contract();
    expect(win(3)).toBeNull(); // Eigentümer zu weit weg
    coords.set(1, [300, 300, 30]);
    await contract();
    expect(win(3)).toMatchObject({ id: 5, isHouse: true, isStorage: false, owner: 'Sam Test', sendRequest: false });
    expect(broker.inv.getItemAmount(96)).toBe(2); // dreimal gegeben, einmal verbraucht
  });
  it('im Fahrzeug: nicht handelbare Fahrzeuge abgelehnt', async () => {
    inVeh.set(3, 55);
    car.nontradeable = true;
    await contract();
    expect(notes(3).at(-1)).toBe('Das Fahrzeug kann nicht weitergegeben werden!');
    car.nontradeable = false;
    await contract();
    expect(win(3)).toMatchObject({ id: 11, isHouse: false, isStorage: false });
  });
});

describe('Verkauf über drei Bestätigungen', () => {
  it('Haus: Mindestpreis, Eigentümer, Käufer; 100 / 80 / 5 %', async () => {
    const pub = { id: 0, x: 0, y: 0, z: 30, r: 0, name: '', type: 0, fractionId: 0, fractionGarage: false, invisible: false, ped: 'x', spawns: [{ x: 0, y: 0, z: 30, r: 0 }] };
    (await import('../src/server/vehicles/garage')).setGarages([
      { ...pub, id: 3, name: 'Fern', x: 5000 },
      { ...pub, id: 4, name: 'Nahe', x: 310, y: 300 },
      { ...pub, id: 6, name: 'Fraktion', x: 300, y: 300, fractionId: 2, fractionGarage: true },
      { ...pub, id: 8, name: 'Boote', x: 300, y: 300, type: 2 },
    ]);
    houseGarageVehicles = [{ id: 21, garageID: 1005, ownerCharacterID: 100 }, { id: 22, garageID: 1005, ownerCharacterID: 200 }];
    await contract();
    await call('broker_request', 3, false, true, 5, 'egal', 'Bea Test', 99_999);
    expect(notes(3).at(-1)).toBe('Der Betrag ist nicht gültig! Der Mindestbetrag muss eingehalten werden!');
    await call('broker_request', 3, false, true, 5, 'egal', 'bea test', '150000');
    expect(win(1)).toMatchObject({ id: 5, name: 'Bea Test', owner: 'Sam Test', price: 150_000, firstRequest: true, requestFrom: 'Max Test' });
    // Käufer kann nicht vorgreifen
    await call('broker_accept_second', 2);
    expect(H.houseById(5)!.ownerCharacterId).toBe(100);
    await call('broker_accept_first', 1);
    expect(win(2)).toMatchObject({ id: 5, firstRequest: false, price: 150_000 });
    await call('broker_accept_second', 2);
    expect(H.houseById(5)!.ownerCharacterId).toBe(200);
    expect(buyer.ownHouse).toBe(5);
    expect(seller.ownHouse).toBe(0);
    expect(buyer.moneyHand).toBe(850_000);
    expect(seller.moneyHand).toBe(1_120_000);
    expect(broker.moneyHand).toBe(1_007_500);
    expect(sqls('UPDATE `house` SET `ownerCharacterID`')[0]!.params).toEqual([200, 5]);
    // Gesamtprüfung 13.12.2026: Auto des Verkäufers aus der Hausgarage in die nächste öffentliche Garage, Käuferauto bleibt
    await new Promise((r) => setTimeout(r, 0));
    expect(sqls('UPDATE `character_vehicles` SET `garageID` = ?')[0]!.params).toEqual([4, 1005, 200]);
    expect(notes(1).at(-1)).toBe('Deine Fahrzeuge aus der Hausgarage von Haus 5 stehen jetzt in der Garage „Nahe“.');
    // Angebot ist verbraucht
    await call('broker_accept_second', 2);
    expect(buyer.moneyHand).toBe(850_000);
  });
  it('SEC-52: ohne Vertrag oder für andere Gegenstände geht nichts', async () => {
    await call('broker_request', 2, false, false, 11, 'Sam Test', 'Bea Test', 1);
    await call('broker_accept_first', 1);
    await call('broker_accept_second', 2);
    await call('broker_acceptHouseState', 1, 5);
    await call('broker_accept', 1, false, false, 11, 'Export Händler', 999_999, '');
    expect(car.ownerCharacterId).toBe(100);
    expect(H.houseById(5)!.sold).toBe(true);
    expect(V.vehicleById(11)).toBeDefined();
    expect(executed.map((e) => e.sql).filter((q) => !q.includes("character_inventory"))).toEqual([]);
    await contract();
    await call('broker_request', 3, true, false, 7, 'Sam Test', 'Bea Test', 999_999); // Vertrag gilt fürs Haus
    expect(win(1)).toBeNull();
  });
  it('Lager: höchstens 3 Hallen beim Käufer; Fahrzeug wechselt den Besitzer', async () => {
    H.setHouses([]);
    await contract();
    await call('broker_request', 3, true, false, 7, '', 'Bea Test', 50_000);
    await call('broker_accept_first', 1);
    await call('broker_accept_second', 2);
    expect(St.storageById(7)!.ownerCharacterId).toBe(200);
    expect(buyer.storageAmount).toBe(1);
    expect(seller.storageAmount).toBe(0);
    inVeh.set(3, 55);
    await contract();
    await call('broker_request', 3, false, false, 11, '', 'Bea Test', 20_000);
    await call('broker_accept_first', 1);
    buyer.moneyHand = 10;
    await call('broker_accept_second', 2);
    expect(notes(2).at(-1)).toBe('Du hast nicht genug Geld mit!');
    buyer.moneyHand = 30_000;
    await call('broker_accept_second', 2);
    expect(car.ownerCharacterId).toBe(200);
    expect(sqls('UPDATE `character_vehicles`')[0]!.params).toEqual([200, 11]);
  });
});

describe('Staat und Export', () => {
  it('BUG-67: Staats-Angebot zeigt und zahlt 50 %, Haus wird frei', async () => {
    (await import('../src/server/vehicles/garage')).setGarages([{ id: 4, x: 310, y: 300, z: 30, r: 0, name: 'Nahe', type: 5, fractionId: 0, fractionGarage: false, invisible: false, ped: 'x', spawns: [{ x: 0, y: 0, z: 30, r: 0 }] }]);
    houseGarageVehicles = [{ id: 22, garageID: 1005, ownerCharacterID: 200 }];
    await contract();
    await call('broker_sellState', 3, 5);
    expect(win(1)).toMatchObject({ name: 'Staat', price: 100_000 });
    await call('broker_acceptHouseState', 1, 5);
    expect(seller.moneyHand).toBe(1_100_000);
    expect(seller.ownHouse).toBe(0);
    expect(H.houseById(5)!.sold).toBe(false);
    expect(sqls('`sold` = 0')).toHaveLength(1);
    // Gesamtprüfung 13.12.2026: Staat als neuer Eigentümer → alle Fahrzeuge der Hausgarage umgesetzt
    expect(sqls('UPDATE `character_vehicles` SET `garageID` = ?')[0]!.params).toEqual([4, 1005, 0]);
  });
  it('Export: nur Eigentümer am Händler, 50 %, Fahrzeug gelöscht', async () => {
    inVeh.set(1, 55);
    coords.set(1, [-132.74773, -2384.0002, 6]);
    await pressE(seller.player, seller);
    expect(win(1)).toMatchObject({ name: 'Export Händler', price: 20_000, ownRequest: true });
    await call('broker_accept', 1, false, false, 11, 'Export Händler', 999_999, '');
    expect(seller.moneyHand).toBe(1_020_000);
    expect(V.vehicleById(11)).toBeUndefined();
    // Gesamtprüfung 13.12.2026: Besitzer-Bedingung, alle abhängigen Tabellen in einer Transaktion, vorher flushStorage
    expect(sqls('DELETE FROM `character_vehicles`')[0]!.params).toEqual([11, 100]);
    expect(flushed).toBe(1);
    expect(txSqls.filter((q) => q.startsWith('DELETE')).map((q) => q.split('`')[1])).toEqual([...DR.VEHICLE_RECORD_TABLES.map((t) => t.table), 'character_vehicles']);
    inVeh.set(2, 55);
    V.addVehicle(car);
    coords.set(2, [-132.74773, -2384.0002, 6]);
    await pressE(buyer.player, buyer);
    expect(notes(2).at(-1)).toBe('Du bist nicht der Besitzer!');
  });
  it('Gesamtprüfung 13.12.2026: Export nur mit leerem Kofferraum/Handschuhfach – kein stilles Löschen von Spielergut', async () => {
    inVeh.set(1, 55);
    coords.set(1, [-132.74773, -2384.0002, 6]);
    car.trunk.load(5, 2);
    await pressE(seller.player, seller);
    expect(win(1)).toBeNull();
    expect(notes(1).at(-1)).toBe('Räume zuerst Kofferraum und Handschuhfach aus!');
    car.trunk.clear();
    await pressE(seller.player, seller);
    expect(win(1)).toMatchObject({ name: 'Export Händler' });
    car.gloveBox.load(7, 1); // nach dem Angebot noch etwas ins Handschuhfach gelegt
    await call('broker_accept', 1, false, false, 11, 'Export Händler', 999_999, '');
    expect(notes(1).at(-1)).toBe('Räume zuerst Kofferraum und Handschuhfach aus!');
    expect(seller.moneyHand).toBe(1_000_000);
    expect(V.vehicleById(11)).toBe(car);
    expect(txSqls).toEqual([]); // keine Löschtransaktion (die DELETE-Zeile oben stammt vom Ausräumen per clear())
    expect(flushed).toBe(0);
  });
  it('Gesamtprüfung 13.12.2026: Export zahlt erst nach erfolgreichem Löschen', async () => {
    inVeh.set(1, 55);
    coords.set(1, [-132.74773, -2384.0002, 6]);
    await pressE(seller.player, seller);
    cvRowExists = false; // Fahrzeugzeile inzwischen weg/anderer Besitzer
    await call('broker_accept', 1, false, false, 11, 'Export Händler', 999_999, '');
    expect(seller.moneyHand).toBe(1_000_000);
    expect(notes(1).at(-1)).toBe('Der Verkauf ist fehlgeschlagen. Melde dich beim Support.');
    expect(sqls('DELETE').filter((e) => !e.sql.includes('character_inventory'))).toEqual([]);
  });
});
