import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** ECO-06 Farming, Verarbeiter, Herstellung, Jobs, Angeln, Item-Händler, Sonderfahrzeuge. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const inVeh = new Map<number, number>();
const deleted: number[] = [];
const created: { model: number; z: number; obj: number }[] = [];
const rotated = new Map<number, number>();
let nextObj = 1000;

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
  GetAllVehicles: () => vehicles.map((v) => v.ent),
  DoesEntityExist: (e: number) => e > 0 && !deleted.includes(e),
  DeleteEntity: (e: number) => deleted.push(e),
  CreateObjectNoOffset: (model: number, _x: number, _y: number, z: number) => {
    const obj = nextObj++;
    created.push({ model, z, obj });
    return obj;
  },
  SetEntityRotation: (e: number, pitch: number) => rotated.set(e, pitch),
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  Entity: (e: number) => ({ state: { set: (k: string, v: unknown) => states.set(`${e}:${k}`, v) } }),
  source: 0,
});
const vehicles: { ent: number; model: number }[] = [];
const states = new Map<string, unknown>();
const locks = new Map<number, number>();
const seats = new Map<number, number>(); // Fahrzeug → Fahrer-Ped
const hash = (s: string) => [...s.toLowerCase()].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7);
Object.assign(g, {
  GetHashKey: hash,
  GetEntityModel: (e: number) => vehicles.find((v) => v.ent === e)?.model ?? 0,
  CreateVehicleServerSetter: (model: number, _t: string, x: number, y: number, z: number) => {
    const ent = nextObj++;
    vehicles.push({ ent, model });
    coords.set(ent, [x, y, z]);
    return ent;
  },
  SetVehicleColours: () => undefined,
  SetVehicleNumberPlateText: () => undefined,
  SetVehicleDoorsLocked: (e: number, s: number) => locks.set(e, s),
  GetPedInVehicleSeat: (veh: number) => seats.get(veh) ?? 0,
  NetworkGetNetworkIdFromEntity: (e: number) => e,
  GetEntityRoutingBucket: () => 0, // 13.12.2026 Schließ-Rückmeldung (vehicles/lock-feedback.ts)
});
vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined }));

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let F: typeof import('../src/server/economy/farming');
let J: typeof import('../src/server/economy/jobs');
let Fi: typeof import('../src/server/economy/fishing');
let S: typeof import('../src/server/economy/itemseller');
let SV: typeof import('../src/server/vehicles/special');
let V: typeof import('../src/server/vehicles/index');
let slots: typeof import('../src/server/inventory/slots');
let cont: typeof import('../src/server/inventory/containers');
let a: Ch;
let b: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const at = (src: number, x: number, y: number, z: number) => coords.set(src, [x, y, z]);
/** feste Zufallsfolge (zyklisch) */
const seq = (...v: number[]) => {
  let i = 0;
  return () => v[i++ % v.length]!;
};
/** Wert, der bei Next(lo, hi) genau k liefert */
const pick = (lo: number, hi: number, k: number) => (k - lo + 0.5) / (hi - lo);

