import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** WRL-02 Lagerhallen, Spinde, Schlosswechsel. */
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
let a: Ch; // Besitzer (charId 100)
let b: Ch; // charId 200
let H: typeof import('../src/server/housing/houses');
let St: typeof import('../src/server/housing/storage');
let rdb: () => Queryable;
let pressE: typeof import('../src/server/keypress/press-e').pressE;
let pressL: typeof import('../src/server/keypress/press-l').pressL;
let moveItem: typeof import('../src/server/inventory').moveItem;
let inventoryJson: (c: Ch) => Promise<Record<string, unknown>>;
let dispatchItemUse: typeof import('../src/server/inventory/use/registry').dispatchItemUse;

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const sqls = (part: string) => executed.filter((e) => e.sql.includes(part));
const GATE = [200, 200, 30];
const HALL = [1095.8401, -3100.1863, -38.99995];

const storageRow = (over: Row = {}): Row => ({ id: 3, x: 200, y: 200, z: 30, price: 500000, tax: 350, storageLevel: 1, open: 1, inUpgrade: 0, ownerCharacterID: 100, ...over });

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  rdb = dbm.db;
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 20, name: 'Wasser', type_id: 2, weight: 0.5 },
    { itemID: 29, name: 'Holz', type_id: 6, weight: 0.1 },
    { itemID: 222, name: 'Stein', type_id: 6, weight: 0.1 },
    { itemID: 224, name: 'Eisen', type_id: 6, weight: 0.1 },
    { itemID: 64, name: 'Schloss', type_id: 6, weight: 0.1, usable: true },
  ]);
  H = await import('../src/server/housing/houses');
  St = await import('../src/server/housing/storage');
  ({ pressE } = await import('../src/server/keypress/press-e'));
  ({ pressL } = await import('../src/server/keypress/press-l'));
  const inv = await import('../src/server/inventory');
  moveItem = inv.moveItem;
  inv.registerInventory();
  const view = await import('../src/server/inventory/view');
  inventoryJson = (c) => view.buildInventory(c.player, c, { ownInv: true, accID: c.accountId, giveItem: false, includeLoot: false });
  ({ dispatchItemUse } = await import('../src/server/inventory/use/registry'));
  H.registerHouses();
  St.registerStorages();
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
});

async function loadWith(rows: Row[]) {
  load.storages = rows;
  await St.loadStorages(rdb());
}

beforeEach(async () => {
  emitted.length = 0;
  executed.length = 0;
  inVeh.clear();
  buckets.clear();
  coords.set(1, [...GATE]);
  coords.set(2, [200, 201, 30]);
  load.inv = [];
  load.keys = [];
  load.due = [];
  load.points = [{ x: 500, y: 500, z: 30, fractionID: 2 }, { x: 600, y: 600, z: 30, fractionID: 12 }];
  H.setHouses([]);
  for (const c of [a, b]) {
    c.inStorageId = -1;
    c.inHouseId = -1;
    c.inInterior = false;
    c.moneyHand = 1_000_000;
    c.fractionId = 0;
    c.jobId = 0;
    c.itemUse = false;
    c.inv.items.clear();
  }
  await loadWith([storageRow()]);
  St.clearSpinds();
  await St.loadSpindsFor(rdb(), 100);
  await St.loadSpindsFor(rdb(), 200);
});

describe('Laden', () => {
  it('Tore nach dem Start zu; fällige Ausbauten abgeschlossen; SQL-Prüfung', async () => {
    load.due = [{ storageID: 3, upgradeTo: 2 }];
    await loadWith([storageRow({ open: 1, inUpgrade: 1 })]);
    expect(St.storageById(3)!.open).toBe(false);
    expect(sqls('SET `storageLevel` = ?, `inUpgrade` = 0')[0]!.params).toEqual([2, 3]);
    expect(sqls('DELETE FROM `storage_upgrade`')).toHaveLength(1);
  });
});

