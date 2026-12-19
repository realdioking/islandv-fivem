import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { indicatorStates, LOCK_FEEDBACK_COOLDOWN_MS, LOCK_FEEDBACK_RANGE_M, lockFeedbackPattern } from '../src/shared/lock-feedback';

/** Hupe + Lichtsignal beim Auf-/Abschließen (Betreiberwunsch 13.12.2026): Ablauf, Server-Verteilung, Client-Abspielen. */
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const inVeh = new Map<number, number>();
const buckets = new Map<string, number>();
const entBuckets = new Map<number, number>();
const existing = new Set<number>();
/** Aufrufprotokoll der Client-Natives */
const calls: string[] = [];
const ticks = new Map<number, () => void>();
let nextTick = 1;
let indicatorMask = 0;

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetPlayerRoutingBucket: (src: string) => buckets.get(src) ?? 0,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  GetEntityRoutingBucket: (e: number) => entBuckets.get(e) ?? 0,
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  DoesEntityExist: (e: number) => existing.has(e),
  NetworkGetNetworkIdFromEntity: (e: number) => e + 5000,
  // Client-Natives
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

let LF: typeof import('../src/server/vehicles/lock-feedback');
let players: typeof import('../src/server/core/player').players;

beforeAll(async () => {
  LF = await import('../src/server/vehicles/lock-feedback');
  players = (await import('../src/server/core/player')).players;
  for (const src of [1, 2, 3]) players.get(src);
});
beforeEach(() => {
  emitted.length = 0;
  calls.length = 0;
  inVeh.clear();
  buckets.clear();
  entBuckets.clear();
  existing.clear();
  LF.clearLockFeedback();
  coords.set(1, [0, 2, 0]); // Schließender
  coords.set(2, [0, LOCK_FEEDBACK_RANGE_M - 1, 0]); // gerade noch in Reichweite
  coords.set(3, [0, LOCK_FEEDBACK_RANGE_M + 5, 0]); // zu weit
  coords.set(700, [0, 0, 0]);
  existing.add(700);
  indicatorMask = 0;
});
afterEach(() => vi.useRealTimers());

const sent = () => emitted.filter((e) => e.name === 'veh_lockFeedback');

describe('Ablauf (shared)', () => {
  it('LOCKSIG: Aufschließen zwei Hupen + Lichter, Abschließen eine Hupe + kurzes Aufleuchten', () => {
    const open = lockFeedbackPattern(false, true);
    expect(open.horns).toHaveLength(2);
    expect(open.lights).toHaveLength(1);
    expect(open.horns[0]![0]).toBe(open.lights[0]![0]);
    // zweiter Hupstoß beginnt nach dem Ende des ersten (zwei getrennte Töne)
    expect(open.horns[1]![0]).toBeGreaterThan(open.horns[0]![0] + open.horns[0]![1]);
    const lock = lockFeedbackPattern(true, true);
    expect(lock.horns).toHaveLength(1);
    expect(lock.lights).toHaveLength(1);
    for (const p of [open, lock]) {
      for (const [, end] of p.lights) expect(end).toBeLessThanOrEqual(p.durationMs);
      for (const [at, ms] of p.horns) expect(at + ms).toBeLessThanOrEqual(p.durationMs);
    }
  });
  it('ohne Hupe bleiben die Lichter gleich', () => {
    expect(lockFeedbackPattern(true, false)).toEqual({ ...lockFeedbackPattern(true, true), horns: [] });
    expect(lockFeedbackPattern(false, false).horns).toEqual([]);
  });
  it('Blinker-Bitmaske → [rechts, links]', () => {
    expect(indicatorStates(0)).toEqual([false, false]);
    expect(indicatorStates(1)).toEqual([false, true]);
    expect(indicatorStates(2)).toEqual([true, false]);
    expect(indicatorStates(3)).toEqual([true, true]);
    expect(indicatorStates(Number.NaN)).toEqual([false, false]);
  });
});

describe('Server: Verteilung', () => {
  it('von außen mit Hupe an alle in Reichweite, nicht an Entfernte', () => {
    expect(LF.lockFeedback(700, false, players.get(1), 10_000)).toBe('sent');
    expect(sent().map((e) => [e.target, ...e.args])).toEqual([
      [1, 5700, false, true],
      [2, 5700, false, true],
    ]);
  });
  it('sitzt der Schließende im Fahrzeug: ohne Hupe', () => {
    inVeh.set(1, 700);
    LF.lockFeedback(700, true, players.get(1), 10_000);
    expect(sent().every((e) => e.args[2] === false)).toBe(true);
    expect(sent()).toHaveLength(2);
  });
  it('nur Spieler im selben Routing-Bucket', () => {
    entBuckets.set(700, 4);
    buckets.set('2', 4);
    LF.lockFeedback(700, true, players.get(1), 10_000);
    expect(sent().map((e) => e.target)).toEqual([2]);
  });
  it('LOCKSIG: schnell auf und wieder zu → Abschließsignal wird nach der Sperrzeit nachgeholt; nur die letzte Änderung', () => {
    vi.useFakeTimers();
    const t0 = Date.now();
    existing.add(701);
    coords.set(701, [0, 0, 0]);
    expect(LF.lockFeedback(700, false, players.get(1), t0)).toBe('sent');
    expect(LF.lockFeedback(700, true, players.get(1), t0 + 50)).toBe('queued');
    expect(LF.lockFeedback(700, false, players.get(1), t0 + 100)).toBe('queued');
    expect(LF.lockFeedback(700, true, players.get(1), t0 + 150)).toBe('queued');
    expect(LF.lockFeedback(701, true, players.get(1), t0 + 150)).toBe('sent'); // anderes Fahrzeug unabhängig
    emitted.length = 0;
    vi.advanceTimersByTime(LOCK_FEEDBACK_COOLDOWN_MS - 151);
    expect(sent()).toEqual([]);
    vi.advanceTimersByTime(1);
    // genau ein nachgeholtes Signal mit dem letzten Zustand (zu)
    expect(sent().map((e) => e.args)).toEqual([
      [5700, true, true],
      [5700, true, true],
    ]);
    vi.advanceTimersByTime(5000);
    expect(sent()).toHaveLength(2);
  });
  it('Fahrzeug existiert nicht → nichts', () => {
    expect(LF.lockFeedback(0, true, players.get(1))).toBe(false);
    expect(LF.lockFeedback(999, true, players.get(1))).toBe(false);
    expect(sent()).toEqual([]);
  });
});