const field = { id: 1, name: 'Eisen', pos: { x: 100, y: 0, z: 0 }, itemId: 45, min: 2, max: 2, distance: 5, farmingTime: 3, needItem: 46, animDict: 'd', animName: 'n', animFlag: 1 };
const proc = { id: 5, name: 'Eisen Verarbeiter', pos: { x: 200, y: 0, z: 0 }, itemId: 45, amount: 50, outItem: 29, outAmount: 2, time: 10, fractionId: 0 };
const seller = { id: 2, name: 'Weinkäufer', pos: { x: 300, y: 0, z: 0 }, itemId: 42, amount: 2, price: 75.99, fractionId: -1 };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([
    { itemID: 24, name: 'Tasche', weight: 0 },
    { itemID: 238, name: 'Rucksack', weight: 0 },
    { itemID: 45, name: 'Eisenerz', weight: 0.5 },
    { itemID: 46, name: 'Spitzhacke', weight: 0 },
    { itemID: 29, name: 'Eisen', weight: 1 },
    { itemID: 204, name: 'Golderz', weight: 0.1 },
    { itemID: 42, name: 'Wein', weight: 0.1 },
    { itemID: 28, name: 'Stahl', weight: 0.1 },
    { itemID: 30, name: 'Plastik', weight: 0.1 },
    { itemID: 192, name: 'Waffenteile', weight: 0.1 },
    { itemID: 210, name: 'Speed', weight: 0.1, usable: true },
    { itemID: 106, name: 'Angel', weight: 1.2 },
    { itemID: 107, name: 'Köder', weight: 0.1 },
    { itemID: 113, name: 'Karpfen', weight: 1 },
    { itemID: 133, name: 'Kleiner Karpfen', weight: 0.7 },
    { itemID: 281, name: 'Kleiner Delfin', weight: 1.8 },
    { itemID: 282, name: 'Delfin', weight: 2.1 },
    { itemID: 283, name: 'Großer Delfin', weight: 2.4 },
    { itemID: 285, name: 'Forellenbarsch', weight: 1.4 },
    { itemID: 119, name: 'Geldbündel', weight: 0 },
    { itemID: 120, name: 'Geldschein', weight: 0 },
  ]);
  F = await import('../src/server/economy/farming');
  J = await import('../src/server/economy/jobs');
  Fi = await import('../src/server/economy/fishing');
  S = await import('../src/server/economy/itemseller');
  SV = await import('../src/server/vehicles/special');
  V = await import('../src/server/vehicles/index');
  slots = await import('../src/server/inventory/slots');
  cont = await import('../src/server/inventory/containers');
  F.registerFarming();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fid: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.loaded = true;
    c.online = true;
    c.fractionId = fid;
    chars.characters.set(p.accountId, c);
    return c;
  };
  a = mk(1, 0);
  b = mk(2, 31);
});
beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  vehicles.length = 0;
  F.resetFarmingState();
  F.setFarmingData([field], [proc], [seller]);
  J.resetJobState();
  Fi.resetFishing();
  SV.clearSpecialVehicles();
  for (const c of [a, b]) {
    c.itemUse = false;
    c.animation = false;
    c.task = 0;
    c.dead = false;
    c.inJob = false;
    c.moneyHand = 0;
    c.workedMoney = 0;
    c.doubleFarmingUntil = null;
    c.inv.removeItems();
    c.inv.removeBackpackItems();
  }
  inVeh.clear();
});

