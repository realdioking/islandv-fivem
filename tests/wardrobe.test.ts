import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** WRL-05 Kleidung, Friseur, Tattoo. */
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
let a: Ch; // Spieler 1, männlich, charId 100
let C: typeof import('../src/server/appearance/clothes');
let S: typeof import('../src/server/appearance/studios');
let pressE: typeof import('../src/server/keypress/press-e').pressE;

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const sqls = (part: string) => executed.filter((e) => e.sql.includes(part));
const pay = async (src: number) => {
  const w = to(src, 'window_show').filter((e) => e.args[0] === 'PaymentSelection').at(-1)!;
  const { transactionId, price } = JSON.parse(String(w.args[1])) as { transactionId: number; price: number };
  await call('paymentSelection_trigger', src, 'cash', transactionId);
  return price;
};
const realTimeout = globalThis.setTimeout;

const cloth = (id: number, component: number, drawable: number, price: number, accessoire = false): import('../src/server/appearance/clothes').Cloth => ({ id, component, drawable, texture: 0, clothName: `Teil ${id}`, price, accessoire });

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb({ ...fakeDb, transaction: async (fn: (q: Queryable) => Promise<unknown>) => fn(fakeDb) } as unknown as import('../src/server/core/db').Database);
  C = await import('../src/server/appearance/clothes');
  S = await import('../src/server/appearance/studios');
  ({ pressE } = await import('../src/server/keypress/press-e'));
  (await import('../src/server/economy/payment')).registerPayment();
  (await import('../src/server/character/creator')).registerCharacterCreator();
  C.registerClothes();
  S.registerStudios();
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
    c.gender = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 'Anna');
  mk(2, 'Olaf');
});

beforeEach(async () => {
  (globalThis as { setTimeout: unknown }).setTimeout = realTimeout;
  emitted.length = 0;
  executed.length = 0;
  coords.set(1, [10, 10, 10]);
  coords.set(2, [11, 10, 10]);
  a.moneyHand = 1000;
  a.moneyBank = 0;
  a.fractionId = 0;
  a.inPrison = false;
  C.setClothShops(
    [{ id: 4, x: 10, y: 10, z: 10, name: 'Binco', distance: 3, male: [cloth(50, 11, 20, 100), cloth(51, 0, 5, 30, true)], female: [cloth(60, 11, 99, 5)] }],
    [{ id: 1, x: 10, y: 10, z: 10, name: 'Umkleide', distance: 2, fracId: 0 }],
  );
  S.setStudios([]);
  a.player.data.delete('clothShopOpen');
  C.setOwnedCloth(a, C.baseCloth(true));
  await C.loadOutfitsFor(a.characterId);
});

describe('Kleidungsladen', () => {
  it('E öffnet den Laden; Teile nur aus diesem Laden und Geschlecht', async () => {
    await pressE(a.player, a);
    expect(to(1, 'window_showExtra').at(-1)!.args).toEqual(['ClothShop', 4]);
    await call('clothShop_requestClothItem', 1, 4, 11, false);
    expect(JSON.parse(String(to(1, 'clothShop_setClothItem').at(-1)!.args[0]))).toEqual([cloth(50, 11, 20, 100)]);
    await call('clothShop_requestClothItem', 1, 5, 11, false); // anderer Laden
    expect(to(1, 'clothShop_setClothItem')).toHaveLength(1);
  });
  it('SEC-53: Preis vom Server, Fremdteile ignoriert, nach Zahlung im Bestand', async () => {
    await pressE(a.player, a);
    await call('clothShop_buy', 1, JSON.stringify([{ id: 50, price: 0 }, { id: 51, price: 0 }, { id: 60, price: 0 }, { id: 999 }]));
    expect(await pay(1)).toBe(130);
    expect(a.moneyHand).toBe(870);
    expect(sqls('INSERT IGNORE INTO `character_owngoods`').map((e) => e.params)).toEqual([[100, 50], [100, 51]]);
  });
  it('SEC-53: Vorschau nur mit Laden offen und nur Angebotenes', async () => {
    await call('clothShop_showCloth', 1, 11, 20, 0);
    expect(to(1, 'iv:skin:component')).toHaveLength(0);
    await pressE(a.player, a);
    await call('clothShop_showCloth', 1, 11, 99, 0);
    expect(to(1, 'iv:skin:component')).toHaveLength(0);
    await call('clothShop_showCloth', 1, 11, 20, 0);
    expect(to(1, 'iv:skin:component').at(-1)!.args).toEqual([11, 20, 0]);
  });
});

