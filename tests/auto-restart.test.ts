import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const announced: { header: string; text: string; color: string }[] = [];
vi.mock('../src/server/core/notify', () => ({
  announceAll: (header: string, text: string, color: string) => void announced.push({ header, text, color }),
  notify: () => undefined,
}));
vi.mock('../src/server/core/lights', () => ({ setAllLightsDelayed: () => undefined }));

const g = globalThis as Record<string, unknown>;
g.GetConvar = (_n: string, fb: string) => fb;

const R = await import('../src/server/admin/restart');
const at = (h: number, m: number) => new Date(2026, 11, 18, h, m, 10);

describe('RESTART2: automatischer Neustart genau um 02:00 und 12:00', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    announced.length = 0;
    R.setRestartModeForTests(false);
  });
  afterEach(() => {
    R.cancelRestart();
    R.setRestartModeForTests(false);
    vi.useRealTimers();
  });

  it('Minuten bis zur vollen Stunde und Uhrzeit', () => {
    expect(R.minutesUntilHour(12, at(11, 55))).toBe(5);
    expect(R.minutesUntilHour(2, at(1, 30))).toBe(30);
    expect(R.minutesUntilHour(2, at(23, 30))).toBe(150);
    expect(R.minutesUntilHour(12, at(12, 0))).toBe(0);
    expect(R.restartClock(5, at(11, 55))).toBe('12:00');
  });

  it('erst 5 min vorher rote Ankündigung + Countdown (einmal), dann jede Minute rot bis zum Neustart', async () => {
    const done = new Set<string>();
    R.autoRestartTick(at(11, 30), done);
    expect(announced).toHaveLength(0);
    vi.setSystemTime(at(11, 55));
    R.autoRestartTick(at(11, 55), done);
    R.autoRestartTick(at(11, 55), done); // zweiter Takt in derselben Minute
    expect(R.restartMode()).toBe(true);
    expect(announced).toHaveLength(1);
    expect(announced[0]).toMatchObject({ header: 'Serverneustart', color: R.RESTART_ANNOUNCE_COLOR });
    expect(announced[0]!.text).toMatch(/in 5 Minuten \(12:00 Uhr\)/);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(announced.at(-1)!.text).toMatch(/in 4 Minuten \(12:00 Uhr\)/);
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(announced.at(-1)!.text).toMatch(/in 1 Minute \(12:00 Uhr\)/);
    expect(announced.every((a) => a.color === R.RESTART_ANNOUNCE_COLOR)).toBe(true);
  });

  it('um 12:00 selbst startet kein neuer Countdown (Neustart läuft bereits zur vollen Stunde)', () => {
    const done = new Set<string>();
    R.autoRestartTick(at(12, 0), done);
    expect(R.restartMode()).toBe(false);
    expect(announced).toHaveLength(0);
  });

  it('02:00 genauso (01:55 Ankündigung + Countdown)', () => {
    const done = new Set<string>();
    vi.setSystemTime(at(1, 55));
    R.autoRestartTick(at(1, 55), done);
    expect(announced[0]!.text).toContain('02:00 Uhr');
    expect(R.restartMode()).toBe(true);
  });
});