describe('Fenster, Betreten, Tor', () => {
  it('E zeigt das Lagerfenster', async () => {
    await pressE(b.player, b);
    expect(JSON.parse(String(to(2, 'window_show').at(-1)!.args[1]))).toEqual({ storageID: 3, isOwner: false, storageLevel: 1, open: false, owner: 'Anna Test', price: 500000, tax: 350 });
  });
  it('Gesamtprüfung 13.12.2026: Halloween sperrt nur am Lagertor, nicht alle späteren E-Handler', async () => {
    const { world } = await import('../src/server/core/world');
    const { onPressE } = await import('../src/server/keypress/press-e');
    let later = 0;
    onPressE('test_later_storage', () => { later++; return true; });
    world.eventName = 'halloween';
    try {
      coords.set(2, [0, 0, 0]);
      await pressE(b.player, b);
      expect(later).toBe(1);
      coords.set(2, [200, 201, 30]);
      await pressE(b.player, b);
      expect(later).toBe(1);
      expect(to(2, 'window_show')).toHaveLength(0);
    } finally {
      world.eventName = '';
    }
  });
  it('SEC-51: Betreten nur am Tor und nur offen; Halle nach Stufe; E im Lager führt hinaus', async () => {
    const s = St.storageById(3)!;
    await call('storage_enter', 2, 3);
    expect(notes(2).at(-1)).toBe('Die Lagerhalle ist Abgeschlossen!');
    s.open = true;
    coords.set(2, [0, 0, 0]);
    await call('storage_enter', 2, 3);
    expect(b.inStorageId).toBe(-1);
    coords.set(2, [200, 201, 30]);
    await call('storage_enter', 2, 3);
    expect(b.inStorageId).toBe(3);
    expect(buckets.get(2)).toBe(St.STORAGE_BUCKET_BASE + 3);
    expect(to(2, 'house_setIPL').at(-1)!.args).toEqual(['ex_exec_warehouse_placement_interior_1_int_warehouse_s_dlc_milo']);
    await pressE(b.player, b);
    expect(b.inStorageId).toBe(-1);
    expect(coords.get(2)).toEqual(GATE);
    expect(buckets.get(2)).toBe(0);
  });
  it('Gesamtprüfung 13.12.2026: mit Beschluss betreten → nach Ablauf des Beschlusses trotzdem hinaus (Lagerhalle und Haus)', async () => {
    let warrant = true;
    St.setStorageWarrantHooks({ can: () => warrant, entered: () => undefined });
    H.setHouseWarrantHooks({ can: () => warrant, entered: () => undefined });
    try {
      // Lagerhalle (abgeschlossen)
      const s = St.storageById(3)!;
      s.open = false;
      await call('storage_enter', 2, 3);
      expect(b.inStorageId).toBe(3);
      warrant = false;
      await pressE(b.player, b);
      expect(b.inStorageId).toBe(-1);
      expect(coords.get(2)).toEqual(GATE);
      // ohne Beschluss hineingekommen (offen), dann abgeschlossen: weiter wie bisher zu
      s.open = true;
      await call('storage_enter', 2, 3);
      s.open = false;
      await pressE(b.player, b);
      expect(b.inStorageId).toBe(3);
      expect(notes(2).at(-1)).toBe('Die Tür ist abgeschlossen!');
      b.inStorageId = -1;
      b.inInterior = false;
      // Haus (abgeschlossen)
      warrant = true;
      H.setHouses(
        [H.newHouse({ id: 77, x: 300, y: 300, z: 30, price: 1000, rent: 0, renterLimit: 0, buildingLevel: 0, interior: 1, ownerCharacterID: 100, sold: 1, open: 0 })],
        [{ id: 1, name: 'Haus', x: 10, y: 10, z: 10, r: 0, ipl: '' }],
      );
      coords.set(2, [300, 300, 30]);
      H.enterHouse(b.player, b, 77);
      expect(b.inHouseId).toBe(77);
      warrant = false;
      await pressE(b.player, b);
      expect(b.inHouseId).toBe(-1);
      expect(coords.get(2)).toEqual([300, 300, 30]);
      // erneut ohne Beschluss: abgeschlossen bleibt zu (Merker gilt nur für den einen Besuch)
      b.inHouseId = 77;
      b.inInterior = true;
      coords.set(2, [10, 10, 10]);
      await pressE(b.player, b);
      expect(b.inHouseId).toBe(77);
      expect(notes(2).at(-1)).toBe('Die Tür ist abgeschlossen!');
    } finally {
      St.setStorageWarrantHooks({ can: () => false, entered: () => undefined });
      H.setHouseWarrantHooks({ can: () => false, entered: () => undefined });
    }
  });
  it('L: Besitzer und Schlüssel am Tor und drinnen, Fremde nicht', async () => {
    const s = St.storageById(3)!;
    await pressL(b.player, b);
    expect(s.open).toBe(false);
    await pressL(a.player, a);
    expect(s.open).toBe(true);
    expect(notes(1).at(-1)).toBe('Die Lagerhalle wurde Aufgeschlossen!');
    s.keys.add(200);
    b.inStorageId = 3;
    coords.set(2, [...HALL]);
    await pressL(b.player, b);
    expect(s.open).toBe(false);
  });
});

