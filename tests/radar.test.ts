import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row } from '../src/server/core/db';

/** Phase 3 Coast Guard / Air Force Radar: Sicht für alle in Army-Boot/-Luftfahrzeug oder Radarstation; Abfangen für Fraktionen. */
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
  GetVehiclePedIsIn: (ped: number) => seat.get(ped) ?? 0,
  DoesEntityExist: (e: number) => e > 0,
  GetEntityRoutingBucket: (e: number) => entBucket.get(e) ?? 0,
});
const seat = new Map<number, number>();
const entBucket = new Map<number, number>();

type Ch = import('../src/server/character/character').Character;
let RD: typeof import('../src/server/fraction/air-sea-radar');
let army: Ch;
let cop: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
let insertId = 0;
const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute() {
    return { affectedRows: 1, insertId: ++insertId };
  },
};

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  RD = await import('../src/server/fraction/air-sea-radar');
  const V = await import('../src/server/vehicles/vehicle');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const mk = (src: number, fractionId: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    const c = new chars.Character(p, p.accountId, src * 100);
    Object.assign(c, { loaded: true, online: true, fractionId, duty: true });
    chars.characters.set(p.accountId, c);
    return c;
  };
  army = mk(1, 7);
  cop = mk(2, 2);
  const veh = (id: number, entity: number, vehicleType: number, fractionID: number, name: string, pos: [number, number, number]) => {
    const v = new V.IvVehicle({ id, vehicleType, fractionID, vehicleName: name, displayName: name } as unknown as Row);
    v.entity = entity;
    coords.set(entity, pos);
    V.addVehicle(v);
  };
  veh(11, 501, 3, 7, 'Valkyrie', [100, 200, 300]); // Army-Heli
  veh(12, 502, 2, 0, 'Dinghy', [-1000, -2000, 0]); // privates Boot
  veh(13, 503, 4, 0, 'Luxor', [50, 60, 70]); // privates Flugzeug
  veh(14, 504, 0, 7, 'Barracks', [0, 0, 0]); // Army-LKW (kein Radarfahrzeug)
  veh(15, 505, 3, 0, 'Frogger', [1, 1, 1]); // in Gangwar-Dimension
  entBucket.set(505, 800_001);
});
beforeEach(() => {
  emitted.length = 0;
  RD.resetRadar();
  seat.clear();
  army.duty = true;
  coords.set(1, [5000, 5000, 0]);
});

