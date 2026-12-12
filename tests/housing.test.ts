import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** WRL-01 Häuser, Interiors, Mieter. */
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
const dq = { business: [] as Row[], member: [] as Row[], names: [] as Row[], parked: [] as Row[] };
const load = { houses: [] as Row[], interiors: [] as Row[], renters: [] as Row[], keys: [] as Row[], spawns: [] as Row[], inv: [] as Row[], exp: [] as Row[] };
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `house_interior`')) return load.interiors as T[];
    if (sql.includes('FROM `house` WHERE `disabled` = 0')) return load.houses as T[];
    if (sql.includes('FROM `house_renter`')) return load.renters as T[];
    if (sql.includes('FROM `house_key`')) return load.keys as T[];
    if (sql.includes('FROM `house_garagespawnpoint`')) return load.spawns as T[];
    if (sql.includes('FROM `house_inventory`')) return load.inv as T[];
    if (sql.includes('FROM `house_expansion_inventory`')) return load.exp as T[];
    if (sql.includes('FROM `business_member`')) return dq.member as T[];
    if (sql.includes('FROM `business`')) return dq.business as T[];
    if (sql.includes('FROM `characters` WHERE `id` IN')) return dq.names as T[];
    if (sql.includes('cv.`garageID` = ?')) return dq.parked as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    // Firmensitz wird atomar belegt (Audit 12.12.2026): kein Treffer, wenn die Firma schon einen Sitz hat
    if (sql.includes('SET `ownHouse` = 1 WHERE `id` = ? AND `ownHouse` = 0')) return { affectedRows: Number(dq.business?.[0]?.ownHouse ?? 0) === 1 ? 0 : 1, insertId: 0 };
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
let a: Ch; // Besitzer (charId 100)
let b: Ch; // Besucher (charId 200)
let H: typeof import('../src/server/housing/houses');
let rdb: () => Queryable;
let pressE: typeof import('../src/server/keypress/press-e').pressE;
let pressL: typeof import('../src/server/keypress/press-l').pressL;
let moveItem: typeof import('../src/server/inventory').moveItem;
let findContainers: typeof import('../src/server/inventory/containers').findContainers;
let commandHandler: typeof import('../src/server/chat/registry').commandHandler;

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const sqls = (part: string) => executed.filter((e) => e.sql.includes(part));
const DOOR = [100, 100, 30];
const BASEMENT = [1094.988, -3101.776, -39.00363];

const houseRow = (over: Row = {}): Row => ({
  id: 5, x: 100, y: 100, z: 30, price: 500000, rent: 150, renterLimit: 2, buildingLevel: 0, interior: 3, ownerCharacterID: 100, ownerBusinessID: null,
  sold: 1, open: 0, income: 1200, disabled: 0, mlo: 0, hasGarage: 0, vehLimit: 2, allowGarage: 1, hasBasement: 0, basementWeight: 100, housePay: 300,
  ...over,
});

async function loadWith(houses: Row[]) {
  load.houses = houses;
  await H.loadHouses(rdb());
}

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  rdb = dbm.db;
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 20, name: 'Wasser', type_id: 2, weight: 0.5 },
    { itemID: 29, name: 'Holz', type_id: 6, weight: 0.1 },
    { itemID: 222, name: 'Stein', type_id: 6, weight: 0.1 },
    { itemID: 224, name: 'Eisen', type_id: 6, weight: 0.1 },
  ]);
  H = await import('../src/server/housing/houses');
  ({ pressE } = await import('../src/server/keypress/press-e'));
  ({ pressL } = await import('../src/server/keypress/press-l'));
  const inv = await import('../src/server/inventory');
  moveItem = inv.moveItem;
  inv.registerInventory();
  ({ findContainers } = await import('../src/server/inventory/containers'));
  ({ commandHandler } = await import('../src/server/chat/registry'));
  (await import('../src/server/vehicles/keys')).registerKeys();
  H.registerHouses();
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
  load.interiors = [
    { id: 3, name: 'Klein', locX: 300, locY: 300, locZ: 10, rotation: 90, ipl: 'apa_v_mp_h_01' },
    { id: 41, name: 'Keller', locX: BASEMENT[0], locY: BASEMENT[1], locZ: BASEMENT[2], rotation: 0, ipl: 'keller' },
    { id: 44, name: 'Büro', locX: 400, locY: 400, locZ: 10, rotation: 0, ipl: 'buero' },
  ];
});

