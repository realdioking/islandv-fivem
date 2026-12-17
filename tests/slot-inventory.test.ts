import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Row, SqlParam } from '../src/server/core/db';

/** SLOTINV Phase 1 (docs/specs/SLOTINV-slot-inventar.md): Slot-Anordnung, Speicherung, Durchsetzen der Limits */
Object.assign(globalThis, {
  emitNet: () => undefined,
  GetPlayerPed: () => 1,
  GetPlayerName: () => 'X',
  Player: () => ({ state: { set: () => undefined } }),
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let layoutRows: Row[] = [];
let pocketRows: Row[] = [];
const fakeDb: import('../src/server/core/db').Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `inventory_slot_layout`')) return layoutRows as T[];
    if (sql.includes('FROM `character_inventory`')) return pocketRows as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};

let L: typeof import('../src/server/inventory/slot-layout');
let settings: typeof import('../src/server/core/server-settings');
let mkInv: (charId?: number) => import('../src/server/inventory/character-inventory').CharacterInventory;
const layout = (limit: number, reserved: number[] = []) => new L.SlotLayout({ limit: () => limit, reserved });
const view = (l: import('../src/server/inventory/slot-layout').SlotLayout) => l.stacks().map(([s, st]) => [s, st.itemId, st.amount]);
const enforce = (on: boolean) => settings.setSetting(fakeDb, 'inventory.slotsEnforced', on, 1);

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  L = await import('../src/server/inventory/slot-layout');
  settings = await import('../src/server/core/server-settings');
  const catalog = await import('../src/server/inventory/catalog');
  catalog.setItemCatalog([
    { itemID: 1, name: 'Verband', weight: 0.1 },
    { itemID: 2, name: 'Stein', weight: 0.1 },
    { itemID: 3, name: 'Feder', weight: 0 },
    { itemID: 10, name: 'Weste', weight: 0.1 },
    { itemID: 23, weight: 0.1 },
    { itemID: 375, name: 'Beweis', weight: 0 },
  ]);
  const { CharacterInventory } = await import('../src/server/inventory/character-inventory');
  const { players } = await import('../src/server/core/player');
  mkInv = (charId = 5) => new CharacterInventory(players.get(1), charId);
});
beforeEach(async () => {
  executed.length = 0;
  layoutRows = [];
  pocketRows = [];
  await enforce(false);
});

describe('SlotLayout – Abgleich mit dem Behälter', () => {
  it('Zugang: auf vorhandenen Stapel, sonst erster freier Slot; Abgang vom höchsten Slot', () => {
    const l = layout(4);
    l.sync(1, 3);
    l.sync(2, 5);
    l.sync(1, 7);
    expect(view(l)).toEqual([[0, 1, 7], [1, 2, 5]]);
    l.sync(1, 2);
    expect(view(l)).toEqual([[0, 1, 2], [1, 2, 5]]);
    l.sync(2, 0);
    expect(view(l)).toEqual([[0, 1, 2]]);
  });
  it('Schnelltasten-Slots (reserved, HOTROW: Tasche 4–6) werden nur belegt, wenn sonst nichts frei ist', () => {
    const l = layout(8, [4, 5, 6]);
    for (let id = 1; id <= 6; id++) l.sync(id, 1);
    expect(view(l)).toEqual([[0, 1, 1], [1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 6, 1], [7, 5, 1]]);
  });
  it('voll → Überlauf-Slot hinter dem Limit, nichts geht verloren; frei werdender Slot holt den Überlauf nach', () => {
    const l = layout(2);
    l.sync(1, 1);
    l.sync(2, 1);
    l.sync(3, 4);
    expect(view(l)).toEqual([[0, 1, 1], [1, 2, 1], [2, 3, 4]]);
    expect(l.overflowSlots()).toEqual([2]);
    expect(l.fits(3)).toBe(false);
    l.sync(1, 0);
    expect(view(l)).toEqual([[0, 3, 4], [1, 2, 1]]);
    expect(l.overflowSlots()).toEqual([]);
  });
  it('Limit sinkt → Stapel dahinter werden Überlauf; Abgang nimmt zuerst aus dem Überlauf', () => {
    let lim = 3;
    const l = new L.SlotLayout({ limit: () => lim });
    l.sync(1, 2);
    l.sync(2, 2);
    l.sync(3, 2);
    lim = 2;
    expect(l.overflowSlots()).toEqual([2]);
    l.sync(3, 1);
    expect(view(l)).toEqual([[0, 1, 2], [1, 2, 2], [2, 3, 1]]);
  });
  it('Beweismittel 375: je Stück ein Slot, kein Zusammenführen', () => {
    const l = layout(5);
    l.sync(375, 3);
    expect(view(l)).toEqual([[0, 375, 1], [1, 375, 1], [2, 375, 1]]);
    expect(l.move(0, 1, 1)).toBe('notStackable');
    expect(l.fits(375, 2)).toBe(true);
    expect(l.fits(375, 3)).toBe(false);
  });
  it('syncAll: entfernt fremde Stapel, gleicht Mengen an (die Mengen gelten)', () => {
    const l = layout(5);
    l.loadRow(0, 1, 9);
    l.loadRow(3, 2, 1);
    l.loadRow(4, 7, 2);
    l.syncAll([
      [1, 4],
      [2, 1],
      [3, 2],
    ]);
    expect(view(l)).toEqual([[0, 1, 4], [1, 3, 2], [3, 2, 1]]);
  });
  it('loadRow verwirft ungültige und doppelte Zeilen', () => {
    const l = layout(5);
    expect(l.loadRow(Number.NaN, 1, 1)).toBe(false);
    expect(l.loadRow(0, 1, 0)).toBe(false);
    expect(l.loadRow(0, 1, 2)).toBe(true);
    expect(l.loadRow(0, 2, 2)).toBe(false);
  });
});

