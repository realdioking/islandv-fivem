import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { lockFeedbackPattern } from '../../src/shared/lock-feedback';

/** Schließsignal am Client (Hupe/Lichter, Wiederherstellung, kein Dauer-Tick). Server-Teil: tests/vehicle-lock-feedback.test.ts */
const calls: string[] = [];
const ticks = new Map<number, () => void>();
const existing = new Set<number>();
let nextTick = 1;
let indicatorMask = 0;

Object.assign(globalThis, {
  onNet: () => undefined,
  DoesEntityExist: (e: number) => existing.has(e),
  GetVehicleIndicatorLights: () => indicatorMask,
  SetVehicleLights: (v: number, s: number) => calls.push(`lights ${v} ${s}`),
  SetVehicleIndicatorLights: (v: number, i: number, on: boolean) => calls.push(`ind ${v} ${i} ${on}`),
  SetVehicleBrakeLights: (v: number) => calls.push(`brake ${v}`),
  StartVehicleHorn: (v: number, ms: number, mode: string) => calls.push(`horn ${v} ${ms} ${mode}`),
  setTick: (f: () => void) => {
    const id = nextTick++;
    ticks.set(id, f);
    return id;
  },
  clearTick: (id: number) => ticks.delete(id),
});

let CL: typeof import('../../src/client/modules/vehicle-lock-feedback');
beforeAll(async () => {
  CL = await import('../../src/client/modules/vehicle-lock-feedback');
});
beforeEach(() => {
  calls.length = 0;
  existing.clear();
  existing.add(700);
  indicatorMask = 0;
});
afterEach(() => vi.useRealTimers());

describe('Client: Abspielen', () => {
  it('Aufschließen: erste Hupe, alle Leuchten an, danach Ursprungszustand (Blinker des Fahrers bleiben)', () => {
    vi.useFakeTimers();
    indicatorMask = 1; // Fahrer hatte links geblinkt
    expect(CL.playLockFeedback(700, false, true)).toBe(true);
    vi.advanceTimersByTime(0);
    expect(calls).toEqual(['horn 700 120 HELDDOWN', 'lights 700 2', 'ind 700 0 true', 'ind 700 1 true', 'brake 700']);
    expect(ticks.size).toBe(1);
    [...ticks.values()][0]!();
    expect(calls.at(-1)).toBe('brake 700');
    calls.length = 0;
    vi.advanceTimersByTime(lockFeedbackPattern(false, true).durationMs);
    expect(calls).toEqual(['horn 700 120 HELDDOWN', 'lights 700 0', 'ind 700 0 false', 'ind 700 1 true']); // zweiter Hupstoß + Ende
    expect(ticks.size).toBe(0); // kein Dauer-Tick
    expect(CL.playLockFeedback(700, true, true)).toBe(true); // danach wieder möglich
    vi.runAllTimers();
  });
  it('LOCKSIG: Aufschließen zwei Hupen, Abschließen eine; ohne Hupe nur Lichter', () => {
    vi.useFakeTimers();
    CL.playLockFeedback(700, false, true);
    vi.runAllTimers();
    expect(calls.filter((c) => c.startsWith('horn'))).toEqual(['horn 700 120 HELDDOWN', 'horn 700 120 HELDDOWN']);
    calls.length = 0;
    CL.playLockFeedback(700, true, true);
    vi.runAllTimers();
    expect(calls.filter((c) => c.startsWith('horn'))).toEqual(['horn 700 150 HELDDOWN']);
    calls.length = 0;
    CL.playLockFeedback(700, true, false);
    vi.runAllTimers();
    expect(calls.some((c) => c.startsWith('horn'))).toBe(false);
    expect(calls).toContain('lights 700 2');
    expect(calls.at(-3)).toBe('lights 700 0');
    expect(ticks.size).toBe(0);
  });
  it('LOCKSIG: neues Signal ersetzt das laufende (Abschließen direkt nach Aufschließen), Blinker-Ursprung bleibt', () => {
    vi.useFakeTimers();
    indicatorMask = 2; // rechts geblinkt
    CL.playLockFeedback(700, false, true);
    vi.advanceTimersByTime(100);
    indicatorMask = 3; // Signal hat beide Blinker an – darf nicht als Ursprung gelten
    calls.length = 0;
    expect(CL.playLockFeedback(700, true, true)).toBe(true);
    vi.runAllTimers();
    // keine zweite Aufschließ-Hupe mehr, genau eine Abschließ-Hupe
    expect(calls.filter((c) => c.startsWith('horn'))).toEqual(['horn 700 150 HELDDOWN']);
    expect(calls.slice(-3)).toEqual(['lights 700 0', 'ind 700 0 true', 'ind 700 1 false']);
    expect(ticks.size).toBe(0);
  });
  it('Fahrzeug verschwindet mitten im Signal: keine Natives mehr, Tick endet trotzdem', () => {
    vi.useFakeTimers();
    CL.playLockFeedback(700, false, true);
    vi.advanceTimersByTime(0);
    existing.delete(700);
    calls.length = 0;
    vi.runAllTimers();
    expect(calls).toEqual([]);
    expect(ticks.size).toBe(0);
    expect(CL.playLockFeedback(700, false, true)).toBe(false); // existiert nicht
  });
});
