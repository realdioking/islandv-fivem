import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** ECO-03 Teil 2 – Öffnen, Ablegen, Geben, Verschieben mit nachgebildeten FiveM-Globals. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<string, number[]>();
const shared = new Map<string, Map<string, unknown>>();
let ping = 30;
/** Fake-Uhr je Test eine Minute weiter, damit das Event-Ratenlimit nicht greift */
let clock = Date.now();
const armour = new Map<number, number>();

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: () => 'Anzeige',
  GetPlayerPing: () => ping,
  GetEntityHealth: () => 200,
  GetPedArmour: (ped: number) => armour.get(ped) ?? 0,
  SetPedArmour: (ped: number, v: number) => armour.set(ped, v),
  GetVehiclePedIsIn: () => 0,
  GetEntityCoords: (ped: number) => coords.get(String(ped)) ?? [0, 0, 0],
  GetPlayerRoutingBucket: () => 0,
  Player: (src: string) => {
    if (!shared.has(String(src))) shared.set(String(src), new Map());
    const m = shared.get(String(src))!;
    return { state: { set: (k: string, v: unknown) => m.set(k, v) } };
  },
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [] as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 7 };
  },
};

type Ch = import('../src/server/character/character').Character;
let a: Ch;
let b: Ch;
let containers: typeof import('../src/server/inventory/containers');

async function fire(src: number, name: string, ...args: unknown[]): Promise<void> {
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
  await new Promise((r) => setTimeout(r, 0));
}
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { text: string });
const lastData = (src: number) => JSON.parse(String(to(src, 'inventory_setData').at(-1)!.args[0]));

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 1, name: 'Brot', weight: 0.5, usable: true, image: 'brot.png' },
    { itemID: 2, name: 'Stein', weight: 4 },
    { itemID: 22, name: 'Funkgerät', weight: 0.2 },
    { itemID: 25, name: 'Tasche', weight: 1 },
    { itemID: 238, name: 'Rucksack', weight: 2 },
    { itemID: 375, name: 'Munition', weight: 0.1 },
    { itemID: 365, name: 'Beamten-Verbandskasten', type_id: 5 },
    { itemID: 10, name: 'Weste', type_id: 5 },
    { itemID: 201, name: 'PD Weste', type_id: 5 },
    { itemID: 57, name: 'Joint', type_id: 5 },
    { itemID: 275, name: 'Zigaretten', type_id: 5 },
    { itemID: 276, name: 'Feuerzeug' },
    { itemID: 30, name: 'Burger', weight: 0.3, type_id: 1, value_one: '40' },
    { itemID: 31, name: 'Bier', weight: 0.5, type_id: 2, value_one: '10', value_two: '1,5' },
    { itemID: 32, name: 'Wasser', weight: 0.5, type_id: 2, value_one: 'x', value_two: ' ' },
  ]);
  containers = await import('../src/server/inventory/containers');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  (await import('../src/server/inventory')).registerInventory();
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = 'Acc' + src;
    p.data.set('adminlevel', 0);
    coords.set(String(src), [0, 0, 0]);
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 'Anna');
  b = mk(2, 'Ben');
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  ping = 30;
  for (const c of [a, b]) {
    c.inv.removeItems();
    c.inv.removeBackpackItems();
    c.itemUse = false;
  }
  coords.set('1', [0, 0, 0]);
  coords.set('2', [1, 0, 0]);
  containers.clearContainers();
});