describe('Farmfeld (Punkt-zu-Punkt)', () => {
  const enter = async () => {
    const FR = await import('../src/server/economy/farming-routes');
    FR.tickFieldPresence();
  };
  const goTo = (pt: { x: number; y: number; z: number }) => at(1, pt.x, pt.y, pt.z);
  it('Feld betreten → Punkt nur für diesen Spieler; falscher Punkt, zu schnell, ohne Werkzeug abgelehnt; Ertrag nach Takt, nächster Punkt', async () => {
    at(1, 130, 0, 0); // 30 m weg: außerhalb
    await enter();
    expect(to(1, 'farming_point')).toHaveLength(0);
    at(1, 108, 0, 0);
    at(2, 0, 0, 0);
    await enter();
    expect(to(1, 'farming_point')).toHaveLength(1);
    expect(to(2, 'farming_point')).toHaveLength(0);
    expect(notes(1)).toContain('Du siehst Eisen-Nuggets, die man sammeln kann.');
    const pt = F.farmPoint(a)!;
    expect(Math.hypot(pt.x - 100, pt.y)).toBeLessThanOrEqual(2.5); // Streuung höchstens Radius × 0,5
    expect(to(1, 'farming_point')[0]!.args).toEqual([pt.x, pt.y, pt.z]);
    // falscher Ort (4 m neben dem Punkt, aber im Feld): nicht zuständig, keine Ernte
    at(1, pt.x + 4, pt.y, 0);
    expect(F.pressEField(a.player, a)).toBe(false);
    // sofort am Punkt (schneller als laufen): abgelehnt + Anti-Cheat-Log
    goTo(pt);
    a.inv.addItem(46);
    expect(F.pressEField(a.player, a)).toBe(true);
    expect(notes(1)).toContain('Nicht so schnell!');
    expect(F.isFarming(a)).toBe(false);
    F.pressEField(a.player, a); // Spam: nur ein Log-Eintrag je Punkt
    await Promise.resolve();
    expect(executed.filter((e) => e.sql.includes('log_anticheat'))).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    a.inv.removeItem(46);
    expect(F.pressEField(a.player, a)).toBe(true);
    expect(notes(1)).toContain('Du hast nicht das richtige Werkzeug!');
    expect(F.isFarming(a)).toBe(false);
    a.inv.addItem(46);
    // im Fahrzeug nicht
    inVeh.set(1, 77);
    expect(F.pressEField(a.player, a)).toBe(false);
    inVeh.clear();
    expect(F.pressEField(a.player, a)).toBe(true);
    expect(F.isFarming(a)).toBe(true);
    // Phase 3: Takt 1,5× schneller – farmingTime 3 (Takt 4 s) → 3 s
    expect(to(1, 'progress_value').at(-1)!.args).toEqual([3]);
    expect(F.farmCountdown({ farmingTime: 5 })).toBe(3); // Takt 6 s → 4 s
    const r = seq(0.5, pick(1, 100, 3)); // Menge, dann Gold-Wurf 3 (13.12.2026 V6: Treffer bei ≤ 3 von 99)
    F.pressEField(a.player, a); // Spam während des Takts: kein zweiter Takt
    // Ertrag genau nach der angezeigten Dauer (3 s), nicht früher
    vi.advanceTimersByTime(2999);
    F.tickFarming(r);
    expect(a.inv.getItemAmount(45)).toBe(0);
    vi.advanceTimersByTime(1);
    F.tickFarming(r);
    expect(a.inv.getItemAmount(45)).toBe(2);
    expect(a.inv.getItemAmount(204)).toBe(1); // 13.12.2026 V6: 1 statt 2 Gold je Treffer
    expect(notes(1)).toContain('Du hast 2xEisenerz bekommen!');
    expect(F.isFarming(a)).toBe(false);
    // nächster Punkt
    expect(to(1, 'farming_point')).toHaveLength(2);
    const pt2 = F.farmPoint(a)!;
    expect(pt2).not.toEqual(pt);
    // am alten Punkt geht nichts mehr (sofern weit genug weg)
    if (Math.hypot(pt.x - pt2.x, pt.y - pt2.y) > 2.5) expect(F.pressEField(a.player, a)).toBe(false);
    // direkt nach der Ernte am neuen Punkt: zu schnell
    goTo(pt2);
    expect(F.pressEField(a.player, a)).toBe(true);
    expect(F.isFarming(a)).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(F.pressEField(a.player, a)).toBe(true);
    expect(F.isFarming(a)).toBe(true);
    // erneut E bricht den Takt ohne Ertrag ab, Punkt bleibt
    expect(F.stopFarmingByKey(a.player, a)).toBe(true);
    expect(F.isFarming(a)).toBe(false);
    expect(notes(1)).toContain('Du hast die Arbeit beendet!');
    expect(F.farmPoint(a)).toEqual(pt2);
    // Feld verlassen: Punkt weg
    at(1, 500, 0, 0);
    await enter();
    expect(to(1, 'farming_point_clear')).toHaveLength(1);
    expect(F.farmPoint(a)).toBeUndefined();
    expect(F.pressEField(a.player, a)).toBe(false);
  });
  it('vom Punkt weggezogen während des Takts: kein Ertrag', async () => {
    a.inv.addItem(46);
    at(1, 100, 0, 0);
    await enter();
    vi.advanceTimersByTime(1000);
    goTo(F.farmPoint(a)!);
    expect(F.pressEField(a.player, a)).toBe(true);
    at(1, 120, 0, 0);
    vi.advanceTimersByTime(3000);
    F.tickFarming(() => 0.5);
    expect(a.inv.getItemAmount(45)).toBe(0);
    expect(F.isFarming(a)).toBe(false);
  });
  it('Gewichtstasche zählt (BUG-113), volles Inventar: kein Start, Punkt bleibt', async () => {
    a.inv.addItem(46);
    a.inv.addItem(45, 19); // 9,5 kg
    a.inv.addItem(24); // +10 kg
    at(1, 100, 0, 0);
    await enter();
    vi.advanceTimersByTime(1000);
    goTo(F.farmPoint(a)!);
    F.pressEField(a.player, a);
    vi.advanceTimersByTime(3000);
    F.tickFarming(() => 0.9);
    expect(a.inv.getItemAmount(45)).toBe(21);
    a.inv.removeItem(24);
    const pt = F.farmPoint(a)!;
    goTo(pt);
    vi.advanceTimersByTime(2000);
    expect(F.pressEField(a.player, a)).toBe(true);
    expect(notes(1)).toContain('Dein Inventar ist voll!');
    expect(F.isFarming(a)).toBe(false);
    expect(F.farmPoint(a)).toEqual(pt);
  });
});

