import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** ECO-04 Läden. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<string, number[]>();
const health = new Map<number, number>();
const bucket = new Map<string, number>();
const headings = new Map<number, number>();

const hashOf = (s: string) => {
  let h = 0;
  for (const ch of s.toUpperCase()) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return h;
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
  GetEntityHealth: (ped: number) => health.get(ped) ?? 200,
  GetPedArmour: () => 0,
  SetPedArmour: () => undefined,
  GetVehiclePedIsIn: () => 0,
  GetEntityCoords: (ped: number) => coords.get(String(ped)) ?? [0, 0, 0],
  SetEntityCoords: (ped: number, x: number, y: number, z: number) => coords.set(String(ped), [x, y, z]),
  GetEntityHeading: (ped: number) => headings.get(ped) ?? 0,
  SetEntityHeading: () => undefined,
  GetPlayerRoutingBucket: (src: string) => bucket.get(String(src)) ?? 0,
  SetPlayerRoutingBucket: () => undefined,
  DropPlayer: () => undefined,
  GetHashKey: hashOf,
  GiveWeaponToPed: () => undefined,
  SetPedAmmo: () => undefined,
  RemoveWeaponFromPed: () => undefined,
  RemoveAllPedWeapons: () => undefined,
  SetCurrentPedWeapon: () => undefined,
  GetSelectedPedWeapon: () => hashOf('WEAPON_PISTOL'),
  NetworkGetEntityFromNetworkId: (id: number) => id,
  DoesEntityExist: (e: number) => e > 0,
  IsPedAPlayer: (e: number) => e < 100,
  NetworkGetEntityOwner: (e: number) => e,
  CancelEvent: () => undefined,
  CreateObjectNoOffset: () => 500,
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  DeleteEntity: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let interactionRows: Row[] = [];
/** Gesamtprüfung 13.12.2026: UPDATE shop_item scheitern lassen */
let failShopItem = false;
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `business`')) return [{ id: 7, name: 'Musterfirma', money: 0, ownHouse: 0 }] as unknown as T[];
    return (sql.includes('fraction_interaction') ? interactionRows : []) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (failShopItem && sql.includes('UPDATE `shop_item`')) throw new Error('DB weg');
    return { affectedRows: 1, insertId: 1 };
  },
  async transaction(fn) {
    return fn(fakeDb);
  },
};

type Ch = import('../src/server/character/character').Character;
let a: Ch; // Opfer
let b: Ch; // Täter / Medic
let P: typeof import('../src/server/economy/payment');
let S: typeof import('../src/server/economy/shop');
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { text: string });

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 4, name: 'Smartphone', type_id: 6, weight: 0.1, price: 500 },
    { itemID: 20, name: 'Wasser', type_id: 2, weight: 0.5, price: 5 },
    { itemID: 23, name: 'Tasche', type_id: 6, weight: 0, price: 100 },
    { itemID: 24, name: 'Tasche2', type_id: 6, weight: 0, price: 100 },
    { itemID: 7, name: 'Defibrilator', type_id: 6, weight: 1 },
    { itemID: 13, name: 'Pistol', type_id: 3, value_one: 'Pistol', value_two: '0' },
    { itemID: 50, name: 'Kabelbinder', type_id: 6, weight: 0.1 },
    { itemID: 203, name: 'Sack', type_id: 6, weight: 0.2 },
  ]);
  P = await import('../src/server/economy/payment');
  P.registerPayment();
  S = await import('../src/server/economy/shop');
  S.registerShop();
  (await import('../src/server/keypress')).registerKeypress();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string, bank: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = 'Acc' + src;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.bankId = bank;
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 'Anna', 'IV-1');
  b = mk(2, 'Ben', 'IV-2');
});
beforeEach(() => {
  P.clearPayments();
  emitted.length = 0;
  for (const c of [a, b]) {
    c.moneyHand = 100;
    c.moneyBank = 1000;
    c.atmHistory.length = 0;
    c.dead = false;
  }
  coords.set('1', [100, 0.2, 30]);
  coords.set('2', [300, 0, 30]);
});

const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};

const mkShop = (over: Partial<import('../src/server/economy/shop').Shop> = {}) => ({
  id: 5, name: 'Laden', description: '24/7', x: 100, y: 0, z: 30, r: 0, fill: { x: 0, y: 0, z: 0 }, owningFrac: 12, ownerBusinessId: 0,
  isGunstore: false, shoprobAllowed: true, sellable: false, price: 0,
  items: new Map([
    [20, { itemId: 20, amount: 1, storage: 3, customPrice: -1 }],
    [4, { itemId: 4, amount: 1, storage: 0, customPrice: 450 }],
    [23, { itemId: 23, amount: 1, storage: 5, customPrice: -1 }],
    [24, { itemId: 24, amount: 1, storage: 5, customPrice: -1 }],
  ]),
  ...over,
});
const lastPayment = () => JSON.parse(String(to(1, 'window_show').filter((e) => e.args[0] === 'PaymentSelection').at(-1)!.args[1])) as { transactionId: number; price: number };

