import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Jagd mit Jagdschein (13.12.2026, economy/hunting.ts, Migration V052): Spawnen/Aufräumen, Ausnehmen mit
 * serverseitigen Prüfungen, Wilderei-Meldung, Waffenladen nur mit Jagdschein, DMV-Lizenz, Wildhändler-Laden.
 * Natives des Moduls laufen über setHuntingNatives (Fake-Welt).
 */
const g = globalThis as Record<string, unknown>;
Object.assign(g, { GetConvar: (_n: string, fb: string) => fb, GetVehiclePedIsIn: () => 0 });

const notes: { color: string; text: string }[] = [];
const calls: { name: string; text: string; at: unknown }[] = [];
const paid: { price: number; onPaid: (c: unknown) => unknown }[] = [];
vi.mock('../src/server/core/notify', () => ({ notify: (_p: unknown, color: string, _h: string, text: string) => notes.push({ color, text }) }));
vi.mock('../src/server/phone/service', () => ({ addLspdCall: (name: string, text: string, _ph: string, at: unknown) => (calls.push({ name, text, at }), 1) }));
vi.mock('../src/server/character/animation', () => ({ playAnimation: () => undefined }));
vi.mock('../src/server/core/world-entities', () => ({ addBlip: () => 1, createWorldPed: () => 1, removeWorldItem: () => undefined }));
vi.mock('../src/server/core/events', () => ({ onClient: () => undefined, expectCallback: () => undefined }));
vi.mock('../src/server/core/player', () => ({ isConnected: () => true }));
vi.mock('../src/server/character/character', () => ({ characters: new Map(), characterOf: () => undefined }));
vi.mock('../src/server/business/bank', () => ({ businessBankTransaction: async () => undefined, businessInfo: async () => undefined }));
vi.mock('../src/server/fraction/bank', () => ({ fractionBankTransaction: async () => undefined }));
vi.mock('../src/server/economy/payment', () => ({ requestPayment: (_c: unknown, _t: string, _d: string, price: number, onPaid: (c: unknown) => unknown) => paid.push({ price, onPaid }) }));
/* Erfolge (ACH): Aufrufe mitschreiben */
const ach = vi.hoisted(() => ({ calls: [] as [number, string][] }));
vi.mock('../src/server/character/achievements', async (orig) => ({
  ...(await orig<typeof import('../src/server/character/achievements')>()),
  trackAchievement: (c: { characterId: number }, stat: string) => void ach.calls.push([c.characterId, stat]),
}));
/* Gesamtprüfung 13.12.2026: Wettbewerbs-Jagdpunkte mitschreiben (nur mit Jagdschein) */
const comp = vi.hoisted(() => ({ kills: [] as [number, string][] }));
vi.mock('../src/server/economy/competitions', async (orig) => ({
  ...(await orig<typeof import('../src/server/economy/competitions')>()),
  recordHuntKill: (c: { characterId: number }, kind: string) => (comp.kills.push([c.characterId, kind]), 1),
}));
const WEIGHTS: Record<number, number> = { 377: 3.5, 378: 0.3, 379: 1.5, 380: 2, 381: 1.5, 382: 2, 383: 1.5, 13: 1.5 };
const NAMES: Record<number, string> = { 377: 'Jagdgewehr', 378: 'Jagdmunition', 379: 'Hirschfleisch', 380: 'Hirschfell', 381: 'Wildschweinfleisch', 382: 'Wildschweinfell', 383: 'Kojotenfell', 13: 'Pistol' };
vi.mock('../src/server/inventory/catalog', () => ({
  itemDef: (id: number) => (WEIGHTS[id] !== undefined ? { itemID: id, name: NAMES[id], weight: WEIGHTS[id], image: '', price: id === 377 ? 4500 : id === 378 ? 150 : 100 } : undefined),
}));

const H = await import('../src/server/economy/hunting');
const { characters } = await import('../src/server/character/character');
const { HUNTING_AREAS, HUNTING_ITEMS, ANIMALS } = await import('../src/shared/hunting');
const { setQuickTest } = await import('../src/server/core/tuning');
setQuickTest(false);