describe('Öffnen und Aktualisieren', () => {
  it('I öffnet das Inventar mit den Feldern des Bestands', async () => {
    a.inv.addItem(1, 3);
    a.moneyHand = 250;
    await fire(1, 'press_i');
    const show = to(1, 'window_show').at(-1)!;
    expect(show.args[0]).toBe('Inventory');
    const data = JSON.parse(String(show.args[1]));
    expect(data.inventoryItems).toEqual([{ id: 1, image: 'brot.png', name: 'Brot', weight: 0.5, amount: 3, usable: true }]);
    expect(data).toMatchObject({ maxInventoryWeight: 10, backpack: false, backpackItems: null, trunk: false, trunkItems: null, camperItems: [], money: 250, type: -1, ownInventory: true, accID: -1, giveItem: false, lootInv: false, lootItems: [] });
    expect(to(1, 'mouse_set').at(-1)!.args).toEqual([true]);
  });

  it('Aktualisieren (refreshInventory): ohne Beute in der Nähe kein Beute-Fenster (LOOTOPEN: Beute in der Nähe bleibt sichtbar), nicht bei hohem Ping oder Item-Benutzung', async () => {
    await fire(1, 'inventory_requestData');
    expect(lastData(1)).toMatchObject({ lootInv: false });
    emitted.length = 0;
    ping = 200;
    await fire(1, 'inventory_requestData');
    ping = 30;
    a.itemUse = true;
    await fire(1, 'inventory_requestData');
    expect(to(1, 'inventory_setData')).toHaveLength(0);
  });

  it('Item 375 erscheint je Stück mit Beweistext', async () => {
    a.inv.addItem(375, 2);
    await fire(1, 'inventory_requestData');
    const items = lastData(1).inventoryItems;
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ id: 375, amount: 1, ammoEvidence: 'Keine Beweisdaten.' });
  });

  it('Lager-Anbieter füllen ihre Felder; nur bei eigenem Inventar sichtbar', async () => {
    containers.registerContainer({ key: 'trunk', source: 'Test', find: () => ({ items: [[2, 1]], maxWeight: 120, type: 55 }) });
    await fire(1, 'inventory_requestData');
    expect(lastData(1)).toMatchObject({ trunk: true, trunkMaxWeight: 120, type: 55 });
    expect(lastData(1).trunkItems[0]).toMatchObject({ id: 2, amount: 1 });
    // BUG-136/SEC-93: fremdes Inventar nur, solange Durchsuchen erlaubt ist (gefesselt/tot, in Reichweite)
    const before = to(1, 'inventory_setData').length;
    await fire(1, 'inventory_requestData_other', 20);
    expect(to(1, 'inventory_setData')).toHaveLength(before);
    b.cuffed = true;
    await fire(1, 'inventory_requestData_other', 20);
    b.cuffed = false;
    expect(lastData(1)).toMatchObject({ trunk: false, trunkItems: null, trunkMaxWeight: 0, ownInventory: false, accID: 20 });
  });
  it('Gesamtprüfung 13.12.2026: Durchsuchen nur in derselben Dimension', async () => {
    const other = await import('../src/server/inventory/other');
    b.cuffed = true;
    const orig = g.GetPlayerRoutingBucket;
    g.GetPlayerRoutingBucket = (src: string) => (String(src) === '2' ? 1005 : 0);
    try {
      expect(other.canSearch(a, b)).toBe(false);
    } finally {
      g.GetPlayerRoutingBucket = orig;
      b.cuffed = false;
    }
    b.cuffed = true;
    expect(other.canSearch(a, b)).toBe(true);
    b.cuffed = false;
  });
  it('Gesamtprüfung 13.12.2026: Handschuhfach meldet seine Tragkraft (gloveBoxMaxWeight) an die UI', async () => {
    containers.registerContainer({ key: 'gloveBox', source: 'Test', find: () => ({ items: [[2, 1]], maxWeight: 7.5, type: 55 }) });
    await fire(1, 'inventory_requestData');
    expect(lastData(1)).toMatchObject({ gloveBoxInv: true, gloveBoxMaxWeight: 7.5 });
    const vue = (await import('node:fs')).readFileSync('ui/src/components/window/Inventory.vue', 'utf8');
    expect(vue).toContain('playerData.gloveBoxMaxWeight');
    expect(vue).not.toContain('/3kg');
    expect(vue).not.toContain('(3 - this.gloveBoxWeight)');
  });
});

describe('Ablegen', () => {
  it('wirft weg, protokolliert und meldet bei kompletter Menge', async () => {
    a.inv.addItem(1, 3);
    await fire(1, 'inventory_dropItems', 1, 1, 0, 0);
    expect(a.inv.getItemAmount(1)).toBe(2);
    await fire(1, 'inventory_dropItems', 1, 9, 0, 0);
    expect(a.inv.hasItem(1)).toBe(false);
    expect(notes(1).map((n) => n.text)).toEqual(['Du hast den Gegenstand weggeworfen!']);
    expect(executed.filter((e) => e.sql.includes('log_itemdelete')).map((e) => e.params)).toEqual([
      [100, 1, 1, 100, 1],
      [100, 1, 2, 100, 1],
    ]);
  });

  it('Rucksack mit Inhalt nicht ablegbar; ohne Rucksack wird dessen Inhalt geleert', async () => {
    a.inv.addItem(238);
    a.inv.addBackpackItem(1, 1);
    await fire(1, 'inventory_dropItems', 238, 1, 0, 0);
    expect(a.inv.hasItem(238)).toBe(true);
    expect(notes(1).at(-1)!.text).toContain('solange sich noch Gegenstände darin befinden');
  });

  it('Funkgerät wegwerfen schaltet den Funk ab', async () => {
    a.inv.addItem(22, 2);
    await fire(1, 'inventory_dropItems', 22, 1, 0, 0);
    expect(shared.get('1')!.get('funkKanal')).toBe(-1);
    expect(to(1, 'stats_setFunk').at(-1)!.args).toEqual([false]);
  });

  it('Lager anderer Systeme ohne angemeldeten Platz: nichts passiert (SEC-27)', async () => {
    await fire(1, 'inventory_dropItems', 1, 1, 2, 999);
    expect(executed.some((e) => e.sql.includes('log_itemdelete'))).toBe(false);
  });
});

