import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';

/** Items aus der Prüfung: Werkzeuge, platzierbare Objekte, Fahrzeug-Items, Einsatz-Items (BUG-138 … BUG-141). */
const emitted: { name: string; target: unknown; args: unknown[] }[] = [];
const sql: { q: string; p: readonly unknown[] }[] = [];
const pos = new Map<number, [number, number, number]>();
const vehOf = new Map<number, number>();
const deleted: number[] = [];
let nextObj = 1000;
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ name, target, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => pos.get(e) ?? [0, 0, 0],
  GetEntityHeading: () => 90,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  GetSelectedPedWeapon: () => 0xa2719263,
  GetVehiclePedIsIn: (ped: number) => vehOf.get(ped) ?? 0,
  CreateObjectNoOffset: () => ++nextObj,
  SetEntityHeading: () => undefined,
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  DoesEntityExist: () => true,
  DeleteEntity: (e: number) => deleted.push(e),
  SetPedArmour: () => undefined,
  SetEntityHealth: () => undefined,
  NetworkGetNetworkIdFromEntity: (e: number) => e + 5000,
  Entity: () => ({ state: { set: () => undefined } }),
  Player: () => ({ state: { set: () => undefined, get: () => undefined } }),
  source: 0,
});
const fakeDb: Queryable = {
  async query<T extends Row = Row>(q: string, p: readonly unknown[] = []): Promise<T[]> {
    sql.push({ q, p });
    return [];
  },
  async execute(q: string, p: readonly unknown[] = []) {
    sql.push({ q, p });
    return { affectedRows: 1, insertId: 0 };
  },
};
type Ch = import('../src/server/character/character').Character;
let Tl: typeof import('../src/server/inventory/use/tools');
let Pl: typeof import('../src/server/world/placed-objects');
let Vi: typeof import('../src/server/vehicles/vehicle-items');
let Fi: typeof import('../src/server/death/field-items');
let VH: typeof import('../src/server/vehicles/vehicle');
let me: Ch;
let other: Ch;
const notes = (src: number) =>
  emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  Tl = await import('../src/server/inventory/use/tools');
  Pl = await import('../src/server/world/placed-objects');
  Vi = await import('../src/server/vehicles/vehicle-items');
  Fi = await import('../src/server/death/field-items');
  VH = await import('../src/server/vehicles/vehicle');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number) => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.loaded = true;
    c.firstname = 'Test';
    c.lastname = String(src);
    chars.characters.set(p.accountId, c);
    return c;
  };
  me = mk(1);
  other = mk(2);
});
beforeEach(() => {
  vi.useFakeTimers();
  emitted.length = 0;
  sql.length = 0;
  vehOf.clear();
  pos.set(1, [0, 0, 0]);
  pos.set(2, [0.5, 0, 0]);
  for (const c of [me, other]) {
    c.inv.items.clear();
    c.itemUse = false;
    c.dead = c.respawn = c.duty = false;
    c.fractionId = 0;
    c.fracRank = 0;
    c.jobId = 0;
    c.drunkLevel = 0;
  }
  Pl.clearPlacedObjects();
  VH.clearVehicles();
});
afterEach(() => vi.useRealTimers());

function vehicle(id: number, entity: number, at: [number, number, number]): import('../src/server/vehicles/vehicle').IvVehicle {
  const v = Object.create(VH.IvVehicle.prototype) as import('../src/server/vehicles/vehicle').IvVehicle;
  Object.assign(v, { id, entity, engine: false, fuel: 10, maxFuel: 60, vehicleType: 1, gps: false, alarm: false, sender: false, defect: true, health: 300, wheels: [1, 1, 1, 1], doors: [2, 0, 0, 0], windows: [2, 3, 3, 3] });
  pos.set(entity, at);
  VH.addVehicle(v);
  VH.indexEntity(v);
  return v;
}