/* ---------- Fake-Welt ---------- */
interface FakeEnt {
  model: string;
  pos: { x: number; y: number; z: number };
  dead: boolean;
  rifle: boolean;
}
let world = new Map<number, FakeEnt>();
let nextHandle = 1000;
const fake = {
  spawn: (model: string, pos: { x: number; y: number; z: number }) => {
    const h = nextHandle++;
    world.set(h, { model, pos, dead: false, rifle: false });
    return h;
  },
  exists: (h: number) => world.has(h),
  coords: (h: number) => world.get(h)!.pos,
  dead: (h: number) => world.get(h)?.dead ?? false,
  killedWithRifle: (h: number) => world.get(h)?.rifle ?? false,
  remove: (h: number) => void world.delete(h),
};

const area = HUNTING_AREAS[0]!;
function mkChar(id: number, opts: { hunting?: boolean; weapons?: string[]; items?: number[]; pos?: { x: number; y: number; z: number } } = {}) {
  const inv = new Map<number, number>();
  for (const i of opts.items ?? []) inv.set(i, 1);
  const added: [number, number][] = [];
  const c = {
    characterId: id,
    loaded: true,
    online: true,
    dead: false,
    cuffed: false,
    policeCuffed: false,
    itemUse: false,
    task: 0,
    hunting: opts.hunting ?? false,
    weapons: { has: (w: string) => (opts.weapons ?? []).includes(w) },
    added,
    weight: 0,
    inv: {
      hasItem: (i: number) => inv.has(i),
      hasBackpackItem: () => false,
      getInventoryWeight: () => c.weight,
      getMaxInventoryWeight: () => 30,
      hasBackpack: () => false,
      getBackpackWeight: () => 0,
      getBackPackSize: () => 0,
      addItemSelfSelect: (i: number, n: number) => (added.push([i, n]), 'main'),
      canPossessItemInMain: () => true,
      addItem: (i: number, n: number) => added.push([i, n]),
    },
    player: { position: opts.pos ?? { x: area.x, y: area.y, z: area.z }, ped: id, dimension: 0, triggerEvent: () => undefined, distanceTo: () => 0 },
  };
  return c;
}
type C = ReturnType<typeof mkChar>;
const asChar = (c: C) => c as never;

beforeEach(() => {
  vi.useFakeTimers();
  world = new Map();
  nextHandle = 1000;
  notes.length = 0;
  calls.length = 0;
  paid.length = 0;
  ach.calls.length = 0;
  comp.kills.length = 0;
  characters.clear();
  H.resetHunting();
  H.setHuntingNatives(fake);
});
afterEach(() => {
  vi.useRealTimers();
  H.setHuntingNatives(null);
});