describe('Geben', () => {
  it('gibt an einen Spieler in der Nähe, mit Log und Meldungen', async () => {
    a.inv.addItem(1, 3);
    await fire(1, 'inventory_giveItem', 1, 2, 20);
    expect([a.inv.getItemAmount(1), b.inv.getItemAmount(1)]).toEqual([1, 2]);
    expect(notes(1).at(-1)!.text).toBe('Du hast 2x Brot übergeben!');
    expect(notes(2).at(-1)!.text).toBe('Du hast 2x Brot erhalten!');
    expect(executed.find((e) => e.sql.includes('log_itemsgiven'))!.params).toEqual(['Anna Test', 1, 2, 'Ben Test']);
  });

  it('zu weit weg oder nicht genug: nichts wird übertragen (SEC-28)', async () => {
    a.inv.addItem(1, 1);
    coords.set('2', [50, 0, 0]);
    await fire(1, 'inventory_giveItem', 1, 1, 20);
    expect(notes(1).at(-1)!.text).toBe('Du bist zu weit entfernt!');
    coords.set('2', [1, 0, 0]);
    await fire(1, 'inventory_giveItem', 1, 5, 20);
    expect(b.inv.hasItem(1)).toBe(false);
  });

  it('Empfänger voll → Meldung, Rucksack wird genutzt', async () => {
    a.inv.addItem(2, 2);
    b.inv.addItem(2, 2); // 8 kg
    await fire(1, 'inventory_giveItem', 2, 1, 20);
    expect(notes(1).at(-1)!.text).toBe('Die Person kann nicht so viel tragen!');
    b.inv.addItem(238);
    await fire(1, 'inventory_giveItem', 2, 1, 20);
    expect(b.inv.getBackpackItemAmount(2)).toBe(1);
  });

  it('13.12.2026: Rucksack mit Inhalt lässt sich nicht übergeben (gleiche Sperre wie Ablegen)', async () => {
    a.inv.addItem(238);
    a.inv.addBackpackItem(1, 1);
    await fire(1, 'inventory_giveItem', 238, 1, 20);
    expect(a.inv.hasItem(238)).toBe(true);
    expect(b.inv.hasItem(238)).toBe(false);
    expect(notes(1).at(-1)!.text).toContain('solange sich noch Gegenstände darin befinden');
  });

  it('Gesamtprüfung 13.12.2026: Rucksack landet nie im Rucksack des Empfängers', async () => {
    // Empfänger trägt schon den anderen Rucksack (202): 238 darf nicht ins Hauptinventar und nicht in den Rucksack
    a.inv.addItem(238);
    a.inv.addItem(25); // zweite Tasche, damit die Sperre „letzte Tasche“ nicht greift
    b.inv.addItem(202);
    await fire(1, 'inventory_giveItem', 238, 1, 20);
    expect([a.inv.getItemAmount(238), b.inv.getItemAmount(238), b.inv.getBackpackItemAmount(238)]).toEqual([1, 0, 0]);
    expect(notes(1).at(-1)!.text).toBe('Die Person hat bereits einen anderen Rucksack!');
    // Empfänger mit vollem Hauptinventar, aber Platz im Rucksack: auch dann nicht in den Rucksack
    b.inv.takeItem(202, 1);
    b.inv.addItem(238);
    b.inv.addItem(2, 2); // 8 kg
    b.inv.addItem(1, 8);
    const before = b.inv.getItemAmount(238);
    await fire(1, 'inventory_giveItem', 238, 1, 20);
    expect([a.inv.getItemAmount(238), b.inv.getItemAmount(238), b.inv.getBackpackItemAmount(238)]).toEqual([1, before, 0]);
    expect(notes(1).at(-1)!.text).toBe('Die Person kann nicht so viel tragen!');
  });

  it('während einer Item-Benutzung: Dupe-Meldung ans Team statt Übergabe', async () => {
    a.inv.addItem(1, 1);
    a.itemUse = true;
    b.player.data.set('adminlevel', 3);
    await fire(1, 'inventory_giveItem', 1, 1, 20);
    expect(b.inv.hasItem(1)).toBe(false);
    expect(notes(2).at(-1)!.text).toContain('hat versucht');
    b.player.data.set('adminlevel', 0);
  });
});