describe('Farmfeld: Runde und automatischer Start (12.12.2026)', () => {
  const enter = async () => {
    const FR = await import('../src/server/economy/farming-routes');
    FR.tickFieldPresence();
  };
  it('Punkte liegen auf einer Runde um den Feldpunkt und werden der Reihe nach abgelaufen (kein Hin und Her)', async () => {
    const FR = await import('../src/server/economy/farming-routes');
    const area = FR.clusterFields([field])[0]!;
    const loop = F.routeLoop(area);
    expect(loop.length).toBe(F.RING_MIN_POINTS);
    for (const l of loop) expect(Math.hypot(l.point.x - 100, l.point.y)).toBeLessThanOrEqual(2.5);
    // Startpunkt = nächster zum Spieler, danach immer der nächste in derselben Richtung, nach einer Runde wieder vorn
    const start = F.nextLoopPoint(area, null, { x: 100, y: 10, z: 0 });
    expect(start.point.y).toBeGreaterThan(2);
    let idx = start.index;
    const seen: number[] = [];
    for (let i = 0; i < loop.length; i++) {
      idx = F.nextLoopPoint(area, idx, null).index;
      seen.push(idx);
    }
    expect(seen.at(-1)).toBe(start.index);
    expect(new Set(seen).size).toBe(loop.length);
    // ab 3 Feldpunkten: Feldpunkte nach Winkel um die Mitte (eine Runde)
    const many = [0, 1, 2, 3].map((i) => ({ ...field, id: 10 + i, pos: { x: 100 + 20 * Math.cos(i * 2.1), y: 20 * Math.sin(i * 2.1), z: 0 } }));
    const big = FR.clusterFields(many)[0]!;
    const angles = F.routeLoop(big).map((l) => Math.atan2(l.point.y - big.center.y, l.point.x - big.center.x));
    expect([...angles].sort((x, y) => x - y)).toEqual(angles);
  });
  it('erster Kontakt startet automatisch; E bricht ab, kein zweiter Autostart am selben Punkt, E startet wieder', async () => {
    a.inv.addItem(46);
    at(1, 108, 0, 0);
    await enter();
    vi.advanceTimersByTime(2000);
    const pt = F.farmPoint(a)!;
    // Meldung außerhalb des Punkts: nichts
    F.reachPoint(a.player, a);
    expect(F.isFarming(a)).toBe(false);
    at(1, pt.x, pt.y, pt.z);
    F.reachPoint(a.player, a);
    expect(F.isFarming(a)).toBe(true);
    expect(F.stopFarmingByKey(a.player, a)).toBe(true);
    F.reachPoint(a.player, a);
    expect(F.isFarming(a)).toBe(false);
    expect(F.pressEField(a.player, a)).toBe(true);
    expect(F.isFarming(a)).toBe(true);
  });
  it('Autostart kurz nach der letzten Ernte wartet bis zur Mindestzeit statt abzuweisen (kein Anti-Cheat bei normalem Laufen)', async () => {
    a.inv.addItem(46);
    at(1, 108, 0, 0);
    await enter();
    vi.advanceTimersByTime(2000);
    at(1, F.farmPoint(a)!.x, F.farmPoint(a)!.y, 0);
    F.reachPoint(a.player, a);
    vi.advanceTimersByTime(3000);
    F.tickFarming(() => 0.5);
    const pt2 = F.farmPoint(a)!;
    vi.advanceTimersByTime(600); // gelaufen, aber noch unter MIN_POINT_MS
    at(1, pt2.x, pt2.y, 0);
    executed.length = 0;
    F.reachPoint(a.player, a);
    expect(F.isFarming(a)).toBe(false);
    expect(notes(1)).not.toContain('Nicht so schnell!');
    vi.advanceTimersByTime(500);
    expect(F.isFarming(a)).toBe(true);
    await Promise.resolve();
    expect(executed.filter((e) => e.sql.includes('log_anticheat'))).toHaveLength(0);
  });
});

