import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** ECO-09 Redeem-Codes. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const inVeh = new Map<number, number>();
const deleted: number[] = [];
const created: { model: number; z: number; obj: number }[] = [];
const rotated = new Map<number, number>();
let nextObj = 1000;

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
  DoesEntityExist: (e: number) => e > 0 && !deleted.includes(e),
  DeleteEntity: (e: number) => deleted.push(e),
  CreateObjectNoOffset: (model: number, _x: number, _y: number, z: number) => {
    const obj = nextObj++;
    created.push({ model, z, obj });
    return obj;
  },
  SetEntityRotation: (e: number, pitch: number) => rotated.set(e, pitch),
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  Entity: () => ({ state: { set: () => undefined } }),
  source: 0,
});
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let code: Record<string, unknown> | null;
let redeemed = false;
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `redeem_codes`')) return (code ? [code] : []) as unknown as T[];
    if (sql.includes('FROM `redeem_redemptions`')) return (redeemed ? [{ x: 1 }] : []) as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.startsWith('UPDATE `redeem_codes`')) {
      const ok = Number(code!.current_redeems) < Number(code!.max_redeems);
      if (ok) code!.current_redeems = Number(code!.current_redeems) + 1;
      return { affectedRows: ok ? 1 : 0, insertId: 0 };
    }
    return { affectedRows: 1, insertId: 4242 };
  },
};

type Ch = import('../src/server/character/character').Character;
let R: typeof import('../src/server/economy/redeem');
let c: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([{ itemID: 5, name: 'Wasser', weight: 0.5 }]);
  R = await import('../src/server/economy/redeem');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const p = players.get(1);
  p.accountId = 10;
  c = new chars.Character(p, 10, 100);
  c.firstname = 'Max';
  c.lastname = 'Muster';
  c.loaded = true;
  chars.characters.set(10, c);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  redeemed = false;
  c.inv.removeItem(5);
  c.moneyHand = 0;
  c.moneyBank = 0;
  code = { id: 7, max_redeems: 2, current_redeems: 0, items_json: '[{"itemID":5,"amount":3},{"itemId":999}]', money_hand: 100, money_bank: 50, vehicles_json: '[]' };
});

describe('Redeem', () => {
  it('Items, Geld, Einlösung gespeichert, Zähler atomar', async () => {
    await R.redeemCode(c.player, c, ' abc ');
    expect(notes(1)).toContain('Code erfolgreich eingelöst!');
    expect(c.inv.getItemAmount(5)).toBe(3);
    expect(c.moneyHand).toBe(100);
    expect(c.moneyBank).toBe(50);
    expect(executed.find((e) => e.sql.startsWith('INSERT INTO `redeem_redemptions`'))!.params).toEqual([7, 10, 100, 'Max Muster']);
    expect(code!.current_redeems).toBe(1);
  });
  it('unbekannter Code, voll, schon eingelöst (BUG-96)', async () => {
    code = null;
    await R.redeemCode(c.player, c, 'X');
    expect(notes(1)).toContain('Dieser Code existiert nicht!');
    code = { id: 7, max_redeems: 1, current_redeems: 1, items_json: '[]', money_hand: 0, money_bank: 0, vehicles_json: '[]' };
    await R.redeemCode(c.player, c, 'X');
    expect(notes(1)).toContain('Dieser Code wurde bereits vollständig eingelöst!');
    code.current_redeems = 0;
    redeemed = true;
    await R.redeemCode(c.player, c, 'X');
    expect(notes(1)).toContain('Du hast diesen Code bereits eingelöst!');
    expect(executed.filter((e) => e.sql.includes('redeem'))).toHaveLength(0);
  });
  it('Fahrzeuge: erstes ausgeparkt, weitere in Garage 6', async () => {
    code!.vehicles_json = '[{"vehicleID":12,"amount":2}]';
    code!.items_json = '[]';
    await R.redeemCode(c.player, c, 'X');
    const ins = executed.filter((e) => e.sql.startsWith('INSERT INTO `character_vehicles`'));
    expect(ins).toHaveLength(2);
    expect(ins[0]!.params[6]).toBe(0);
    expect(ins[1]!.params[6]).toBe(1);
    expect(ins[0]!.params[7]).toBe(6);
  });
  it('parseEntries filtert ungültige Einträge', () => {
    expect(R.parseEntries('[{"itemID":5},{"itemID":-1},{"itemID":2,"amount":0},"x"]', ['itemID'])).toEqual([{ id: 5, amount: 1 }]);
    expect(R.parseEntries('kaputt', ['itemID'])).toEqual([]);
  });
});
