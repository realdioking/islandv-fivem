import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** ECO-05 Business: Gründung, Konto, Immobilien, Waren, Schließen/Verlassen. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  GetPlayerRoutingBucket: () => 0,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

/** Mini-DB: business, business_member, business_store_order */
const biz = new Map<number, { name: string; money: number }>();
const mem = new Map<string, { owner: number; coOwner: number; bankPermission: number }>();
const orders = new Map<string, number>();
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let nextId = 1;
const fakeDb: Queryable & { transaction: <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T> } = {
  async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.includes('LOWER(`name`)')) return [...biz.entries()].filter(([, b]) => b.name.toLowerCase() === String(p[0]).toLowerCase()).map(([id]) => ({ id }) as unknown as T);
    if (sql.startsWith('SELECT `id`, `name`, `money`')) {
      const b = biz.get(Number(p[0]));
      return b ? [{ id: p[0], name: b.name, money: b.money, ownHouse: 0 } as unknown as T] : [];
    }
    if (sql.startsWith('SELECT `name`, `money` FROM `business`')) { // ECO2 14.12.2026: Dialog beim Schließen
      const b = biz.get(Number(p[0]));
      return b ? [{ name: b.name, money: b.money } as unknown as T] : [];
    }
    if (sql.startsWith('SELECT `money` FROM `business`')) return [{ money: biz.get(Number(p[0]))?.money ?? 0 } as unknown as T];
    if (sql.includes('FROM `business_member` WHERE `businessID` = ? AND `memberCharacterID`')) {
      const m = mem.get(`${p[0]}:${p[1]}`);
      return m ? [m as unknown as T] : [];
    }
    if (sql.includes('FROM `business_store_order`')) {
      const a = orders.get(`${p[0]}:${p[1]}`);
      return a === undefined ? [] : [{ amount: a } as unknown as T];
    }
    return [];
  },
  async execute(sql: string, p: readonly SqlParam[] = []) {
    executed.push({ sql, params: p });
    if (sql.startsWith('INSERT INTO `business` ')) {
      const id = nextId++;
      biz.set(id, { name: String(p[0]), money: 0 });
      return { affectedRows: 1, insertId: id };
    }
    if (sql.startsWith('INSERT INTO `business_member`')) mem.set(`${p[0]}:${p[1]}`, { owner: 1, coOwner: 0, bankPermission: 0 });
    if (sql.startsWith('DELETE FROM `business_member` WHERE `businessID` = ? AND')) mem.delete(`${p[0]}:${p[1]}`);
    if (sql.startsWith('DELETE FROM `business` ')) biz.delete(Number(p[0]));
    if (sql.includes('SET `money` = ROUND(`money` - ?')) {
      const b = biz.get(Number(p[1]));
      if (!b || b.money < Number(p[2])) return { affectedRows: 0, insertId: 0 };
      b.money -= Number(p[0]);
      return { affectedRows: 1, insertId: 0 };
    }
    if (sql.includes('SET `money` = ROUND(`money` + ?')) {
      const b = biz.get(Number(p[1]));
      if (!b) return { affectedRows: 0, insertId: 0 };
      b.money += Number(p[0]);
    }
    if (sql.startsWith('INSERT INTO `business_store_order`')) orders.set(`${p[0]}:${p[1]}`, (orders.get(`${p[0]}:${p[1]}`) ?? 0) + Number(p[2]));
    if (sql.startsWith('UPDATE `business_store_order`')) {
      const k = `${p[0]}:${p[1]}`;
      if ((orders.get(k) ?? 0) <= 0) return { affectedRows: 0, insertId: 0 };
      orders.set(k, orders.get(k)! - 1);
    }
    return { affectedRows: 1, insertId: 0 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
};

type Ch = import('../src/server/character/character').Character;
let B: typeof import('../src/server/business/index');
let shopMod: typeof import('../src/server/economy/shop');
let fuel: typeof import('../src/server/vehicles/fuel');
let a: Ch;
let b: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const fire = async (name: string, src: number, ...args: unknown[]) => {
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const at = (src: number, v: { x: number; y: number; z: number }) => coords.set(src, [v.x, v.y, v.z]);
const station = (id: number, sellable = true, owner = 0) => ({ id, x: 0, y: 0, z: 0, name: 'Tanke ' + id, price: 2_100_000, liters: 100, benzin: 2, diesel: 2, electro: 1, kerosin: 3, ownerBusinessId: owner, sellable, pumps: [] });
const shop = (id: number, extra: Partial<import('../src/server/economy/shop').Shop> = {}) => ({
  id, name: 'Laden', description: 'Laden ' + id, x: 500, y: 0, z: 0, r: 0, fill: { x: 600, y: id, z: 0 }, owningFrac: 0, ownerBusinessId: 0, isGunstore: false, shoprobAllowed: false, sellable: true, price: 1_950_000,
  items: new Map([[80, { itemId: 80, amount: 1, storage: 0, customPrice: -1 }], [5, { itemId: 5, amount: 1, storage: 0, customPrice: -1 }]]),
  ...extra,
});

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([
    { itemID: 80, name: 'Wasser', weight: 0.5, price: 10 },
    { itemID: 5, name: 'Brot', weight: 0.5, price: 10 },
    { itemID: 253, name: 'Warenkiste Wasser', weight: 1 },
  ]);
  B = await import('../src/server/business/index');
  shopMod = await import('../src/server/economy/shop');
  fuel = await import('../src/server/vehicles/fuel');
  B.registerBusiness();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.loaded = true;
    c.online = true;
    c.firstname = 'Max';
    c.lastname = 'Muster' + src;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1);
  b = mk(2);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  biz.clear();
  mem.clear();
  orders.clear();
  for (const c of [a, b]) {
    c.inBusiness = false;
    c.businessId = 0;
    c.moneyHand = 0;
    c.inv.removeItems();
    c.inv.removeBackpackItems();
  }
  fuel.setFuel([station(1), station(2, false), station(3), station(4)]);
  shopMod.setShops([shop(10), shop(11, { isGunstore: true }), shop(12, { sellable: false }), shop(13)] as never);
});

