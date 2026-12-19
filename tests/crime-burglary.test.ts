import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * CRIME1 Hauseinbruch (13.12.2026, src/server/crime/burglary.ts): Sperren, Ablauf mit Dietrich, Sicherheitsalarm, Mail an
 * den Eigentümer, Durchsuchen mit NPC-Beute, Hauslager bleibt geschützt, Polizei darf hinein, Schwarzgeld über Setter.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, [number, number, number]>();
const buckets = new Map<number, number>();
/** Gesamtprüfung 13.12.2026: Fahrzeuge für den Dietrich-Vorrang (GetAllVehicles) */
const vehicles: number[] = [];

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (ped: number) => coords.get(ped) ?? [0, 0, 0],
  SetEntityCoords: (ped: number, x: number, y: number, z: number) => coords.set(ped, [x, y, z]),
  GetEntityHeading: () => 0,
  SetEntityHeading: () => undefined,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: (src: string) => buckets.get(Number(src)) ?? 0,
  SetPlayerRoutingBucket: (src: string, b: number) => buckets.set(Number(src), b),
  GetEntityRoutingBucket: () => 0,
  GetVehiclePedIsIn: () => 0,
  GetAllVehicles: () => vehicles,
  DoesEntityExist: () => false,
  FreezeEntityPosition: () => undefined,
  ClearPedTasks: () => undefined,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 7 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb as unknown as Queryable);
  },
};

type Ch = import('../src/server/character/character').Character;
let chars: typeof import('../src/server/character/character');
let houses: typeof import('../src/server/housing/houses');
let B: typeof import('../src/server/crime/burglary');
let tuning: typeof import('../src/server/core/tuning');
let service: typeof import('../src/server/phone/service');
let uses: typeof import('../src/server/inventory/use/registry');
let thief: Ch;
let owner: Ch;
let cop: Ch;

const texts = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const sqlOf = (part: string) => executed.filter((e) => e.sql.includes(part));
const mk = async (src: number, first: string): Promise<Ch> => {
  const { players } = await import('../src/server/core/player');
  const p = players.get(src);
  p.accountId = src * 10;
  p.accountName = `${first}Acc`;
  const c = new chars.Character(p, p.accountId, src * 100);
  c.firstname = first;
  c.lastname = 'Test';
  c.loaded = true;
  c.online = true;
  return c;
};
const online = (c: Ch) => chars.characters.set(c.accountId, c);
const offline = (c: Ch) => chars.characters.delete(c.accountId);
const house = (extra: Record<string, unknown> = {}) =>
  houses.newHouse({ id: 5, x: 0, y: 0, z: 0, price: 1000, rent: 0, renterLimit: 0, buildingLevel: 0, interior: 1, ownerCharacterID: 200, ownerBusinessID: 0, sold: 1, open: 0, ...extra });
const INTERIOR = { id: 1, name: 'Haus', x: 100, y: 100, z: 10, r: 0, ipl: '' };
/** alle Würfe gleich (0 = Erfolg/„trifft“, 0.99 = Fehlschlag/„trifft nicht“) */
const fixed = (v: number) => () => v;

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  chars = await import('../src/server/character/character');
  houses = await import('../src/server/housing/houses');
  B = await import('../src/server/crime/burglary');
  tuning = await import('../src/server/core/tuning');
  service = await import('../src/server/phone/service');
  uses = await import('../src/server/inventory/use/registry');
  (await import('../src/server/inventory/catalog')).setItemCatalog([
    { itemID: 65, name: 'Dietrich', type_id: 6, weight: 0.15, usable: true },
    { itemID: 28, name: 'Stahl', type_id: 0, weight: 0.75 },
    { itemID: 29, name: 'Eisen', type_id: 0, weight: 0.5 },
    { itemID: 30, name: 'Plastik', type_id: 0, weight: 0.2 },
    { itemID: 31, name: 'Glas', type_id: 0, weight: 0.3 },
    { itemID: 40, name: 'Schwarzpulver', type_id: 0, weight: 0.1 },
    { itemID: 71, name: 'Goldbarren', type_id: 0, weight: 2.5 },
    { itemID: 72, name: 'Wertpapiere', type_id: 0, weight: 0.05 },
    { itemID: 999, name: 'Test', type_id: 99, weight: 0 },
    { itemID: 710, name: 'Schwarzgeld', type_id: 0, weight: 0.01 },
  ]);
  houses.registerHouses();
  B.registerBurglary();
  thief = await mk(1, 'Tom');
  owner = await mk(2, 'Olga');
  cop = await mk(3, 'Carl');
});