describe('Läden', () => {
  beforeEach(() => {
    S.setShops([mkShop()]);
    executed.length = 0;
    a.moneyHand = 2000;
  });
  it('E öffnet den Laden mit Serverpreisen', async () => {
    const { pressE } = await import('../src/server/keypress/press-e');
    await pressE(a.player, a);
    const w = to(1, 'window_show').at(-1)!;
    expect(w.args[0]).toBe('Shop');
    const d = JSON.parse(String(w.args[1]));
    expect(d.shopItems.find((i: { id: number }) => i.id === 4).price).toBe(450);
  });
  it('Kauf: Preis vom Server, Gewicht aus dem Katalog, 15 % Schutzgeld', async () => {
    S.buy(a, 5, JSON.stringify([{ id: 20, amount: 4, price: 0, weight: 0 }, { id: 4, amount: 1, price: 0 }]));
    const pay = lastPayment();
    expect(pay.price).toBe(470);
    await call('paymentSelection_trigger', 1, 'cash', pay.transactionId);
    expect(a.moneyHand).toBe(1530);
    expect(a.inv.getItemAmount(20)).toBe(4);
    expect(a.inv.getItemAmount(4)).toBe(1);
    const frac = executed.find((e) => e.sql.includes('UPDATE `fraction`'))!;
    expect(frac.params).toEqual([71, 12]); // 470 × 15 % = 70,5 → 71 $ (Phase 3)
  });
  it('SEC-40: fremde Items, negative/gebrochene Mengen, Kauf aus der Ferne', () => {
    for (const bad of [[{ id: 99, amount: 1 }], [{ id: 20, amount: -3 }], [{ id: 20, amount: 1.5 }], 'kaputt'])
      S.buy(a, 5, typeof bad === 'string' ? bad : JSON.stringify(bad));
    coords.set('1', [200, 0, 30]);
    S.buy(a, 5, JSON.stringify([{ id: 20, amount: 1 }]));
    expect(to(1, 'window_show').filter((e) => e.args[0] === 'PaymentSelection').length).toBe(0);
  });
  it('Business-Laden: Lagerbestand, 85 % ans Business, Lager sinkt', async () => {
    S.setShops([mkShop({ ownerBusinessId: 7, owningFrac: 0 })]);
    S.buy(a, 5, JSON.stringify([{ id: 20, amount: 4 }]));
    expect(notes(1).at(-1)!.text).toContain('Lager');
    S.buy(a, 5, JSON.stringify([{ id: 20, amount: 2 }]));
    await call('paymentSelection_trigger', 1, 'cash', lastPayment().transactionId);
    expect(S.shopById(5)!.items.get(20)!.storage).toBe(1);
    expect(executed.some((e) => e.sql.includes('UPDATE `business`') && e.params[0] === 9)).toBe(true);
    expect(executed.some((e) => e.sql.includes('log_business_money'))).toBe(true);
    // BUG-144: Fenster zeigt den Namen des besitzenden Unternehmens
    await S.openShop(a.player);
    expect(JSON.parse(String(to(1, 'window_show').filter((e) => e.args[0] === 'Shop').at(-1)!.args[1])).shopName).toContain(' - Musterfirma');
  });
  it('Gesamtprüfung 13.12.2026: Bezahlen erst nach dem Weggehen → Erstattung, keine Ware', async () => {
    a.inv.items.clear();
    S.buy(a, 5, JSON.stringify([{ id: 20, amount: 1 }]));
    coords.set('1', [200, 0, 30]);
    await call('paymentSelection_trigger', 1, 'cash', lastPayment().transactionId);
    expect(a.moneyHand).toBe(2000);
    expect(a.inv.getItemAmount(20)).toBe(0);
    expect(notes(1).map((n) => n.text)).toContain('Du bist nicht mehr am Laden!');
  });
  it('Gesamtprüfung 13.12.2026: DB-Fehler beim Lagerbestand → Ware bleibt, keine Erstattung (kein Dupe)', async () => {
    S.setShops([mkShop({ ownerBusinessId: 7, owningFrac: 0 })]);
    a.inv.items.clear();
    S.buy(a, 5, JSON.stringify([{ id: 20, amount: 2 }]));
    failShopItem = true;
    try {
      await call('paymentSelection_trigger', 1, 'cash', lastPayment().transactionId);
    } finally {
      failShopItem = false;
    }
    expect(a.inv.getItemAmount(20)).toBe(2);
    expect(a.moneyHand).toBe(2000 - 10);
    expect(S.shopById(5)!.items.get(20)!.storage).toBe(1);
  });
  it('Taschen schließen sich aus; Laden 37 hat Öffnungszeiten (BUG-46)', () => {
    S.buy(a, 5, JSON.stringify([{ id: 23, amount: 1 }, { id: 24, amount: 1 }]));
    expect(notes(1).at(-1)!.text).toContain('Tasche');
    expect(S.isClosed(37, 22)).toBe(true);
    expect(S.isClosed(37, 7)).toBe(true);
    expect(S.isClosed(37, 12)).toBe(false);
    expect(S.isClosed(5, 23)).toBe(false);
  });
});