describe('Umkleide und Outfits', () => {
  it('SEC-53: nur eigene Kleidung anziehen, gespeichert', async () => {
    await call('clothChange_wearCloth', 1, 11, 200, 0);
    expect(sqls('`character_cloth`')).toHaveLength(0);
    await call('clothChange_wearCloth', 1, 11, 15, 0);
    expect(a.skin.cloth[11]).toEqual({ drawable: 15, texture: 0 });
    expect(sqls('`character_cloth`')[0]!.params).toEqual([100, 11, 15, 0]);
    await call('clothChange_wearClothAccessiore', 1, 0, -1, 0);
    expect(a.skin.prop[0]).toEqual({ drawable: -1, texture: 0 });
  });
  it('Outfit speichern (Name gefiltert) und anziehen ohne Haare und Fremdteile', async () => {
    a.skin.cloth[2] = { drawable: 7, texture: 0 };
    a.skin.cloth[11] = { drawable: 15, texture: 0 };
    a.skin.cloth[4] = { drawable: 300, texture: 0 }; // nicht im Bestand
    await call('clothChange_saveOutfit', 1, 3, "Büro<script>'; DROP");
    expect(sqls('`character_clothoutfit_names`')[0]!.params).toEqual([100, 3, 'Büroscript DROP']);
    await call('clothShop_requestOutfits', 1);
    expect(JSON.parse(String(to(1, 'clothChange_setOutfits').at(-1)!.args[0])).outfit3).toEqual({ name: 'Büroscript DROP', set: true });
    executed.length = 0;
    a.skin.cloth[11] = { drawable: 0, texture: 0 };
    await call('clothChange_setOutfit', 1, 3);
    const slots = sqls('`character_cloth`').map((e) => e.params[1]);
    expect(slots).toContain(11);
    expect(slots).not.toContain(2);
    expect(slots).not.toContain(4);
  });
  it('Kleidungsmenü: Oberteil aus/an, BUG-70 Weste im Fenster', async () => {
    (globalThis as { setTimeout: unknown }).setTimeout = (fn: () => void) => {
      fn();
      return 0;
    };
    await call('CharacterClothMenuEvent_Change', 1, 5);
    await call('inventory_open_clothMenu', 1);
    expect(JSON.parse(String(to(1, 'window_show').at(-1)!.args[1]))).toMatchObject({ gloves: false, top: true });
    await call('CharacterClothMenuEvent_Change', 1, 5);
    expect(to(1, 'CharacterClothMenuEvent_set').map((e) => e.args)).toEqual([[5, false], [5, true]]);
  });
});

