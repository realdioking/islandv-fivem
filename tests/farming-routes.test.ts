import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** Phase 3 Wirtschaft: legale Routen (Blips in Produktfarbe), keine illegalen Blips, Feld-Hinweise legal/illegal. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const g = globalThis as Record<string, unknown>;
const coords = new Map<number, [number, number, number]>();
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
  GetHashKey: () => 1,
  Player: () => ({ state: { set: () => undefined } }),
  GetPlayerRoutingBucket: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  GetEntityHealth: () => 200,
  GetPedArmour: () => 0,
  SetEntityHealth: () => undefined,
  SetPedArmour: () => undefined,
  DropPlayer: () => undefined,
  source: 0,
});


type Field = import('../src/server/economy/farming').Field;
type Ch = import('../src/server/character/character').Character;
let FR: typeof import('../src/server/economy/farming-routes');
let cop: Ch;
let one: Ch;
const field = (id: number, itemId: number, x: number, name: string, distance = 5): Field => ({
  id, name, pos: { x, y: 0, z: 10 }, itemId, min: 1, max: 2, distance, farmingTime: 5, needItem: -1, animDict: '', animName: '', animFlag: 0,
});
// Ausschnitt der echten Daten: Wein (41→42), Orangen (43→44), Dreck (104, zwei Käufer), Eisen (keine Verkaufsroute), Koka (illegal)
const fields = [field(2, 41, 0, 'Weinfeld', 40), field(3, 41, 60, 'Weinfeld', 40), field(8, 43, 1000, 'Orangenbaum'), field(9, 43, 1010, 'Orangenbaum'),
  field(151, 104, 3000, 'Dreck', 4), field(36, 45, 4000, 'Eisenmiene', 10), field(86, 59, 6000, 'Kokainblätter', 15), field(87, 59, 6020, 'Kokainblätter', 15)];
const proc = (id: number, itemId: number, outItem: number, name: string) => ({ id, name, pos: { x: id * 100, y: 500, z: 10 }, itemId, amount: 10, outItem, outAmount: 2, time: 60, fractionId: 0 });
const processors = [proc(2, 41, 42, 'Wein Verarbeiter'), proc(3, 43, 44, 'Orangensaft Verarbeiter'), proc(5, 45, 29, 'Eisen Verarbeiter'), proc(13, 59, 60, 'Kokainpaste Verarbeiter')];
const seller = (id: number, itemId: number, name: string) => ({ id, name, pos: { x: id * 100, y: 900, z: 10 }, itemId, amount: 1, price: 5, fractionId: -1 });
const sellers = [seller(2, 42, 'Weinkäufer'), seller(3, 44, 'Orangensaftkäufer'), seller(4, 104, 'Dreck Käufer Links'), seller(5, 104, 'Dreck Käufer Rechts')];
const notes = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => String((JSON.parse(String(e.args[0])) as { text: string }).text));
const world = () => emitted.filter((e) => e.name === 'iv:world:add').map((e) => JSON.parse(String(e.args[0])) as { kind: string; name?: string; color?: number; sprite?: number; category?: string; x: number });

beforeAll(async () => {
  FR = await import('../src/server/economy/farming-routes');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { loaded: true, online: true });
    chars.characters.set(p.accountId, c);
    return c;
  };
  one = mk(1);
  cop = mk(2);
  Object.assign(cop, { fractionId: 2, duty: true });
});
beforeEach(() => {
  emitted.length = 0;
});

