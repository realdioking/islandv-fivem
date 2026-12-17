import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { recording } from './support/sql-record';
import type { Row, SqlParam } from '../src/server/core/db';

/** INV-01 Teil 1: Katalog, Behälter, Charakter-Inventar (Regeln aus CharacterHandler.cs) und Speicherung. */
const emitted: { name: string; args: unknown[] }[] = [];
Object.assign(globalThis, {
  emitNet: (name: string, _t: unknown, ...args: unknown[]) => emitted.push({ name, args }),
  GetPlayerPed: () => 1,
  GetPlayerName: () => 'X',
  Player: () => ({ state: { set: () => undefined } }),
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: import("../src/server/core/db").Queryable = {
  async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
    return answer(sql, p) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};
function answer(sql: string, p: readonly SqlParam[]): Row[] {
    if (sql.includes('FROM `item_list`')) return [{ itemID: 1, name: 'Brot', weight: '0.50', type_id: 1, image: 'b.png', usable: 1, value_one: null, value_two: '5', value_three: null, description: null, price: 2 }];
    if (sql.includes('FROM `character_inventory`') && p[0] === 100) return [{ id: 1, n: 3 }, { id: 24, n: 1 }];
    if (sql.includes('FROM `character_backpack_inventory`') && p[0] === 100) return [{ id: 7, n: 2 }];
  return [];
}

type Inv = import('../src/server/inventory/character-inventory').CharacterInventory;
let catalog: typeof import('../src/server/inventory/catalog');
let mkInv: (charId?: number) => Inv;

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  catalog = await import('../src/server/inventory/catalog');
  const { CharacterInventory } = await import('../src/server/inventory/character-inventory');
  const { players } = await import('../src/server/core/player');
  mkInv = (charId = 5) => new CharacterInventory(players.get(1), charId);
});
beforeEach(() => {
  executed.length = 0;
  emitted.length = 0;
  catalog.setItemCatalog([
    { itemID: 1, name: 'Brot', weight: 0.5 },
    { itemID: 2, name: 'Stein', weight: 4 },
    { itemID: 3, name: 'Feder', weight: 0 },
    { itemID: 23, weight: 1 },
    { itemID: 24, weight: 1 },
    { itemID: 25, weight: 1 },
    { itemID: 26, weight: 1 },
    { itemID: 202, weight: 2 },
    { itemID: 238, weight: 2 },
  ]);
});

describe('Item-Katalog', () => {
  it('lädt item_list, NULL-Texte werden leer, Typen werden Zahlen/Bool', async () => {
    expect(await catalog.loadItemCatalog(recording(fakeDb))).toBe(1);
    expect(catalog.itemDef(1)).toMatchObject({ name: 'Brot', weight: 0.5, usable: true, value_one: '', value_two: '5', description: '' });
    expect(catalog.itemByName('Brot')?.itemID).toBe(1);
  });
});

describe('Charakter-Inventar (CharacterHandler-Regeln)', () => {
  it('Grundgewicht 10 kg; Gewichts-Taschen 23–26 geben +5/+10/+15/+20, nur eine erlaubt', () => {
    const inv = mkInv();
    expect(inv.getMaxInventoryWeight()).toBe(10);
    inv.addItem(25);
    expect(inv.getMaxInventoryWeight()).toBe(25);
    inv.addItem(23);
    expect(inv.hasItem(23)).toBe(false);
    expect(inv.canPossessItemInMain(25, 1)).toBe(true); // ersetzt die eigene Menge
    expect(inv.canPossessItemInMain(25, 2)).toBe(false);
  });

  it('Rucksäcke 238 (25 kg) und 202 (30 kg) schließen sich aus', () => {
    const inv = mkInv();
    expect(inv.getBackPackSize()).toBe(0);
    inv.addItem(202);
    expect(inv.getBackPackSize()).toBe(30);
    expect(inv.canPossessItemInMain(238)).toBe(false);
    inv.addItem(238);
    expect(inv.hasItem(238)).toBe(false);
  });

  it('canAddItem und addItemSelfSelect: erst Tasche, dann Rucksack, sonst nichts', () => {
    const inv = mkInv();
    inv.addItem(2, 2); // 8 kg
    expect(inv.canAddItem(2, 1)).toBe(false);
    expect(inv.addItemSelfSelect(2, 1)).toBeNull();
    inv.addItem(238); // +2 kg = 10 kg, Rucksack 25 kg
    expect(inv.addItemSelfSelect(1, 1)).toBe('backpack');
    expect(inv.addItemSelfSelect(2, 6)).toBe('backpack'); // 0,5 + 24 = 24,5
    expect(inv.addItemSelfSelect(1, 2)).toBeNull();
    expect(inv.getBackpackWeight()).toBe(24.5);
    expect(inv.canAddItem(999, 1)).toBe(false); // unbekanntes Item
  });

  it('getItemLimit rundet ab, 0 bei voll, unbegrenzt bei Gewicht 0', () => {
    const inv = mkInv();
    inv.addItem(1, 3); // 1,5 kg
    expect(inv.getItemLimit(1, 2)).toBe(2); // 8,5 / 4
    expect(inv.getItemLimit(2, 2)).toBe(0); // kein Rucksack
    expect(inv.getItemLimit(1, 3)).toBe(2147483647);
    inv.addItem(2, 2);
    inv.addItem(1, 1); // 10 kg
    expect(inv.getItemLimit(1, 1)).toBe(0);
  });

  it('Ablegen gesperrt: voller Rucksack, Gewichts-Tasche bei > 10 kg danach', () => {
    const inv = mkInv();
    inv.addItem(238);
    inv.addBackpackItem(1, 1);
    expect(inv.isContainerBlockedForDrop(238)).toBe(true);
    inv.addItem(26);
    inv.addItem(2, 2); // 2 + 1 + 8 = 11 kg
    expect(inv.isWeightBagBlockedForDrop(26, 1, 1)).toBe(false); // danach 10 kg
    inv.addItem(1, 2);
    expect(inv.isWeightBagBlockedForDrop(26, 1, 1)).toBe(true);
    expect(inv.isWeightBagBlockedForDrop(1, 1, 0.5)).toBe(false);
  });

  it('takeFromAnyInventory nimmt erst aus der Tasche, dann aus Rucksack und weiteren Quellen', () => {
    const inv = mkInv();
    const lab = new Map([[1, 5]]);
    inv.extraSources.push({ amount: (id) => lab.get(id) ?? 0, take: (id, n) => { const t = Math.min(n, lab.get(id) ?? 0); lab.set(id, (lab.get(id) ?? 0) - t); return t; } });
    inv.addItem(1, 2);
    inv.addBackpackItem(1, 2);
    expect(inv.getTotalItemAmount(1)).toBe(9);
    inv.takeFromAnyInventory(1, 7);
    expect([inv.getItemAmount(1), inv.getBackpackItemAmount(1), lab.get(1)]).toEqual([0, 0, 2]);
  });

  it('hasItem per Name, consumeOne meldet player_itemUse und verbraucht ein Stück', () => {
    const inv = mkInv();
    inv.addItem(1, 1);
    expect(inv.hasItem('Brot')).toBe(true);
    expect(inv.consumeOne(1)).toBe(true);
    expect(inv.hasItem(1)).toBe(false);
    expect(inv.consumeOne(1)).toBe(false);
    expect(emitted.filter((e) => e.name === 'player_itemUse')).toHaveLength(1);
  });
});

