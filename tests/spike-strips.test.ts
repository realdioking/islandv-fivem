import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';
import { segmentHitsRect, tyresOf } from '../src/shared/spike-strip';

/** Nagelband mit Reifenwirkung (13.12.2026): Liste an die Clients, Serverprüfung spikes_hit, Geometrie. */
const emitted: { name: string; target: unknown; args: unknown[] }[] = [];
const pos = new Map<number, [number, number, number]>();
const vehOf = new Map<number, number>();
const driverOf = new Map<number, number>();
const bags = new Map<number, Record<string, unknown>>();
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
  GetVehiclePedIsIn: (ped: number) => vehOf.get(ped) ?? 0,
  GetPedInVehicleSeat: (veh: number, seat: number) => (seat === -1 ? (driverOf.get(veh) ?? 0) : 0),
  CreateObjectNoOffset: () => ++nextObj,
  SetEntityHeading: () => undefined,
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  DoesEntityExist: () => true,
  DeleteEntity: () => undefined,
  NetworkGetNetworkIdFromEntity: (e: number) => e + 5000,
  Entity: (e: number) => {
    const st = bags.get(e) ?? {};
    bags.set(e, st);
    return { state: new Proxy(st, { get: (t, k) => (k === 'set' ? (key: string, v: unknown) => (t[key] = v) : t[k as string]) }) };
  },
  Player: () => ({ state: { set: () => undefined, get: () => undefined } }),
  source: 0,
});
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute() {
    return { affectedRows: 1, insertId: 0 };
  },
};
type Ch = import('../src/server/character/character').Character;
let Pl: typeof import('../src/server/world/placed-objects');
let VH: typeof import('../src/server/vehicles/vehicle');
let me: Ch;
let other: Ch;
const sent = (name: string) => emitted.filter((e) => e.name === name);

beforeAll(async () => {
  (await import('../src/server/core/db')).setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  Pl = await import('../src/server/world/placed-objects');
  VH = await import('../src/server/vehicles/vehicle');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number) => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.loaded = true;
    chars.characters.set(p.accountId, c);
    return c;
  };
  me = mk(1);
  other = mk(2);
});
beforeEach(() => {
  vi.useFakeTimers();
  emitted.length = 0;
  vehOf.clear();
  driverOf.clear();
  bags.clear();
  pos.set(1, [0, 0, 1]);
  pos.set(2, [1, 0, 1]);
  for (const c of [me, other]) {
    c.inv.items.clear();
    c.itemUse = false;
    c.dead = false;
    c.fractionId = 0;
  }
  Pl.clearPlacedObjects();
  VH.clearVehicles();
});
afterEach(() => vi.useRealTimers());

function layStrip(): import('../src/server/world/placed-objects').Placed {
  me.inv.addItem(239, 1);
  expect(Pl.usePlaceable(me.player, me, 239)).toBe(true);
  vi.advanceTimersByTime(5000);
  return Pl.placedObjects().at(-1)!;
}
function drive(src: number, veh: number, at: [number, number, number]): void {
  vehOf.set(src, veh);
  driverOf.set(veh, src);
  pos.set(veh, at);
}

describe('Nagelband – Liste an die Clients', () => {
  it('Auslegen, Abbauen und /remobj senden die Liste nur bei Änderung an alle Charaktere', () => {
    const strip = layStrip();
    const set = sent('spikes_set');
    expect(set.map((e) => e.target).sort()).toEqual([1, 2]);
    expect(JSON.parse(String(set[0]!.args[0]))).toEqual([[strip.id, strip.x, strip.y, strip.z]]);
    emitted.length = 0;
    expect(Pl.pickUpPlaced(me.player, me)).toBe(true);
    expect(sent('spikes_set').map((e) => JSON.parse(String(e.args[0])))).toEqual([[], []]);
    layStrip();
    emitted.length = 0;
    Pl.removePlacedNear(me.player);
    expect(sent('spikes_set')).toHaveLength(2);
  });
  it('Andere Objekte (Pilon) lösen keine Nagelband-Liste aus', () => {
    me.fractionId = 2;
    me.fracRank = 2;
    me.inv.addItem(236, 1);
    Pl.usePlaceable(me.player, me, 236);
    vi.advanceTimersByTime(5000);
    expect(sent('spikes_set')).toHaveLength(0);
    expect(Pl.spikeStripPayload()).toBe('[]');
  });
});

