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
});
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
    expect([...seen].sort()).toEqual([1, 3]);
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
});
