import { beforeAll, describe, expect, it } from 'vitest';

/** HOME2 14.12.2026: Countdown der Hausbesichtigung (src/client/modules/house-viewing.ts) */
type Fn = (...a: unknown[]) => unknown;
const handlers = new Map<string, Fn>();
const helps: string[] = [];
let ticks = new Map<number, Fn>();
let nextTick = 1;
let timer = 1_000;
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  onNet: (n: string, f: Fn) => handlers.set(n, f),
  on: (n: string, f: Fn) => handlers.set(n, f),
  RegisterNetEvent: () => undefined,
  setTick: (f: Fn) => {
    ticks.set(nextTick, f);
    return nextTick++;
  },
  clearTick: (id: number) => ticks.delete(id),
  GetGameTimer: () => timer,
  BeginTextCommandDisplayHelp: () => undefined,
  AddTextComponentSubstringPlayerName: (t: string) => helps.push(t),
  EndTextCommandDisplayHelp: () => undefined,
});

let M: typeof import('../../src/client/modules/house-viewing');
beforeAll(async () => {
  M = await import('../../src/client/modules/house-viewing');
  M.initHouseViewing();
});

describe('HOME2 – Besichtigungs-Countdown', () => {
  it('Restzeit m:ss, nie negativ', () => {
    expect(M.formatViewingLeft(120_000)).toBe('2:00');
    expect(M.formatViewingLeft(61_001)).toBe('1:02');
    expect(M.formatViewingLeft(9_000)).toBe('0:09');
    expect(M.formatViewingLeft(-5)).toBe('0:00');
    expect(M.viewingHelpText(7, 90_000)).toBe('Besichtigung Haus #7 – noch 1:30~n~~INPUT_CONTEXT~ Kaufen oder Verlassen');
  });
  it('Tick nur während der Besichtigung; Ende vom Server stoppt ihn', async () => {
    const fire = async (n: string, ...a: unknown[]) => {
      handlers.get(n)!(...a);
      await Promise.resolve();
      await Promise.resolve();
    };
    expect(M.viewingActive()).toBe(false);
    await fire('house_viewing_start', 7, 120);
    expect(M.viewingActive()).toBe(true);
    expect(ticks.size).toBe(1);
    timer += 30_000;
    [...ticks.values()][0]!();
    expect(helps.at(-1)).toBe('Besichtigung Haus #7 – noch 1:30~n~~INPUT_CONTEXT~ Kaufen oder Verlassen');
    await fire('house_viewing_start', 7, 120); // erneut: kein zweiter Tick
    expect(ticks.size).toBe(1);
    await fire('house_viewing_end');
    expect(M.viewingActive()).toBe(false);
    expect(ticks.size).toBe(0);
    await fire('house_viewing_start', 7, 'x'); // ungültige Dauer
    expect(M.viewingActive()).toBe(false);
    ticks = new Map();
  });
});