beforeEach(() => {
  vi.useFakeTimers();
  emitted.length = 0;
  executed.length = 0;
  coords.clear();
  buckets.clear();
  vehicles.length = 0;
  B.resetBurglary();
  service.clearServiceCalls();
  tuning.setQuickTest(true); // SAPD-Mindestzahl 0, kurze Zeiten
  for (const c of chars.characters.values()) chars.characters.delete(c.accountId);
  online(thief);
  thief.fractionId = 0;
  thief.itemUse = false;
  thief.inHouseId = -1;
  thief.inInterior = false;
  thief.ownHouse = 0;
  thief.inv.removeItems();
  thief.inv.addItem(65, 1);
  cop.fractionId = 2;
  cop.duty = true;
  cop.inHouseId = -1;
  houses.setHouses([house()], [INTERIOR]);
});
afterEach(() => {
  vi.useRealTimers();
  tuning.setQuickTest(null);
});

/** Dietrich benutzen (wie inventory dispatchItemUse) und Aufbrechen ablaufen lassen */
async function breakIn(random = fixed(0)): Promise<void> {
  expect(B.interceptHouseLockpick(thief.player, thief, random)).toBe(true);
  await vi.advanceTimersByTimeAsync(10_000); // Schnellmodus: 10 s
}

describe('Beute-Tabelle', () => {
  it('nichts / Rohstoff / Wertsache / Schwarzgeld je nach Wurf', () => {
    expect(B.rollLoot(fixed(0.1), false)).toEqual({ kind: 'nothing' }); // < 20 %
    const common = B.rollLoot(() => 0.5, false);
    expect(common.kind).toBe('item');
    expect(B.COMMON_LOOT.map((e) => e.itemId)).toContain((common as { itemId: number }).itemId);
    const seq = [0.5, 0.01, 0.0, 0.0]; // kein „nichts“, Wertsache (< 3 %), erster Eintrag, Menge 1
    const rare = B.rollLoot(() => seq.shift() ?? 0, false);
    expect(rare).toEqual({ kind: 'item', itemId: 71, amount: 1 });
    const cashSeq = [0.5, 0.1, 0.99]; // kein „nichts“, Schwarzgeld (< 25 %), Höchstbetrag
    expect(B.rollLoot(() => cashSeq.shift() ?? 0, true)).toEqual({ kind: 'cash', amount: 496 }); // giveDirtyMoney rundet auf 100-$-Bündel
  });
  it('Beute kommt nie aus Spielerbesitz: Tabelle enthält nur feste NPC-Items', () => {
    for (const e of [...B.COMMON_LOOT, ...B.RARE_LOOT]) expect([28, 29, 30, 31, 40, 71, 72]).toContain(e.itemId);
  });
});