describe('Verschieben', () => {
  it('Tasche → Rucksack und zurück, ohne Animation, mit Log', async () => {
    a.inv.addItem(238);
    a.inv.addItem(1, 4);
    await fire(1, 'inventory_moveItem', 0, 1, 1, 3, 0);
    expect([a.inv.getItemAmount(1), a.inv.getBackpackItemAmount(1)]).toEqual([1, 3]);
    await fire(1, 'inventory_moveItem', 1, 0, 1, 3, 0);
    expect([a.inv.getItemAmount(1), a.inv.getBackpackItemAmount(1)]).toEqual([4, 0]);
    expect(to(1, 'player_working')).toHaveLength(0);
    expect(executed.filter((e) => e.sql.includes('log_itemmove')).map((e) => e.params)).toEqual([
      [100, 0, 1, 0, 1, 3],
      [100, 1, 0, 0, 1, 3],
    ]);
  });

  it('Gesamtprüfung 13.12.2026: Rucksack lässt sich nicht in sich selbst (in den Rucksack) verschieben', async () => {
    a.inv.addItem(238);
    a.inv.addItem(25); // zweite Tasche, damit die Bestandssperre „letzte Tasche“ nicht greift
    await fire(1, 'inventory_moveItem', 0, 1, 238, 1, 0);
    expect([a.inv.getItemAmount(238), a.inv.getBackpackItemAmount(238)]).toEqual([1, 0]);
    expect(notes(1).at(-1)!.text).toBe('Ein Rucksack passt nicht in einen Rucksack!');
    expect(a.inv.getBackPackSize()).toBe(25);
  });

  it('ohne Rucksack, zu schwer oder zu viel: nichts verschoben', async () => {
    a.inv.addItem(1, 2);
    await fire(1, 'inventory_moveItem', 0, 1, 1, 1, 0);
    expect(notes(1).at(-1)!.text).toBe('Du hast kein Rucksack-Inventar!');
    a.inv.addItem(238);
    await fire(1, 'inventory_moveItem', 0, 1, 1, 5, 0);
    expect(a.inv.getItemAmount(1)).toBe(2);
    a.inv.addBackpackItem(2, 6); // 24 kg
    await fire(1, 'inventory_moveItem', 0, 1, 1, 3, 0);
    expect(notes(1).at(-1)!.text).toBe('So viel platz hast du nicht mehr!');
  });

  it('gesperrte Items und Ziele ohne System: nichts passiert', async () => {
    a.inv.addItem(1, 1);
    await fire(1, 'inventory_moveItem', 0, 2, 1, 1, 5);
    await fire(1, 'inventory_moveItem', 0, 1, 212, 1, 0);
    expect(a.inv.getItemAmount(1)).toBe(1);
    expect(executed.some((e) => e.sql.includes('log_itemmove'))).toBe(false);
  });

  it('einzige Tasche lässt sich nicht aus der Tasche weglegen (Bestand)', async () => {
    a.inv.addItem(238);
    await fire(1, 'inventory_moveItem', 0, 1, 238, 1, 0);
    expect(a.inv.hasItem(238)).toBe(true);
  });
});

