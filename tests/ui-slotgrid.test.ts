import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * SLOTINV Phase 3 (15.12.2026) – Slot-Raster im Inventar ohne Browser geprüft: Zellen aus der Server-Anordnung
 * (SlotGrid.vue) und die Bedienabläufe in Inventory.vue (Ziehen, Teilen, Wegwerfen, Benutzen → richtige Events mit
 * Server-Inventarnummern). Ersetzt keine Sichtprüfung im Spiel.
 */
const dir = mkdtempSync(join(tmpdir(), 'slotgrid-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function loadVue(path: string, name: string): Promise<Record<string, any>> {
  const src = readFileSync(path, 'utf8');
  let script = src.slice(src.indexOf('<script>') + 8, src.indexOf('</script>'));
  script = script.replace(/^\s*import .*$/gm, '').replace(/^\s*components: \{[^}]*\},\s*$/m, '').replace('Windows.register(', '(');
  const file = join(dir, name + '.mjs');
  writeFileSync(file, script);
  return import(pathToFileURL(file).href);
}

const triggers: unknown[][] = [];
beforeEach(() => {
  triggers.length = 0;
  (globalThis as any).mp = { trigger: (...a: unknown[]) => triggers.push(a) };
});

const ITEMS = [
  { id: 1, name: 'Brot', image: 'b.png', weight: 0.5, amount: 7, usable: true },
  { id: 2, name: 'Seil', image: 's.png', weight: 1, amount: 1, usable: false },
];