beforeEach(async () => {
  emitted.length = 0;
  executed.length = 0;
  inVeh.clear();
  buckets.clear();
  coords.set(1, [...DOOR]);
  coords.set(2, [100, 101, 30]);
  load.renters = [];
  load.keys = [];
  load.spawns = [];
  load.inv = [];
  load.exp = [];
  dq.business = [];
  dq.member = [];
  dq.names = [{ id: 100, firstname: 'Anna', lastname: 'Test' }];
  for (const c of [a, b]) {
    c.ownHouse = -1;
    c.businessId = 0;
    c.inHouseId = -1;
    c.inInterior = false;
    c.inBasement = false;
    c.moneyHand = 1_000_000;
    c.inv.items.clear();
  }
  a.ownHouse = 5;
  await loadWith([houseRow()]);
});

describe('Laden', () => {
  it('Mieter/Schlüssel nur für verkaufte Privathäuser; Spawns immer (BUG-62); Material-Duplikate summiert', async () => {
    load.renters = [{ houseID: 5, characterID: 200, rent: 99 }, { houseID: 6, characterID: 201, rent: 50 }];
    load.keys = [{ houseID: 5, characterID: 300 }, { houseID: 6, characterID: 301 }];
    load.spawns = [{ houseID: 5, slot: 0, x: 1, y: 2, z: 3, r: 4 }];
    load.exp = [{ houseid: 5, itemid: 29, amount: 7 }];
    await loadWith([houseRow(), houseRow({ id: 6, sold: 1, ownerCharacterID: null, ownerBusinessID: 9 })]);
    const h = H.houseById(5)!;
    expect(h.renters.get(200)).toBe(99);
    expect(h.keys.has(300)).toBe(true);
    expect(h.spawns).toEqual([{ x: 1, y: 2, z: 3, r: 4 }]);
    expect(h.expansion.amount(29)).toBe(7);
    expect(H.houseById(6)!.renters.size).toBe(0);
    expect(H.houseById(6)!.keys.size).toBe(0);
  });
  it('SQL-Prüfung', async () => {
    await H.loadHouses(rdb());
  });
});

describe('Fenster und Betreten', () => {
  it('E an der Tür zeigt das Hausfenster mit Besitzer und Mietern', async () => {
    H.houseById(5)!.renters.set(200, 150);
    dq.names.push({ id: 200, firstname: 'Ben', lastname: 'Test' });
    await pressE(b.player, b);
    const data = JSON.parse(String(to(2, 'window_show').at(-1)!.args[1]));
    expect(data).toMatchObject({ houseID: 5, owner: 'Anna Test', ownHouse: false, sold: true, renterAmount: 1, renters: [{ name: 'Ben Test', characterID: 200, rent: 150 }] });
  });
  it('SEC-48: Betreten nur an der Tür und nur offen; Bucket und IPL', async () => {
    coords.set(2, [900, 900, 30]);
    H.houseById(5)!.open = true;
    await call('house_enter', 2, 5);
    expect(b.inHouseId).toBe(-1);
    coords.set(2, [100, 101, 30]);
    H.houseById(5)!.open = false;
    await call('house_enter', 2, 5);
    expect(notes(2).at(-1)).toBe('Das Haus ist Abgeschlossen!');
    H.houseById(5)!.open = true;
    await call('house_enter', 2, 5);
    expect(b.inHouseId).toBe(5);
    expect(buckets.get(2)).toBe(H.HOUSE_BUCKET_BASE + 5);
    expect(coords.get(2)).toEqual([300, 300, 10]);
    expect(to(2, 'house_setIPL').at(-1)!.args).toEqual(['apa_v_mp_h_01']);
    expect(b.exitPoint).toBe(true);
  });
  it('Firmensitz: Interior nach Preis; Verlassen nur bei offener Tür', async () => {
    expect([H.businessInterior(500_000), H.businessInterior(750_000), H.businessInterior(1_500_001)]).toEqual([44, 10, 43]);
    await loadWith([houseRow({ ownerCharacterID: null, ownerBusinessID: 9, open: 1 })]);
    await call('house_enter', 2, 5);
    expect(coords.get(2)).toEqual([400, 400, 10]);
    H.houseById(5)!.open = false;
    coords.set(2, [400, 400, 10]);
    await pressE(b.player, b);
    expect(notes(2).at(-1)).toBe('Die Tür ist abgeschlossen!');
    H.houseById(5)!.open = true;
    await pressE(b.player, b);
    expect(b.inHouseId).toBe(-1);
    expect(coords.get(2)).toEqual(DOOR);
    expect(buckets.get(2)).toBe(0);
  });
  it('Keller betreten setzt inBasement', async () => {
    H.houseById(5)!.open = true;
    await call('basement_enter', 1, 5);
    expect(a.inBasement).toBe(true);
    expect(coords.get(1)).toEqual(BASEMENT);
  });
});