describe('Benutzen: Essen und Trinken', () => {
  const now = async (src: number, name: string, ...args: unknown[]) => {
    g.source = src;
    for (const h of handlers.get(name) ?? []) await h(...args);
  };
  beforeEach(() => {
    clock += 60_000;
    vi.useFakeTimers({ now: clock });
    a.foodLevel = 50;
    a.thirstLevel = 50;
    a.drunkLevel = 0;
    a.task = 0;
    a.dead = false;
    a.animation = false;
    shared.get('1')?.clear();
  });
  afterEach(() => vi.useRealTimers());

  it('Essen: 4 s Animation, dann +value_one, Item weg, Log, Meldung', async () => {
    a.inv.addItem(30, 2);
    await now(1, 'inventory_useItem', 30);
    expect(a.itemUse).toBe(true);
    expect(to(1, 'progress_value').at(-1)!.args).toEqual([4]);
    expect(a.inv.getItemAmount(30)).toBe(2);
    await vi.advanceTimersByTimeAsync(4000);
    expect(a.foodLevel).toBe(90);
    expect(a.inv.getItemAmount(30)).toBe(1);
    expect(to(1, 'stats_setHealthLevel').at(-1)!.args).toEqual([90, 50]);
    expect(notes(1).at(-1)!.text).toBe('Du hast was gegessen!');
    expect(executed.find((e) => e.sql.includes('log_itemuse'))!.params).toEqual([100, 30]);
    expect(a.itemUse).toBe(false);
  });

  it('Gesamtprüfung 13.12.2026: kürzere Zigaretten-Pause hebt die längere Ess-Pause nicht auf (Zeitstempel, Fake-Timer)', async () => {
    a.cooldownEat = false;
    a.cooldownDrink = false;
    a.inv.addItem(30, 1);
    a.inv.addItem(275, 1);
    a.inv.addItem(276, 1);
    await now(1, 'inventory_useItem', 30);
    await vi.advanceTimersByTimeAsync(4000); // gegessen → 15 min Pause
    const eatEnd = a.cooldownEatUntil;
    expect(eatEnd).toBe(Date.now() + 15 * 60_000);
    await now(1, 'inventory_useItem', 275);
    await vi.advanceTimersByTimeAsync(6000); // geraucht → 5 min Pause, darf die 15 min nicht verkürzen
    expect(a.cooldownEatUntil).toBe(eatEnd);
    await vi.advanceTimersByTimeAsync(6 * 60_000); // nach 6 min hob der alte Zigaretten-Timer die Pause auf
    expect([a.cooldownEat, a.cooldownDrink]).toEqual([true, false]);
    await vi.advanceTimersByTimeAsync(eatEnd - Date.now());
    expect(a.cooldownEat).toBe(false);
    // Umgekehrt: Rauchen nach Ablauf → neue 5-min-Pause
    a.inv.addItem(275, 1);
    await now(1, 'inventory_useItem', 275);
    await vi.advanceTimersByTimeAsync(6000);
    expect(a.cooldownEatUntil).toBe(Date.now() + 5 * 60_000);
    clock = Date.now(); // Uhr der folgenden Tests nicht zurückdrehen (Zeitsperren der Events)
  });

  it('Essen: höchstens 100; während einer Benutzung gesperrt', async () => {
    a.foodLevel = 80;
    a.inv.addItem(30, 2);
    await now(1, 'inventory_useItem', 30);
    await now(1, 'inventory_useItem', 30);
    await vi.advanceTimersByTimeAsync(4000);
    expect([a.foodLevel, a.inv.getItemAmount(30)]).toEqual([100, 1]);
  });

  it('Trinken: Durst, Alkohol mit Komma, Rückfallwerte bei ungültigen Werten', async () => {
    a.inv.addItem(31, 1);
    a.inv.addItem(32, 1);
    await now(1, 'inventory_useItem', 31);
    await vi.advanceTimersByTimeAsync(4000);
    expect([a.thirstLevel, a.drunkLevel]).toEqual([60, 1.5]);
    expect(notes(1).at(-1)!.text).toBe('Du hast was getrunken!');
    await now(1, 'inventory_useItem', 32);
    await vi.advanceTimersByTimeAsync(4000);
    expect([a.thirstLevel, a.drunkLevel]).toEqual([85, 1.5]);
  });

  it('Abbruch: tot nach Start → kein Effekt, Item bleibt', async () => {
    a.inv.addItem(30, 1);
    await now(1, 'inventory_useItem', 30);
    a.dead = true;
    await vi.advanceTimersByTimeAsync(4000);
    expect([a.foodLevel, a.inv.getItemAmount(30)]).toEqual([50, 1]);
  });

  it('nicht vorhandenes Item oder Custom-Typ: nichts passiert', async () => {
    await now(1, 'inventory_useItem', 30);
    a.inv.addItem(2, 1); // Typ 0 ohne Verhalten
    await now(1, 'inventory_useItem', 2);
    expect(a.itemUse).toBe(false);
    expect(executed.some((e) => e.sql.includes('log_itemuse'))).toBe(false);
  });
});