describe('Friseur', () => {
  beforeEach(() => {
    C.setClothShops([], []);
    S.setStudios([{ ...S.barberRow({ id: 2, x: 10, y: 10, z: 10, name: 'Friseur', price: 0, ownerBusinessID: 9 }), hairs: [
      { id: 12, name: 'Kurz', type: 1, price: 40, gender: 1 },
      { id: 13, name: 'Lang', type: 1, price: 60, gender: 0 },
      { id: 3, name: 'Vollbart', type: 3, price: 25, gender: 2 },
    ] }]);
    a.skin.cloth[2] = { drawable: 1, texture: 0 };
  });
  it('SEC-54: Preis aus dem Angebot, Aussehen erst nach Zahlung', async () => {
    await pressE(a.player, a);
    const data = JSON.parse(String(to(1, 'window_show').at(-1)!.args[1])) as { hairList: { id: number }[] };
    expect(data.hairList.map((h) => h.id)).toEqual([1, 12]);
    await call('createChar_setCloth', 1, 2, 12, 0);
    await call('createChar_setHeadOverlay', 1, 1, 3, 0.8, 2, 2);
    await call('barber_setHairColor', 1, 5, 6);
    expect(a.skin.cloth[2]).toEqual({ drawable: 1, texture: 0 }); // noch nichts übernommen
    await call('barber_complete', 1, 0);
    expect(await pay(1)).toBe(65);
    expect(a.skin.cloth[2]).toEqual({ drawable: 12, texture: 0 });
    expect(a.skin.headOverlay[1]!.index).toBe(3);
    expect([a.skin.hairPrimary, a.skin.hairSecondary]).toEqual([5, 6]);
    expect(sqls('UPDATE `business`')[0]!.params).toEqual([65, 9]);
  });
  it('Abbrechen verwirft die Auswahl', async () => {
    await pressE(a.player, a);
    await call('createChar_setCloth', 1, 2, 12, 0);
    await call('character_setskin', 1);
    expect(a.player.data.get('barberSelection')).toBeUndefined();
    await call('barber_complete', 1, 0);
    expect(to(1, 'window_show').filter((e) => e.args[0] === 'PaymentSelection')).toHaveLength(0);
    expect(a.skin.cloth[2]).toEqual({ drawable: 1, texture: 0 });
  });
  it('13.12.2026: Zahlungsabbruch bzw. zu wenig Geld beendet den Friseurbesuch und legt das alte Aussehen wieder an', async () => {
    for (const [type, hand] of [['cancel', 1000], ['cash', 10]] as const) {
      a.moneyHand = hand;
      await pressE(a.player, a);
      await call('createChar_setCloth', 1, 2, 12, 0);
      await call('barber_complete', 1, 0);
      expect(a.player.data.get('appearanceEdit')).toBe('barber');
      const w = to(1, 'window_show').filter((e) => e.args[0] === 'PaymentSelection').at(-1)!;
      const { transactionId } = JSON.parse(String(w.args[1])) as { transactionId: number };
      const closes = to(1, 'window_close').length;
      await call('paymentSelection_trigger', 1, type, transactionId);
      expect(a.player.data.get('appearanceEdit')).toBeUndefined();
      expect(a.skin.cloth[2]).toEqual({ drawable: 1, texture: 0 });
      expect(a.moneyHand).toBe(hand);
      expect(to(1, 'window_close').length).toBe(closes + 1);
      expect(to(1, 'freeze_set').at(-1)!.args).toEqual([false]);
    }
  });
  it('SEC-54: nicht angebotene Frisur wird abgelehnt', async () => {
    await pressE(a.player, a);
    await call('createChar_setCloth', 1, 2, 13, 0); // nur für Frauen
    await call('barber_complete', 1, 0);
    expect(notes(1).at(-1)).toBe('Diese Auswahl bietet der Friseur nicht an!');
    expect(to(1, 'window_show').filter((e) => e.args[0] === 'PaymentSelection')).toHaveLength(0);
  });
});

describe('Tattoostudio', () => {
  const tattoo = { tattooID: 7, tattooCollection: 3_000_000_000, tattooOverlay: 12, tattooName: 'Anker', tattooType: 1, tattooPrice: 200 };
  beforeEach(() => {
    C.setClothShops([], []);
    S.setStudios([], [{ id: 1, name: 'Ink', x: 10, y: 10, z: 10, price: 0, ownerBusinessId: 0, male: new Map([[7, tattoo]]), female: new Map() }]);
    a.skin.deco = [];
  });
  it('E zeigt die Liste; Kauf zieht Geld ab und speichert', async () => {
    await pressE(a.player, a);
    expect(JSON.parse(String(to(1, 'window_show').at(-1)!.args[1]))).toEqual({ removeTattoo: false, tattoo: [tattoo], accID: -1 });
    await call('tattoo_buy', 1, 7);
    expect(a.moneyHand).toBe(800);
    expect(a.skin.deco).toEqual([{ collection: 3_000_000_000 | 0, overlay: 12 }]);
    expect(sqls('`character_decorations`')[0]!.params).toEqual([100, 3_000_000_000, 12]);
  });
  it('13.12.2026: zwei schnelle Käufe desselben Tattoos zahlen nur einmal', async () => {
    await pressE(a.player, a);
    await Promise.all([call('tattoo_buy', 1, 7), call('tattoo_buy', 1, 7)]);
    expect(a.moneyHand).toBe(800);
    expect(a.skin.deco).toHaveLength(1);
    expect(sqls('`character_decorations`')).toHaveLength(1);
    // Sperre wird danach wieder frei: erneuter Kauf scheitert nur am vorhandenen Tattoo
    await call('tattoo_buy', 1, 7);
    expect(notes(1).at(-1)).toBe('Dieses Tattoo hast du bereits!');
    expect(a.moneyHand).toBe(800);
  });
  it('Vorschau nur für angebotene Tattoos', () => {
    expect(S.previewTattoo(a.player, 1, 1)).toBe(false);
    expect(S.previewTattoo(a.player, 3_000_000_000, 12)).toBe(true);
  });
});

