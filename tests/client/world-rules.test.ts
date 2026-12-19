import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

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
  // NPCVEH 15.12.2026 + Luft unter Wasser
  SetScenarioTypeEnabled: rec('SetScenarioTypeEnabled'),
  DoesScenarioGroupExist: () => true,
  SetScenarioGroupEnabled: rec('SetScenarioGroupEnabled'),
  SetVehicleModelIsSuppressed: rec('SetVehicleModelIsSuppressed'),
  GetHashKey: (m: string) => m,
  SetAllVehicleGeneratorsActiveInArea: rec('SetAllVehicleGeneratorsActiveInArea'),
  RemoveVehiclesFromGeneratorsInArea: rec('RemoveVehiclesFromGeneratorsInArea'),
  SetAllVehicleGeneratorsActive: rec('SetAllVehicleGeneratorsActive'),
  AddScenarioBlockingArea: rec('AddScenarioBlockingArea'),
  SetPedMaxTimeUnderwater: rec('SetPedMaxTimeUnderwater'),
  GlobalState: {} as Record<string, unknown>,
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
  it('NPCVEH (15.12.2026): fahrende/Boots-/Militär-Szenarien aus, Panzer/Boote/Motorräder unterdrückt, Zancudo-Generatoren aus; Parken bleibt', async () => {
    const { initWorldRules, VEHICLE_SCENARIOS_OFF, SUPPRESSED_MODELS } = await import('../../src/client/modules/world-rules');
    calls.length = 0;
    initWorldRules();
    const off = calls.filter((c) => c[0] === 'SetScenarioTypeEnabled').map((c) => c[1][0]);
    expect(off).toContain('WORLD_VEHICLE_BOAT_IDLE');
    expect(off).toContain('WORLD_VEHICLE_SALTON_DIRT_BIKE');
    expect(off).toContain('WORLD_VEHICLE_MILITARY_PLANES_BIG');
    expect(off.some((n) => String(n).startsWith('WORLD_VEHICLE_PARK'))).toBe(false);
    expect(off).not.toContain('WORLD_VEHICLE_EMPTY');
    expect(VEHICLE_SCENARIOS_OFF.length).toBe(off.length);
    const sup = calls.filter((c) => c[0] === 'SetVehicleModelIsSuppressed').map((c) => c[1]);
    for (const m of ['rhino', 'barracks', 'dinghy', 'seashark', 'sanchez']) expect(sup).toContainEqual([m, true]);
    expect(sup.length).toBe(SUPPRESSED_MODELS.length);
    expect(calls.find((c) => c[0] === 'SetAllVehicleGeneratorsActiveInArea')![1].slice(6)).toEqual([false, false]);
  });

  it('NPCGUARD: Casino-Parkplatz immer frei; Schalter nimmt geparkte NPC-Fahrzeuge überall weg und wieder zurück', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    const gs = (globalThis as { GlobalState: Record<string, unknown> }).GlobalState;
    const { initWorldRules, PARK_SCENARIOS } = await import('../../src/client/modules/world-rules');
    calls.length = 0;
    ticks.length = 0;
    initWorldRules();
    const areas = () => calls.filter((c) => c[0] === 'RemoveVehiclesFromGeneratorsInArea').map((c) => c[1] as number[]);
    expect(areas().some((a) => a[0]! < 925 && a[3]! > 925 && a[1]! < 45 && a[4]! > 45 && a[0]! > 0)).toBe(true);
    gs.ivParkedNpc = false;
    calls.length = 0;
    vi.advanceTimersByTime(10_000);
    expect(areas()).toEqual([[-10_000, -10_000, -500, 10_000, 10_000, 2000, 0]]);
    for (const sc of PARK_SCENARIOS) expect(calls).toContainEqual(['SetScenarioTypeEnabled', [sc, false]]);
    ticks[0]!();
    expect(calls.filter((c) => c[0] === 'SetParkedVehicleDensityMultiplierThisFrame').at(-1)![1]).toEqual([0]);
    gs.ivParkedNpc = true;
    calls.length = 0;
    vi.advanceTimersByTime(10_000);
    expect(calls.some((c) => c[0] === 'SetAllVehicleGeneratorsActive')).toBe(true);
    ticks[0]!();
    expect(calls.filter((c) => c[0] === 'SetParkedVehicleDensityMultiplierThisFrame').at(-1)![1]).toEqual([1]);
  });

  it('Luft unter Wasser: Wert aus GlobalState (höchstens 50 s), je Ped einmal', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    (globalThis as { GlobalState: Record<string, unknown> }).GlobalState.ivUnderwaterSec = 30;
    const { initWorldRules } = await import('../../src/client/modules/world-rules');
    calls.length = 0;
    ped = 300;
    initWorldRules();
    const uw = () => calls.filter((c) => c[0] === 'SetPedMaxTimeUnderwater').map((c) => c[1]);
    expect(uw()).toEqual([[300, 30]]);
    vi.advanceTimersByTime(1000);
    expect(uw()).toHaveLength(1);
    (globalThis as { GlobalState: Record<string, unknown> }).GlobalState.ivUnderwaterSec = 99;
    vi.advanceTimersByTime(1000);
    expect(uw().at(-1)).toEqual([300, 50]);
  });
  it('DIVE: refreshUnderwater setzt die Einstellung erneut (nach fremdem Wert, z. B. Bestand Taste O = 2,3 s)', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    (globalThis as { GlobalState: Record<string, unknown> }).GlobalState.ivUnderwaterSec = 45;
    const { initWorldRules, refreshUnderwater } = await import('../../src/client/modules/world-rules');
    calls.length = 0;
    ped = 301;
    initWorldRules();
    const uw = () => calls.filter((c) => c[0] === 'SetPedMaxTimeUnderwater').map((c) => c[1]);
    expect(uw()).toEqual([[301, 45]]);
    refreshUnderwater();
    expect(uw()).toEqual([[301, 45], [301, 45]]);
  });
  it('DIVE: Tasten O/P setzen keine eigene Luftzeit mehr', () => {
    const src = readFileSync(new URL('../../src/client/modules/keybinds.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/SetPedMaxTimeUnderwater\(/);
    expect(src.match(/refreshUnderwater\(\)/g)).toHaveLength(2);
  });
});