describe('Benutzen: Verbrauchsmaterial', () => {
  const now = async (src: number, name: string, ...args: unknown[]) => {
    g.source = src;
    for (const h of handlers.get(name) ?? []) await h(...args);
  };
  beforeEach(() => {
    clock += 60_000;
    vi.useFakeTimers({ now: clock });
    Object.assign(a, { task: 0, dead: false, animation: false, duty: false, cuffed: false, policeCuffed: false, fractionId: 0, health: 40, armor: 0 });
    armour.set(1, 0);
  });
  afterEach(() => vi.useRealTimers());

  it('Verbandskasten: 3 s, Gesundheit 100, Sperre wieder frei', async () => {
    a.inv.addItem(365, 1);
    await now(1, 'inventory_useItem', 365);
    expect(to(1, 'player_freeze').at(-1)!.args).toEqual([true]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(to(1, 'iv:core:setHealth').at(-1)!.args).toEqual([100]);
    expect([a.health, a.itemUse, a.inv.hasItem(365)]).toEqual([100, false, false]);
    expect(notes(1).at(-1)!.text).toBe('Du hast ein Verbandskasten genutzt!');
  });

  it('Weste: 100 Panzerung; PD-Weste nur für Staatsfraktionen', async () => {
    a.inv.addItem(10, 1);
    a.inv.addItem(201, 1);
    await now(1, 'inventory_useItem', 201);
    expect(a.itemUse).toBe(false);
    await now(1, 'inventory_useItem', 10);
    await vi.advanceTimersByTimeAsync(5000);
    expect([armour.get(1), a.armor]).toEqual([100, 100]);
    a.fractionId = 3;
    armour.set(1, 0);
    await now(1, 'inventory_useItem', 201);
    await vi.advanceTimersByTimeAsync(5000);
    expect([armour.get(1), a.inv.hasItem(201)]).toEqual([100, false]);
  });

  it('Joint: +30 bis 75, darüber 80 (Bestand)', async () => {
    const { jointArmor } = await import('../src/server/inventory/use/consumables');
    expect([jointArmor(0), jointArmor(45), jointArmor(50), jointArmor(75), jointArmor(90)]).toEqual([30, 75, 80, 75, 90]);
    a.inv.addItem(57, 1);
    armour.set(1, 20);
    await now(1, 'inventory_useItem', 57);
    await vi.advanceTimersByTimeAsync(5000);
    expect([armour.get(1), a.armor]).toEqual([50, 50]);
  });

  it('Zigarette nur mit Feuerzeug, ohne Balken', async () => {
    a.inv.addItem(275, 2);
    await now(1, 'inventory_useItem', 275);
    expect(a.itemUse).toBe(false);
    a.inv.addItem(276, 1);
    await now(1, 'inventory_useItem', 275);
    expect(to(1, 'progress_value')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(6000);
    expect([a.inv.getItemAmount(275), a.inv.getItemAmount(276), a.cooldownEat]).toEqual([1, 1, true]);
  });

  it('BUG-34: polizeilich gefesselt → kein Verbandskasten (Bestand ließ es zu)', async () => {
    a.inv.addItem(365, 1);
    a.policeCuffed = true;
    await now(1, 'inventory_useItem', 365);
    expect(a.itemUse).toBe(false);
  });
});

describe('SLOTINV Phase 2: Slot-Events', () => {
  const pocket = () => a.inv.items.layout!.stacks().map(([s, st]) => [s, st.itemId, st.amount]);
  const backpack = () => a.inv.backpackItems.layout!.stacks().map(([s, st]) => [s, st.itemId, st.amount]);
  beforeEach(async () => {
    // frühere Tests lassen Fesseln stehen; die Fake-Uhr der Benutzen-Tests stellt die Event-Ratenbegrenzung in die Zukunft
    Object.assign(a, { cuffed: false, policeCuffed: false, adminJail: false, cpjail: false });
    (await import('../src/server/core/events')).clearPlayerEventState(a.player);
  });

  it('innerhalb der Tasche: verschieben, teilen, zusammenführen, tauschen – Mengen bleiben', async () => {
    a.inv.addItem(1, 4);
    a.inv.addItem(2, 1);
    // HOTROW 17.12.2026: freie Slots ab 0, Schnelltasten 4–6 (Reihe 2)
    expect(pocket()).toEqual([[0, 1, 4], [1, 2, 1]]);
    await fire(1, 'inventory_moveSlot', 0, 0, 0, 4, 4, 0); // auf Schnelltaste „.“
    expect(pocket()).toEqual([[1, 2, 1], [4, 1, 4]]);
    await fire(1, 'inventory_moveSlot', 0, 4, 0, 7, 1, 0); // teilen
    expect(pocket()).toEqual([[1, 2, 1], [4, 1, 3], [7, 1, 1]]);
    await fire(1, 'inventory_moveSlot', 0, 7, 0, 4, 1, 0); // zusammenführen
    expect(pocket()).toEqual([[1, 2, 1], [4, 1, 4]]);
    await fire(1, 'inventory_moveSlot', 0, 1, 0, 4, 1, 0); // tauschen
    expect(pocket()).toEqual([[1, 1, 4], [4, 2, 1]]);
    expect([a.inv.getItemAmount(1), a.inv.getItemAmount(2)]).toEqual([4, 1]);
    await fire(1, 'inventory_moveSlot', 0, 1, 0, 4, 2, 0); // Teilmenge auf fremdes Item
    expect(notes(1).at(-1)!.text).toBe('Der Platz ist belegt – nur ganze Stapel lassen sich tauschen.');
    expect(pocket()).toEqual([[1, 1, 4], [4, 2, 1]]);
  });

  it('Tasche → Rucksack: aus genau diesem Slot, in genau diesen Slot, mit allen Platzregeln', async () => {
    a.inv.addItem(238);
    a.inv.addItem(1, 4);
    await fire(1, 'inventory_moveSlot', 0, 1, 0, 9, 2, 0); // zwei Stapel Brot: 1:2, 9:2
    expect(pocket()).toEqual([[0, 238, 1], [1, 1, 2], [9, 1, 2]]);
    await fire(1, 'inventory_moveSlot', 0, 1, 1, 6, 1, 0);
    expect(pocket()).toEqual([[0, 238, 1], [1, 1, 1], [9, 1, 2]]); // aus Slot 1, nicht vom höchsten
    expect(backpack()).toEqual([[6, 1, 1]]);
    expect([a.inv.getItemAmount(1), a.inv.getBackpackItemAmount(1)]).toEqual([3, 1]);
    expect(executed.filter((e) => e.sql.includes('log_itemmove')).map((e) => e.params)).toEqual([[100, 0, 1, 0, 1, 1]]);
    // Ziel belegt mit anderem Item → nichts
    a.inv.addBackpackItem(2, 1);
    const stone = backpack().find((x) => x[1] === 2)![0]!;
    await fire(1, 'inventory_moveSlot', 0, 9, 1, stone, 1, 0);
    expect(notes(1).at(-1)!.text).toBe('Der Platz ist belegt!');
    expect(a.inv.getItemAmount(1)).toBe(3);
    // Platzregel des Rucksacks greift weiter (kein Rucksack in den Rucksack)
    a.inv.addItem(25);
    await fire(1, 'inventory_moveSlot', 0, 0, 1, 10, 1, 0);
    expect(notes(1).at(-1)!.text).toBe('Ein Rucksack passt nicht in einen Rucksack!');
    expect(a.inv.getItemAmount(238)).toBe(1);
  });

  it('Item und Menge nur aus der Server-Anordnung: leerer Slot, zu viel, ungültige Nummern, Lager nicht offen', async () => {
    a.inv.addItem(1, 2);
    await fire(1, 'inventory_moveSlot', 0, 5, 0, 6, 1, 0); // leer
    await fire(1, 'inventory_moveSlot', 0, 0, 0, 6, 3, 0); // mehr als im Stapel
    await fire(1, 'inventory_moveSlot', 0, 0, 0, 99_999, 1, 0); // außerhalb
    await fire(1, 'inventory_moveSlot', 0, 0, 2, 0, 1, 5); // Kofferraum nicht offen
    await fire(1, 'inventory_moveSlot', 0, 0, 1, 0, 1, 0); // kein Rucksack
    expect(pocket()).toEqual([[0, 1, 2]]);
    a.itemUse = true;
    await fire(1, 'inventory_moveSlot', 0, 0, 0, 6, 1, 0);
    expect(pocket()).toEqual([[0, 1, 2]]);
  });

  it('wegwerfen aus genau diesem Slot; benutzen nur aus der Tasche', async () => {
    a.inv.addItem(1, 4);
    await fire(1, 'inventory_moveSlot', 0, 0, 0, 8, 2, 0);
    await fire(1, 'inventory_dropSlot', 0, 0, 5, 0); // Menge auf den Stapel begrenzt
    expect(pocket()).toEqual([[8, 1, 2]]);
    expect(a.inv.getItemAmount(1)).toBe(2);
    await fire(1, 'inventory_dropSlot', 0, 4, 1, 0); // leerer Slot → nichts
    expect(a.inv.getItemAmount(1)).toBe(2);
    const SE = await import('../src/server/inventory/slot-events');
    expect(await SE.useSlot(a.player, a, 1, 0)).toBe(false); // Rucksack: nicht direkt benutzbar
    expect(await SE.useSlot(a.player, a, 0, 2)).toBe(false); // leer
  });

  it('Slot-Anordnung im Inventar-JSON (Tasche mit 3 Schnelltasten-Slots, Rucksack)', async () => {
    a.inv.addItem(238);
    a.inv.addItem(1, 2);
    a.inv.addBackpackItem(2, 1);
    await fire(1, 'inventory_requestData');
    expect(lastData(1).slotLayouts).toEqual({
      // HOTROW 17.12.2026: Schnelltasten ab Slot 4 (Reihe 2), 4 Slots je Reihe
      inventory: { limit: 25, quick: 3, quickFrom: 4, columns: 4, stacks: [[0, 238, 1], [1, 1, 2]] },
      backpack: { limit: 20, quick: 0, quickFrom: 0, columns: 4, stacks: [[0, 2, 1]] }, // Rucksack 238: 20 Slots
    });
  });
});

describe('SLOTINV Phase 4: Schnelltasten . , - (press_hotbar)', () => {
  const pocket = () => a.inv.items.layout!.stacks().map(([s, st]) => [s, st.itemId, st.amount]);
  let K: typeof import('../src/server/keypress/special');
  // fire() wartet auf setTimeout(0) – mit Fake-Uhr direkt aufrufen
  const now = async (name: string, ...args: unknown[]) => {
    g.source = 1;
    for (const h of handlers.get(name) ?? []) await h(...args);
  };
  beforeEach(async () => {
    clock += 60_000;
    vi.useFakeTimers({ now: clock });
    Object.assign(a, { task: 0, dead: false, itemUse: false, duty: false, cuffed: false, policeCuffed: false, adminJail: false, cpjail: false, inPaintball: false, fracFight: false, health: 40, armor: 0 });
    armour.set(1, 0);
    (await import('../src/server/core/events')).clearPlayerEventState(a.player);
    K = await import('../src/server/keypress/special');
    if (!handlers.has('press_hotbar')) K.registerQuickKeys();
  });
  afterEach(() => vi.useRealTimers());

  it('Weste im Feld „.“: bestehende Schnell-Logik, verbraucht genau das Stück aus diesem Feld', async () => {
    a.inv.addItem(10, 2);
    await now('inventory_moveSlot', 0, 0, 0, 4, 1, 0); // 0:1, 4:1 (Schnelltaste „.“ = Slot 4)
    expect(pocket()).toEqual([[0, 10, 1], [4, 10, 1]]);
    await now('press_hotbar', 0);
    expect(a.itemUse).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect([armour.get(1), a.armor, a.itemUse]).toEqual([100, 100, false]);
    expect(pocket()).toEqual([[0, 10, 1]]);
  });

  it('Verbandskasten im Feld „-“ heilt (Item aus diesem Feld); ungültige Nummer wird verworfen', async () => {
    a.inv.addItem(365, 1);
    await now('inventory_moveSlot', 0, 0, 0, 6, 1, 0); // Schnelltaste „-“ = Slot 6
    await now('press_hotbar', 3);
    expect(a.itemUse).toBe(false);
    await now('press_hotbar', 2);
    await vi.advanceTimersByTimeAsync(3000);
    expect(to(1, 'iv:core:setHealth').at(-1)!.args).toEqual([100]);
    expect(a.inv.hasItem(365)).toBe(false);
  });

  it('leeres Feld: „.“/„,“ wie bisher (Weste/Verband aus Tasche oder Rucksack), „-“ meldet nicht belegt', async () => {
    a.inv.addItem(238);
    a.inv.addBackpackItem(10, 1);
    await now('press_hotbar', 0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(armour.get(1)).toBe(100);
    expect(a.inv.getBackpackItemAmount(10)).toBe(0);
    await now('press_hotbar', 2);
    expect(notes(1).at(-1)!.text).toBe('Taste „-“ ist nicht belegt – zieh ein Item auf das Feld im Inventar.');
  });

  it('Paintball: „.“ gibt die Weste ohne Item, auch wenn das Feld anders belegt ist', async () => {
    a.inv.addItem(2, 1);
    await now('inventory_moveSlot', 0, 0, 0, 4, 1, 0);
    a.inPaintball = true;
    await now('press_hotbar', 0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(armour.get(1)).toBe(100);
    expect(a.inv.getItemAmount(2)).toBe(1);
  });

  it('anderes Item: nicht benutzbar → Meldung; benutzbar → Benutzen aus dem Feld; gefesselt → nichts', async () => {
    const { itemDef } = await import('../src/server/inventory/catalog');
    a.inv.addItem(2, 1);
    await now('inventory_moveSlot', 0, 0, 0, 5, 1, 0); // Schnelltaste „,“ = Slot 5
    await now('press_hotbar', 1);
    expect(notes(1).at(-1)!.text).toBe('Stein kann nicht benutzt werden.');
    await now('inventory_dropSlot', 0, 5, 1, 0);
    const burger = itemDef(30)!;
    burger.usable = true;
    try {
      a.inv.addItem(30, 2);
      await now('inventory_moveSlot', 0, 0, 0, 5, 1, 0); // 0:1, 5:1
      a.cuffed = true;
      await now('press_hotbar', 1);
      expect(a.inv.getItemAmount(30)).toBe(2);
      a.cuffed = false;
      await now('press_hotbar', 1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(a.inv.getItemAmount(30)).toBe(1);
    } finally {
      burger.usable = false;
    }
  });
});