describe('Kaufen und Ausbau', () => {
  it('BUG-64: Höchstens 3 Hallen, neu gezählt', async () => {
    await loadWith([storageRow({ ownerCharacterID: 0 }), storageRow({ id: 4, x: 900, ownerCharacterID: 200 }), storageRow({ id: 5, x: 950, ownerCharacterID: 200 })]);
    expect(St.countStorages(b)).toBe(2);
    await call('storage_buyStorage', 2, 3);
    expect(St.storageById(3)!.ownerCharacterId).toBe(200);
    expect(b.storageAmount).toBe(3);
    expect(b.moneyHand).toBe(500_000);
    expect(St.countStorages(b)).toBe(3); // Bestand: 2 + 3 = 5
    await call('storage_buyStorage', 1, 3);
    expect(notes(1).at(-1)).toBe('Die Lagerhalle ist schon Verkauft!');
  });
  it('Ausbau nimmt Material aus dem Lager und startet 24 h', async () => {
    const s = St.storageById(3)!;
    await call('storage_upgradeStorage', 1, 3);
    expect(notes(1).at(-1)).toBe('Du hast nicht genug Ressourcen!');
    s.items.load(29, 130);
    s.items.load(222, 50);
    s.items.load(224, 40);
    await call('storage_upgradeStorage', 2, 3);
    expect(s.inUpgrade).toBe(false); // kein Besitzer
    await call('storage_upgradeStorage', 1, 3);
    expect(s.inUpgrade).toBe(true);
    expect(s.items.amount(29)).toBe(10);
    expect(s.items.has(222)).toBe(false);
    const ins = sqls('INSERT INTO `storage_upgrade`')[0]!;
    expect(ins.params[0]).toBe(3);
    expect(ins.params[2]).toBe(2);
    const hours = (new Date(String(ins.params[1]).replace(' ', 'T')).getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.9);
    await call('storage_upgradeStorage', 1, 3);
    expect(notes(1).at(-1)).toBe('Das Lager wird derzeit ausgebaut!');
  });
});

describe('Inventar', () => {
  it('Lager in der Halle: Gewicht nach Stufe; SEC-51 nicht außerhalb', async () => {
    const s = St.storageById(3)!;
    s.items.load(20, 4);
    b.inStorageId = 3;
    coords.set(2, [...HALL]);
    expect(await inventoryJson(b)).toMatchObject({ storageInv: true, storageMax: 350, type: 3, spindInv: 0 });
    expect(moveItem(b.player, b, 8, 0, 20, 2, 3)).toBe(true);
    expect(s.items.amount(20)).toBe(2);
    coords.set(2, [0, 0, 0]);
    expect(moveItem(b.player, b, 8, 0, 20, 1, 3)).toBe(false);
  });
  it('BUG-65: Spind meldet spindInv 14/15; Fraktionsspind nur Fraktion 1–10 an deren Punkten', async () => {
    coords.set(2, [441.96075, -984.332, 30.689589]);
    expect(await inventoryJson(b)).toMatchObject({ storageInv: true, storageMax: 200, type: -1, spindInv: 14 });
    b.inv.addItem(20, 2);
    expect(moveItem(b.player, b, 0, 14, 20, 2, -1)).toBe(true);
    expect(St.characterSpindOf(b)!.amount(20)).toBe(2);
    expect(sqls('`character_spind`').at(-1)?.params ?? []).toBeDefined();
    coords.set(2, [500, 500, 30]);
    expect((await inventoryJson(b)).storageInv).toBe(false);
    b.fractionId = 3;
    expect(await inventoryJson(b)).toMatchObject({ type: 2, spindInv: 15 });
    b.inv.addItem(20, 1);
    expect(moveItem(b.player, b, 0, 15, 20, 1, 2)).toBe(true);
    coords.set(2, [600, 600, 30]);
    expect((await inventoryJson(b)).storageInv).toBe(false);
    b.fractionId = 0;
    coords.set(2, [500, 500, 30]);
    expect(moveItem(b.player, b, 15, 0, 20, 1, 2)).toBe(false);
    expect(notes(2).at(-1)).toBe('Du hast keinen Zugriff auf das Fraction Spind!');
  });
});

describe('Schlosswechsel (Item 64)', () => {
  it('Mechaniker mit 4 Schlössern wechselt die Schlösser einer offenen Halle', async () => {
    const s = St.storageById(3)!;
    s.keys.add(200);
    s.open = true;
    a.inv.addItem(64, 4);
    await dispatchItemUse(a.player, a, 64);
    expect(s.keys.size).toBe(1); // kein Mechaniker
    a.jobId = 3;
    await new Promise<void>((resolve) => {
      const real = globalThis.setTimeout;
      (globalThis as { setTimeout: unknown }).setTimeout = (fn: () => void) => {
        (globalThis as { setTimeout: unknown }).setTimeout = real;
        fn();
        resolve();
        return 0;
      };
      void dispatchItemUse(a.player, a, 64);
    });
    await new Promise((r) => setImmediate(r));
    expect(s.keys.size).toBe(0);
    expect(a.inv.getItemAmount(64)).toBe(0);
    expect(sqls('DELETE FROM `storage_key`')[0]!.params).toEqual([3]);
    expect(notes(1).at(-1)).toBe('Schlösser gewechselt!');
  });
});