describe('Sperren', () => {
  it('Eigentümer online, Firmensitz, eigenes Zuhause, Staatsfraktion, jemand im Haus', () => {
    const h = houses.houseById(5)!;
    expect(B.burglaryBlocked(thief, h)).toBeNull();
    online(owner); // Charakter-ID 200 = Eigentümer
    expect(B.burglaryBlocked(thief, h)).toContain('zu Hause');
    offline(owner);
    thief.fractionId = 2;
    expect(B.burglaryBlocked(thief, h)).toContain('Job');
    thief.fractionId = 12; // Gang
    expect(B.burglaryBlocked(thief, h)).toBeNull();
    thief.ownHouse = 5;
    expect(B.burglaryBlocked(thief, h)).toContain('eigenes Zuhause');
    thief.ownHouse = 0;
    online(cop);
    cop.inHouseId = 5;
    expect(B.burglaryBlocked(thief, h)).toContain('Im Haus ist jemand');
    cop.inHouseId = -1;
    houses.setHouses([house({ ownerBusinessID: 9, ownerCharacterID: 0 })], [INTERIOR]);
    expect(B.burglaryBlocked(thief, houses.houseById(5)!)).toContain('Firmensitz');
  });
  it('Mindestanzahl SAPD im Dienst (ohne Schnellmodus), unbewohnte Häuser per Einstellung', async () => {
    tuning.setQuickTest(false);
    const h = houses.houseById(5)!;
    expect(B.burglaryBlocked(thief, h)).toContain('zu wenig Polizisten'); // Standard 2
    const cop2 = await mk(4, 'Cleo');
    cop2.fractionId = 2;
    cop2.duty = true;
    online(cop);
    online(cop2);
    expect(B.burglaryBlocked(thief, h)).toBeNull();
    tuning.setQuickTest(true);
    const settings = await import('../src/server/core/server-settings');
    await settings.setSetting(fakeDb as unknown as Queryable, 'burglary.allowUnowned', false, 1);
    houses.setHouses([house({ sold: 0, ownerCharacterID: 0 })], [INTERIOR]);
    expect(B.burglaryBlocked(thief, houses.houseById(5)!)).toContain('nichts zu holen');
    settings.resetSettingValues();
  });
  it('Gesamtprüfung 13.12.2026: Einbruch abgelehnt + Fahrzeug in Reichweite → Dietrich geht an den Fahrzeugdiebstahl', () => {
    online(owner); // Eigentümer online → Einbruch würde abgelehnt
    vehicles.push(900);
    coords.set(900, [2, 0, 0]); // 2 m von der Haustür (Aufbruch-Reichweite 3,5 m)
    expect(B.interceptHouseLockpick(thief.player, thief)).toBe(false);
    expect(texts(1)).toEqual([]);
    coords.set(900, [20, 0, 0]); // außer Reichweite → Fehlermeldung des Einbruchs wie bisher
    expect(B.interceptHouseLockpick(thief.player, thief)).toBe(true);
    expect(texts(1).at(-1)).toContain('zu Hause');
    offline(owner);
    coords.set(900, [2, 0, 0]); // Einbruch möglich → Einbruch hat an der Haustür weiter Vorrang
    expect(B.interceptHouseLockpick(thief.player, thief)).toBe(true);
    expect(thief.itemUse).toBe(true);
  });
  it('kein Haus an der Tür → andere Dietrich-Abfänger (Fahrzeug, Türen) laufen weiter', () => {
    coords.set(1, [50, 50, 0]);
    expect(B.interceptHouseLockpick(thief.player, thief)).toBe(false);
  });
  it('Einbruch-Abfänger steht vor dem Fahrzeugdiebstahl (interceptItemUse first)', async () => {
    const order: string[] = [];
    uses.interceptItemUse(999, () => (order.push('a'), false));
    uses.interceptItemUse(999, () => (order.push('b'), false), true);
    thief.inv.addItem(999, 1);
    await uses.dispatchItemUse(thief.player, thief, 999);
    expect(order).toEqual(['b', 'a']);
  });
});

