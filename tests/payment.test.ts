import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** ECO-02 Zahlungsauswahl. */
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
const fakeDb: Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> } = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    return (sql.includes('fraction_interaction') ? interactionRows : []) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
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
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { text: string });

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 4, name: 'Smartphone', type_id: 6, weight: 0.1 },
    { itemID: 7, name: 'Defibrilator', type_id: 6, weight: 1 },
    { itemID: 13, name: 'Pistol', type_id: 3, value_one: 'Pistol', value_two: '0' },
    { itemID: 50, name: 'Kabelbinder', type_id: 6, weight: 0.1 },
    { itemID: 203, name: 'Sack', type_id: 6, weight: 0.2 },
  ]);
  P = await import('../src/server/economy/payment');
  P.registerPayment();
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

describe('Zahlungsauswahl', () => {
  it('zeigt Auswahl mit Zahlungsmöglichkeiten und bucht bar ab, dann Fortsetzung', async () => {
    const paid: string[] = [];
    const id = P.requestPayment(a, 'Shop', 'Einkauf', 80, (_c, t) => void paid.push(t));
    const w = to(1, 'window_show').at(-1)!.args;
    expect(w[0]).toBe('PaymentSelection');
    expect(JSON.parse(String(w[1]))).toMatchObject({ transactionId: id, price: 80, canPayCash: true, canPayCard: true });
    await call('paymentSelection_trigger', 1, 'cash', id);
    expect(a.moneyHand).toBe(20);
    expect(paid).toEqual(['cash']);
    expect(notes(1).at(-1)!.text).toContain('per Bargeld');
    await call('paymentSelection_trigger', 1, 'cash', id); // nur einmal
    expect(a.moneyHand).toBe(20);
  });
  it('fremde Transaktion, zu wenig Geld, Abbruch', async () => {
    const paid: string[] = [];
    const id = P.requestPayment(a, 'Tuning', 'Tuning', 5000, (_c, t) => void paid.push(t));
    await call('paymentSelection_trigger', 2, 'card', id);
    expect(notes(2).at(-1)!.text).toContain('Ungültige');
    expect(b.moneyBank).toBe(1000);
    await call('paymentSelection_trigger', 1, 'card', id);
    expect(notes(1).at(-1)!.text).toContain('nicht genug');
    const id2 = P.requestPayment(a, 'X', 'X', 10, (_c, t) => void paid.push(t));
    await call('paymentSelection_trigger', 1, 'cancel', id2);
    await call('paymentSelection_trigger', 1, 'card', id2);
    expect(paid).toEqual([]);
    expect(a.moneyBank).toBe(1000);
  });
  it('neue Anfrage ersetzt die alte; Fehler in der Fortsetzung erstattet', async () => {
    const old = P.requestPayment(a, 'A', 'A', 10, () => undefined);
    const id = P.requestPayment(a, 'B', 'B', 50, () => {
      throw new Error('kaputt');
    });
    await call('paymentSelection_trigger', 1, 'card', old);
    expect(a.moneyBank).toBe(1000);
    await call('paymentSelection_trigger', 1, 'card', id);
    expect(a.moneyBank).toBe(1000);
    expect(notes(1).at(-1)!.text).toContain('Geld zurück');
  });
  it('onCancel (13.12.2026): bei Abbruch, zu wenig Geld und Fehlschlag – nicht bei Erfolg oder Verdrängung', async () => {
    const reasons: string[] = [];
    const onCancel = (_c: Ch, r: string) => void reasons.push(r);
    let id = P.requestPayment(a, 'A', 'A', 10, () => undefined, onCancel);
    await call('paymentSelection_trigger', 1, 'cancel', id);
    id = P.requestPayment(a, 'B', 'B', 5000, () => undefined, onCancel);
    await call('paymentSelection_trigger', 1, 'cash', id);
    id = P.requestPayment(a, 'C', 'C', 5000, () => undefined, onCancel);
    await call('paymentSelection_trigger', 1, 'card', id);
    id = P.requestPayment(a, 'D', 'D', 10, () => {
      throw new Error('kaputt');
    }, onCancel);
    await call('paymentSelection_trigger', 1, 'card', id);
    expect(a.moneyBank).toBe(1000);
    expect(reasons).toEqual(['cancel', 'insufficient', 'insufficient', 'failed']);
    // Verdrängt durch neue Anfrage: kein Rückruf; Erfolg: kein Rückruf; Fehler im Rückruf bricht nichts ab
    P.requestPayment(a, 'E', 'E', 10, () => undefined, onCancel);
    id = P.requestPayment(a, 'F', 'F', 10, () => undefined, onCancel);
    await call('paymentSelection_trigger', 1, 'card', id);
    expect(reasons).toHaveLength(4);
    expect(a.moneyBank).toBe(990);
    id = P.requestPayment(a, 'G', 'G', 10, () => undefined, () => {
      throw new Error('Rückruf kaputt');
    });
    await expect(call('paymentSelection_trigger', 1, 'cancel', id)).resolves.toBeUndefined();
  });
});
