import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** FRA-02 Paket a – Drogenhändler. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const inVeh = new Map<number, number>();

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
  DoesEntityExist: (e: number) => e > 0,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined }));

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const DEALERS = [
  { id: 1, x: 10, y: 0, z: 0, r: 0, ped: 'g_m_y_x', owningFractionID: 12, lastFight: '2026-12-10', nextRotation: '2030-01-01 00:00:00', ignoreRotation: 0 },
  { id: 5, x: 100, y: 0, z: 0, r: 0, ped: 'a_m_y_x', owningFractionID: 0, lastFight: null, nextRotation: '2000-01-01 00:00:00', ignoreRotation: 0 },
  { id: 6, x: 200, y: 0, z: 0, r: 0, ped: 'a_m_y_x', owningFractionID: 31, lastFight: '2026-01-01', nextRotation: null, ignoreRotation: 1 },
];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `dealer_position`')) return [{ x: 10, y: 0, z: 0, r: 0 }, { x: 300, y: 0, z: 0, r: 90 }] as unknown as T[];
    if (sql.includes('FROM `dealer_items`'))
      return [
        { dealerID: 1, itemID: 27, min: 350, max: 350, function: 'nativeUI_sellDrugs' },
        { dealerID: 5, itemID: 57, min: 250, max: 250, function: 'nativeUI_sellJoints' },
        { dealerID: 5, itemID: 71, min: 100, max: 100, function: '' },
      ] as unknown as T[];
    if (sql.includes('FROM `dealer`')) return DEALERS as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
let gang: Ch;
let civ: Ch;
let fib: Ch;
let loadSql: { sql: string; params: readonly SqlParam[] }[] = [];
let D: typeof import('../src/server/fraction/drug-dealer');
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const EVENING = new Date(2026, 11, 12, 20, 0, 0);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(EVENING);
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  Object.assign(g, { GetHashKey: () => 1, CreatePed: () => 77, SetEntityOrphanMode: () => undefined, FreezeEntityPosition: () => undefined, Entity: () => ({ state: { set: () => undefined } }) });
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([
    { itemID: 27, name: 'Kokain', weight: 0 },
    { itemID: 57, name: 'Joint', weight: 0 },
    { itemID: 71, name: 'Goldbarren', weight: 0 },
  ]);
  const F = await import('../src/server/fraction/core');
  (await import('../src/server/fraction/core')).registerFractionCore;
  await F.loadFractions({
    async query(sql: string) {
      if (sql.includes('FROM `fraction`'))
        return [
          { id: 12, name: 'LCN', storageX: 0, storageY: 0, storageZ: 0, storageSize: 1, money: 0, blipColor: 0, vehColor: 0, fractionGarage: null },
          { id: 13, name: 'Vagos', storageX: 0, storageY: 0, storageZ: 0, storageSize: 1, money: 0, blipColor: 0, vehColor: 0, fractionGarage: null },
        ];
      return [];
    },
    execute: fakeDb.execute,
  } as unknown as Queryable);
  D = await import('../src/server/fraction/drug-dealer');
  await D.loadDrugDealers(fakeDb, EVENING, () => 0.99);
  loadSql = [...executed];
  D.registerDrugDealers();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fid: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = 'T' + src;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    c.fractionId = fid;
    chars.characters.set(p.accountId, c);
    return c;
  };
  gang = mk(1, 13);
  civ = mk(2, 0);
  fib = mk(3, 3);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  for (const c of [gang, civ]) {
    c.itemUse = false;
    c.inv.removeItem(27);
    c.inv.removeItem(57);
    c.moneyHand = 0;
  }
  coords.set(1, [10, 0, 0]);
});