describe('Verarbeiter', () => {
  const ctx = (c: Ch, itemId: number, amount: number) => ({ p: c.player, c, oldInv: 0, newInv: 9, itemId, amount, typeId: 99, weight: amount * 0.5 });
  it('nur am Verarbeiter, nur Rohstoff, 400 kg; Durchlauf nach time; Entnahme (SEC-99, BUG-114)', async () => {
    const slot = slots.inventorySlot(9)!;
    at(1, 500, 0, 0);
    expect(slot.accept!(ctx(a, 45, 50))).toBe(false); // weit weg, Client-ID 99 egal
    at(1, 201, 0, 0);
    expect(slot.accept!(ctx(a, 29, 1))).toBe(false);
    expect(notes(1)).toContain('Das kannst du hier nicht verarbeiten!');
    expect(slot.accept!(ctx(a, 45, 100))).toBe(true);
    slot.put!(ctx(a, 45, 100));
    expect(F.processBag(a, 5)!.amount(45)).toBe(100);
    expect(slot.accept!({ ...ctx(a, 45, 1), weight: 360 })).toBe(false);
    expect(notes(1)).toContain('So viel platz hast du nicht mehr!');
    F.tickProcessing(); // 5 s
    expect(F.processBag(a, 5)!.amount(29)).toBe(0);
    F.tickProcessing(); // 10 s – Phase 3: Verarbeitung 1,5× länger (time 10 → 15 s)
    expect(F.processBag(a, 5)!.amount(29)).toBe(0);
    F.tickProcessing(); // 15 s
    expect(F.processBag(a, 5)!.amount(29)).toBe(2);
    a.doubleFarmingUntil = new Date(Date.now() + 60_000);
    F.tickProcessing();
    F.tickProcessing();
    F.tickProcessing();
    expect(F.processBag(a, 5)!.amount(29)).toBe(6);
    expect(F.processBag(a, 5)!.amount(45)).toBe(0);
    expect(cont.findContainers(a.player, a).get('working')!.items).toEqual([[29, 6]]);
    expect(slot.release!({ ...ctx(a, 29, 7), oldInv: 9, newInv: 0 })).toBe('fail');
    expect(slot.release!({ ...ctx(a, 29, 6), oldInv: 9, newInv: 0 })).toBe('ok');
    await F.processBag(a, 5)!.flush();
    expect(executed.some((e) => e.sql.includes('farming_process_inventory') && e.sql.includes('farmingProcessID'))).toBe(true);
  });

  it('13.12.2026 V5: höchstens 2 Verarbeiter gleichzeitig; dritter wird abgelehnt, Altbestand wartet ohne Verlust', async () => {
    expect(F.S_MAX_PROCESSORS.get()).toBe(2);
    const p6 = { ...proc, id: 6, name: 'Stahl Verarbeiter', pos: { x: 400, y: 0, z: 0 }, itemId: 28, outItem: 30 };
    const p7 = { ...proc, id: 7, name: 'Wein Verarbeiter', pos: { x: 600, y: 0, z: 0 }, itemId: 42, outItem: 192 };
    F.setFarmingData([field], [proc, p6, p7], [seller]);
    const slot = slots.inventorySlot(9)!;
    const fill = (x: number, itemId: number) => {
      at(1, x + 1, 0, 0);
      const ok = slot.accept!({ ...ctx(a, itemId, 50), weight: 5 });
      if (ok) slot.put!(ctx(a, itemId, 50));
      return ok;
    };
    expect(fill(200, 45)).toBe(true);
    expect(fill(400, 28)).toBe(true);
    expect(fill(600, 42)).toBe(false);
    expect(notes(1).at(-1)).toBe('Du kannst höchstens 2 Verarbeiter gleichzeitig nutzen (Eisen Verarbeiter, Stahl Verarbeiter). Warte, bis einer fertig ist.');
    expect(F.processBag(a, 7)).toBeUndefined();
    // Nachfüllen eines laufenden Verarbeiters bleibt erlaubt
    expect(fill(400, 28)).toBe(true);

    // Altbestand: drei befüllte Verarbeiter aus der Zeit vor der Begrenzung
    F.resetFarmingState();
    const rows = [
      { pr: 5, id: 45, a: 50 },
      { pr: 6, id: 28, a: 50 },
      { pr: 7, id: 42, a: 50 },
    ];
    await F.loadProcessBagsForTests(a, { query: async () => rows, execute: async () => ({ affectedRows: 0, insertId: 0 }) } as unknown as Queryable);
    expect(F.activeProcessors(a)).toEqual([5, 6]);
    for (let i = 0; i < 3; i++) F.tickProcessing();
    expect(F.processBag(a, 5)!.amount(29)).toBe(2);
    expect(F.processBag(a, 6)!.amount(30)).toBe(2);
    expect(F.processBag(a, 7)!.amount(42)).toBe(50); // wartet, nichts verloren
    expect(F.processBag(a, 7)!.amount(192)).toBe(0);
    // Plätze frei → der dritte läuft an
    expect(F.activeProcessors(a)).toEqual([7]);
    for (let i = 0; i < 3; i++) F.tickProcessing();
    expect(F.processBag(a, 7)!.amount(42)).toBe(0);
    expect(F.processBag(a, 7)!.amount(192)).toBe(2);
  });
});