describe('Werkzeug-Items', () => {
  it('Doppel-Bonus: 7 Tage, ein Stück verbraucht, gespeichert', async () => {
    me.inv.addItem(372, 2);
    const now = new Date('2026-12-12T10:00:00');
    await Tl.useBonus(me, 372, now);
    expect(me.doubleFarmingUntil!.getTime() - now.getTime()).toBe(7 * 86_400_000);
    expect(me.inv.getItemAmount(372)).toBe(1);
    expect(sql.some((x) => x.q.startsWith('UPDATE `characters` SET `double_xp_until`'))).toBe(true);
  });
  it('Grinder: Gras → 56 (LSMC 315), itemUse wieder frei', () => {
    me.inv.addItem(48, 1);
    me.inv.addItem(9, 2);
    Tl.useGrinder(me.player, me);
    expect(me.itemUse).toBe(true);
    vi.advanceTimersByTime(3000);
    expect(me.inv.getItemAmount(56)).toBe(1);
    expect(me.itemUse).toBe(false);
    me.fractionId = 1;
    Tl.useGrinder(me.player, me);
    vi.advanceTimersByTime(3000);
    expect(me.inv.getItemAmount(315)).toBe(1);
  });
  it('Papes ohne Gras: rote Meldung', () => {
    me.inv.addItem(49, 1);
    Tl.usePapes(me.player, me);
    expect(notes(1)).toEqual(['Du hast nicht die Gegenstände dafür!']);
  });
  it('Münze/Karte/Würfel: Text und Werte', () => {
    expect(Tl.gameResult(73, 'A B', () => 0)[1]).toBe('A B hat Kopf geworfen!');
    expect(Tl.gameResult(74, 'A B', () => 0.999)[1]).toBe('A B hat Kreuz Ass gezogen!');
    expect(Tl.gameResult(75, 'A B', () => 0.999)[1]).toBe('A B hat eine 6 gewürfelt!');
  });
  it('Waffenkiste: Grenzen der Beutetabelle wie im Bestand', () => {
    const roll = (r: number) => Tl.crateLoot(() => (r - 1) / 99 + 1e-9);
    expect(roll(1)[0]).toEqual([11, 1]);
    expect(roll(60)[0]).toEqual([33, 1]);
    expect(roll(61)[0]).toEqual([262, 1]);
    expect(roll(99)[0]).toEqual([272, 1]);
    const mags = roll(46);
    expect(mags[0]![0]).toBe(36);
    expect(mags[0]![1]).toBeGreaterThanOrEqual(8);
    expect(mags[0]![1]).toBeLessThanOrEqual(14);
  });
  it('Speed: braucht Tüte 61', () => {
    me.inv.addItem(209, 1);
    Tl.useSpeedPack(me.player, me);
    expect(notes(1)).toEqual(['Dir fehlt noch etwas!']);
    me.inv.addItem(61, 1);
    Tl.useSpeedPack(me.player, me);
    vi.advanceTimersByTime(2000);
    expect(me.inv.getItemAmount(210)).toBe(1);
  });
});

describe('Platzierbare Objekte', () => {
  it('Pilon nur Staat/LSMC ab Rang 2; Abbauen nur eigene Fraktion', () => {
    me.inv.addItem(236, 1);
    expect(Pl.usePlaceable(me.player, me, 236)).toBe(false);
    me.fractionId = 2;
    me.fracRank = 2;
    expect(Pl.usePlaceable(me.player, me, 236)).toBe(true);
    vi.advanceTimersByTime(5000);
    expect(Pl.placedObjects()).toHaveLength(1);
    expect(me.inv.getItemAmount(236)).toBe(0);
    other.fractionId = 3;
    expect(Pl.pickUpPlaced(other.player, other)).toBe(false);
    expect(Pl.pickUpPlaced(me.player, me)).toBe(true);
    expect(me.inv.getItemAmount(236)).toBe(1);
    expect(Pl.placedObjects()).toHaveLength(0);
  });
  it('/remobj entfernt die Objekte in 5 m (nicht das vorherige)', () => {
    me.inv.addItem(239, 2);
    Pl.usePlaceable(me.player, me, 239);
    vi.advanceTimersByTime(5000);
    const first = Pl.placedObjects()[0]!.entity;
    expect(Pl.removePlacedNear(me.player)).toBe(1);
    expect(deleted).toContain(first);
  });
});