describe('Kleidungsladen-Kategorien (V028)', () => {
  it('Läden einer Kategorie verkaufen dieselbe Ware zum Kategoriepreis, dazu alle Körper; Läden ohne Kategorie wie bisher', async () => {
    const item = (id: number, component: number, gender: number, price: number, accessoire = 0) => ({ id, clothName: `Teil ${id}`, component, drawable: id, texture: 0, price, gender, accessoire });
    const q: Queryable = {
      async query<T extends Row = Row>(sql: string): Promise<T[]> {
        if (sql.includes('FROM `clothgoods`')) return [{ clothShopID: -1, ...item(1, 3, 0, 1) }, { clothShopID: -1, ...item(2, 8, 0, 30) }, { clothShopID: 20, ...item(3, 4, 0, 35) }, { clothShopID: 8, ...item(9, 11, 0, 77) }] as unknown as T[];
        if (sql.includes('FROM `clothshop_category_goods`')) return [{ category: 'binco', ...item(4, 11, 2, 65) }, { category: 'mask', ...item(5, 1, 2, 300) }, { category: 'unbekannt', ...item(6, 11, 0, 1) }] as unknown as T[];
        if (sql.includes('FROM `clothshop`')) {
          return [
            { id: 8, x: 0, y: 0, z: 0, name: 'Binco 1', distance: 7, category: 'binco' },
            { id: 10, x: 0, y: 0, z: 0, name: 'Binco 2', distance: 7, category: 'binco' },
            { id: 17, x: 0, y: 0, z: 0, name: 'Masken Shop', distance: 7, category: 'mask' },
            { id: 20, x: 0, y: 0, z: 0, name: 'Bademoden Shop', distance: 7, category: null },
          ] as unknown as T[];
        }
        return [];
      },
      execute: fakeDb.execute,
    };
    await C.loadClothes(q, false);
    const ids = (id: number) => C.clothShopById(id)!.male.map((c) => [c.id, c.price]);
    expect(ids(8)).toEqual([[4, 65], [1, 1]]);
    expect(ids(10)).toEqual(ids(8));
    expect(ids(17)).toEqual([[5, 300], [1, 1]]);
    expect(C.clothShopById(8)!.female.map((c) => c.id)).toEqual([4]);
    expect(ids(20)).toEqual([[3, 35], [1, 1], [2, 30]]);
    expect(C.clothShopById(8)!.category).toBe('binco');
  });
});

describe('Kleidungsladen laden (Gesamtprüfung 13.12.2026, push statt Spread)', () => {
  it('Reihenfolge je Laden bleibt (eigene Teile in Abfragereihenfolge, dann allgemeine), auch bei vielen Teilen', async () => {
    const C = await import('../src/server/appearance/clothes');
    const item = (shop: number, id: number) => ({ clothShopID: shop, id, clothName: `Teil ${id}`, component: 11, drawable: id, texture: 0, price: id, gender: 0, accessoire: 0 });
    const goods = [item(-1, 1), item(30, 2), item(-1, 3), item(30, 4)];
    for (let i = 0; i < 20_000; i++) goods.push(item(31, 100 + i)); // früher quadratisch, jetzt linear
    const q: Queryable = {
      async query<T extends Row = Row>(sql: string): Promise<T[]> {
        if (sql.includes('FROM `clothgoods`')) return goods as unknown as T[];
        if (sql.includes('FROM `clothshop`')) return [{ id: 30, x: 0, y: 0, z: 0, name: 'A', distance: 7, category: null }, { id: 31, x: 0, y: 0, z: 0, name: 'B', distance: 7, category: null }] as unknown as T[];
        return [];
      },
      execute: fakeDb.execute,
    };
    const t0 = Date.now();
    await C.loadClothes(q, false);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(C.clothShopById(30)!.male.map((c) => c.id)).toEqual([2, 4, 1, 3]);
    const b = C.clothShopById(31)!.male;
    expect(b).toHaveLength(20_002);
    expect(b.slice(0, 2).map((c) => c.id)).toEqual([100, 101]);
    expect(b.slice(-2).map((c) => c.id)).toEqual([1, 3]);
  });
});