describe('Routen', () => {
  it('nur Ketten bis zu einem Käufer; Dreck mit zwei Käufern = eine Farbe; Koka und Eisen ohne Route', () => {
    const r = FR.legalRoutes(fields, processors, sellers);
    expect(r.map((x) => x.seller.name)).toEqual(['Weinkäufer', 'Orangensaftkäufer', 'Dreck Käufer Links', 'Dreck Käufer Rechts']);
    expect(r[0]!.processors.map((p) => p.name)).toEqual(['Wein Verarbeiter']);
    expect(r[2]!.processors).toEqual([]);
    expect(new Set(r.map((x) => x.color)).size).toBe(3);
    expect(r[2]!.color).toBe(r[3]!.color);
    expect(r.flatMap((x) => x.clusters).some((c) => c.itemId === 59 || c.itemId === 45)).toBe(false);
  });
  it('Feldpunkte werden gebündelt: 2 Weinpunkte (60 m) = 1 Gruppe, Radius deckt beide Felder', () => {
    const c = FR.clusterFields(fields.filter((f) => f.itemId === 41));
    expect(c).toHaveLength(1);
    expect(c[0]!.center.x).toBe(30);
    expect(c[0]!.radius).toBe(70);
    expect(c[0]!.illegal).toBe(false);
    expect(FR.clusterFields(fields.filter((f) => f.itemId === 59))[0]!.illegal).toBe(true);
  });
  it('Welt: keine festen Bodenmarker mehr, ein Blip je Gruppe/Verarbeiter/Käufer, alle in Kategorie „farming“', () => {
    FR.setupFarmingWorld(fields, processors, sellers);
    const items = world();
    expect(items.filter((i) => i.kind === 'marker')).toHaveLength(0); // Punkt-zu-Punkt: Marker nur noch je Spieler
    const blips = items.filter((i) => i.kind === 'blip');
    expect(blips.map((i) => i.name)).toEqual(['Wein Verarbeiter', 'Weinkäufer', 'Orangensaft Verarbeiter', 'Orangensaftkäufer', 'Dreck Käufer Links', 'Dreck Käufer Rechts', 'Weinfeld', 'Orangenbaum', 'Dreck']);
    expect(blips.every((b) => b.category === 'farming')).toBe(true);
    const sprite = (n: string) => blips.find((i) => i.name === n)!.sprite;
    expect([sprite('Weinfeld'), sprite('Wein Verarbeiter'), sprite('Weinkäufer')]).toEqual([801, 365, 478]);
  });
  it('Feld-Blips im Abstand von 100 m (auch verschiedene Felder) werden einer – keine doppelten Blips', () => {
    const m = FR.mergeFieldBlips([
      { pos: { x: 0, y: 0, z: 0 }, name: 'Apfel', color: 1 },
      { pos: { x: 90, y: 0, z: 0 }, name: 'Birne', color: 2 },
      { pos: { x: 180, y: 0, z: 0 }, name: 'Apfel', color: 1 }, // Kette über Birne
      { pos: { x: 500, y: 0, z: 0 }, name: 'Wein', color: 3 },
    ]);
    expect(m.map((b) => b.name)).toEqual(['Apfel / Birne', 'Wein']);
    expect(m[0]!.pos.x).toBe(90);
    expect(m[0]!.color).toBe(1);
  });
  it('Testserver: zusätzlich legale Punkte ohne Route (Eisen) – nie Illegales (Koka, Gang-Verarbeiter, Drogenhändler)', () => {
    const gangProc = { ...proc(17, 207, 208, 'Ephidrin Verarbeiter'), fractionId: 2 };
    const weedProc = proc(7, 8, 9, 'Weed Verarbeiter');
    const drugSeller = seller(9, 209, 'Speed Dealer');
    FR.setupFarmingWorld(fields, [...processors, gangProc, weedProc], [...sellers, drugSeller], true);
    const blips = world().filter((i) => i.kind === 'blip');
    const names = blips.map((b) => b.name);
    expect(names).toEqual(expect.arrayContaining(['Eisenmiene', 'Eisen Verarbeiter']));
    for (const n of ['Kokainblätter', 'Kokainpaste Verarbeiter', 'Ephidrin Verarbeiter', 'Weed Verarbeiter', 'Speed Dealer']) expect(names).not.toContain(n);
    expect(new Set(blips.map((b) => b.sprite))).toEqual(new Set([801, 365, 478]));
    expect(blips.every((b) => b.category === 'farming')).toBe(true);
    // Eisen bekommt seine Produktfarbe statt der früheren Einheits-Testfarbe
    expect(blips.find((b) => b.name === 'Eisenmiene')!.color).toBe(FR.productColor([45]));
  });
});

