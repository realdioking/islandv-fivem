import { afterEach, describe, expect, it, vi } from 'vitest';

/** Phase 3 „Welt“: keine Wanted-Sterne, keine KI-Polizei, unbegrenzte Ausdauer. */
const calls: [string, unknown[]][] = [];
let wanted = 2;
const rec = (name: string) => (...a: unknown[]) => void calls.push([name, a]);
Object.assign(globalThis, {
  PlayerId: () => 0,
  SetMaxWantedLevel: rec('SetMaxWantedLevel'),
  EnableDispatchService: rec('EnableDispatchService'),
  SetCreateRandomCops: rec('SetCreateRandomCops'),
  SetCreateRandomCopsNotOnScenarios: rec('SetCreateRandomCopsNotOnScenarios'),
  SetCreateRandomCopsOnScenarios: rec('SetCreateRandomCopsOnScenarios'),
  DistantCopCarSirens: rec('DistantCopCarSirens'),
  GetPlayerWantedLevel: () => wanted,
  ClearPlayerWantedLevel: (...a: unknown[]) => {
    wanted = 0;
    calls.push(['ClearPlayerWantedLevel', a]);
  },
  SetPlayerWantedLevelNow: rec('SetPlayerWantedLevelNow'),
  RestorePlayerStamina: rec('RestorePlayerStamina'),
});
afterEach(() => vi.useRealTimers());

describe('initWorldRules', () => {
  it('Wanted 0, alle 15 Dispatch-Dienste aus, keine Zufalls-Cops; jede Sekunde Wanted löschen und Ausdauer auffüllen', async () => {
    vi.useFakeTimers();
    const { initWorldRules, ANIM_BLEND_IN, ANIM_BLEND_OUT } = await import('../../src/client/modules/world-rules');
    initWorldRules();
    expect(calls.find((c) => c[0] === 'SetMaxWantedLevel')![1]).toEqual([0]);
    const dispatch = calls.filter((c) => c[0] === 'EnableDispatchService');
    expect(dispatch.map((c) => c[1])).toEqual(Array.from({ length: 15 }, (_, i) => [i + 1, false]));
    expect(calls.find((c) => c[0] === 'SetCreateRandomCops')![1]).toEqual([false]);
    vi.advanceTimersByTime(1000);
    expect(wanted).toBe(0);
    expect(calls.filter((c) => c[0] === 'RestorePlayerStamina').at(-1)![1]).toEqual([0, 1.0]);
    vi.advanceTimersByTime(1000);
    expect(calls.filter((c) => c[0] === 'ClearPlayerWantedLevel').length).toBe(1); // nur wenn nötig
    expect(calls.filter((c) => c[0] === 'RestorePlayerStamina').length).toBe(2);
    expect([ANIM_BLEND_IN, ANIM_BLEND_OUT]).toEqual([4, -4]);
  });
});