describe('Laden', () => {
  it('Rotation nur bei fälliger nextRotation, freie Position, Kampf erst 5 Tage nach dem letzten', () => {
    const d5 = D.dealerById(5)!;
    expect(d5.pos).toEqual({ x: 300, y: 0, z: 0 }); // (10,0,0) ist von Händler 1 belegt
    const up = loadSql.find((e) => e.sql.startsWith('UPDATE `dealer` SET `x`'));
    expect(up!.params.slice(0, 4)).toEqual([300, 0, 0, 90]);
    expect(String(up!.params[4]).startsWith('2026-12-25')).toBe(true); // 11 + floor(0.99*3) = 13 Tage
    expect(D.dealerById(1)!.pos).toEqual({ x: 10, y: 0, z: 0 });
    expect(D.dealerById(1)!.allowFight).toBe(false);
    expect(D.dealerById(6)!.allowFight).toBe(true);
    expect(D.dealerById(5)!.allowFight).toBe(false);
    expect(D.dealerCountOf(12)).toBe(1);
  });
  it('Primetime: 0–15:59 Uhr nur 80 %', () => {
    const it27 = D.dealerById(1)!.items.get(27)!;
    expect(D.currentPrice(it27, new Date(2026, 11, 12, 15, 59))).toBe(280);
    expect(D.currentPrice(it27, new Date(2026, 11, 12, 16, 0))).toBe(350);
  });
});

describe('Zugang (E am Händler)', () => {
  it('Gang 11–30 an normalen Händlern, ab 31 nur an 6, Zivilist nur an 5, Staat nie', () => {
    const [d1, d5, d6] = [D.dealerById(1)!, D.dealerById(5)!, D.dealerById(6)!];
    expect(D.canUseDealer(gang, d1)).toBe(true);
    expect(D.canUseDealer(gang, d6)).toBe(false);
    expect(D.canUseDealer({ fractionId: 31 } as Ch, d6)).toBe(true);
    expect(D.canUseDealer({ fractionId: 31 } as Ch, d1)).toBe(false);
    expect(D.canUseDealer(civ, d5)).toBe(true);
    expect(D.canUseDealer(civ, d1)).toBe(false);
    expect(D.canUseDealer(fib, d1)).toBe(false);
    // 19.12.2026: Waffenfraktionen bis 50 am Waffendealer, 51 gar nicht
    expect([D.canUseDealer({ fractionId: 45 } as Ch, d6), D.canUseDealer({ fractionId: 45 } as Ch, d1), D.canUseDealer({ fractionId: 51 } as Ch, d6)]).toEqual([true, false, false]);
    expect([D.dealerServes(d6, 30), D.dealerServes(d1, 30), D.dealerServes(d6, 50), D.dealerServes(d1, 5)]).toEqual([false, true, true, false]);
  });
  it('Menü mit aktuellem Preis und Funktion (BUG-88)', () => {
    const m = D.dealerMenu(D.dealerById(5)!, { fractionId: 0, characterId: 1 }, EVENING);
    expect(m.options[1]).toMatchObject({ title: 'Joint Verkaufen', description: 'Joint - 250$', function: 'nativeUI_sellJoints' });
    expect(m.options[2]!.function).toBe('dealer_sell_item|5|71|100');
  });
});

