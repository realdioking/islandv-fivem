import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MonitorDeps, MonitorThresholds } from '../src/server/core/monitoring';

(globalThis as Record<string, unknown>).GetConvar = (_n: string, fb: string) => fb;

/** Server-Monitoring (12.12.2026): Kennzahlen, Schwellen mit Cooldown, Konsolenzeile alle 5 min – mit Fake-Timern. */
const M = await import('../src/server/core/monitoring');

function fakeDeps(over: Partial<MonitorDeps> = {}, th: Partial<MonitorThresholds> = {}) {
  const alerts: { title: string; text: string; color: number }[] = [];
  const infos: string[] = [];
  const warns: string[] = [];
  const state = { players: 7, dbMs: 3, dbFail: false as boolean | string };
  const deps: MonitorDeps = {
    now: () => Date.now(),
    playerCount: () => state.players,
    dbPing: async () => {
      if (state.dbFail === 'hang') return new Promise<void>(() => undefined);
      if (state.dbFail) throw new Error('ECONNREFUSED');
      vi.advanceTimersByTime(state.dbMs);
    },
    memory: () => ({ rss: 300 * 1024 * 1024, heapUsed: 120 * 1024 * 1024 }),
    thresholds: () => ({ dbWarnMs: 500, lagWarnMs: 200, errorSpike: 20, cooldownMs: 15 * 60_000, alerts: true, ...th }),
    alert: (title, text, color) => alerts.push({ title, text, color }),
    logInfo: (m) => infos.push(m),
    logWarn: (m) => warns.push(m),
    ...over,
  };
  return { deps, alerts, infos, warns, state };
}

describe('Server-Monitoring', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 12, 12, 0, 0));
  });
  afterEach(() => {
    M.stopMonitoring();
    vi.useRealTimers();
  });

  it('sammelt Spieler, Loop-Verzögerung, DB-Latenz, Speicher und Fehler', async () => {
    const { deps, alerts } = fakeDeps();
    const m = new M.ServerMonitor(deps);
    m.sample();
    vi.advanceTimersByTime(1_000);
    m.sample(); // pünktlich
    vi.advanceTimersByTime(1_150);
    m.sample(); // 150 ms zu spät – unter der Schwelle
    vi.advanceTimersByTime(1_300);
    m.sample(); // 300 ms zu spät – Hänger
    m.countError();
    m.countError();
    const s = await m.collect();
    expect(s).toMatchObject({ players: 7, lagMaxMs: 300, lagAvgMs: 150, hitches: 1, dbMs: 3, rssMb: 300, heapMb: 120, errors: 2 });
    // Hänger > 200 ms → Warnung
    expect(alerts.map((a) => a.title)).toEqual(['Warnung: Server-Hänger']);
    // Intervallwerte werden zurückgesetzt
    const s2 = await m.collect();
    expect(s2).toMatchObject({ lagMaxMs: 0, hitches: 0, errors: 0 });
  });

  it('warnt bei langsamer und nicht erreichbarer DB, mit Cooldown und einmaliger Entwarnung', async () => {
    const { deps, alerts, warns, state } = fakeDeps();
    const m = new M.ServerMonitor(deps);
    state.dbMs = 800;
    await m.collect();
    vi.advanceTimersByTime(60_000);
    await m.collect(); // innerhalb des Cooldowns: keine zweite Warnung
    expect(alerts.map((a) => a.title)).toEqual(['Warnung: Datenbank langsam']);
    expect(warns).toHaveLength(1);
    vi.advanceTimersByTime(15 * 60_000);
    await m.collect();
    expect(alerts).toHaveLength(2);
    state.dbMs = 2;
    await m.collect();
    expect(alerts[2]!.title).toBe('Entwarnung: Datenbank langsam');
    await m.collect();
    expect(alerts).toHaveLength(3); // Entwarnung nur einmal

    state.dbFail = true;
    const down = await m.collect();
    expect(down.dbMs).toBeNull();
    expect(alerts[3]!.title).toBe('Warnung: Datenbank nicht erreichbar');
    expect(alerts[3]!.text).toContain('ECONNREFUSED');
  });

  it('DB ohne Antwort zählt nach dem Zeitlimit als nicht erreichbar', async () => {
    const { deps, state } = fakeDeps();
    const m = new M.ServerMonitor(deps);
    state.dbFail = 'hang';
    const p = m.collect();
    await vi.advanceTimersByTimeAsync(M.DB_TIMEOUT_MS);
    const s = await p;
    expect(s.dbMs).toBeNull();
    expect(s.dbError).toContain('keine Antwort');
  });

  it('Fehler-Spitze ab Schwelle; ohne Discord-Schalter nur Konsole', async () => {
    const { deps, alerts, warns } = fakeDeps({}, { errorSpike: 3, alerts: false });
    const m = new M.ServerMonitor(deps);
    for (let i = 0; i < 3; i++) m.countError();
    await m.collect();
    expect(alerts).toEqual([]);
    expect(warns[0]).toContain('Fehler-Spitze');
  });

  it('startMonitoring: Messung je Sekunde, Sammlung je Minute, Konsolenzeile alle 5 min, zählt console.error', async () => {
    const { deps, infos, state } = fakeDeps();
    const original = console.error;
    const errSpy = vi.fn();
    console.error = errSpy;
    try {
      const m = M.startMonitoring(deps);
      console.error('[IslandV:test] Fehler');
      expect(errSpy).toHaveBeenCalledTimes(1); // Ausgabe bleibt erhalten
      state.players = 12;
      await vi.advanceTimersByTimeAsync(4 * M.COLLECT_MS);
      expect(m.snapshots()).toHaveLength(4);
      expect(m.snapshots()[0]!.errors).toBe(1);
      expect(infos).toEqual([]);
      await vi.advanceTimersByTimeAsync(M.COLLECT_MS);
      expect(infos).toHaveLength(1);
      expect(infos[0]).toMatch(/^Spieler 12 \| Loop max \d+ ms, \d+ Hänger \| DB 3 ms \(max 3 ms\) \| RAM 300 MB \(Heap 120 MB\) \| Fehler 1 \(5 min\)$/);
      expect(m.statusText()).toContain('Letzte 5 min');
      M.stopMonitoring();
      expect(console.error).toBe(errSpy); // Zähl-Hülle wieder entfernt
      await vi.advanceTimersByTimeAsync(10 * M.COLLECT_MS);
      expect(m.snapshots()).toHaveLength(5);
    } finally {
      console.error = original;
    }
  });

  it('Verlauf ist auf eine Stunde begrenzt', async () => {
    const { deps } = fakeDeps();
    const m = new M.ServerMonitor(deps);
    for (let i = 0; i < M.HISTORY_SIZE + 5; i++) await m.collect();
    expect(m.snapshots()).toHaveLength(M.HISTORY_SIZE);
  });

  it('Einstellungen und Recht sind angemeldet', async () => {
    const S = await import('../src/server/core/server-settings');
    const R = await import('../src/server/core/rights');
    expect(S.settingSpec('monitoring.dbWarnMs')).toMatchObject({ default: 500 });
    expect(S.settingSpec('monitoring.lagWarnMs')).toMatchObject({ default: 200 });
    expect(R.rightDef('server.monitor')).toMatchObject({ minRank: 6 });
  });
});