describe('SlotLayout – verschieben, teilen, zusammenführen, tauschen', () => {
  it('alle vier Fälle; Mengen bleiben gleich', () => {
    const l = layout(5);
    l.sync(1, 10);
    l.sync(2, 4);
    expect(l.move(0, 3, 10)).toBe('ok'); // verschieben
    expect(view(l)).toEqual([[1, 2, 4], [3, 1, 10]]);
    expect(l.move(3, 4, 4)).toBe('ok'); // teilen
    expect(view(l)).toEqual([[1, 2, 4], [3, 1, 6], [4, 1, 4]]);
    expect(l.move(4, 3, 4)).toBe('ok'); // zusammenführen
    expect(view(l)).toEqual([[1, 2, 4], [3, 1, 10]]);
    expect(l.move(1, 3, 4)).toBe('ok'); // tauschen (ganzer Stapel)
    expect(view(l)).toEqual([[1, 1, 10], [3, 2, 4]]);
    expect(l.totalOf(1)).toBe(10);
    expect(l.totalOf(2)).toBe(4);
  });
  it('ungültig: Teilmenge auf fremdes Item, leere Quelle, Ziel außerhalb, zu viel, gleich', () => {
    const l = layout(3);
    l.sync(1, 5);
    l.sync(2, 1);
    expect(l.move(0, 1, 2)).toBe('occupied');
    expect(l.move(2, 0, 1)).toBe('empty');
    expect(l.move(0, 3, 1)).toBe('invalid');
    expect(l.move(0, 2, 6)).toBe('invalid');
    expect(l.move(0, 0, 1)).toBe('invalid');
    expect(l.move(0, 2, 0)).toBe('invalid');
  });
  it('gezielt: takeAt/putAt vor der Behälteränderung → Abgleich ändert nichts mehr', () => {
    const l = layout(5);
    l.sync(1, 5);
    l.move(0, 2, 2);
    expect(l.takeAt(2, 2)).toBe(2);
    l.sync(1, 3);
    expect(view(l)).toEqual([[0, 1, 3]]);
    expect(l.putAt(4, 1, 2)).toBe(true);
    l.sync(1, 5);
    expect(view(l)).toEqual([[0, 1, 3], [4, 1, 2]]);
    expect(l.putAt(4, 2, 1)).toBe(false);
    expect(l.putAt(9, 2, 1)).toBe(false);
  });
});

describe('SlotLayout – Slot-Hinweise (Phase 2)', () => {
  it('Abgang aus dem Hinweis-Slot, Zugang in den Hinweis-Slot; danach wieder Standard', () => {
    const l = layout(6);
    l.sync(1, 2);
    l.move(0, 4, 1); // 0:1, 4:1
    l.setHints(0, null);
    l.sync(1, 1);
    expect(view(l)).toEqual([[4, 1, 1]]);
    l.clearHints();
    l.setHints(null, 5);
    l.sync(2, 3);
    expect(view(l)).toEqual([[4, 1, 1], [5, 2, 3]]);
    l.setHints(null, 5); // belegt mit anderem Item → normaler Platz
    l.sync(3, 1);
    expect(view(l)).toEqual([[0, 3, 1], [4, 1, 1], [5, 2, 3]]);
    l.clearHints();
    l.sync(2, 4); // ohne Hinweis auf den vorhandenen Stapel
    expect(view(l)).toEqual([[0, 3, 1], [4, 1, 1], [5, 2, 4]]);
  });
  it('nicht stapelbar: nur ein Stück in den Hinweis-Slot, Rest normal; Hinweis außerhalb des Limits wird ignoriert', () => {
    const l = layout(4);
    l.setHints(null, 3);
    l.sync(375, 2);
    expect(view(l)).toEqual([[0, 375, 1], [3, 375, 1]]);
    l.setHints(null, 9);
    l.sync(1, 1);
    expect(view(l)).toEqual([[0, 375, 1], [1, 1, 1], [3, 375, 1]]);
  });
});