describe('Tiere spawnen und aufräumen', () => {
  it('Tierart nach Gewicht (50/30/20)', () => {
    expect(H.rollAnimal(() => 0).kind).toBe('deer');
    expect(H.rollAnimal(() => 0.49).kind).toBe('deer');
    expect(H.rollAnimal(() => 0.5).kind).toBe('boar');
    expect(H.rollAnimal(() => 0.79).kind).toBe('boar');
    expect(H.rollAnimal(() => 0.8).kind).toBe('coyote');
    expect(H.rollAnimal(() => 0.9999).kind).toBe('coyote');
    expect(ANIMALS.map((a) => a.model)).toEqual(['a_c_deer', 'a_c_boar', 'a_c_coyote']);
  });
  it('Spawnpunkt liegt im Gebiet und 50–120 m vom Jäger', () => {
    let s = 1;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 200; i++) {
      const pt = H.spawnPoint(area, { x: area.x, y: area.y, z: area.z }, rnd);
      const d = Math.hypot(pt.x - area.x, pt.y - area.y);
      expect(d).toBeLessThanOrEqual(area.radius);
      expect(d).toBeGreaterThanOrEqual(50);
      expect(d).toBeLessThanOrEqual(120);
    }
  });
  it('kein Jäger im Gebiet → kein Tier; Spieler ohne Schein und ohne Jagdgewehr zählt nicht', () => {
    characters.set(1, mkChar(1) as never);
    H.tickHunting(1_000_000, () => 0);
    expect(world.size).toBe(0);
    characters.set(2, mkChar(2, { hunting: true, pos: { x: 0, y: 0, z: 0 } }) as never); // Jäger außerhalb
    H.tickHunting(1_100_000, () => 0);
    expect(world.size).toBe(0);
  });
  it('Jäger mit Jagdschein: ein Tier je Respawn-Takt, höchstens 4 je Gebiet', () => {
    characters.set(1, mkChar(1, { hunting: true }) as never);
    const t0 = 10_000_000;
    H.tickHunting(t0, () => 0);
    expect(world.size).toBe(1);
    H.tickHunting(t0 + 30_000, () => 0); // Takt 60 s
    expect(world.size).toBe(1);
    for (let i = 1; i <= 6; i++) H.tickHunting(t0 + i * 60_000, () => 0);
    expect(world.size).toBe(4);
    expect(H.huntingAnimals().every((a) => a.areaId === area.id)).toBe(true);
  });
  it('Wilderer mit Jagdgewehr (ohne Schein) lässt ebenfalls Tiere erscheinen', () => {
    characters.set(1, mkChar(1, { weapons: ['Musket'] }) as never);
    H.tickHunting(10_000_000, () => 0);
    expect(world.size).toBe(1);
  });
  it('ohne Jäger 2 min → Tiere gelöscht; Kadaver nach 5 min; verschwundene Entities aus dem Register', () => {
    const c = mkChar(1, { hunting: true });
    characters.set(1, c as never);
    const t0 = 10_000_000;
    H.tickHunting(t0, () => 0);
    H.tickHunting(t0 + 60_000, () => 0);
    expect(world.size).toBe(2);
    const [a, b] = H.huntingAnimals();
    world.get(a!.handle)!.dead = true;
    H.tickHunting(t0 + 61_000, () => 0);
    H.tickHunting(t0 + 61_000 + 300_000, () => 0); // Kadaver weg, lebendes Tier bleibt (Jäger da)
    expect(world.has(a!.handle)).toBe(false);
    world.delete(b!.handle); // OneSync hat es entfernt
    H.tickHunting(t0 + 400_000, () => 0.99);
    expect(H.huntingAnimals().some((x) => x.handle === b!.handle)).toBe(false);
    c.player.position = { x: 0, y: 0, z: 0 }; // Jäger verlässt das Gebiet
    H.tickHunting(t0 + 401_000, () => 0);
    expect(world.size).toBeGreaterThan(0);
    H.tickHunting(t0 + 400_000 + 120_000, () => 0);
    expect(world.size).toBe(0);
  });
});