describe('Verkauf (ProcessItemSale)', () => {
  it('2 s je Stück, 94 % an den Verkäufer, 5 % Schutzgeld, 1 % eigene Fraktion', async () => {
    gang.inv.addItem(27, 3);
    const run = call('nativeUI_sellDrugs', 1);
    await vi.advanceTimersByTimeAsync(6100);
    await run;
    expect(gang.inv.getItemAmount(27)).toBe(0);
    expect(gang.moneyHand).toBe(987); // 3 × 350 × 0,94
    expect(notes(1)).toContain('Du hast 3xKokain für $ 987 verkauft!');
    expect(notes(1)).toContain('Du hast $ 53 Schutzgeld abdrücken müssen!');
    const fm = executed.filter((e) => e.sql.startsWith('UPDATE `fraction` SET `money`')).map((e) => e.params);
    expect(fm).toEqual([
      [53, 12], // Phase 3: ganze Dollar
      [11, 13],
    ]);
    expect(to(1, 'progress_value')[0]!.args).toEqual([6]);
    // DEALERSELL: Menü zu, eigene Sperre (nicht player_freeze – das hebt jedes Fensterschließen auf)
    expect(to(1, 'window_close').map((e) => e.args)).toEqual([['NativeUI']]);
    expect(to(1, 'player_actionLock').map((e) => e.args)).toEqual([[true], [false]]);
    expect(to(1, 'player_freeze')).toEqual([]);
  });
  it('nur Fraktion 11–30; nichts dabei; falscher Händler kein Verlust (BUG-86)', async () => {
    civ.inv.addItem(57, 2);
    coords.set(2, [300, 0, 0]);
    await call('nativeUI_sellJoints', 2);
    expect(civ.inv.getItemAmount(57)).toBe(2); // Bestand: Verkauf nur Fraktion 11–30
    await call('nativeUI_sellDrugs', 1);
    expect(notes(1)).toContain('Du hast nichts für mich!');
    gang.inv.addItem(57, 2);
    await call('nativeUI_sellJoints', 1); // Kokain-Händler kauft keine Joints
    expect(gang.inv.getItemAmount(57)).toBe(2);
    expect(notes(1)).toContain('Das kaufe ich nicht!');
  });
  it('Abbruch mit E: nichts verkauft, Sperre sofort weg', async () => {
    gang.inv.addItem(27, 5);
    const run = call('nativeUI_sellDrugs', 1);
    await vi.advanceTimersByTimeAsync(1000);
    gang.itemUse = false; // wie press_eWeste (keypress/index.ts)
    gang.task += 1;
    await vi.advanceTimersByTimeAsync(200);
    await run;
    expect(gang.inv.getItemAmount(27)).toBe(5);
    expect(gang.itemUse).toBe(false);
    expect(notes(1)).toContain('Verkauf abgebrochen.');
    expect(to(1, 'player_actionLock').map((e) => e.args)).toEqual([[true], [false]]); // Sperre auch beim Abbruch weg
  });
  it('nur die Menge vom Anfang wird verkauft (BUG-87)', async () => {
    gang.inv.addItem(27, 1);
    const run = call('nativeUI_sellDrugs', 1);
    gang.inv.addItem(27, 4);
    await vi.advanceTimersByTimeAsync(2100);
    await run;
    expect(gang.inv.getItemAmount(27)).toBe(4);
    expect(gang.moneyHand).toBe(329);
  });
  it('dealer_sell_item: Serverpreis, Zugang wie Menü (SEC-68)', async () => {
    coords.set(2, [300, 0, 0]);
    civ.inv.addItem(71, 2);
    const run = call('dealer_sell_item', 2, '5|71|99999');
    await vi.advanceTimersByTimeAsync(4100);
    await run;
    expect(civ.moneyHand).toBe(200);
    expect(notes(2)).toContain('Du hast $200.00 bekommen!');
    fib.inv.addItem(71, 1);
    coords.set(3, [300, 0, 0]);
    await call('dealer_sell_item', 3, '5|71|100'); // Staat hat keinen Zugang
    expect(fib.inv.getItemAmount(71)).toBe(1);
  });
});

describe('/findhint', () => {
  it('nur FIB im Dienst; Wegpunkt 10–90 m um den Händler, Hinweis danach verbraucht', () => {
    fib.duty = false;
    D.findHint(fib);
    expect(notes(3)).toContain('Diesen Befehl dürfen nur Polizeibeamte im Dienst nutzen.');
    fib.duty = true;
    D.resetDealerHintsForTests();
    D.findHint(fib);
    expect(notes(3)).toContain('Aktuell liegen keine frischen Hinweise vor oder sie sind abgelaufen.');
  });
});