describe('13.12.2026 V6: Gold beim Eisenabbau', () => {
  it('Standardwerte: Tasche 3/99 × 1, Rucksack 1/249', () => {
    expect(F.S_GOLD_POCKET_CHANCE.get()).toBe(3);
    expect(F.S_GOLD_POCKET_AMOUNT.get()).toBe(1);
    expect(F.S_GOLD_BACKPACK_CHANCE.get()).toBe(1);
  });
});

describe('Verkäufer und Herstellung', () => {
  it('verkauft Pakete aus Tasche und Rucksack (BUG-115)', () => {
    a.inv.addItem(42, 5);
    a.inv.addItem(238);
    a.inv.addBackpackItem(42, 3);
    at(1, 300, 1, 0);
    F.pressESeller(a.player, a);
    expect(a.inv.getItemAmount(42)).toBe(1);
    expect(a.inv.getBackpackItemAmount(42)).toBe(1);
    expect(a.moneyHand).toBe(228); // 3 × 75,99 = 227,97 → 228 $ (Phase 3)
    expect(notes(1)).toContain('Du hast 3xWein für $ 228 verkauft!');
  });
  it('Waffenteile: nur Fraktion ≥ 31, ein Lauf zur Zeit, Zustand immer zurück (BUG-116)', async () => {
    at(1, F.WEAPON_PARTS_POS.x, F.WEAPON_PARTS_POS.y, F.WEAPON_PARTS_POS.z);
    F.pressECraft(a.player, a);
    expect(notes(1)).toContain('Du kannst hier nichts herstellen!');
    at(2, F.WEAPON_PARTS_POS.x, F.WEAPON_PARTS_POS.y, F.WEAPON_PARTS_POS.z);
    b.inv.addItem(28, 4);
    b.inv.addItem(29, 8);
    b.inv.addItem(30, 4);
    F.pressECraft(b.player, b);
    F.pressECraft(b.player, b);
    expect(notes(2).filter((t) => t === 'Du stellt etwas her!')).toHaveLength(1);
    b.inv.removeItem(30);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(b.inv.getItemAmount(192)).toBe(0);
    expect(to(2, 'player_working').at(-1)!.args).toEqual([false]);
  });
});