describe('Ausnehmen', () => {
  function deadAnimal(rifle = true, kind = 0): number {
    const c = mkChar(99, { hunting: true });
    characters.set(99, c as never);
    H.tickHunting(50_000_000, () => kind);
    characters.delete(99);
    const a = H.huntingAnimals().at(-1)!;
    const e = world.get(a.handle)!;
    e.dead = true;
    e.rifle = rifle;
    e.pos = { x: area.x + 1, y: area.y, z: area.z };
    return a.handle;
  }
  const P = (c: C) => c.player as never;

  it('lebendes Tier oder zu weit weg → E gehört anderen Systemen', () => {
    const h = deadAnimal();
    world.get(h)!.dead = false;
    const c = mkChar(1, { hunting: true, items: [217] });
    expect(H.pressEHunting(P(c), asChar(c))).toBe(false);
    world.get(h)!.dead = true;
    c.player.position = { x: area.x + 10, y: area.y, z: area.z };
    expect(H.pressEHunting(P(c), asChar(c))).toBe(false);
  });
  it('ohne Messer → Meldung, nichts passiert', () => {
    const h = deadAnimal();
    const c = mkChar(1, { hunting: true });
    expect(H.pressEHunting(P(c), asChar(c))).toBe(true);
    expect(notes.at(-1)!.text).toBe('Du brauchst ein Messer, um das Tier auszunehmen!');
    expect(world.has(h)).toBe(true);
  });
  it('nicht mit dem Jagdgewehr erlegt → unbrauchbar, Kadaver entfernt', () => {
    const h = deadAnimal(false);
    const c = mkChar(1, { hunting: true, weapons: ['Knife'] });
    expect(H.pressEHunting(P(c), asChar(c))).toBe(true);
    expect(notes.at(-1)!.text).toBe('Dieses Tier (Hirsch) wurde nicht mit einem Jagdgewehr erlegt und ist unbrauchbar.');
    expect(world.has(h)).toBe(false);
    expect(c.added).toEqual([]);
  });
  it('kein Platz → Meldung', () => {
    deadAnimal();
    const c = mkChar(1, { hunting: true, items: [219] });
    c.weight = 27; // Hirsch: 2 × 1,5 + 2 = 5 kg
    H.pressEHunting(P(c), asChar(c));
    expect(notes.at(-1)!.text).toBe('Du hast nicht genug Platz für die Ausbeute!');
  });
  it('mit Jagdschein: Ausbeute nach der Dauer, Kadaver gelöscht, nicht doppelt, keine Meldung an das LSPD', () => {
    const h = deadAnimal();
    const c = mkChar(1, { hunting: true, items: [217] });
    const other = mkChar(2, { hunting: true, items: [217] });
    expect(H.pressEHunting(P(c), asChar(c))).toBe(true);
    expect(c.itemUse).toBe(true);
    expect(H.pressEHunting(P(other), asChar(other))).toBe(true);
    expect(notes.at(-1)!.text).toBe('Dieses Tier wird bereits ausgenommen!');
    vi.advanceTimersByTime(9_999);
    expect(c.added).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(c.added).toEqual([
      [HUNTING_ITEMS.deerMeat, 2],
      [HUNTING_ITEMS.deerHide, 1],
    ]);
    expect(notes.at(-1)!.text).toBe('Tier ausgenommen (Hirsch): 2× Hirschfleisch, 1× Hirschfell.');
    expect(ach.calls).toEqual([[1, 'huntKills']]); // Erfolge (ACH): einmal, nach der Ausbeute
    expect(comp.kills).toEqual([[1, 'deer']]); // Wettbewerb: Jagdpunkte mit Jagdschein
    expect(world.has(h)).toBe(false);
    expect(H.huntingAnimals()).toHaveLength(0);
    expect(H.pressEHunting(P(other), asChar(other))).toBe(false);
    expect(calls).toEqual([]);
  });
  it('Abbruch (Task gewechselt) → keine Ausbeute, Tier wieder frei', () => {
    deadAnimal(true, 0.85);
    const c = mkChar(1, { hunting: true, items: [217] });
    H.pressEHunting(P(c), asChar(c));
    c.task += 1;
    vi.advanceTimersByTime(10_000);
    expect(c.added).toEqual([]);
    expect(H.huntingAnimals()[0]!.guttingBy).toBeNull();
    expect(ach.calls).toEqual([]); // Erfolge (ACH): Abbruch zählt nicht
    // erneut: Kojote gibt ein Fell
    H.pressEHunting(P(c), asChar(c));
    vi.advanceTimersByTime(10_000);
    expect(c.added).toEqual([[HUNTING_ITEMS.coyoteHide, 1]]);
  });
  it('Wilderei ohne Jagdschein: Ausnehmen möglich, Meldung mit Wahrscheinlichkeit (Standard 35 %)', () => {
    deadAnimal(true, 0.6);
    const c = mkChar(1, { items: [217], weapons: ['Musket'] });
    H.pressEHunting(P(c), asChar(c), () => 0.2); // 20 < 35 → Meldung
    vi.advanceTimersByTime(10_000);
    expect(c.added).toEqual([
      [HUNTING_ITEMS.boarMeat, 2],
      [HUNTING_ITEMS.boarHide, 1],
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ name: 'Förster', text: 'Wilderei beobachtet: Ein Wildschwein wurde ohne Jagdschein erlegt und ausgenommen.' });
    expect(ach.calls).toEqual([]); // Erfolge (ACH): Wilderei wird nicht belohnt
    expect(comp.kills).toEqual([]); // Gesamtprüfung 13.12.2026: Wilderei zählt nicht für die Jagd-Wertung (Wochenpreis)
    expect(H.reportPoaching(asChar(c), { x: 0, y: 0, z: 0 }, 'Hirsch', () => 0.35)).toBe(false); // 35 ≥ 35 → keine
  });
  it('HEAT2 (14.12.2026): Wilderei legt Heat (heat.poaching) am Kadaver – mit Jagdschein nicht', async () => {
    const Heat = await import('../src/server/fraction/heat');
    Heat.resetHeatForTests();
    deadAnimal(true, 0.6);
    const poacher = mkChar(1, { items: [217], weapons: ['Musket'] });
    H.pressEHunting(P(poacher), asChar(poacher), () => 0.9); // auch ohne LSPD-Meldung
    vi.advanceTimersByTime(10_000);
    expect(Heat.heatOf('c:1')).toBe(Heat.HEAT.poaching);
    expect(Heat.heatEntry('c:1')!.activity).toBe('poaching');
  });
  it('HEAT2 (14.12.2026): Jagd mit Jagdschein legt keine Heat', async () => {
    const Heat = await import('../src/server/fraction/heat');
    Heat.resetHeatForTests();
    deadAnimal(true, 0.6);
    const hunter = mkChar(2, { hunting: true, items: [217] });
    H.pressEHunting(P(hunter), asChar(hunter));
    vi.advanceTimersByTime(10_000);
    expect(hunter.added.length).toBeGreaterThan(0);
    expect(Heat.heatOf('c:2')).toBe(0);
  });
});

