import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * HOME2 (14.12.2026): Umkleide im eigenen Haus, Hausbesichtigung, Persistenz/Erfolge der Routenjob-Berufserfahrung,
 * Migration V088. Ablauf der Routenjobs selbst: tests/jobs-routes.test.ts („HOME2 – Berufserfahrung Routenjobs“).
 */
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
  GetEntityHeading: () => 45,
  SetEntityHeading: () => undefined,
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
const dq = { warrant: false, routeExp: [] as Row[], routeMax: [] as Row[] };
const load = { houses: [] as Row[], interiors: [] as Row[], renters: [] as Row[], keys: [] as Row[] };
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('FROM `house_interior`')) return load.interiors as T[];
    if (sql.includes('FROM `house` WHERE `disabled` = 0')) return load.houses as T[];
    if (sql.includes('FROM `house_renter`')) return load.renters as T[];
    if (sql.includes('FROM `house_key`')) return load.keys as T[];
    if (sql.includes('FROM `warrants`')) return (dq.warrant ? [{ found: 1 }] : []) as unknown as T[];
    if (sql.includes('MAX(`tours`)')) return dq.routeMax as T[];
    if (sql.includes('FROM `character_route_experience`')) return dq.routeExp as T[];
    if (sql.includes('FROM `characters` WHERE `id` IN')) return [] as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 1 };
  },
};

type Ch = import('../src/server/character/character').Character;
let a: Ch; // Besitzer Haus 5 (charId 100)
let b: Ch; // Besucher/Interessent (charId 200)
let H: typeof import('../src/server/housing/houses');
let V: typeof import('../src/server/housing/house-viewing');
let X: typeof import('../src/server/economy/route-experience');
let SS: typeof import('../src/server/core/server-settings');
let hooks: typeof import('../src/server/core/hooks').hooks;
let pressE: typeof import('../src/server/keypress/press-e').pressE;
let commandHandler: typeof import('../src/server/chat/registry').commandHandler;
let commandMeta: typeof import('../src/server/chat/registry').commandMeta;

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const cmd = async (c: Ch, text: string) => {
  const words = text.split(' ');
  await commandHandler(words[0]!)!({ p: c.player, c, message: text, words, check: text.toLowerCase().split(' ') });
};
let testNo = 0;
const DOOR5 = [100, 100, 30];
const DOOR7 = [500, 500, 30];
const INTERIOR = [300, 300, 10];

const houseRow = (over: Row = {}): Row => ({
  id: 5, x: 100, y: 100, z: 30, price: 500000, rent: 150, renterLimit: 2, buildingLevel: 0, interior: 3, ownerCharacterID: 100, ownerBusinessID: null,
  sold: 1, open: 0, income: 0, disabled: 0, mlo: 0, hasGarage: 0, vehLimit: 2, allowGarage: 1, hasBasement: 1, basementWeight: 100, housePay: 300,
  ...over,
});
/** Haus 7: unverkauft, Haus 8: unverkauftes MLO-Haus */
const forSale = (over: Row = {}) => houseRow({ id: 7, x: 500, y: 500, z: 30, ownerCharacterID: null, sold: 0, hasBasement: 0, ...over });

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  H = await import('../src/server/housing/houses');
  V = await import('../src/server/housing/house-viewing');
  X = await import('../src/server/economy/route-experience');
  SS = await import('../src/server/core/server-settings');
  ({ hooks } = await import('../src/server/core/hooks'));
  ({ pressE } = await import('../src/server/keypress/press-e'));
  ({ commandHandler, commandMeta } = await import('../src/server/chat/registry'));
  (await import('../src/server/vehicles/keys')).registerKeys();
  H.registerHouses();
  V.registerHouseViewing();
  X.registerRouteExperience();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, first: string): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = 'Acc' + src;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    c.spawned = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 'Anna');
  b = mk(2, 'Ben');
  load.interiors = [
    { id: 3, name: 'Klein', locX: INTERIOR[0], locY: INTERIOR[1], locZ: INTERIOR[2], rotation: 90, ipl: 'apa_v_mp_h_01' },
    { id: 41, name: 'Keller', locX: 1094.988, locY: -3101.776, locZ: -39.00363, rotation: 0, ipl: 'keller' },
  ];
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  // je Test eine Stunde weiter: Ratenlimit der Client-Events (core/events) ist wieder voll
  vi.setSystemTime(new Date(Date.UTC(2026, 11, 14, 12) + ++testNo * 3_600_000));
  emitted.length = 0;
  executed.length = 0;
  inVeh.clear();
  buckets.clear();
  dq.warrant = false;
  V.resetHouseViewings();
  SS.resetSettingValues();
  coords.set(1, [...DOOR5]);
  coords.set(2, [...DOOR7]);
  load.renters = [];
  load.keys = [];
  for (const c of [a, b]) {
    Object.assign(c, { ownHouse: -1, inHouseId: -1, inInterior: false, inBasement: false, moneyHand: 1_000_000, dead: false, cuffed: false, policeCuffed: false, inPrison: false, lastKnownPosition: null });
  }
  a.ownHouse = 5;
  load.houses = [houseRow(), forSale(), forSale({ id: 8, x: 600, y: 600, mlo: 1 })];
  await H.loadHouses(fakeDb);
});
afterEach(() => {
  vi.useRealTimers();
});

