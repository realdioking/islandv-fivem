import { beforeAll, describe, expect, it, vi } from 'vitest';

/** Sperrzonen der Rundmeldung blinken Rot/Blau (Betreiberwunsch 12.12.2026); Heat-Hinweise bleiben ruhig rot. */
const handlers = new Map<string, (...a: unknown[]) => unknown>();
const colour = new Map<number, number>();
let next = 1;
const alive = new Set<number>();
const radii: number[] = [];
Object.assign(globalThis, {
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, f),
  AddBlipForRadius: (_x: number, _y: number, _z: number, r: number) => (radii.push(r), alive.add(next), next++),
  SetBlipColour: (b: number, c: number) => colour.set(b, c),
  SetBlipAlpha: () => undefined,
  SetBlipAsShortRange: () => undefined,
  DoesBlipExist: (b: number) => alive.has(b),
  RemoveBlip: (b: number) => alive.delete(b),
  IsWaypointActive: () => waypoint !== null,
  GetFirstBlipInfoId: (sprite: number) => (sprite === 8 ? 77 : 0),
  GetBlipInfoIdCoord: (b: number) => (b === 77 && waypoint ? [...waypoint, 0] : [0, 0, 0]),
});
let waypoint: [number, number] | null = null;
const fire = async (n: string, ...a: unknown[]) => {
  handlers.get(n)!(...a);
  await Promise.resolve();
  await Promise.resolve();
};
let Z: typeof import('../../src/client/modules/zones');
beforeAll(async () => {
  vi.useFakeTimers();
  Z = await import('../../src/client/modules/zones');
  Z.initZones();
});

describe('Sperrzonen-Blinken', () => {
  it('Zone wechselt Rot/Blau, Heat-Hinweis bleibt rot; nach Aufheben endet das Blinken', async () => {
    await fire('client:createZoneBlip', 1, 0, 0, 0, 50);
    await fire('heat_hint', 7, 0, 0, 0, 200, 60);
    const zone = 1;
    const heat = 2;
    const seen = new Set<number>();
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(Z.ZONE_FLASH_MS);
      seen.add(colour.get(zone)!);
      expect(colour.get(heat)).toBe(1);
    }
    expect([...seen].sort()).toEqual([59, 63]); // 13.12.2026: minimal dunkleres Rot/Blau
    await fire('client:removeZoneBlip', 1);
    const before = colour.size;
    colour.clear();
    vi.advanceTimersByTime(Z.ZONE_FLASH_MS * 3);
    expect(colour.size).toBe(0);
    expect(before).toBeGreaterThan(0);
  });

  it('Blip-Radius entspricht dem Zonenradius in Metern (kein ×6 mehr)', async () => {
    radii.length = 0;
    await fire('client:createZoneBlip', 9, 0, 0, 0, 120);
    expect(radii).toEqual([120]);
    await fire('client:removeZoneBlip', 9);
  });

  it('readWaypoint (13.12.2026): Markerposition x/y, ohne Marker null', () => {
    waypoint = null;
    expect(Z.readWaypoint()).toBeNull();
    waypoint = [-1234.5, 2500.25];
    expect(Z.readWaypoint()).toEqual([-1234.5, 2500.25]);
    waypoint = [Number.NaN, 5];
    expect(Z.readWaypoint()).toBeNull();
    waypoint = null;
  });
});