async function found(c: Ch, name = 'Firma'): Promise<number> {
  c.moneyHand = 150_000;
  at(c.player.id, B.TOWN_HALL);
  await B.pressETownHall(c.player, c);
  await fire('CreateCompanyEvent_create', c.player.id, name);
  return c.businessId;
}

describe('Gründung', () => {
  it('Fenster nur an der Stadthalle, Name 3–32, Geld, Duplikat ohne Groß/Klein, Erfolg', async () => {
    await fire('CreateCompanyEvent_create', 1, 'Ohne Fenster');
    expect(biz.size).toBe(0);
    at(1, B.TOWN_HALL);
    a.moneyHand = 50_000;
    await B.pressETownHall(a.player, a);
    expect(to(1, 'window_show')[0]!.args).toEqual(['CreateCompany']);
    await fire('CreateCompanyEvent_create', 1, 'Ab');
    expect(notes(1)).toContain('Der Name darf nur zwischen 3 und 32 Zeichen sein!');
    await B.createCompany(a.player, a, 'Firma');
    expect(notes(1)).toContain('Du hast nicht genug Geld mit!');
    const id = await found(a);
    expect(id).toBe(1);
    expect(a.moneyHand).toBe(50_000);
    expect(notes(1)).toContain('Du hast das Unternehmen mit dem Namen Firma gegründet!');
    expect(mem.get('1:100')?.owner).toBe(1);
    b.moneyHand = 150_000;
    await B.createCompany(b.player, b, 'FIRMA');
    expect(notes(2)).toContain('Du kannst das Unternehmen mit dem Namen FIRMA nicht gründen!');
    expect(b.businessId).toBe(0);
    await B.createCompany(a.player, a, 'Zweite');
    expect(notes(1)).toContain('Du bist derzeit in einem Unternehmen!');
  });
});