describe('Ablauf', () => {
  it('Erfolg: Sicherheitsalarm mit Hausnummer, Sperren, im Haus, Mail an Eigentümer, Protokoll', async () => {
    online(cop);
    await breakIn();
    expect(thief.inHouseId).toBe(5);
    expect(thief.player.dimension).toBe(houses.HOUSE_BUCKET_BASE + 5);
    expect(B.burglarySession(thief.characterId)).toBeTruthy();
    // SECALARM 19.12.2026: Notruf erst nach erfolgreichem Aufbrechen
    const calls = [...service.serviceCalls('lspd').values()];
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ name: 'Haus Nr. 5', text: 'Es wurde ein Sicherheitsalarm gemeldet', x: houses.houseById(5)!.x, y: houses.houseById(5)!.y });
    expect(texts(3).some((t) => t.includes('Es wurde ein Sicherheitsalarm gemeldet: Haus Nr. 5'))).toBe(true);
    const mail = sqlOf('INSERT INTO `character_emails`')[0]!;
    expect(mail.params[0]).toBe(200);
    expect(mail.params[2]).toBe('Bei dir wurde eingebrochen');
    expect(String(mail.params[3])).toContain('kein Schaden');
    expect(sqlOf('INSERT INTO `crime_burglaries`')[0]!.params).toEqual([5, 100, 10, 200, 'success']);
    // Haus und Spieler gesperrt
    thief.inHouseId = -1;
    B.burglaryTick();
    expect(B.burglaryBlocked(thief, houses.houseById(5)!)).toContain('erst eingebrochen');
  });

  it('Fehlschlag: kein Zutritt, Dietrich kann brechen, Protokoll „failed“, kein Alarm', async () => {
    await breakIn(fixed(0.99)); // Erfolg nein, Verlust bei Fehlschlag (50 %) nein
    expect(thief.inHouseId).toBe(-1);
    expect(thief.inv.getItemAmount(65)).toBe(1);
    expect(texts(1)).toContain('Das Schloss hält – versuch es nochmal.');
    expect(sqlOf('INSERT INTO `crime_burglaries`')[0]!.params.at(-1)).toBe('failed');
    const seq = [0.99, 0.1]; // Fehlschlag, Dietrich bricht
    await breakIn(() => seq.shift() ?? 0.99);
    expect(thief.inv.getItemAmount(65)).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(service.serviceCalls('lspd').size).toBe(0); // Alarm nur bei Erfolg
  });

  it('Durchsuchen: Beute ins Inventar, Mindestabstand, begrenzte Anzahl; Hauslager bleibt zu', async () => {
    await breakIn();
    coords.set(1, [100, 100, 10]);
    const s = B.burglarySession(thief.characterId)!;
    const total = s.searchesLeft;
    expect(B.searchSpot(thief.player, thief, () => 0.5)).toBe(true);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(s.searchesLeft).toBe(total - 1);
    expect(texts(1).some((t) => t.startsWith('Gefunden:'))).toBe(true);
    expect(sqlOf('UPDATE `crime_burglaries` SET `loot`').length).toBe(1);
    // gleiche Stelle
    B.searchSpot(thief.player, thief, () => 0.5);
    expect(texts(1).at(-1)).toContain('schon gesucht');
    // Hauslager: auch an der Kellerposition nicht für Einbrecher
    coords.set(1, [1094.988, -3101.776, -39.00363]);
    expect(houses.openHouseStorage(thief.player, thief)).toBeUndefined();
  });

  it('E während des Durchsuchens bricht ab und startet keine neue Durchsuchung', async () => {
    await breakIn();
    coords.set(1, [100, 100, 10]);
    B.searchSpot(thief.player, thief);
    // press_eWeste
    thief.itemUse = false;
    thief.task += 1;
    expect(B.searchSpot(thief.player, thief)).toBe(true);
    expect(texts(1).at(-1)).toBe('Durchsuchen abgebrochen.');
    expect(thief.itemUse).toBe(false);
  });

  it('Schwarzgeld über giveDirtyMoney (CRIME2) – Meldung mit ausgegebenem Betrag', async () => {
    const given: number[] = [];
    B.setBurglaryDirtyMoney((_c, amount) => (given.push(amount), { dirty: 300, cash: 0 }));
    await breakIn();
    coords.set(1, [100, 100, 10]);
    const seq = [0.5, 0.1, 0.5];
    B.searchSpot(thief.player, thief, () => seq.shift() ?? 0.5);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(given).toHaveLength(1);
    expect(texts(1)).toContain('Gefunden: 300 $ Schwarzgeld');
    B.setBurglaryDirtyMoney(null);
  });

  it('DIRTYONLY 15.12.2026: Bargeld-Fund nur als Schwarzgeld (kaufmännisch auf volle Bündel)', async () => {
    const { payDirtyMoney } = await import('../src/server/economy/laundering');
    B.setBurglaryDirtyMoney((c, amount) => payDirtyMoney(c, amount, 'Hauseinbruch'));
    thief.moneyHand = 0;
    await breakIn();
    coords.set(1, [100, 100, 10]);
    const seq = [0.5, 0.1, 0.37]; // kein „nichts“, Schwarzgeld, 100 + ⌊0,37 · 401⌋ = 248 $
    B.searchSpot(thief.player, thief, () => seq.shift() ?? 0.5);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(texts(1)).toContain('Gefunden: 200 $ Schwarzgeld');
    expect(texts(1)).not.toContain('Bargeld');
    expect(thief.inv.getItemAmount(710)).toBe(2);
    expect(thief.moneyHand).toBe(0);
    B.setBurglaryDirtyMoney(null);
  });

  it('HEAT2 (14.12.2026): Heat beim erfolgreichen Aufbrechen und je Beutewert (Bargeld, Hehlerwert), nicht beim Fehlschlag', async () => {
    const H = await import('../src/server/fraction/heat');
    H.resetHeatForTests();
    await breakIn(fixed(0.99)); // Fehlschlag
    expect(H.heatOf('c:100')).toBe(0);
    await breakIn();
    expect(H.heatOf('c:100')).toBe(H.HEAT.burglaryBreakIn);
    expect(H.heatEntry('c:100')!.activity).toBe('burglary');
    expect(H.heatEntry('c:100')!.pos).toEqual({ x: 0, y: 0, z: 0 }); // Haustür, nicht Innenraum
    B.setBurglaryDirtyMoney(() => ({ dirty: 300, cash: 50 }));
    coords.set(1, [100, 100, 10]);
    const cash = [0.5, 0.1, 0.5];
    B.searchSpot(thief.player, thief, () => cash.shift() ?? 0.5);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(H.heatOf('c:100')).toBeCloseTo(H.HEAT.burglaryBreakIn + 0.35 * H.HEAT.burglaryLootPer1000);
    B.setBurglaryDirtyMoney(null);
    coords.set(1, [104, 100, 10]);
    const gold = [0.5, 0.01, 0.1, 0]; // kein „nichts“, Wertsache, Goldbarren (Hehlerpreis 6.000 $)
    const before = H.heatOf('c:100');
    B.searchSpot(thief.player, thief, () => gold.shift() ?? 0);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(thief.inv.getItemAmount(71)).toBe(1);
    expect(H.heatOf('c:100')).toBeCloseTo(before + 6 * H.HEAT.burglaryLootPer1000);
  });

  it('Verlassen durch die abgeschlossene Tür, Polizei im Dienst darf während des Einbruchs hinein und wieder hinaus', async () => {
    online(cop);
    await breakIn();
    expect(houses.houseById(5)!.open).toBe(false);
    expect(B.burglaryMayPass(thief, 5)).toBe(true);
    expect(B.burglaryMayPass(owner, 5)).toBe(false);
    houses.enterHouse(cop.player, cop, 5); // Polizist an der Tür (0,0,0)
    expect(cop.inHouseId).toBe(5);
    // Einbrecher ist raus → Einbruch endet; Polizist kommt trotzdem wieder hinaus, andere Häuser nicht
    thief.inHouseId = -1;
    B.burglaryTick();
    expect(B.burglarySession(thief.characterId)).toBeUndefined();
    expect(B.burglaryMayPass(thief, 5)).toBe(false);
    expect(B.burglaryMayPass(cop, 5)).toBe(true);
    expect(B.burglaryMayPass(cop, 6)).toBe(false);
    cop.duty = false;
    expect(B.burglaryMayPass(cop, 5)).toBe(false);
  });
});