/** Charakter ins Haus 5 setzen wie enterHouse */
const insideHouse5 = (c: Ch) => {
  c.inInterior = true;
  c.inHouseId = 5;
  buckets.set(c.player.id, H.HOUSE_BUCKET_BASE + 5);
  coords.set(c.player.id, [...INTERIOR]);
};

describe('HOME2 – Umkleide im eigenen Haus', () => {
  it('/umkleide ist als Spielerbefehl beschrieben (/befehle)', () => {
    expect(commandMeta('/umkleide')).toMatchObject({ group: 'Allgemein' });
  });
  it('Besitzer im eigenen Haus (und Keller): Umkleide-Fenster mit eigenem Bestand', async () => {
    insideHouse5(a);
    await cmd(a, '/umkleide');
    expect(to(1, 'window_show').at(-1)!.args).toEqual(['ClothChange']);
    expect(to(1, 'mouse_set').at(-1)!.args).toEqual([true]);
    a.inBasement = true; // Keller: gleicher Haus-Bucket
    emitted.length = 0;
    await cmd(a, '/umkleide');
    expect(to(1, 'window_show')).toHaveLength(1);
  });
  it('Mieter und Schlüsselinhaber dürfen, Besucher nicht', async () => {
    insideHouse5(b);
    await cmd(b, '/umkleide');
    expect(to(2, 'window_show')).toHaveLength(0);
    expect(notes(2).at(-1)).toBe('Deinen Kleiderschrank gibt es nur in deinem Haus (Besitzer, Mieter oder mit Schlüssel)!');
    H.houseById(5)!.renters.set(200, 150);
    await cmd(b, '/umkleide');
    expect(to(2, 'window_show')).toHaveLength(1);
    H.houseById(5)!.renters.delete(200);
    H.houseById(5)!.keys.add(200);
    await cmd(b, '/umkleide');
    expect(to(2, 'window_show')).toHaveLength(2);
  });
  it('Ort serverseitig: außerhalb, falscher Bucket, fremdes Haus-Bucket, Firmensitz, im Fahrzeug, gefesselt → nein', async () => {
    await cmd(a, '/umkleide'); // an der Tür, nicht im Haus
    insideHouse5(a);
    buckets.set(1, 0); // inHouseId stimmt, aber nicht im Haus-Bucket (z. B. per Admin herausgesetzt)
    await cmd(a, '/umkleide');
    buckets.set(1, H.HOUSE_BUCKET_BASE + 7);
    await cmd(a, '/umkleide');
    buckets.set(1, H.HOUSE_BUCKET_BASE + 5);
    inVeh.set(1, 77);
    await cmd(a, '/umkleide');
    inVeh.clear();
    a.cuffed = true;
    await cmd(a, '/umkleide');
    a.cuffed = false;
    H.houseById(5)!.ownerBusinessId = 3;
    await cmd(a, '/umkleide');
    expect(to(1, 'window_show')).toHaveLength(0);
    expect(notes(1)).toContain('Das geht gerade nicht!');
  });
});