describe('Businesskonto', () => {
  it('Einzahlen/Abheben mit Recht, Deckung, positivem Betrag und am Bankpunkt', async () => {
    const id = await found(a);
    a.moneyHand = 10_000;
    at(1, B.BANK_POINTS[0]!);
    await B.pressEBank(a.player, a);
    expect(JSON.parse(String(to(1, 'window_show').at(-1)!.args[1]))).toEqual({ name: 'Firma', money: 0, business: true });
    await fire('businessbank_deposit', 1, -5000);
    expect(a.moneyHand).toBe(10_000);
    await fire('businessbank_deposit', 1, 20_000);
    expect(notes(1)).toContain('So viel geld hast du nicht bei dir!');
    await fire('businessbank_deposit', 1, 8000);
    expect(biz.get(id)!.money).toBe(8000);
    expect(a.moneyHand).toBe(2000);
    await fire('businessbank_withdraw', 1, 9000);
    expect(notes(1)).toContain('So viel Geld ist nicht auf dem Businesskonto vorhanden!');
    await fire('businessbank_withdraw', 1, 3000);
    expect(biz.get(id)!.money).toBe(5000);
    expect(a.moneyHand).toBe(5000);
    at(1, { x: 0, y: 0, z: 0 });
    await fire('businessbank_withdraw', 1, 1000);
    expect(biz.get(id)!.money).toBe(5000);
    // Mitarbeiter ohne Bankrecht
    b.inBusiness = true;
    b.businessId = id;
    mem.set(`${id}:200`, { owner: 0, coOwner: 0, bankPermission: 0 });
    at(2, B.BANK_POINTS[0]!);
    await fire('businessbank_withdraw', 2, 1000);
    expect(notes(2)).toContain('Du darfst nicht auf das Konto zugreifen!');
  });
});

describe('BusinessControl', () => {
  it('Kauf: Limit 2 Tankstellen, nicht verkäufliche/Gunstore abgelehnt, Geld, Spritpreis nur eigene', async () => {
    const id = await found(a);
    biz.get(id)!.money = 10_000_000;
    at(1, B.CONTROL_POINTS[0]!);
    await B.pressEControl(a.player, a);
    const data = JSON.parse(String(to(1, 'window_show').at(-1)!.args[1])) as { freeFuelstation: { id: number }[]; freeShops: { id: number }[] };
    expect(data.freeFuelstation.map((s) => s.id)).toEqual([1, 3, 4]);
    expect(data.freeShops.map((s) => s.id)).toEqual([10, 13]);
    await fire('businessControl_buyFuelstation', 1, 2);
    await fire('businessControl_buyStore', 1, 11);
    await fire('businessControl_buyStore', 1, 12);
    expect(biz.get(id)!.money).toBe(10_000_000);
    await fire('businessControl_buyFuelstation', 1, 1);
    await fire('businessControl_buyFuelstation', 1, 3);
    expect(notes(1).filter((t) => t === 'Du hast eine Tankstelle gekauft!')).toHaveLength(2);
    await fire('businessControl_buyFuelstation', 1, 4);
    expect(notes(1)).toContain('Du kannst nicht mehr Tankstellen kaufen!');
    expect(biz.get(id)!.money).toBe(10_000_000 - 4_200_000);
    expect(fuel.stationById(1)!.ownerBusinessId).toBe(id);
    biz.get(id)!.money = 2_000_000;
    await fire('businessControl_buyStore', 1, 10);
    await fire('businessControl_buyStore', 1, 13);
    expect(shopMod.shopById(13)!.ownerBusinessId).toBe(0);
    expect(notes(1)).toContain('Es ist nicht genug Geld auf dem Konto!');
    await fire('businessControl_update', 1, 4, 5, 5, 5, 5);
    expect(fuel.stationById(4)!.benzin).toBe(2);
    await fire('businessControl_update', 1, 1, 5, 6, 7, 21);
    expect(fuel.stationById(1)!.benzin).toBe(2);
    await fire('businessControl_update', 1, 1, 5, 6, 7, 8);
    expect(fuel.stationById(1)!.benzin).toBe(5);
    expect(notes(1)).toContain('Du hast den Preis geändert!');
  });
});

