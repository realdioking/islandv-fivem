import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';

/** Fraktionslager als Inventarplatz 3 (BUG-143). */
const pos = new Map<number, [number, number, number]>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: () => undefined,
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => pos.get(e) ?? [0, 0, 0],
  GetEntityHealth: () => 200,
  Player: () => ({ state: { set: () => undefined, get: () => undefined } }),
  source: 0,
});
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute() {
    return { affectedRows: 1, insertId: 0 };
  },
};
type Ch = import('../src/server/character/character').Character;
let S: typeof import('../src/server/fraction/storage-slot');
let slots: typeof import('../src/server/inventory/slots');
let bag2: import('../src/server/inventory/bag').PersistentBag;
let bag12: import('../src/server/inventory/bag').PersistentBag;
let c: Ch;
const ctx = (over: Partial<import('../src/server/inventory/slots').MoveContext>) => ({ p: c.player, c, oldInv: 0, newInv: 3, itemId: 1, amount: 1, typeId: 12, weight: 1, ...over });

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const F = await import('../src/server/fraction/core');
  const frac = (id: number, at: [number, number, number]) => ({ id, name: 'F' + id, storage: { x: at[0], y: at[1], z: at[2] }, storageSize: 10, money: 0, blipColor: 0, vehColor: 0, garageId: 0, inGangwar: false, gangwarAttackCooldown: false, gangwarDefendCooldown: false, weapons: [] });
  F.setFractions([frac(2, [100, 0, 0]), frac(12, [0, 0, 0])]);
  const St = await import('../src/server/fraction/storage');
  const { PersistentBag } = await import('../src/server/inventory/bag');
  bag2 = new PersistentBag('fraction', 2);
  bag12 = new PersistentBag('fraction', 12);
  St.setFractionStorageForTests(2, bag2);
  St.setFractionStorageForTests(12, bag12);
  S = await import('../src/server/fraction/storage-slot');
  slots = await import('../src/server/inventory/slots');
  S.registerFractionStorageSlot();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const p = players.get(1);
  p.accountId = 10;
  c = new chars.Character(p, 10, 100);
  c.loaded = true;
  chars.characters.set(10, c);
});
beforeEach(() => {
  pos.set(1, [5, 0, 0]);
  c.fractionId = 12;
  c.fracRank = 1;
  c.inFractionBase = 12;
  bag12.clear();
  bag2.clear();
});

describe('Fraktionslager (Platz 3)', () => {
  it('sichtbar nur für Mitglieder in der eigenen Basis (20 m)', () => {
    expect(S.openFractionStorage(c.player, c)?.id).toBe(12);
    c.inFractionBase = -1;
    expect(S.openFractionStorage(c.player, c)).toBeUndefined();
    c.inFractionBase = 12;
    c.fractionId = 13;
    expect(S.openFractionStorage(c.player, c)).toBeUndefined();
    c.fractionId = 12;
    pos.set(1, [25, 0, 0]);
    expect(S.openFractionStorage(c.player, c)).toBeUndefined();
  });
  it('LSPD-Lager: 3 m, LSPD/FIB/7 – andere nicht (ohne Aufbruch)', () => {
    pos.set(1, [101, 0, 0]);
    expect(S.openFractionStorage(c.player, c)).toBeUndefined();
    c.fractionId = 3;
    expect(S.openFractionStorage(c.player, c)?.id).toBe(2);
  });
  it('Einlagern bis storageSize, nur in das offene Lager', () => {
    const slot = slots.inventorySlot(3)!;
    expect(slot.accept!(ctx({ weight: 4 }))).toBe(true);
    slot.put!(ctx({ amount: 4, itemId: 1 }));
    expect(bag12.amount(1)).toBe(4);
    expect(slot.accept!(ctx({ typeId: 2 }))).toBe(false);
  });
  it('Herausnehmen erst ab Rang 10', () => {
    bag12.add(1, 3);
    const slot = slots.inventorySlot(3)!;
    expect(slot.release!(ctx({ oldInv: 3, newInv: 0, amount: 2 }))).toBe('fail');
    c.fracRank = 10;
    expect(slot.release!(ctx({ oldInv: 3, newInv: 0, amount: 2 }))).toBe('ok');
    expect(bag12.amount(1)).toBe(1);
    expect(slot.release!(ctx({ oldInv: 3, newInv: 0, amount: 2 }))).toBe('fail');
  });
});