describe('Waffenladen: Jagdgewehr/Munition nur mit Jagdschein', () => {
  it('ohne Jagdschein abgelehnt, mit Jagdschein Zahlung angefordert', async () => {
    const S = await import('../src/server/economy/shop');
    const shop = {
      id: 22, name: 'Waffenladen', description: 'Ammu', x: 0, y: 0, z: 0, r: 0, fill: { x: 0, y: 0, z: 0 }, owningFrac: 0, ownerBusinessId: 0, isGunstore: true, shoprobAllowed: false,
      sellable: false, price: 0, items: new Map([[377, { itemId: 377, amount: 1, storage: 5, customPrice: -1 }], [378, { itemId: 378, amount: 1, storage: 5, customPrice: -1 }], [13, { itemId: 13, amount: 1, storage: 5, customPrice: -1 }]]),
    };
    S.setShops([shop as never]);
    const c = mkChar(1);
    const cart = JSON.stringify([{ id: 377, amount: 1 }, { id: 378, amount: 2 }]);
    S.buy(asChar(c), 22, cart);
    expect(notes.at(-1)!.text).toBe('Jagdgewehr und Jagdmunition gibt es nur mit gültigem Jagdschein!');
    expect(paid).toHaveLength(0);
    S.buy(asChar(c), 22, JSON.stringify([{ id: 13, amount: 1 }])); // andere Waffen unverändert
    expect(paid).toHaveLength(1);
    c.hunting = true;
    S.buy(asChar(c), 22, cart);
    expect(paid).toHaveLength(2);
    expect(paid[1]!.price).toBe(4800);
    // Schein zwischen Auswahl und Zahlung entzogen → Übergabe scheitert (Zahlung wird erstattet)
    c.hunting = false;
    await expect(Promise.resolve(paid[1]!.onPaid(c))).rejects.toThrow('Jagdschein');
  });
});