describe('Army-Radar', () => {
  it('Kontakte: nur Boote/Helis/Flugzeuge in der normalen Welt, mit ID und Modell', () => {
    expect(RD.radarContacts()).toEqual([
      [11, 'Valkyrie', 100, 200, 300, 3],
      [12, 'Dinghy', -1000, -2000, 0, 2],
      [13, 'Luxor', 50, 60, 70, 4],
    ]);
  });
  it('Sicht für alle im Army-Heli/-Boot (auch außer Dienst, auch andere Fraktionen); nicht im Army-LKW oder privaten Heli', () => {
    seat.set(1, 504);
    expect(RD.canSeeRadar(army)).toBe(false);
    seat.set(1, 501);
    expect(RD.canSeeRadar(army)).toBe(true);
    army.duty = false;
    expect(RD.canSeeRadar(army)).toBe(true);
    seat.set(2, 501);
    expect(RD.canSeeRadar(cop)).toBe(true);
    seat.set(2, 503);
    expect(RD.canSeeRadar(cop)).toBe(false);
  });
  it('Sicht im Kontrollturm (Radarstation) nur im Radius', async () => {
    await RD.addStation('Tower Zancudo', { x: 0, y: 0, z: 0 }, 20, 0, fakeDb);
    coords.set(1, [10, 10, 0]);
    expect(RD.canSeeRadar(army)).toBe(true);
    coords.set(1, [30, 0, 0]);
    expect(RD.canSeeRadar(army)).toBe(false);
  });
  it('alle 30 s an Sichtberechtigte; neue sofort, wer die Sicht verliert, wird geleert', () => {
    seat.set(1, 501);
    RD.refreshRadar();
    expect(to(1, 'radar_contacts')).toHaveLength(1);
    expect(JSON.parse(String(to(1, 'radar_contacts')[0]!.args[0]))).toHaveLength(3);
    expect(to(2, 'radar_contacts')).toHaveLength(0);
    RD.updateViewers(); // schon Zuschauer → nichts Neues
    expect(to(1, 'radar_contacts')).toHaveLength(1);
    seat.delete(1);
    RD.updateViewers();
    expect(to(1, 'radar_clear')).toHaveLength(1);
    seat.set(1, 501);
    RD.updateViewers(); // wieder drin → sofort der letzte Stand
    expect(to(1, 'radar_contacts')).toHaveLength(2);
  });

  describe('Abfangen', () => {
    let civ: Ch;
    beforeAll(async () => {
      const chars = await import('../src/server/character/character');
      const { players } = await import('../src/server/core/player');
      const mk = (src: number, fractionId: number): Ch => {
        const p = players.get(src);
        p.accountId = src * 10;
        const c = new chars.Character(p, p.accountId, src * 100);
        Object.assign(c, { loaded: true, online: true, fractionId, firstname: 'P' + src, lastname: 'Test' });
        chars.characters.set(p.accountId, c);
        return c;
      };
      civ = mk(3, 0);
      mk(4, 7); // zweites Army-Mitglied (ohne Radar)
    });
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());
    const marks = (src: number) => to(src, 'radar_mark').map((e) => JSON.parse(String(e.args[0])) as unknown[]);

    it('nur Fraktionen mit Radarsicht, nur echte Kontakte', () => {
      seat.set(3, 501);
      expect(RD.intercept(civ, 12)).toBe('Abfangen ist nur für Fraktionen möglich.');
      expect(RD.intercept(army, 12)).toContain('Radar-Blips auf der Karte');
      seat.set(1, 501);
      expect(RD.intercept(army, 12)).toContain('Radar-Blips auf der Karte'); // im Heli, aber Blips noch nicht da
      RD.refreshRadar();
      expect(RD.intercept(army, 14)).toBe('Kein Radarkontakt mit der ID 14 auf deiner Karte.');
      expect(RD.intercept(army, 15)).toBe('Kein Radarkontakt mit der ID 15 auf deiner Karte.'); // andere Dimension
    });
    it('alle Fraktionsmitglieder sehen die Markierung 2 min mit 4 Aktualisierungen; 3 min Abklingzeit ab dem Befehl', () => {
      seat.set(1, 501);
      RD.refreshRadar();
      expect(RD.intercept(army, 12, Date.now())).toBeNull();
      expect(marks(4)).toHaveLength(1); // Kollege ohne Radar sieht sie
      expect(marks(4)[0]!.slice(1)).toEqual([12, 'Dinghy', -1000, -2000, 0, 2]);
      expect(marks(2)).toHaveLength(0); // andere Fraktion nicht
      coords.set(502, [-900, -2000, 0]);
      vi.advanceTimersByTime(30_000);
      expect(marks(4).at(-1)!.slice(3, 5)).toEqual([-900, -2000]);
      vi.advanceTimersByTime(60_000);
      expect(marks(4)).toHaveLength(4);
      expect(to(4, 'radar_unmark')).toHaveLength(0);
      vi.advanceTimersByTime(30_000);
      expect(marks(4)).toHaveLength(4);
      expect(to(4, 'radar_unmark')).toHaveLength(1);
      expect(RD.intercept(army, 13, Date.now())).toContain('wieder abfangen');
      vi.advanceTimersByTime(60_000);
      expect(RD.intercept(army, 13, Date.now())).toBeNull();
    });
  });
});