describe('Nagelband – spikes_hit', () => {
  it('Fahrer in der Nähe: Reifen platzen, Spielerfahrzeug speichert den Zustand, Insassen in der Nähe bekommen spikes_burst', () => {
    const strip = layStrip();
    const v = Object.create(VH.IvVehicle.prototype) as import('../src/server/vehicles/vehicle').IvVehicle;
    Object.assign(v, { id: 7, entity: 700, wheels: [0, 0, 0, 0], doors: [0, 0, 0, 0], windows: [3, 3, 3, 3], health: 1000 });
    VH.addVehicle(v);
    VH.indexEntity(v);
    drive(2, 700, [strip.x + 3, strip.y, strip.z]);
    emitted.length = 0;
    // vorn links (0), vorn rechts (1), Mitte links (2) – Mitte hat keinen gespeicherten Platz
    expect(Pl.hitSpikeStrip(other.player, strip.id, 0b000111, 1_000)).toEqual([0, 1, 2]);
    expect(v.wheels).toEqual([1, 1, 0, 0]);
    expect(bags.get(700)?.wheel0).toBe(1);
    expect(sent('spikes_burst').map((e) => [e.target, ...e.args])).toEqual(
      expect.arrayContaining([
        [1, 5700, 0b000111],
        [2, 5700, 0b000111],
      ]),
    );
    // Hinterräder kurz danach (anderer Zeitpunkt) werden ebenfalls angenommen
    expect(Pl.hitSpikeStrip(other.player, strip.id, 0b110000, 1_400)).toEqual([4, 5]);
    expect(v.wheels).toEqual([1, 1, 1, 1]);
  });
  it('Abgelehnt: kein Fahrer, zu weit weg, unbekanntes Band, schusssichere Reifen, Wiederholung sofort', () => {
    const strip = layStrip();
    // nicht im Fahrzeug
    expect(Pl.hitSpikeStrip(other.player, strip.id, 1, 1_000)).toEqual([]);
    // Beifahrer
    vehOf.set(2, 800);
    driverOf.set(800, 1);
    pos.set(800, [strip.x, strip.y, strip.z]);
    expect(Pl.hitSpikeStrip(other.player, strip.id, 1, 1_000)).toEqual([]);
    // zu weit weg
    drive(2, 801, [strip.x + Pl.SPIKE_HIT_RANGE + 1, strip.y, strip.z]);
    expect(Pl.hitSpikeStrip(other.player, strip.id, 1, 1_000)).toEqual([]);
    // unbekanntes Band
    drive(2, 802, [strip.x, strip.y, strip.z]);
    expect(Pl.hitSpikeStrip(other.player, strip.id + 99, 1, 1_000)).toEqual([]);
    // angenommen, gleich danach erneut → Sperrzeit
    expect(Pl.hitSpikeStrip(other.player, strip.id, 1, 2_000)).toEqual([0]);
    expect(Pl.hitSpikeStrip(other.player, strip.id, 2, 2_100)).toEqual([]);
    // schusssicher
    drive(2, 803, [strip.x, strip.y, strip.z]);
    bags.set(803, { bulletproofTyres: true });
    expect(Pl.hitSpikeStrip(other.player, strip.id, 1, 5_000)).toEqual([]);
    expect(sent('spikes_burst')).toHaveLength(2); // nur der eine angenommene Treffer (an beide Spieler in Reichweite)
  });
  it('Nach dem Abbauen wird das Band nicht mehr angenommen', () => {
    const strip = layStrip();
    Pl.pickUpPlaced(me.player, me);
    drive(2, 900, [strip.x, strip.y, strip.z]);
    expect(Pl.hitSpikeStrip(other.player, strip.id, 1, 1_000)).toEqual([]);
  });
});

describe('Nagelband – Geometrie (Client-Erkennung)', () => {
  const min = { x: -1.8, y: -0.25 };
  const max = { x: 1.8, y: 0.25 };
  it('Strecke über das Band (auch schnell, beide Punkte außerhalb) trifft', () => {
    expect(segmentHitsRect({ x: 0, y: -3 }, { x: 0, y: 3 }, min, max)).toBe(true);
    expect(segmentHitsRect({ x: 1.7, y: -0.1 }, { x: 1.7, y: -0.1 }, min, max)).toBe(true);
    expect(segmentHitsRect({ x: -5, y: -5 }, { x: 5, y: 5 }, min, max)).toBe(true);
  });
  it('Vorbeifahren trifft nicht; Rand nur mit Zugabe', () => {
    expect(segmentHitsRect({ x: 2.5, y: -3 }, { x: 2.5, y: 3 }, min, max)).toBe(false);
    expect(segmentHitsRect({ x: 0, y: 1 }, { x: 0, y: 3 }, min, max)).toBe(false);
    expect(segmentHitsRect({ x: 1.9, y: -3 }, { x: 1.9, y: 3 }, min, max)).toBe(false);
    expect(segmentHitsRect({ x: 1.9, y: -3 }, { x: 1.9, y: 3 }, min, max, 0.15)).toBe(true);
  });
  it('Bitmaske → Reifen', () => {
    expect(tyresOf(0b110011)).toEqual([0, 1, 4, 5]);
    expect(tyresOf(0)).toEqual([]);
  });
});
