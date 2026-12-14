import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Database } from '../src/server/core/db';
import { runLimited, ShutdownGuard } from '../src/server/core/concurrency';

/** Gesamtprüfung 13.12.2026 (Performance, Fund 1–3): begrenzt parallele Abarbeitung mit Frist und Abbruch */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('runLimited', () => {
  afterEach(() => vi.useRealTimers());

  it('hält die Grenze ein, arbeitet alles ab, Fehler eines Elements stoppen die anderen nicht', async () => {
    let inflight = 0;
    let max = 0;
    const seen: number[] = [];
    const errors: number[] = [];
    const r = await runLimited(
      Array.from({ length: 25 }, (_, i) => i),
      4,
      async (i) => {
        inflight++;
        max = Math.max(max, inflight);
        await sleep(2);
        inflight--;
        seen.push(i);
        if (i === 7) throw new Error('kaputt');
      },
      { onError: (i) => errors.push(i) },
    );
    expect(max).toBe(4);
    expect(seen.sort((a, b) => a - b)).toEqual(Array.from({ length: 25 }, (_, i) => i));
    expect(errors).toEqual([7]);
    expect(r).toMatchObject({ done: 25, notStarted: [], running: [], timedOut: false, stopped: false });
  });

  it('leere Liste und Grenze größer als die Liste', async () => {
    expect((await runLimited([], 8, async () => undefined)).done).toBe(0);
    expect((await runLimited([1, 2], 8, async () => undefined)).done).toBe(2);
  });

  it('Frist: startet nichts mehr, meldet laufende und nie gestartete Elemente', async () => {
    vi.useFakeTimers();
    const p = runLimited([1, 2, 3, 4, 5], 2, () => new Promise<void>((r) => setTimeout(r, 1000)), { deadlineMs: 1500 });
    await vi.advanceTimersByTimeAsync(1500);
    const r = await p;
    expect(r.timedOut).toBe(true);
    expect(r.done).toBe(2);
    expect(r.running).toEqual([3, 4]);
    expect(r.notStarted).toEqual([5]);
    expect(vi.getTimerCount()).toBe(2); // nur die beiden noch laufenden Elemente, kein Fristtimer mehr
  });

  it('shouldStop bricht vor dem nächsten Element ab', async () => {
    let stop = false;
    const r = await runLimited([1, 2, 3, 4], 1, async (i) => {
      if (i === 2) stop = true;
    }, { shouldStop: () => stop });
    expect(r.stopped).toBe(true);
    expect(r.notStarted).toEqual([3, 4]);
  });
});

describe('ShutdownGuard', () => {
  it('bündelt gleichzeitige DB-Prüfungen und bricht bei Ausfall ab', async () => {
    let probes = 0;
    let fail = false;
    const dbm = await import('../src/server/core/db');
    dbm.setDb({
      query: async () => {
        probes++;
        await sleep(5);
        if (fail) throw new Error('weg');
        return [];
      },
      execute: async () => ({ affectedRows: 0, insertId: 0 }),
    } as unknown as Database);
    const g = new ShutdownGuard('Test');
    expect(await Promise.all([g.dbReachable(), g.dbReachable(), g.dbReachable()])).toEqual([true, true, true]);
    expect(probes).toBe(1);
    expect(g.aborted).toBe(false);
    fail = true;
    expect(await g.dbReachable()).toBe(false);
    expect(g.aborted).toBe(true);
    expect(await g.dbReachable()).toBe(false); // danach keine weiteren Prüfungen
    expect(probes).toBe(2);
  });
});

describe('Gesamtprüfung 13.12.2026 (Perf., Fund 14): every() mit festem Startversatz für Minutentakte', () => {
  afterEach(() => vi.useRealTimers());

  it('Versatz 0–59 s nur ab 60-s-Takten, fest je Name, verteilt die Minutentakte', async () => {
    const T = await import('../src/server/core/timers');
    expect(T.startOffsetFor('savePlayers', 10_000)).toBe(0);
    expect(T.startOffsetFor('jailCheck', 1000)).toBe(0);
    const names = ['dutyTimeTick', 'crimeContractsExpiry', 'season-scoring', 'ops-economy-report', 'achievementsSave', 'heatSave', 'loans', 'playerStates'];
    const offsets = names.map((n) => T.startOffsetFor(n, 60_000));
    for (const o of offsets) {
      expect(o % 1000).toBe(0);
      expect(o).toBeGreaterThanOrEqual(0);
      expect(o).toBeLessThan(60_000);
    }
    expect(new Set(offsets).size).toBeGreaterThan(4); // nicht mehr alle in derselben Sekunde
    expect(T.startOffsetFor('dutyTimeTick', 60_000)).toBe(offsets[0]); // fest (über Neustarts gleich)
    expect(T.startOffsetFor('x', 61 * 60_000)).toBeLessThan(60_000);
  });

  it('erster Lauf nach Intervall + Versatz (nie früher), danach im Intervall; startOffsetMs überschreibt', async () => {
    vi.useFakeTimers();
    const T = await import('../src/server/core/timers');
    const runs: number[] = [];
    const t0 = Date.now();
    const off = T.startOffsetFor('perfTestMinute', 60_000);
    T.every('perfTestMinute', 60_000, () => void runs.push(Date.now() - t0));
    await vi.advanceTimersByTimeAsync(60_000 + off - 1);
    expect(runs).toEqual([]); // nie vor Intervall + Versatz
    await vi.advanceTimersByTimeAsync(1 + 60_000);
    expect(runs).toEqual([60_000 + off, 120_000 + off]);
    T.stop('perfTestMinute');
    const fixed: number[] = [];
    const t1 = Date.now();
    T.every('perfTestFixed', 60_000, () => void fixed.push(Date.now() - t1), { startOffsetMs: 0 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fixed).toEqual([60_000]);
    T.stop('perfTestFixed');
  });
});