describe('Abschließen (L, house_changelock)', () => {
  it('Besitzer, Mieter und (BUG-61) Schlüsselinhaber an der Tür; Fremde nicht', async () => {
    await pressL(b.player, b);
    expect(H.houseById(5)!.open).toBe(false);
    H.houseById(5)!.keys.add(200);
    await pressL(b.player, b);
    expect(H.houseById(5)!.open).toBe(true);
    expect(notes(2).at(-1)).toBe('Du hast die Tür aufgeschlossen!');
    expect(sqls('SET `open` = ?').at(-1)!.params).toEqual([1, 5]);
    await call('house_changelock', 1, 5);
    expect(H.houseById(5)!.open).toBe(false);
    expect(notes(1).at(-1)).toBe('Das Haus wurde Abgeschlossen!');
  });
});

describe('Kaufen und Mieten', () => {
  it('Kaufen: nicht verkauft, kein eigenes Haus, genug Bargeld', async () => {
    await loadWith([houseRow({ sold: 0, ownerCharacterID: null })]);
    b.moneyHand = 100;
    await call('house_buyHouse', 2, 5);
    expect(notes(2).at(-1)).toBe('Du hast nicht genügend Geld für das Haus!');
    b.moneyHand = 600_000;
    await call('house_buyHouse', 2, 5);
    expect(b.moneyHand).toBe(100_000);
    expect(b.ownHouse).toBe(5);
    expect(H.houseById(5)!.ownerCharacterId).toBe(200);
    expect(sqls('`ownerCharacterID` = ?, `ownerBusinessID` = ?').at(-1)!.params).toEqual([200, null, 1, 5]);
    await call('house_buyHouse', 1, 5);
    expect(notes(1).at(-1)).toBe('Das Haus ist schon Verkauft!');
  });
  it('Firmensitz kaufen: nur ohne bestehenden Sitz', async () => {
    await loadWith([houseRow({ sold: 0, ownerCharacterID: null })]);
    b.businessId = 9;
    dq.business = [{ ownHouse: 1 }];
    await call('house_buyBase', 2, 5);
    expect(notes(2).at(-1)).toBe('Du hast bereits einen Firmensitz!');
    dq.business = [{ ownHouse: 0 }];
    await call('house_buyBase', 2, 5);
    expect(H.houseById(5)!.ownerBusinessId).toBe(9);
    expect(sqls('UPDATE `business` SET `ownHouse` = 1')).toHaveLength(2); // abgelehnter + erfolgreicher Versuch
    expect(sqls('UPDATE `business` SET `ownHouse` = 0')).toHaveLength(0);
  });
  it('Einmieten bis zum Limit, ausmieten; BUG-60: Charakter-ID als Schlüssel', async () => {
    H.houseById(5)!.renterLimit = 1;
    await call('house_rent', 2, 5);
    expect(b.ownHouse).toBe(5);
    expect(H.houseById(5)!.renters.get(200)).toBe(150);
    expect(sqls('INSERT INTO `house_renter`')[0]!.params).toEqual([5, 200, 150]);
    b.ownHouse = -1;
    await call('house_rent', 2, 5);
    expect(notes(2).at(-1)).toBe('Du bist bereits eingemietet!');
    await call('house_unrent', 2, 5);
    expect(b.ownHouse).toBe(0);
    expect(H.houseById(5)!.renters.size).toBe(0);
  });
  it('SEC-50: keine negative Miete; SEC-49: nur echte Mieter rauswerfen', async () => {
    await call('house_setRent', 1, 5, '-4999');
    expect(H.houseById(5)!.rent).toBe(150);
    await call('house_setRent', 1, 5, '5000');
    expect(notes(1).at(-1)).toBe('Die Miete ist zu hoch!');
    await call('house_setRent', 1, 5, '199.999');
    expect(H.houseById(5)!.rent).toBe(200);
    await call('house_kickrenter', 1, 5, 999);
    expect(sqls('`ownHouse` = 0')).toHaveLength(0);
    H.houseById(5)!.renters.set(200, 150);
    b.ownHouse = 5;
    await call('house_kickrenter', 2, 5, 200); // kein Besitzer
    expect(H.houseById(5)!.renters.size).toBe(1);
    await call('house_kickrenter', 1, 5, 200);
    expect(b.ownHouse).toBe(0);
    expect(sqls('`ownHouse` = 0 WHERE `id` = ? AND `ownHouse` = ?')[0]!.params).toEqual([200, 5]);
  });
  it('Miete abheben: Einnahmen auf die Hand, dann 0', async () => {
    a.moneyHand = 0;
    await call('house_takeRent', 1, 5);
    expect(a.moneyHand).toBe(1200);
    expect(H.houseById(5)!.income).toBe(0);
    await call('house_takeRent', 2, 5);
    expect(notes(2).at(-1)).toBe('Du bist nicht der Besitzer des Hauses!');
  });
});