describe('Speicherung', () => {
  it('lädt Tasche und Rucksack des Charakters', async () => {
    const inv = mkInv(100);
    await inv.load(recording(fakeDb));
    expect(inv.items.list()).toEqual([[1, 3], [24, 1]]);
    expect(inv.getMaxInventoryWeight()).toBe(20);
    expect(inv.getBackpackItemAmount(7)).toBe(2);
  });

  it('jede Änderung schreibt den Stand genau dieses Items, in Reihenfolge; 0 → DELETE', async () => {
    const inv = mkInv(9);
    inv.addItem(1, 2);
    inv.takeItem(1, 1);
    inv.takeItem(1, 5);
    inv.addBackpackItem(3, 4);
    inv.removeItems();
    await inv.flush();
    // Reihenfolge gilt je Behälter (Tasche und Rucksack haben eigene Warteschlangen)
    const of = (table: string) => executed.filter((e) => e.sql.includes('`' + table + '`')).map((e) => [e.sql.split(' ')[0], ...e.params]);
    expect(of('character_inventory')).toEqual([
      ['DELETE', 9, 1], // drei Änderungen → ein Schreibvorgang mit dem Endstand 0
      ['DELETE', 9],
    ]);
    expect(of('character_backpack_inventory')).toEqual([['INSERT', 9, 3, 4]]);
  });

  it('Upsert mit aktueller Menge', async () => {
    const inv = mkInv(9);
    inv.addItem(1, 2);
    await inv.flush();
    inv.addItem(1, 3);
    await inv.flush();
    // SLOTINV: Schreibvorgänge der Slot-Anordnung laufen getrennt (inventory_slot_layout)
    const bag = executed.filter((e) => !e.sql.includes('inventory_slot_layout'));
    expect(bag.map((e) => e.params)).toEqual([[9, 1, 2], [9, 1, 5]]);
    expect(executed.filter((e) => e.sql.includes('inventory_slot_layout')).map((e) => e.params)).toEqual([
      ['character', 9, 0, 0, 1, 2], // HOTROW: erster freier Slot 0 (Schnelltasten 4–6)
      ['character', 9, 0, 0, 1, 5],
    ]);
    expect(bag[0]!.sql).toBe('INSERT INTO `character_inventory` (`character_id`, `item_ID`, `amount`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `amount` = VALUES(`amount`)');
  });
});

describe('Speicherung – Leeren zwischen Änderungen', () => {
  it('Änderung → Leeren → Hinzufügen: der neue Stand überlebt das Leeren', async () => {
    const inv = mkInv(11);
    inv.addItem(1, 2);
    inv.removeItems();
    inv.addItem(1, 4);
    await inv.flush();
    expect(executed.filter((e) => !e.sql.includes('inventory_slot_layout')).map((e) => [e.sql.split(' ')[0], ...e.params])).toEqual([
      ['INSERT', 11, 1, 4],
      ['DELETE', 11],
      ['INSERT', 11, 1, 4],
    ]);
  });
});