describe('SlotGrid: Zellen aus der Anordnung', () => {
  it('Limit-Slots, Schnelltasten . , -, Überlauf dahinter, Itemdaten und Tooltip', async () => {
    const { buildCells } = await loadVue('ui/src/components/window/inventory/SlotGrid.vue', 'grid');
    const cells = buildCells({ limit: 4, quick: 3, stacks: [[0, 1, 3], [3, 1, 4], [5, 2, 1]] }, ITEMS);
    expect(cells.map((c: any) => c.slot)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(cells.slice(0, 3).map((c: any) => c.key)).toEqual(['.', ',', '-']);
    expect(cells[3].quick).toBe(false);
    expect(cells.filter((c: any) => c.overflow).map((c: any) => c.slot)).toEqual([4, 5]);
    expect(cells[0].stack).toEqual({ itemId: 1, amount: 3 });
    expect(cells[0].item.image).toBe('b.png');
    expect(cells[0].title).toContain('Brot – 3x, 1.50 kg');
    expect(cells[0].title).toContain('Schnelltaste „.“');
    expect(cells[5].title).toContain('Überlauf');
    expect(cells[1].stack).toBeNull();
  });
  it('HOTROW 17.12.2026: Schnelltasten ab quickFrom (Tasche: Slots 4–6 = Reihe 2), 4 Spalten', async () => {
    const { buildCells } = await loadVue('ui/src/components/window/inventory/SlotGrid.vue', 'grid');
    const cells = buildCells({ limit: 8, quick: 3, quickFrom: 4, columns: 4, stacks: [[4, 1, 2]] }, ITEMS);
    expect(cells.filter((c: any) => c.quick).map((c: any) => [c.slot, c.key])).toEqual([[4, '.'], [5, ','], [6, '-']]);
    expect(cells[4].title).toContain('Schnelltaste „.“');
    expect(cells[0].quick).toBe(false);
    expect(cells[7].quick).toBe(false);
    const css = readFileSync(new URL('../ui/src/style/inventory_slots.css', import.meta.url), 'utf8');
    expect(css).toContain('grid-template-columns: repeat(4, 1fr);');
  });
  it('Beweismittel 375: jedes Feld bekommt seinen eigenen Beweistext', async () => {
    const { buildCells } = await loadVue('ui/src/components/window/inventory/SlotGrid.vue', 'grid2');
    const ev = [
      { id: 375, name: 'Hülse', image: 'h.png', weight: 0.01, amount: 1, ammoEvidence: 'A' },
      { id: 375, name: 'Hülse', image: 'h.png', weight: 0.01, amount: 1, ammoEvidence: 'B' },
    ];
    const cells = buildCells({ limit: 5, quick: 0, stacks: [[1, 375, 1], [2, 375, 1]] }, ev);
    expect(cells[1].title).toContain('A');
    expect(cells[2].title).toContain('B');
  });
});

function inventoryVm(C: Record<string, any>, data: Record<string, unknown>): Record<string, any> {
  const base = { inventoryItems: ITEMS, ownInventory: true, giveItem: false, type: 0, maxInventoryWeight: 20, ...data };
  const vm: Record<string, any> = { ...C.data.call({ data: JSON.stringify(base) }), dismiss: () => undefined };
  for (const [k, f] of Object.entries(C.methods as Record<string, (...a: unknown[]) => unknown>)) vm[k] = f.bind(vm);
  vm.close = () => { vm.closed = true; };
  return vm;
}

const layouts = {
  inventory: { limit: 25, quick: 3, quickFrom: 4, columns: 4, stacks: [[0, 1, 7], [1, 2, 1]] },
  backpack: { limit: 20, quick: 0, stacks: [] },
  storage: { limit: 30, quick: 0, stacks: [[0, 1, 2]] },
  working: { limit: 40, quick: 0, stacks: [] },
};

describe('Inventory.vue: Slot-Bedienung', () => {
  it('Ziehen im selben Behälter → inventory_moveSlot sofort mit ganzer Menge', async () => {
    const C = (await loadVue('ui/src/components/window/Inventory.vue', 'inv1')).default;
    const vm = inventoryVm(C, { slotLayouts: layouts });
    vm.slotMouseDown({ panel: 0, slot: 3, itemId: 1, amount: 7, item: ITEMS[0] }, { shiftKey: false });
    vm.slotHover(0, 0);
    vm.mouseUp({});
    expect(triggers).toEqual([['inventory_moveSlot', 0, 3, 0, 0, 7, 0]]);
    expect(vm.dragSlot).toBeNull();
    expect(vm.dragItem).toBe(false);
  });
  it('Umschalt+Ziehen → Mengen-Dialog (Hälfte), Bestätigen sendet die Menge', async () => {
    const C = (await loadVue('ui/src/components/window/Inventory.vue', 'inv2')).default;
    const vm = inventoryVm(C, { slotLayouts: layouts });
    vm.slotMouseDown({ panel: 0, slot: 3, itemId: 1, amount: 7, item: ITEMS[0] }, { shiftKey: true });
    vm.slotHover(0, 10);
    vm.mouseUp({});
    expect(triggers).toEqual([]);
    expect(vm.itemmove).toBe(true);
    expect(vm.amount).toBe(3);
    vm.amount = '2';
    vm.setAmount();
    expect(triggers).toEqual([['inventory_moveSlot', 0, 3, 0, 10, 2, 0]]);
  });
  it('in ein anderes Panel → Menge nach freiem Gewicht; Lager-Panel als Spind (14), Labor-Panel als 11', async () => {
    const C = (await loadVue('ui/src/components/window/Inventory.vue', 'inv3')).default;
    const vm = inventoryVm(C, { slotLayouts: layouts, storageInv: true, spindInv: 14, storageMax: 1, type: -1, storageItems: [] });
    vm.storageWeight = 0;
    vm.slotMouseDown({ panel: 0, slot: 3, itemId: 1, amount: 7, item: ITEMS[0] }, {});
    vm.slotHover(8, 5);
    vm.mouseUp({});
    expect(vm.itemmove).toBe(true);
    expect(vm.amount).toBe(2); // 1 kg frei / 0,5 kg
    vm.setAmount();
    expect(triggers).toEqual([['inventory_moveSlot', 0, 3, 14, 5, 2, -1]]);

    const lab = inventoryVm(C, { slotLayouts: { inventory: layouts.inventory, labWorking: layouts.working }, workingName: 'Labor', workingInv: true, workingItems: [] });
    lab.slotMouseDown({ panel: 9, slot: 0, itemId: 2, amount: 1, item: ITEMS[1] }, {});
    lab.slotHover(0, 6);
    lab.mouseUp({});
    lab.setAmount();
    expect(triggers[1]).toEqual(['inventory_moveSlot', 11, 0, 0, 6, 1, 0]);
  });
  it('Abbruch des Mengen-Dialogs und Loslassen auf dem eigenen Slot senden nichts', async () => {
    const C = (await loadVue('ui/src/components/window/Inventory.vue', 'inv4')).default;
    const vm = inventoryVm(C, { slotLayouts: layouts });
    vm.slotMouseDown({ panel: 0, slot: 3, itemId: 1, amount: 7, item: ITEMS[0] }, {});
    vm.slotHover(0, 3);
    vm.mouseUp({});
    vm.slotMouseDown({ panel: 0, slot: 3, itemId: 1, amount: 7, item: ITEMS[0] }, {});
    vm.slotHover(1, 0);
    vm.mouseUp({});
    vm.closeAmount();
    expect(triggers).toEqual([]);
    expect(vm.dragSlot).toBeNull();
  });
  it('Ziehen auf „Wegwerfen“ → Mengen-Dialog → inventory_dropSlot aus genau diesem Slot', async () => {
    const C = (await loadVue('ui/src/components/window/Inventory.vue', 'inv5')).default;
    const vm = inventoryVm(C, { slotLayouts: layouts });
    vm.slotMouseDown({ panel: 0, slot: 4, itemId: 2, amount: 1, item: ITEMS[1] }, {});
    vm.hoverSlot = { trash: true };
    vm.mouseUp({});
    expect(vm.throwawayState).toBe(true);
    vm.throwawayAmount = 1;
    vm.sendThrowaway();
    expect(triggers).toEqual([['inventory_dropSlot', 0, 4, 1, 0]]);
    expect(vm.throwSlot).toBeNull();
  });
  it('Rechtsklick: Teilen in den ersten freien Slot (Schnelltasten zuletzt), Benutzen nur Tasche + benutzbar', async () => {
    const C = (await loadVue('ui/src/components/window/Inventory.vue', 'inv6')).default;
    const vm = inventoryVm(C, { slotLayouts: layouts });
    const m = { panel: 0, slot: 0, itemId: 1, amount: 7, item: ITEMS[0] }; // HOTROW: Schnelltasten 4–6
    vm.slotMenuOpen(m, { clientX: 1, clientY: 2 });
    expect(vm.canSplitSlot(vm.slotMenu)).toBe(true);
    expect(vm.canUseSlot(vm.slotMenu)).toBe(true);
    expect(vm.canUseSlot({ ...m, panel: 1 })).toBe(false);
    expect(vm.canUseSlot({ panel: 0, slot: 1, itemId: 2, amount: 1, item: ITEMS[1] })).toBe(false);
    vm.slotSplit(vm.slotMenu);
    expect(vm.amount).toBe(3);
    vm.setAmount();
    expect(triggers).toEqual([['inventory_moveSlot', 0, 0, 0, 2, 3, 0]]); // erster freier Slot außerhalb 4–6
    vm.slotUse(m);
    expect(triggers[1]).toEqual(['inventory_useSlot', 0, 0]);
    expect(vm.closed).toBe(true);
  });
  it('fremdes Inventar: nur lesend, Wegwerfen über den bisherigen Weg (inventory_dropItem_other)', async () => {
    const C = (await loadVue('ui/src/components/window/Inventory.vue', 'inv7')).default;
    const vm = inventoryVm(C, { slotLayouts: { inventory: layouts.inventory }, ownInventory: false, accID: 42 });
    expect(vm.slotReadOnly()).toBe(true);
    vm.slotMouseDown({ panel: 0, slot: 3, itemId: 1, amount: 7, item: ITEMS[0] }, {});
    expect(vm.dragSlot).toBeNull();
    vm.slotThrow({ panel: 0, slot: 3, itemId: 1, amount: 7, item: ITEMS[0] });
    expect(triggers).toEqual([['inventory_dropItem_other', 1, 0, 42]]);
  });
  it('ohne Server-Anordnung bleibt die Liste (slotLayoutFor → null)', async () => {
    const C = (await loadVue('ui/src/components/window/Inventory.vue', 'inv8')).default;
    const vm = inventoryVm(C, {});
    expect(vm.slotLayoutFor('inventory')).toBeNull();
  });
});

describe('Inventory.vue: Lager ohne Anordnung als Raster (Phase 5)', () => {
  const data = { slotLayouts: layouts, labItems: [ITEMS[1]], lootItems: [ITEMS[0]], lab: true, labMaxWeight: 100 };
  it('listGridLayout: Listenreihenfolge, mindestens zwei Reihen, ohne Slot-Grenze; null ohne Liste', async () => {
    const M = await loadVue('ui/src/components/window/Inventory.vue', 'inv9');
    // HOTROW 17.12.2026: 4 Slots je Reihe, mindestens zwei Reihen
    expect(M.listGridLayout([ITEMS[0], ITEMS[1]])).toEqual({ limit: 8, quick: 0, quickFrom: 0, columns: 4, stacks: [[0, 1, 7], [1, 2, 1]], list: true });
    expect(M.listGridLayout(new Array(11).fill(ITEMS[1])).limit).toBe(12);
    expect(M.listGridLayout(null)).toBeNull();
    const { buildCells } = await loadVue('ui/src/components/window/inventory/SlotGrid.vue', 'grid3');
    const cells = buildCells({ limit: 10, quick: 0, stacks: [[0, 1, 7]], list: true }, ITEMS);
    expect(cells.some((c: any) => c.overflow)).toBe(false);
  });
  it('Slot aus der Tasche ins Labor-Raster → bisheriger Weg inventory_moveItem', async () => {
    const C = (await loadVue('ui/src/components/window/Inventory.vue', 'inv10')).default;
    const vm = inventoryVm(C, data);
    vm.slotMouseDown({ panel: 0, slot: 4, itemId: 2, amount: 1, item: ITEMS[1] }, {});
    vm.slotHover(4, 3);
    vm.mouseUp({});
    expect(vm.itemmove).toBe(true);
    expect(vm.dragSlot).toBeNull();
    vm.amount = 1;
    vm.setAmount();
    expect(triggers).toEqual([['inventory_moveItem', 0, 4, 2, 1, 0]]);
  });
  it('aus dem Loot-Raster ziehen: bisheriger Weg; Wegwerfen nur bei Labor/Humanlabor/Staatsbank', async () => {
    const C = (await loadVue('ui/src/components/window/Inventory.vue', 'inv11')).default;
    const vm = inventoryVm(C, data);
    vm.slotHover(16, 0);
    vm.slotMouseDown({ panel: 16, slot: 0, itemId: 1, amount: 7, item: ITEMS[0] }, {});
    expect([vm.dragItem, vm.dragSlot]).toEqual([true, null]);
    vm.slotHover(0, 6);
    vm.mouseUp({});
    vm.amount = 7;
    vm.setAmount();
    expect(triggers).toEqual([['inventory_moveItem', 16, 0, 1, 7, 0]]);
    expect(vm.canThrowSlot({ panel: 16, slot: 0 })).toBe(false);
    expect(vm.canThrowSlot({ panel: 4, slot: 0 })).toBe(true);
    expect(vm.canThrowSlot({ panel: 0, slot: 3 })).toBe(true);
    expect(vm.canSplitSlot({ panel: 4, slot: 0, amount: 5, itemId: 2 })).toBe(false);
    vm.slotThrow({ panel: 4, slot: 0, itemId: 2, amount: 1, item: ITEMS[1] });
    expect(vm.throwSlot).toBeNull();
    vm.throwawayAmount = 1;
    vm.sendThrowaway();
    expect(triggers[1]).toEqual(['inventory_dropItem', 2, 1, 4, 0]);
  });
});

describe('ICONS 15.12.2026: SVG-Set für alle Items', () => {
  it('Pfad: PNG aus der Datenbank → gleichnamige SVG; leer → blank', async () => {
    // @ts-expect-error – UI-Modul ohne Typen (Vue-2-Oberfläche, reines JS)
    const { itemIconPath, useIconTheme } = (await import('../ui/src/components/window/inventory/item-icon.js')) as {
      itemIconPath: (i: string) => string;
      useIconTheme: (t: { areas: { items: string } }) => void;
    };
    // ICONALT 19.12.2026: das eigene SVG-Set ist der Stil „Neu“; „Alt“ zeigt Original bzw. alten Stil (ui-item-icons.test.ts)
    useIconTheme({ areas: { items: 'new' } });
    expect(itemIconPath('eat/burger.png')).toBe('icons/items/eat/burger.svg');
    expect(itemIconPath('valuables/ring.svg')).toBe('icons/items/valuables/ring.svg');
    expect(itemIconPath('')).toBe('icons/items/blank.svg');
    useIconTheme({ areas: { items: 'old' } });
    expect(itemIconPath('eat/burger.png')).toBe('icons/items/eat/burger.png');
    expect(itemIconPath('valuables/ring.svg')).toBe('icons/items-alt/valuables/ring.svg');
  });
  it('zu jeder PNG gibt es eine SVG ohne Skript/Bild/Text, viewBox 64', async () => {
    const { readdirSync, statSync, existsSync, readFileSync: rd } = await import('node:fs');
    const base = join(process.cwd(), 'ui/public/icons/items');
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
    const files = walk(base);
    // auf dem Server liegen die PNGs nicht im Repository – dann prüfen wir nur die SVGs
    for (const png of files.filter((f) => f.endsWith('.png'))) expect(existsSync(png.replace(/\.png$/, '.svg')), png).toBe(true);
    const svgs = files.filter((f) => f.endsWith('.svg'));
    expect(svgs.length).toBeGreaterThan(300);
    for (const f of svgs) {
      const s = rd(f, 'utf8');
      expect(s, f).toContain('viewBox="0 0 64 64"');
      expect(/<script|<image|<text|href=|<foreignObject/.test(s), f).toBe(false);
    }
  });
});