describe('Ausbau', () => {
  it('Stufe 1 nur Geld, Stufe 2 Material zuerst aus dem Materiallager', async () => {
    await call('house_updateBasement', 1, 5);
    expect(H.houseById(5)!.buildingLevel).toBe(1);
    expect(a.moneyHand).toBe(750_000);
    await call('house_updateBasement', 1, 5);
    expect(notes(1).at(-1)).toContain('Benötigt: 100x Item 29, 40x Item 222, 30x Item 224');
    const h = H.houseById(5)!;
    h.expansion.load(29, 60);
    h.expansion.load(222, 40);
    h.expansion.load(224, 30);
    a.inv.addItem(29, 50);
    await call('house_updateBasement', 1, 5);
    expect(h.buildingLevel).toBe(2);
    expect(h.basementWeight).toBe(200);
    expect(h.expansion.amount(29)).toBe(0);
    expect(a.inv.getItemAmount(29)).toBe(10);
    expect(a.moneyHand).toBe(500_000);
  });
  it('Garage: nur mit Freigabe und Material; danach Garage für Besitzer und Schlüssel', async () => {
    H.houseById(5)!.allowGarage = false;
    await call('house_updateGarage', 1, 5);
    expect(notes(1).at(-1)).toBe('Du kannst keine Garage ausbauen!');
    H.houseById(5)!.allowGarage = true;
    for (const [id, n] of [[29, 100], [222, 40], [224, 30]] as const) a.inv.addItem(id, n);
    await call('house_updateGarage', 1, 5);
    expect(H.houseById(5)!.hasGarage).toBe(true);
    dq.parked = [{ id: 7, numberPlate: 'IV 7', displayName: 'Sultan', note: null }];
    await call('house_showGarage', 2, 5);
    expect(to(2, 'window_show')).toHaveLength(0);
    H.houseById(5)!.keys.add(200);
    await call('house_showGarage', 2, 5);
    expect(JSON.parse(String(to(2, 'window_show')[0]!.args[1]))).toEqual({ garageID: 1005, vehicles: [{ id: 7, plate: 'IV 7', displayName: 'Sultan', note: '' }] });
  });
  it('Firmensitz-Ausbau nur Inhaber/Mitinhaber', async () => {
    await loadWith([houseRow({ ownerCharacterID: null, ownerBusinessID: 9 })]);
    await call('house_updateBasement', 2, 5);
    expect(notes(2).at(-1)).toBe('Du bist nicht der Besitzer des Hauses!');
    dq.member = [{ x: 1 }];
    await call('house_updateBasement', 2, 5);
    expect(H.houseById(5)!.buildingLevel).toBe(1);
  });
});

