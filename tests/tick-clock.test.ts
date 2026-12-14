import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { elapsedClock, KeyedJobs } from '../src/server/core/tick-clock';
import { every, stop } from '../src/server/core/timers';

/**
 * Gesamtprüfung 13.12.2026 (Performance-Review 14.12.2026, Fund 7): Takt-Drift der 1-s-Takte (Payday, Knast, Koma,
 * Admin-Knast, Anti-Cheat). Die Uhr der Fake-Timer (Date.now) ersetzt die monotone Uhr.
 */
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe('elapsedClock – echte Zeit statt Taktzählung', () => {
  beforeEach(() => vi.useFakeTimers({ now: 0 }));
  afterEach(() => {
    stop('drift-test');
    vi.useRealTimers();
  });

  it('langsame DB (jeder Lauf dauert 3 s): nach 60 echten Sekunden genau 60 s angerechnet', async () => {
    const clock = elapsedClock({ clock: () => Date.now() });
    let credited = 0;
    const runs: { at: number; credited: number }[] = [];
    every('drift-test', 1000, async () => {
      credited += clock.take();
      runs.push({ at: Date.now(), credited });
      await sleep(3000); // Takt dauert 3 s → echte Periode 4 s
    });
    await vi.advanceTimersByTimeAsync(61_000);
    // Läufe bei 1 s, 5 s, …, 61 s – je Lauf genau die echte Zeit seit Start
    expect(runs.at(-1)!.at).toBe(61_000);
    for (const r of runs) expect(r.credited).toBe(r.at / 1000);
    const first = runs[0]!;
    expect(runs.at(-1)!.credited - first.credited).toBe(60);
    // ohne Messung (fest 1 s je Lauf) wären es nur 15 s gewesen
    expect(runs.length - 1).toBe(15);
  });

  it('normale Last: jeder Lauf rechnet genau 1 s an (Verhalten wie bisher)', async () => {
    const clock = elapsedClock({ clock: () => Date.now() });
    const steps: number[] = [];
    every('drift-test', 1000, () => {
      steps.push(clock.take());
    });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(steps).toHaveLength(30);
    expect(steps.every((s) => s === 1)).toBe(true);
  });

  it('Timer feuert minimal zu früh/spät: keine 0-s-Läufe, langfristig exakt', () => {
    let t = 0;
    const clock = elapsedClock({ clock: () => t });
    const steps: number[] = [];
    for (const d of [999, 1001, 998, 1003, 1000, 999]) {
      t += d;
      steps.push(clock.take());
    }
    expect(steps).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it('Obergrenze je Lauf (5 s): ein Hänger springt nicht, der Rest wird nachgeholt', () => {
    let t = 0;
    const clock = elapsedClock({ clock: () => t });
    t += 20_000; // 20 s Hänger
    const steps = [clock.take()];
    for (let i = 0; i < 6; i++) {
      t += 1000;
      steps.push(clock.take());
    }
    expect(Math.max(...steps)).toBe(5);
    expect(steps).toEqual([5, 5, 5, 5, 4, 1, 1]);
    expect(steps.reduce((s, x) => s + x, 0)).toBe(26); // 20 s + 6 × 1 s, nichts verloren
  });

  it('sehr lange Hänger: höchstens maxCarryS (60 s) werden nachgeholt', () => {
    let t = 0;
    const clock = elapsedClock({ clock: () => t });
    t += 600_000; // Server 10 min eingefroren
    let total = clock.take();
    for (let i = 0; i < 30; i++) total += clock.take(); // ohne weitere Zeit: nur der gedeckelte Rest
    expect(total).toBe(60);
  });

  it('Uhr läuft rückwärts (theoretisch): nichts wird abgezogen', () => {
    let t = 10_000;
    const clock = elapsedClock({ clock: () => t });
    t -= 5000;
    expect(clock.take()).toBe(0);
  });
});

describe('KeyedJobs – lange Spielerarbeit entkoppelt', () => {
  it('höchstens ein laufender Job je Charakter, andere Charaktere warten nicht', async () => {
    const errors: unknown[] = [];
    const jobs = new KeyedJobs<number>((_k, e) => errors.push(e));
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const order: string[] = [];
    let runsA = 0;
    const slowA = async () => {
      runsA++;
      order.push('A start');
      await gate;
      order.push('A ende');
    };
    expect(jobs.start(1, slowA)).toBe(true);
    // weitere Takte während A läuft: keine Doppelarbeit
    expect(jobs.start(1, slowA)).toBe(false);
    expect(jobs.start(1, slowA)).toBe(false);
    expect(runsA).toBe(1);
    // Charakter 2 wird sofort bearbeitet
    expect(jobs.start(2, async () => void order.push('B'))).toBe(true);
    await Promise.resolve();
    expect(order).toEqual(['A start', 'B']);
    expect(jobs.has(1)).toBe(true);
    release();
    await jobs.wait(1);
    expect(order.at(-1)).toBe('A ende');
    await Promise.resolve();
    expect(jobs.has(1)).toBe(false);
    // danach wieder startbar – Reihenfolge je Charakter bleibt erhalten
    expect(jobs.start(1, slowA)).toBe(true);
    expect(runsA).toBe(2);
    expect(errors).toEqual([]);
  });

  it('Fehler werden gemeldet und blockieren den Charakter nicht dauerhaft', async () => {
    const errors: [number, unknown][] = [];
    const jobs = new KeyedJobs<number>((k, e) => errors.push([k, e]));
    jobs.start(7, async () => {
      throw new Error('DB weg');
    });
    await jobs.wait(7);
    await Promise.resolve();
    expect(errors).toHaveLength(1);
    expect(errors[0]![0]).toBe(7);
    expect(jobs.has(7)).toBe(false);
    jobs.start(8, () => {
      throw new Error('synchron');
    });
    expect(errors).toHaveLength(2);
    expect(jobs.has(8)).toBe(false);
  });

  it('Takt mit langsamem Spieler: übrige Spieler bekommen jede Sekunde ihren Lauf', async () => {
    vi.useFakeTimers({ now: 0 });
    try {
      const jobs = new KeyedJobs<number>(() => undefined);
      const counts = new Map<number, number>();
      every('drift-test', 1000, () => {
        for (const id of [1, 2, 3]) {
          jobs.start(id, async () => {
            counts.set(id, (counts.get(id) ?? 0) + 1);
            if (id === 1) await sleep(10_000); // z. B. Respawn mit hängender DB
          });
        }
      });
      await vi.advanceTimersByTimeAsync(20_000);
      expect(counts.get(2)).toBe(20);
      expect(counts.get(3)).toBe(20);
      // Charakter 1: Läufe bei 1 s und 11 s (danach wieder ab 12 s gesperrt bis 21 s) – nie parallel
      expect(counts.get(1)).toBe(2);
    } finally {
      stop('drift-test');
      vi.useRealTimers();
    }
  });
});