describe('Blipfarben je Produkt', () => {
  it('Wein dunkelrot, Orangen orange, Dreck braun; Rohstoff und Produkt gleich; Unbekanntes = Fallback', () => {
    expect(FR.productColor([41])).toBe(76);
    expect(FR.productColor([42])).toBe(76);
    expect(FR.productColor([43])).toBe(17);
    expect(FR.productColor([44])).toBe(17);
    expect(FR.productColor([104])).toBe(56);
    expect(FR.productColor([99999])).toBe(FR.FALLBACK_COLOR);
    expect(FR.productColor([99999, 43])).toBe(17); // erstes bekanntes Item der Kette zählt
    const r = FR.legalRoutes(fields, processors, sellers);
    expect(r.map((x) => x.color)).toEqual([76, 17, 56, 56]);
  });
  it('jede Farbe in der Tabelle ist eine gültige GTA-Blipfarbe; illegale Waren haben keine Farbe', () => {
    for (const [, p] of FR.FARM_PRODUCTS) expect(Number.isInteger(p.color) && p.color >= 0 && p.color <= 85).toBe(true);
    for (const id of FR.ILLEGAL_GOODS) expect(FR.FARM_PRODUCTS.has(id)).toBe(false);
  });
  it('Illegal-Erkennung: Ware, Rohstoff oder Gang-Verarbeiter (fractionID 2)', () => {
    expect(FR.isIllegalProcessor(proc(13, 59, 60, 'Koka'))).toBe(true);
    expect(FR.isIllegalProcessor({ ...proc(18, 1, 2, 'X'), fractionId: 2 })).toBe(true);
    expect(FR.isIllegalProcessor(proc(2, 41, 42, 'Wein'))).toBe(false);
    expect(FR.isIllegalSeller(seller(9, 60, 'Koka-Käufer'))).toBe(true);
    expect(FR.isIllegalSeller(seller(2, 42, 'Weinkäufer'))).toBe(false);
  });
});

describe('Feld-Hinweise', () => {
  it('illegal: einmal je Betreten, nicht für Beamte im Dienst; erneut nach Verlassen', () => {
    FR.setupFarmingWorld(fields, processors, sellers);
    coords.set(1, [7000, 0, 10]);
    coords.set(2, [7000, 0, 10]);
    FR.tickFieldPresence();
    emitted.length = 0;
    coords.set(1, [6010, 0, 10]);
    coords.set(2, [6010, 0, 10]);
    FR.tickFieldPresence();
    FR.tickFieldPresence();
    expect(notes(1)).toEqual([FR.ILLEGAL_NOTIFY_TEXT]);
    expect(notes(2)).toEqual([]);
    coords.set(1, [7000, 0, 10]);
    FR.tickFieldPresence();
    coords.set(1, [6000, 0, 10]);
    FR.tickFieldPresence();
    expect(notes(1)).toHaveLength(2);
  });
  it('legal: neutraler Hinweis mit Produktnamen einmal je Betreten – auch für Beamte; kein Flackern am Rand', () => {
    FR.setupFarmingWorld(fields, processors, sellers);
    coords.set(1, [7000, 0, 10]);
    coords.set(2, [7000, 0, 10]);
    FR.tickFieldPresence();
    emitted.length = 0;
    coords.set(1, [1005, 0, 10]); // Orangenbaum
    coords.set(2, [1005, 0, 10]);
    FR.tickFieldPresence();
    FR.tickFieldPresence();
    expect(notes(1)).toEqual(['Du siehst Orangen, die man sammeln kann.']);
    expect(notes(2)).toEqual(['Du siehst Orangen, die man sammeln kann.']);
    const color = emitted.find((e) => e.target === 1 && e.name === 'notification_send')!.args[0];
    expect((JSON.parse(String(color)) as { color: string }).color).toBe('blue');
    // am Rand: 17 m vom Baum (Radius 5 + Eintritt 10 überschritten, Austritt 20 nicht) → bleibt drin, kein zweiter Hinweis
    coords.set(1, [1027, 0, 10]);
    FR.tickFieldPresence();
    coords.set(1, [1005, 0, 10]);
    FR.tickFieldPresence();
    expect(notes(1)).toHaveLength(1);
    coords.set(1, [3001, 0, 10]); // Dreck: anderes Feld, eigener Text
    FR.tickFieldPresence();
    expect(notes(1).at(-1)).toBe('Du siehst Dreck, den man sammeln kann.');
    expect(FR.currentFieldArea(one)!.itemId).toBe(104);
  });
});
