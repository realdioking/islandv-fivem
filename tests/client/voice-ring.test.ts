import { beforeAll, describe, expect, it } from 'vitest';

/** Sprachreichweite als Kreis um den Charakter (Betreiberwunsch 12.12.2026) */
const ticks: (() => void)[] = [];
Object.assign(globalThis, {
  onNet: () => undefined,
  on: () => undefined,
  setTick: (f: () => void) => (ticks.push(f), ticks.length),
  clearTick: () => undefined,
  RegisterCommand: () => undefined,
  RegisterKeyMapping: () => undefined,
  AddStateBagChangeHandler: () => undefined,
  LocalPlayer: { state: {} },
});
let V: typeof import('../../src/client/modules/voice');
beforeAll(async () => {
  V = await import('../../src/client/modules/voice');
});

describe('Sprachreichweiten-Kreis', () => {
  it('erscheint nur bei einem Wechsel (nicht beim ersten Setzen) und blendet nach RANGE_RING_MS weich aus', () => {
    expect(V.onRangeChanged(8, 0)).toBe(false); // erster Wert nach dem Einloggen
    expect(V.onRangeChanged(8, 100)).toBe(false); // unverändert
    expect(ticks).toHaveLength(0);
    expect(V.onRangeChanged(22, 1000)).toBe(true); // Schreien
    expect(ticks).toHaveLength(1);
    const until = 1000 + V.RANGE_RING_MS;
    expect(V.ringAlpha(1000, until)).toBe(110);
    expect(V.ringAlpha(until - 400, until)).toBeLessThan(110);
    expect(V.ringAlpha(until, until)).toBe(0);
    expect(V.rangeOf('Schreien')).toBe(22);
  });
});