describe('Lager', () => {
  it('Kellerlager: Besitzer und Schlüssel sehen es; SEC-48 Besucher können nichts herausnehmen', async () => {
    const h = H.houseById(5)!;
    h.items.load(20, 4);
    for (const c of [a, b]) c.inHouseId = 5;
    coords.set(1, [...BASEMENT]);
    coords.set(2, [...BASEMENT]);
    expect(findContainers(a.player, a).get('house')).toMatchObject({ maxWeight: 100, type: 5 });
    expect(findContainers(b.player, b).has('house')).toBe(false);
    expect(moveItem(b.player, b, 10, 0, 20, 2, 5)).toBe(false);
    expect(h.items.amount(20)).toBe(4);
    expect(moveItem(a.player, a, 10, 0, 20, 2, 5)).toBe(true);
    expect(h.items.amount(20)).toBe(2);
    expect(a.inv.getItemAmount(20)).toBe(2);
    h.keys.add(200);
    expect(moveItem(b.player, b, 10, 0, 20, 2, 5)).toBe(true);
  });
  it('Materiallager: nur Besitzer an der Tür, nur Material, max. 100 kg', async () => {
    const h = H.houseById(5)!;
    a.inv.addItem(29, 5);
    a.inv.addItem(20, 1);
    expect(findContainers(a.player, a).get('houseExpansion')).toMatchObject({ maxWeight: 100, type: 5 });
    expect(moveItem(a.player, a, 0, 17, 20, 1, 5)).toBe(false);
    expect(notes(1).at(-1)).toContain('Nur Ausbau-Materialien');
    expect(moveItem(a.player, a, 0, 17, 29, 5, 5)).toBe(true);
    expect(h.expansion.amount(29)).toBe(5);
    a.inv.addItem(29, 3);
    expect(moveItem(b.player, b, 17, 0, 29, 1, 5)).toBe(false);
  });
});

describe('Schlüssel und Admin', () => {
  it('SEC-46: nur der Besitzer gibt Hausschlüssel weiter; Übergabe landet im Speicher', async () => {
    b.ownHouse = 5;
    H.houseById(5)!.renters.set(200, 150);
    await call('menu_ped_giveKey', 2, 10);
    await call('keySystem_giveKey', 2, 10, 2, 5);
    expect(sqls('INSERT IGNORE INTO `house_key`')).toHaveLength(0);
    await call('menu_ped_giveKey', 1, 20);
    await call('keySystem_giveKey', 1, 20, 2, 5);
    expect(H.houseById(5)!.keys.has(200)).toBe(true);
    await call('keySystem_dropKey', 2, 2, 5);
    expect(H.houseById(5)!.keys.has(200)).toBe(false);
  });
  it('/sethousegarage, /sethousegarageamount, /gotohouse', async () => {
    const run = (p: Ch, msg: string) => commandHandler(msg.split(' ')[0]!)!({ p: p.player, c: p, message: msg, words: msg.split(' '), check: msg.toLowerCase().split(' ') });
    a.player.data.set('adminlevel', 6);
    await run(a, '/sethousegarage 5');
    expect(H.houseById(5)!.spawns).toHaveLength(1);
    expect(sqls('INSERT INTO `house_garagespawnpoint`')[0]!.params.slice(0, 2)).toEqual([5, 0]);
    await run(a, '/sethousegarageamount 5 4');
    expect(H.houseById(5)!.vehLimit).toBe(4);
    expect(notes(1).at(-1)).toBe('Du hast dem Haus ein Fahrzeuglimit von 4 gesetzt!');
    coords.set(1, [0, 0, 0]);
    await run(a, '/gotohouse 5');
    expect(coords.get(1)).toEqual(DOOR);
    await run(a, '/gotohouse abc');
    expect(notes(1).at(-1)).toBe('Das Haus wurde nicht gefunden!');
  });
});