describe('Charakter-Inventar mit Slots', () => {
  it('Tasche: 25 Slots, +5 je Stufe der Gewichts-Tasche; Startbelegung Weste auf „.“, Verband auf „,“', async () => {
    pocketRows = [
      { id: 2, n: 1 },
      { id: 1, n: 2 },
      { id: 10, n: 1 },
      { id: 23, n: 1 },
    ];
    const inv = mkInv(40);
    await inv.load(fakeDb);
    expect(inv.getPocketSlots()).toBe(30);
    // HOTROW 17.12.2026: Schnelltasten „.“ = Slot 4, „,“ = Slot 5 (Reihe 2)
    expect(view(inv.items.slotLayout).filter(([s]) => s === 4 || s === 5)).toEqual([
      [4, 10, 1],
      [5, 1, 2],
    ]);
    await inv.flush();
    expect(executed.some((e) => e.sql.includes('INSERT INTO `inventory_slot_layout`') && e.params[0] === 'character' && e.params[1] === 40)).toBe(true);
  });
  it('gespeicherte Anordnung wird übernommen (keine Startbelegung über gespeicherte Plätze)', async () => {
    pocketRows = [
      { id: 1, n: 2 },
      { id: 10, n: 1 },
    ];
    layoutRows = [
      { slot: 7, item_id: 1, amount: 2 },
      { slot: 4, item_id: 10, amount: 1 },
    ];
    const inv = mkInv(41);
    await inv.load(fakeDb);
    expect(view(inv.items.slotLayout)).toEqual([
      [4, 10, 1],
      [7, 1, 2],
    ]);
  });
  it('Limit nur bei inventory.slotsEnforced: dann lehnen canAddItem/hasInventorySpace/getItemLimit ab', async () => {
    const inv = mkInv(42);
    for (let i = 0; i < 25; i++) inv.items.load(1000 + i, 1);
    inv.items.slotLayout.syncAll(inv.items.list());
    expect(inv.canAddItem(3, 1)).toBe(true); // aus: nur Gewicht
    await enforce(true);
    expect(inv.canAddItem(3, 1)).toBe(false);
    expect(inv.hasInventorySpace(1, 3, 1)).toBe(false);
    expect(inv.getItemLimit(1, 3)).toBe(0);
    expect(inv.addItemSelfSelect(3, 1)).toBe(null);
    inv.items.take(1000, 1);
    expect(inv.canAddItem(3, 1)).toBe(true);
    expect(inv.getItemLimit(1, 375)).toBe(1); // nicht stapelbar: je Stück ein Slot
  });
  it('Tausch-Simulation kopiert die Anordnung ohne zu speichern', async () => {
    const inv = mkInv(43);
    inv.addItem(1, 2);
    await inv.flush();
    executed.length = 0;
    const sim = inv.simulate();
    sim.items.add(2, 1);
    expect(view(sim.items.layout!)).toEqual([[0, 1, 2], [1, 2, 1]]);
    expect(view(inv.items.slotLayout)).toEqual([[0, 1, 2]]);
    await inv.flush();
    expect(executed.filter((e) => e.params[1] === 43)).toEqual([]); // nur dieses Inventar (andere Tests schreiben ggf. nach)
  });
  it('Leeren löscht die Anordnung (Delete je Slot)', async () => {
    const inv = mkInv(44);
    inv.addItem(1, 2);
    inv.removeItems();
    await inv.flush();
    const layoutOps = executed.filter((e) => e.sql.includes('inventory_slot_layout')).map((e) => e.sql.split(' ')[0]);
    expect(layoutOps.at(-1)).toBe('DELETE');
    expect(inv.items.slotLayout.stacks()).toEqual([]);
  });
});

describe('Migration V101', () => {
  it('legt nur die neue Tabelle an (rein additiv), Primärschlüssel je Behälter und Slot', async () => {
    const { SLOT_LAYOUT_MIGRATIONS, SLOT_LAYOUT_TABLE_SQL } = await import('../src/server/migrations/v101-slot-layout');
    expect(SLOT_LAYOUT_MIGRATIONS.map((m) => m.version)).toEqual([101]);
    expect(SLOT_LAYOUT_TABLE_SQL).toMatch(/^CREATE TABLE IF NOT EXISTS `inventory_slot_layout`/);
    expect(SLOT_LAYOUT_TABLE_SQL).toContain('PRIMARY KEY (`bag_kind`, `owner_id`, `sub_id`, `slot`)');
    expect(SLOT_LAYOUT_MIGRATIONS[0]!.backupFirst).toBeFalsy();
  });
});
