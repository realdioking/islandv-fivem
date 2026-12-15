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
  NetworkSetFriendlyFireOption: rec('NetworkSetFriendlyFireOption'),
  SetCanAttackFriendly: rec('SetCanAttackFriendly'),
  PlayerPedId: () => ped,
  // NONPC 15.12.2026
  SetGarbageTrucks: rec('SetGarbageTrucks'),
  SetRandomBoats: rec('SetRandomBoats'),
  SetRandomTrains: rec('SetRandomTrains'),
  SetPedDensityMultiplierThisFrame: rec('SetPedDensityMultiplierThisFrame'),
  SetScenarioPedDensityMultiplierThisFrame: rec('SetScenarioPedDensityMultiplierThisFrame'),
  SetVehicleDensityMultiplierThisFrame: rec('SetVehicleDensityMultiplierThisFrame'),
  SetRandomVehicleDensityMultiplierThisFrame: rec('SetRandomVehicleDensityMultiplierThisFrame'),
  SetParkedVehicleDensityMultiplierThisFrame: rec('SetParkedVehicleDensityMultiplierThisFrame'),
  setTick: (fn: () => void) => {
    ticks.push(fn);
    return ticks.length;
  },
});
const ticks: (() => void)[] = [];
let ped = 100;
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

  it('PvP (15.12.2026): Friendly Fire an; Angriff auf Spieler je Ped, nach Modellwechsel erneut', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    calls.length = 0;
    ped = 100;
    const { initWorldRules } = await import('../../src/client/modules/world-rules');
    initWorldRules();
    expect(calls.find((c) => c[0] === 'NetworkSetFriendlyFireOption')![1]).toEqual([true]);
    const attack = () => calls.filter((c) => c[0] === 'SetCanAttackFriendly').map((c) => c[1]);
    expect(attack()).toEqual([[100, true, false]]);
    vi.advanceTimersByTime(1000);
    expect(attack()).toHaveLength(1); // gleicher Ped: nicht erneut
    ped = 200; // neuer Ped nach Modellwechsel
    vi.advanceTimersByTime(1000);
    expect(attack()).toEqual([[100, true, false], [200, true, false]]);
  });
  it('NONPC (15.12.2026): keine Fußgänger und kein Verkehr je Frame, geparkte Fahrzeuge bleiben; keine Müllwagen/Boote/Züge', async () => {
    const { initWorldRules } = await import('../../src/client/modules/world-rules');
    calls.length = 0;
    ticks.length = 0;
    initWorldRules();
    expect(calls.find((c) => c[0] === 'SetGarbageTrucks')![1]).toEqual([false]);
    expect(calls.find((c) => c[0] === 'SetRandomBoats')![1]).toEqual([false]);
    expect(calls.find((c) => c[0] === 'SetRandomTrains')![1]).toEqual([false]);
    expect(ticks).toHaveLength(1);
    ticks[0]!();
    const last = (n: string) => calls.filter((c) => c[0] === n).at(-1)![1];
    expect(last('SetPedDensityMultiplierThisFrame')).toEqual([0]);
    expect(last('SetScenarioPedDensityMultiplierThisFrame')).toEqual([0, 0]);
    expect(last('SetVehicleDensityMultiplierThisFrame')).toEqual([0]);
    expect(last('SetRandomVehicleDensityMultiplierThisFrame')).toEqual([0]);
    expect(last('SetParkedVehicleDensityMultiplierThisFrame')).toEqual([1]);
  });
});