describe('HOME2 – Hausbesichtigung', () => {
  const start = async (c: Ch = b, id = 7) => {
    await call('house_view', c.player.id, id);
    await vi.advanceTimersByTimeAsync(0);
  };

  it('Fensterdaten: „Besichtigen“ nur für unverkaufte Häuser mit Interior, nicht für MLO/verkauft', async () => {
    await pressE(b.player, b);
    const data = JSON.parse(String(to(2, 'window_show').at(-1)!.args[1]));
    expect(data).toMatchObject({ houseID: 7, sold: false, canView: true, viewing: false });
    coords.set(2, [600, 600, 30]);
    await pressE(b.player, b);
    expect(JSON.parse(String(to(2, 'window_show').at(-1)!.args[1]))).toMatchObject({ houseID: 8, canView: false });
    coords.set(2, [...DOOR5]);
    await pressE(b.player, b);
    expect(JSON.parse(String(to(2, 'window_show').at(-1)!.args[1]))).toMatchObject({ houseID: 5, canView: false });
  });

  it('Start: eigener Bucket, Interior, IPL, Countdown; Lager/Umkleide/Garage gesperrt (nie „im Haus“)', async () => {
    await start();
    expect(buckets.get(2)).toBe(V.VIEWING_BUCKET_BASE + b.accountId);
    expect(coords.get(2)).toEqual(INTERIOR);
    expect(to(2, 'house_setIPL').at(-1)!.args).toEqual(['apa_v_mp_h_01']);
    expect(to(2, 'house_viewing_start').at(-1)!.args).toEqual([7, 120]);
    expect(b.inInterior).toBe(true);
    expect(b.inHouseId).toBe(-1);
    expect(V.viewingOf(b)?.houseId).toBe(7);
    expect(H.openHouseStorage(b.player, b)).toBeUndefined();
    expect(H.wardrobeHouse(b.player, b)).toBeUndefined();
    // Position wird während der Besichtigung nicht gespeichert
    expect(b.positionToSave()).toBeNull();
    // Garage/Abschließen nur an der Tür (SEC-48) – von innen nicht erreichbar
    expect(H.houseAtDoor(b.player, 7)).toBeUndefined();
  });

  it('Nur an der Tür, nur unverkauft, nicht MLO; Sperren: gefesselt, Fahrzeug, tot, Haft, Haftbefehl', async () => {
    coords.set(2, [900, 900, 30]);
    await start();
    expect(V.viewingOf(b)).toBeUndefined();
    coords.set(2, [...DOOR5]);
    await start(b, 5);
    expect(notes(2).at(-1)).toBe('Besichtigen kannst du nur Häuser, die zum Verkauf stehen.');
    coords.set(2, [600, 600, 30]);
    await start(b, 8);
    expect(notes(2).at(-1)).toBe('Dieses Haus kann nicht besichtigt werden.');
    coords.set(2, [...DOOR7]);
    b.cuffed = true;
    await start();
    expect(notes(2).at(-1)).toBe('Gefesselt kannst du kein Haus besichtigen!');
    b.cuffed = false;
    inVeh.set(2, 55);
    await start();
    expect(notes(2).at(-1)).toBe('Steig zuerst aus deinem Fahrzeug aus!');
    inVeh.clear();
    b.inPrison = true;
    await start();
    b.inPrison = false;
    dq.warrant = true;
    await start();
    expect(notes(2).at(-1)).toBe('Gegen dich liegt ein Haftbefehl vor – der Makler zeigt dir kein Haus.');
    expect(V.viewingOf(b)).toBeUndefined();
    expect(buckets.get(2) ?? 0).toBe(0);
  });

  it('Ablauf nach der eingestellten Zeit: zurück an den Startpunkt (Bucket 0), Countdown aus', async () => {
    await SS.setSetting(fakeDb, 'houses.viewingSeconds', 60, 1);
    await start();
    expect(to(2, 'house_viewing_start').at(-1)!.args).toEqual([7, 60]);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(V.viewingOf(b)).toBeDefined();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(V.viewingOf(b)).toBeUndefined();
    expect(buckets.get(2)).toBe(0);
    expect(coords.get(2)).toEqual(DOOR7);
    expect(b.inInterior).toBe(false);
    expect(to(2, 'house_viewing_end')).toHaveLength(1);
    expect(notes(2)).toContain('Die Besichtigungszeit ist abgelaufen.');
  });

  it('Abklingzeit gegen Missbrauch (Standard 5 Minuten), auch nach Verlassen', async () => {
    await start();
    await call('house_viewing_leave', 2);
    expect(coords.get(2)).toEqual(DOOR7);
    await start();
    expect(notes(2).at(-1)).toBe('Du kannst erst in 5 Minuten wieder ein Haus besichtigen.');
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await start();
    expect(V.viewingOf(b)?.houseId).toBe(7);
  });

  it('E öffnet das Besichtigungsfenster; Kaufen aus der Besichtigung → Besitzer, bleibt im eigenen Haus-Bucket', async () => {
    await start();
    await pressE(b.player, b);
    const data = JSON.parse(String(to(2, 'window_show').at(-1)!.args[1]));
    expect(data).toMatchObject({ houseID: 7, viewing: true, canView: false, sold: false });
    // Kauf fremder Häuser aus der Besichtigung bleibt gesperrt (nur Tür bzw. besichtigtes Haus)
    expect(H.houseForPurchase(b.player, b, 5)).toBeUndefined();
    await call('house_buyHouse', 2, 7);
    const h = H.houseById(7)!;
    expect(h.sold).toBe(true);
    expect(h.ownerCharacterId).toBe(200);
    expect(b.ownHouse).toBe(7);
    expect(b.moneyHand).toBe(500_000);
    expect(V.viewingOf(b)).toBeUndefined();
    expect(buckets.get(2)).toBe(H.HOUSE_BUCKET_BASE + 7);
    expect(b.inHouseId).toBe(7);
    expect(b.inInterior).toBe(true);
    expect(to(2, 'house_viewing_end')).toHaveLength(1);
    // jetzt eigenes Haus: Umkleide erlaubt; Ablauf-Timer teleportiert nicht mehr
    expect(H.wardrobeHouse(b.player, b)?.id).toBe(7);
    await vi.advanceTimersByTimeAsync(130_000);
    expect(buckets.get(2)).toBe(H.HOUSE_BUCKET_BASE + 7);
  });

  it('Verbindungsende: Startpunkt als Position gespeichert, nie das Interior', async () => {
    await start();
    await hooks.playerLeaving.run(b.player);
    expect(V.viewingOf(b)).toBeUndefined();
    expect(b.inInterior).toBe(false);
    expect(b.lastKnownPosition).toEqual({ x: DOOR7[0], y: DOOR7[1], z: DOOR7[2] });
    b.online = false;
    expect(b.positionToSave()).toMatchObject({ x: DOOR7[0], y: DOOR7[1], z: DOOR7[2] });
    b.online = true;
  });

  it('Tod beendet die Besichtigung mit Rückweg; versetzt ein anderes System den Spieler, kein Zurückteleportieren', async () => {
    await start();
    await hooks.characterDied.run(b.player, 'standard');
    expect(V.viewingOf(b)).toBeUndefined();
    expect(coords.get(2)).toEqual(DOOR7);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await start();
    buckets.set(2, 4242); // z. B. Adminjail
    coords.set(2, [1, 2, 3]);
    await vi.advanceTimersByTimeAsync(130_000);
    expect(V.viewingOf(b)).toBeUndefined();
    expect(coords.get(2)).toEqual([1, 2, 3]);
    expect(buckets.get(2)).toBe(4242);
  });

  it('/besichtigen an der Tür startet, erneut verlassen; abschaltbar über die Einstellung', async () => {
    expect(commandMeta('/besichtigen')).toMatchObject({ group: 'Allgemein' });
    await cmd(b, '/besichtigen');
    await vi.advanceTimersByTimeAsync(0);
    expect(V.viewingOf(b)?.houseId).toBe(7);
    await cmd(b, '/besichtigen');
    expect(V.viewingOf(b)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await SS.setSetting(fakeDb, 'houses.viewingEnabled', false, 1);
    await start();
    expect(notes(2).at(-1)).toBe('Hausbesichtigungen sind derzeit nicht möglich.');
  });
});

describe('HOME2 – Berufserfahrung: Speichern, Laden, Erfolge, Migration', () => {
  beforeEach(() => X.resetRouteExperience());

  it('Laden je Charakter, Speichern gebündelt als Upsert mit GREATEST, nur geänderte Jobs', async () => {
    dq.routeExp = [{ job_id: 7, tours: 12 }, { job_id: 99, tours: 500 }];
    await X.loadRouteExperienceForTests(a, fakeDb);
    expect(X.toursOf(a, 7)).toBe(12);
    expect(X.toursOf(a, 99)).toBe(0); // kein Routenjob
    X.recordRouteTour(a, 9);
    X.recordRouteTour(a, 9);
    executed.length = 0;
    await X.saveRouteExperienceForTests(a.characterId, fakeDb);
    expect(executed).toHaveLength(1);
    expect(executed[0]!.sql).toContain('INSERT INTO `character_route_experience`');
    expect(executed[0]!.sql).toContain('GREATEST(`tours`, VALUES(`tours`))');
    expect(executed[0]!.params).toEqual([100, 9, 2]);
    executed.length = 0;
    await X.saveRouteExperienceForTests(a.characterId, fakeDb);
    expect(executed).toHaveLength(0); // nichts geändert
  });

  it('Erfolge: Zustands-Lader liefert die höchste Stufe; Erfolge für Stufe 2/3/5 existieren', async () => {
    dq.routeMax = [{ tours: 31 }];
    expect(await X.routeAchievementStats(100, fakeDb)).toEqual([['routeLevel', 3]]);
    dq.routeMax = [];
    expect(await X.routeAchievementStats(100, fakeDb)).toEqual([['routeLevel', 1]]);
    const A = await import('../src/server/character/achievements');
    expect(['route_exp_2', 'route_exp_3', 'route_exp_5'].map((id) => A.achievementById(id)?.target)).toEqual([2, 3, 5]);
    expect(A.achievementById('route_exp_5')?.stat).toBe('routeLevel');
  });

  it('V088: Tabelle additiv mit Primärschlüssel (character_id, job_id)', async () => {
    const { ROUTE_EXPERIENCE_MIGRATIONS } = await import('../src/server/migrations/v088-route-experience');
    expect(ROUTE_EXPERIENCE_MIGRATIONS.map((m) => m.version)).toEqual([88]);
    const sql: string[] = [];
    await ROUTE_EXPERIENCE_MIGRATIONS[0]!.up({
      db: { execute: async (s: string) => (sql.push(s), { affectedRows: 0, insertId: 0 }), query: async () => [] },
      log: () => undefined,
      tableExists: async () => false,
      columnExists: async () => false,
      addColumnIfMissing: async () => false,
    } as unknown as Parameters<(typeof ROUTE_EXPERIENCE_MIGRATIONS)[number]['up']>[0]);
    expect(sql[0]).toContain('CREATE TABLE IF NOT EXISTS `character_route_experience`');
    expect(sql[0]).toContain('PRIMARY KEY (`character_id`, `job_id`)');
    expect(sql[0]).toContain('utf8mb4_general_ci');
  });
});