describe('Migration V052', () => {
  it('Spalten, Items 377–383, Waffenladen, Wildhändler (neu bzw. vorhanden)', async () => {
    const { HUNTING_MIGRATIONS, HUNTING_ITEM_ROWS } = await import('../src/server/migrations/v052-hunting');
    expect(HUNTING_MIGRATIONS.map((m) => m.version)).toEqual([52]);
    expect(HUNTING_ITEM_ROWS.map((r) => r.id)).toEqual([377, 378, 379, 380, 381, 382, 383]);
    for (const existingSeller of [null, 7]) {
      const exec: { sql: string; params: unknown[] }[] = [];
      const cols: [string, string, string][] = [];
      const ctx = {
        allowStructural: true,
        log: () => undefined,
        tableExists: async () => true,
        columnExists: async () => false,
        rowCount: async () => 0,
        addColumnIfMissing: async (t: string, c: string, d: string) => (cols.push([t, c, d]), true),
        db: {
          query: async (sql: string) => (sql.includes('FROM `item_seller` WHERE `name`') && existingSeller ? [{ id: existingSeller }] : []),
          execute: async (sql: string, params: unknown[] = []) => (exec.push({ sql, params }), { affectedRows: 1, insertId: 42 }),
        },
      };
      await HUNTING_MIGRATIONS[0]!.up(ctx as never);
      expect(cols.map(([t, c]) => `${t}.${c}`)).toEqual(['characters.hunting', 'characters.licenseSperreHunting']);
      expect(cols[0]![2]).toContain('TINYINT(1) NOT NULL DEFAULT 0');
      expect(cols[1]![2]).toContain('DATETIME NULL');
      const items = exec.filter((e) => e.sql.startsWith('INSERT IGNORE INTO `item_list`'));
      expect(items.map((e) => e.params[0])).toEqual([377, 378, 379, 380, 381, 382, 383]);
      expect(items[0]!.params.slice(1, 4)).toEqual(['Jagdgewehr', 3.5, 3]);
      expect(items[0]!.params[6]).toBe('Musket');
      expect(items[1]!.params[7]).toBe('10');
      expect(exec.filter((e) => e.sql.includes('`shop_item`')).map((e) => e.params)).toEqual([[377], [378]]);
      const sellerInsert = exec.filter((e) => e.sql.startsWith('INSERT INTO `item_seller`'));
      expect(sellerInsert).toHaveLength(existingSeller ? 0 : 1);
      const sid = existingSeller ?? 42;
      const prices = exec.filter((e) => e.sql.startsWith('INSERT IGNORE INTO `item_seller_items`'));
      expect(prices.map((e) => [e.params[0], e.params[1], e.params[2]])).toEqual([
        [sid, 379, 110],
        [sid, 380, 200],
        [sid, 381, 95],
        [sid, 382, 140],
        [sid, 383, 260],
      ]);
      expect(exec.every((e) => !/\bDELETE\b|\bUPDATE\b/.test(e.sql))).toBe(true);
    }
  });
});

describe('Lizenz-Stellen', () => {
  it('DMV: Lizenz 8 = Jagdschein mit Recht dmvHunting; Lizenzfenster zeigt hunting', async () => {
    const { MEMBER_RIGHTS } = await import('../src/server/fraction/member-rights');
    expect(MEMBER_RIGHTS.dmvHunting).toMatchObject({ label: 'Jagdschein ausstellen', minRank: 2 });
    const D = await import('../src/server/interaction/documents');
    const c = { civildutyActive: false, fractionId: 0, duty: false, firstname: 'A', lastname: 'B', car: false, truck: false, bike: false, boat: false, planeA: false, planeB: false, weapon: false, firstAid: false, transport: false, hunting: true };
    expect(JSON.parse(D.licensesJson(c as never))).toMatchObject({ name: 'A B', hunting: true });
  });
  it('Wildhändler-Laden: item_seller_items.item_seller_id wird gelesen (vorher nie Items)', async () => {
    const I = await import('../src/server/economy/itemseller');
    await I.loadItemSellers({
      query: async (sql: string) =>
        sql.includes('`item_seller_items`')
          ? [{ item_seller_id: 9, itemID: 379, price: 110, text: 'Hirschfleisch verkaufen', description: '', function: '' }]
          : [{ id: 9, name: 'Wildhändler', x: 0, y: 0, z: 0, r: 0, ped: '', fractionID: -1 }],
    } as never);
    const shown: string[] = [];
    const p = { position: { x: 0, y: 0, z: 0 }, triggerEvent: (n: string, _w: string, json: string) => n === 'window_show' && shown.push(json) };
    expect(I.pressESeller(p as never, { fractionId: 0 } as never)).toBe(true);
    const menu = JSON.parse(shown[0]!) as { options: { title: string; description: string; function: string }[] };
    expect(menu.options[1]).toEqual({ id: 1, title: 'Hirschfleisch verkaufen', description: 'Hirschfleisch - 110$', function: 'item_seller_sell_item|9|379|110' });
  });
});