describe('Waren', () => {
  it('Bestellung nur positiv und Kisten-Item, Abholung, Einräumen +10, Mindestpreis', async () => {
    const id = await found(a);
    biz.get(id)!.money = 1000;
    shopMod.shopById(10)!.ownerBusinessId = id;
    at(1, shopMod.shopById(10)!.fill);
    await B.pressEManage(a.player, a);
    expect(to(1, 'window_show').at(-1)!.args[0]).toBe('OverviewGoods');
    await fire('store_orderWarety', 1, JSON.stringify([{ id: 80, amount: -100 }]));
    await fire('store_orderWarety', 1, JSON.stringify([{ id: 5, amount: 1 }]));
    expect(biz.get(id)!.money).toBe(1000);
    await fire('store_orderWarety', 1, JSON.stringify([{ id: 80, amount: 2 }]));
    expect(biz.get(id)!.money).toBe(900);
    expect(notes(1)).toContain('Du hast Warenkisten bestellt! Hole diese ab!');
    expect(orders.get(`${id}:80`)).toBe(2);
    at(1, { x: 0, y: 0, z: 0 });
    await fire('nativeUI_store_water', 1);
    expect(a.inv.getItemAmount(253)).toBe(0);
    at(1, B.PICKUP);
    expect(B.pressEPickup(a.player, a)).toBe(true);
    await fire('nativeUI_store_water', 1);
    await fire('nativeUI_store_water', 1);
    await fire('nativeUI_store_water', 1);
    expect(a.inv.getItemAmount(253)).toBe(2);
    expect(notes(1)).toContain('Du hast keine Kiste bestellt!');
    at(1, shopMod.shopById(10)!.fill);
    await fire('store_addWaretyPackage', 1, 80, 13);
    expect(a.inv.getItemAmount(253)).toBe(2);
    await fire('store_addWaretyPackage', 1, 80, 10);
    expect(shopMod.shopById(10)!.items.get(80)!.storage).toBe(10);
    expect(notes(1)).toContain('Du hast eine Kiste aufgemacht! Gegenstand: Wasser');
    await fire('store_setWaretyPrice', 1, JSON.stringify([{ id: 80, price: 4 }, { id: 5, price: 12 }]), 10);
    expect(notes(1)).toContain('Mindestpreis nicht eingehalten! Gegenstand: Wasser');
    expect(shopMod.shopById(10)!.items.get(5)!.customPrice).toBe(12);
  });
});

describe('Schließen / Verlassen', () => {
  it('nur nach Dialog; Mitarbeiter verlässt, Besitzer kann nicht verlassen; Schließen gibt Immobilien frei', async () => {
    const id = await found(a);
    b.inBusiness = true;
    b.businessId = id;
    mem.set(`${id}:200`, { owner: 0, coOwner: 0, bankPermission: 0 });
    fuel.stationById(1)!.ownerBusinessId = id;
    await fire('yesNo_deleteBusiness', 2, id, 1);
    expect(biz.has(id)).toBe(true);
    at(2, B.TOWN_HALL);
    await B.pressETownHall(b.player, b);
    expect(JSON.parse(String(to(2, 'hud_show').at(-1)!.args[1])).function).toBe('yesNo_exitBusiness');
    await fire('yesNo_deleteBusiness', 2, id, 1);
    expect(biz.has(id)).toBe(true);
    await fire('yesNo_exitBusiness', 2, id, 1);
    expect(b.businessId).toBe(0);
    expect(notes(2)).toContain('Du hast das Unternehmen verlassen!');
    await B.exitBusiness(a.player, a, 1);
    expect(a.businessId).toBe(id);
    at(1, B.TOWN_HALL);
    biz.get(id)!.money = 500; // ECO2 14.12.2026: Kasse geht beim Schließen aufs Bankkonto des Inhabers
    a.moneyBank = 1000;
    await B.pressETownHall(a.player, a);
    expect(JSON.parse(String(to(1, 'hud_show').at(-1)!.args[1])).text).toContain('Kassenstand 500 $');
    await fire('yesNo_deleteBusiness', 1, id, 1);
    expect(biz.has(id)).toBe(false);
    expect(a.moneyBank).toBe(1500);
    expect(executed.some((e) => e.sql.startsWith('UPDATE `character_vehicles` SET `ownerCharacterID` = ?') && e.params[0] === a.characterId)).toBe(true);
    expect(executed.some((e) => e.sql === 'UPDATE `characters` SET `inBusiness` = 0, `businessID` = NULL WHERE `businessID` = ?')).toBe(true);
    expect(a.businessId).toBe(0);
    expect(fuel.stationById(1)!.ownerBusinessId).toBe(0);
    expect(executed.some((e) => e.sql.includes('UPDATE `house` SET `ownerBusinessID` = NULL'))).toBe(true);
    expect(notes(1)).toContain('Du hast das Unternehmen geschlossen!');
  });
});