describe('Nebenjob', () => {
  const trash = { id: 2, name: 'Müllmann', pos: { x: 0, y: 500, z: 0 }, r: 0, ped: '', animDict: 'd', animName: 'n', money: 135.89, needVeh: true, time: 8, points: [{ x: 10, y: 500, z: 0 }] };
  it('Menü, Start mit Fahrzeug (zu, aus, −1002), falscher Ort/Wagen, Lohn, L-Taste (SEC-74)', async () => {
    J.setJobs([trash]);
    a.jobId = 2;
    at(1, 0, 501, 0);
    expect(J.pressEJob(a.player, a)).toBe(true);
    expect(JSON.parse(String(to(1, 'window_show')[0]!.args[1])).windowTitle).toBe('Müllmann');
    J.startJob(a.player, a, () => 0);
    expect(a.inJob).toBe(true);
    const veh = J.jobVehicleOf(a.accountId)!;
    expect(locks.get(veh)).toBe(2);
    expect(states.get(`${veh}:id`)).toBe(-1002);
    expect(states.get(`${veh}:engine`)).toBe(false);
    expect(to(1, 'job_start')[0]!.args).toEqual([[10, 500, 0]]);
    J.checkPoint(a.player, a); // zu weit weg
    expect(to(1, 'job_retry')).toHaveLength(1);
    at(1, 10, 500, 0);
    inVeh.set(1, 9999);
    J.checkPoint(a.player, a);
    expect(notes(1)).toContain('Du hast das falsche Fahrzeug!');
    inVeh.set(1, veh);
    seats.set(veh, 1);
    expect(V.lockKey(a.player, a)).toBe(true);
    expect(locks.get(veh)).toBe(1);
    expect(notes(1)).toContain('Das Job-Fahrzeug wurde Aufgeschlossen!');
    J.checkPoint(a.player, a, () => pick(1, 100, 98));
    expect(a.inv.getItemAmount(119)).toBe(0); // Audit 12.12.2026: Fund erst bei abgeschlossener Stelle
    J.checkPoint(a.player, a); // läuft schon
    await vi.advanceTimersByTimeAsync(8000);
    expect(a.inv.getItemAmount(119)).toBe(1);
    expect(a.workedMoney).toBe(136); // 135,89 → 136 $ (Phase 3)
    expect(to(1, 'job_next')).toHaveLength(1);
    J.stopJob(a.player, a);
    expect(vehicles.length === 1 && deleted.includes(veh)).toBe(true);
  });
  it('Abbruch zahlt nicht (BUG-118)', async () => {
    J.setJobs([{ ...trash, id: 1, needVeh: false }]);
    a.jobId = 1;
    at(1, 0, 501, 0);
    J.startJob(a.player, a, () => 0);
    at(1, 10, 500, 0);
    inVeh.clear();
    J.checkPoint(a.player, a);
    a.task += 1;
    await vi.advanceTimersByTimeAsync(8000);
    expect(a.workedMoney).toBe(0);
    expect(to(1, 'job_retry')).toHaveLength(1);
  });
});

describe('Angeln', () => {
  it('Fangtabellen (Ufer, Boot legal/illegal, Größen, Blobfisch/Delfin B6/B7)', () => {
    expect(Fi.rollCatch('shore', seq(pick(0, 5, 2), pick(0, 40, 30)))).toBe(110);
    expect(Fi.rollCatch('legal', seq(pick(0, 5, 2), pick(0, 50, 48)))).toBe(308);
    expect(Fi.rollCatch('legal', seq(pick(0, 5, 0), pick(0, 80, 30), pick(0, 6, 3)))).toBe(113);
    expect(Fi.rollCatch('legal', seq(pick(0, 5, 0), pick(0, 80, 30), pick(0, 6, 0)))).toBe(133);
    expect(Fi.rollCatch('legal', seq(pick(0, 5, 0), pick(0, 80, 0)))).toBe(0);
    expect(Fi.rollCatch('illegal', seq(pick(0, 7, 0), pick(0, 171, 85), pick(0, 6, 0)))).toBe(278);
    expect(Fi.rollCatch('illegal', seq(pick(0, 7, 0), pick(0, 171, 85), pick(0, 6, 5)))).toBe(280);
    expect(Fi.rollCatch('illegal', seq(pick(0, 7, 0), pick(0, 171, 88), pick(0, 6, 0)))).toBe(281);
    expect(Fi.rollCatch('illegal', seq(pick(0, 7, 0), pick(0, 171, 170), pick(0, 6, 3)))).toBe(313);
    expect(Fi.illegalZone({ x: 0, y: 0, z: 0 })).toBe(true);
    expect(Fi.illegalZone({ x: 500, y: 0, z: 0 })).toBe(false);
  });
  it('Start, Biss, Einholen mit Fang, Köder weg; zu langsam; ohne Köder kein Fang (B11); Tod räumt auf', async () => {
    Fi.setFishingSpots([{ x: 0, y: -500, z: 0 }]);
    at(1, 1, -500, 0);
    expect(Fi.fishKey(a.player, a, false)).toBe(true); // ohne Angel: still
    expect(Fi.isFishingNow(a)).toBe(false);
    a.inv.addItem(106);
    a.inv.addItem(107, 2);
    Fi.fishKey(a.player, a, false, () => 0); // erster Biss nach 21 s
    expect(a.isFishing).toBe(true);
    expect(to(1, 'attatchment_add')[0]!.args).toEqual([36029, 1338703913, [-0.05, 0.368, 0.22], [0, 30, 90]]);
    for (let i = 0; i < 21; i++) Fi.tickFishing(() => 0);
    expect(notes(1)).toContain('Du hast etwas am Haken!');
    Fi.fishKey(a.player, a, false, seq(pick(0, 5, 0), pick(0, 80, 30), pick(0, 6, 3)));
    expect(a.inv.getItemAmount(113)).toBe(1);
    expect(a.inv.getItemAmount(107)).toBe(1);
    expect(a.isFishing).toBe(false);
    expect(to(1, 'attatchment_remove')).toHaveLength(1);
    Fi.fishKey(a.player, a, false, () => 0);
    for (let i = 0; i < 21; i++) Fi.tickFishing(() => 0);
    await vi.advanceTimersByTimeAsync(8000);
    expect(notes(1)).toContain('Du warst zu langsam!');
    for (let i = 0; i < 21; i++) Fi.tickFishing(() => 0);
    a.inv.removeItem(107);
    Fi.fishKey(a.player, a, false, () => 0.5);
    expect(a.inv.getItemAmount(113)).toBe(1);
    expect(Fi.isFishingNow(a)).toBe(false);
  });
  it('Boot nur mit Schlepper in 15 m', () => {
    a.inv.addItem(106);
    a.inv.addItem(107);
    at(1, 3000, 3000, 0);
    expect(Fi.fishKey(a.player, a, true)).toBe(false);
    vehicles.push({ ent: 7777, model: hash('tug') });
    coords.set(7777, [3005, 3000, 0]);
    expect(Fi.fishKey(a.player, a, true, () => 0)).toBe(true);
    expect(Fi.fishingStateOf(a)!.rest).toBe(15);
  });
});

