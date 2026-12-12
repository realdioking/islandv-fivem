import { afterEach, describe, expect, it, vi } from 'vitest';

/** Phase 2: Testserver-Schnellmodus – nur mit beiden Schaltern aktiv, dann kurze Timer und keine Mindestanzahlen. */
const g = globalThis as Record<string, unknown>;
const convars = (testserver: string, quick: string) => {
  g.GetConvar = (n: string, fb: string) => (n === 'islandv_testserver' ? testserver : n === 'islandv_quicktest' ? quick : fb);
};

afterEach(() => vi.resetModules());

describe('Schnellmodus', () => {
  it('ohne beide Schalter: exakt die Live-Werte', async () => {
    convars('false', 'true');
    const t = await import('../src/server/core/tuning');
    expect(t.quickTest()).toBe(false);
    expect(t.tune('x', 3600, 60)).toBe(3600);
    expect(t.tuneMin('y', 6)).toBe(6);
    expect(t.quickOverride('z', 'DB', 5)).toBeNull();
    convars('true', 'false');
    t.setQuickTest(null);
    expect(t.quickTest()).toBe(false);
  });

  it('mit beiden Schaltern: Systeme nutzen die kurzen Werte und melden sich in der Liste', async () => {
    convars('true', 'true');
    const gangwar = await import('../src/server/fraction/gangwar');
    const weed = await import('../src/server/fraction/weed');
    const payday = await import('../src/server/economy/payday');
    const lab = await import('../src/server/fraction/laboratory');
    const t = await import('../src/server/core/tuning');
    expect(t.quickTest()).toBe(true);
    expect(gangwar.COOLDOWN_MS()).toBe(2 * 60_000);
    expect(weed.GROW_SECONDS()).toBe(240);
    expect(payday.PAYDAY_SECONDS()).toBe(120);
    expect(lab.LAB_TICK_MS).toBe(10_000);
    const labels = t.tunedValues().map((v) => v.label);
    expect(labels).toEqual(expect.arrayContaining(['Gangwar: Cooldown (ms)', 'Weed: Wachstum (s)', 'Payday: Intervall (s)', 'Gangwar: Mitglieder beider Seiten online (min.)']));
    expect(t.tunedValues().find((v) => v.label === 'Gangwar: Cooldown (ms)')).toMatchObject({ live: 180 * 60_000, test: 120_000 });
  });
});