describe('Fahrzeug-Items', () => {
  it('Reparatur: nicht im Fahrzeug, Motor aus, dann repariert und veh_fix', () => {
    const v = vehicle(1, 501, [1, 0, 0]);
    me.inv.addItem(2, 1);
    vehOf.set(1, 501);
    expect(Vi.useRepairKit(me.player, me, 2)).toBe(false);
    vehOf.clear();
    v.engine = true;
    expect(Vi.useRepairKit(me.player, me, 2)).toBe(false);
    expect(notes(1).at(-1)).toBe('Die Motor muss ausgeschaltet sein, um es zu reparieren!');
    v.engine = false;
    expect(Vi.useRepairKit(me.player, me, 2)).toBe(true);
    vi.advanceTimersByTime(10000);
    expect(v.health).toBe(1000);
    expect(v.defect).toBe(false);
    expect(me.inv.getItemAmount(2)).toBe(0);
    expect(emitted.some((e) => e.name === 'veh_fix' && e.args[0] === 5501)).toBe(true);
    expect(me.itemUse).toBe(false);
  });
  it('Kanister: +4 Liter, nicht über den Tank', () => {
    const v = vehicle(2, 502, [1, 0, 0]);
    me.inv.addItem(62, 2);
    v.fuel = 57;
    expect(Vi.useJerrycan(me.player, me)).toBe(false);
    expect(notes(1)).toEqual(['Es passt nicht so viel ins Fahrzeug!']);
    v.fuel = 50;
    Vi.useJerrycan(me.player, me);
    vi.advanceTimersByTime(10000);
    expect(v.fuel).toBe(54);
    expect(v.statsDirty).toBe(true);
  });
  it('GPS nur Mechaniker ohne Fraktion im Fahrzeug; gespeichert', async () => {
    const v = vehicle(3, 503, [0, 0, 0]);
    me.inv.addItem(205, 1);
    expect(Vi.useMechanicPart(me.player, me, 205)).toBe(false);
    expect(notes(1).at(-1)).toBe('Nur Mechaniker können ein GPS Modul einbauen!');
    me.jobId = 3;
    expect(Vi.useMechanicPart(me.player, me, 205)).toBe(false);
    expect(notes(1).at(-1)).toBe('Du musst im Fahrzeug sitzen!');
    vehOf.set(1, 503);
    expect(Vi.useMechanicPart(me.player, me, 205)).toBe(true);
    await vi.advanceTimersByTimeAsync(8000);
    expect(v.gps).toBe(true);
    expect(sql.some((s) => s.q.includes('SET `gps` = 1'))).toBe(true);
  });
  it('Peilsender (FIB) und Detektor', async () => {
    const v = vehicle(4, 504, [2, 0, 0]);
    me.inv.addItem(227, 1);
    expect(Vi.useTracker(me.player, me)).toBe(false);
    me.fractionId = 3;
    Vi.useTracker(me.player, me);
    await vi.advanceTimersByTimeAsync(6000);
    expect(v.sender).toBe(true);
    other.inv.addItem(229, 1);
    Vi.useDetector(other.player, other);
    await vi.advanceTimersByTimeAsync(30000);
    expect(v.sender).toBe(false);
    expect(notes(2)).toContain('Du hast einen Peilsender entfernt!');
    expect(other.inv.getItemAmount(229)).toBe(0);
  });
});

describe('Einsatz-Items', () => {
  it('Defibrilator: LSMC Rang 11 im Dienst; Patient-State zurückgesetzt', () => {
    me.inv.addItem(7, 1);
    other.dead = true;
    expect(Fi.useDefibrillator(me.player, me)).toBe(false);
    me.fractionId = 1;
    me.fracRank = 11;
    me.duty = true;
    expect(Fi.useDefibrillator(me.player, me)).toBe(true);
    vi.advanceTimersByTime(10000);
    expect(other.dead).toBe(false);
    expect(notes(1)).toContain('Person reanimiert!');
    expect(emitted.some((e) => e.target === 2 && e.name === 'player_setDeath')).toBe(true);
  });
  it('Kochsalz: −0,8 Promille, darunter Rauschende; Meldung „niemand“ nur ohne Person', () => {
    me.fractionId = 1;
    me.inv.addItem(125, 2);
    pos.set(2, [5, 0, 0]);
    Fi.useSaline(me.player, me);
    expect(notes(1)).toEqual(['Es ist niemand in der Nähe!']);
    pos.set(2, [0.5, 0, 0]);
    other.drunkLevel = 1.5;
    expect(Fi.useSaline(me.player, me)).toBe(true);
    vi.advanceTimersByTime(60000);
    expect(other.drunkLevel).toBeCloseTo(0.7);
    expect(notes(1)).toContain('Die Kochsalzlösung ist durchgelaufen!');
    Fi.useSaline(me.player, me);
    vi.advanceTimersByTime(60000);
    expect(other.drunkLevel).toBe(0);
  });
  it('Alkoholtest: Pegel gerundet', () => {
    me.fractionId = 2;
    me.fracRank = 2;
    other.drunkLevel = 1.2345;
    Fi.useAlcoholTest(me.player, me);
    vi.advanceTimersByTime(5000);
    expect(notes(1)).toEqual(['Die Person hat einen Alkoholpegel von 1.23 Promille!']);
  });
});