describe('Item-Händler', () => {
  const fish = { id: 6, name: 'Fisch', pos: { x: -400, y: 0, z: 0 }, r: 0, ped: '', fractionId: -1, items: new Map([[281, { itemId: 281, price: 100, text: 'Delfin verkaufen', description: '', fn: 'nativeUI_sell_dolphin' }]]) };
  const mat = { id: 2, name: 'Rohstoff', pos: { x: -500, y: 0, z: 0 }, r: 0, ped: '', fractionId: -1, items: new Map([[28, { itemId: 28, price: 10, text: 'Stahl verkaufen', description: '', fn: 'nativeUI_sell_stahl' }]]) };
  it('Delfin mit eigenen IDs, Forellenbarsch bleibt (BUG-119)', () => {
    S.setItemSellers([fish, mat]);
    a.inv.addItem(281, 1);
    a.inv.addItem(282, 2);
    a.inv.addItem(283, 1);
    a.inv.addItem(285, 3);
    at(1, -401, 0, 0);
    expect(S.pressESeller(a.player, a)).toBe(true);
    const [, key, normal, small, large] = S.FISH_SALES.find((f) => f[0] === 'nativeUI_sell_dolphin')!;
    S.sellFish(a, key, normal, small, large);
    expect(a.moneyHand).toBeCloseTo(200 + 80 + 120, 2);
    expect(a.inv.getItemAmount(285)).toBe(3);
    expect(notes(1)).toContain('Du hast $400 bekommen!');
  });
  it('Rohstoff mit Balken: bezahlt nur, was am Ende noch da ist (SEC-77); Abbruch', async () => {
    S.setItemSellers([fish, mat]);
    a.inv.addItem(28, 5);
    at(1, -500, 1, 0);
    S.sellWithProgress(a, 28, { it: mat.items.get(28)! });
    a.inv.takeItem(28, 3);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(a.moneyHand).toBe(20);
    expect(a.inv.getItemAmount(28)).toBe(0);
    a.inv.addItem(28, 1);
    S.sellWithProgress(a, 28, { it: mat.items.get(28)! });
    a.task += 1;
    await vi.advanceTimersByTimeAsync(2000);
    expect(notes(1)).toContain('Verkauf abgebrochen.');
    expect(a.inv.getItemAmount(28)).toBe(1);
    // ACTIONLOCK 15.12.2026: Sperre über player_actionLock (Fensterschließen hebt sie nicht auf), je Lauf gesetzt und gelöst
    const locks = emitted.filter((e) => e.target === 1 && e.name === 'player_actionLock').map((e) => e.args);
    expect(locks).toEqual([[true], [false], [true], [false]]);
    expect(emitted.some((e) => e.target === 1 && e.name === 'player_freeze' && e.args[0] === true)).toBe(false);
  });
});
