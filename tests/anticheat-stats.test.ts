import { describe, expect, it } from 'vitest';

(globalThis as Record<string, unknown>).GetConvar = (_n: string, fb: string) => fb;

/** /acstats-Auswertung (12.12.2026): Messwert relativ zur Schwelle und Vorschläge – reine Logik. */
describe('Anti-Cheat-Statistik', () => {
  it('liest Messwerte aus den Erkennungstexten relativ zur aktuellen Schwelle', async () => {
    const { measureRatio } = await import('../src/server/anticheat/stats');
    // zu Fuß: erlaubt 40·1 + 15 = 55 m
    expect(measureRatio('teleport', '110 m in 1.0 s zu Fuß')).toBeCloseTo(2);
    // Fahrzeug: 110·1 + 25 = 135; Heli: 200·1 + 25 = 225
    expect(measureRatio('teleport', '270 m in 1.0 s im Fahrzeug (automobile)')).toBeCloseTo(2);
    expect(measureRatio('teleport', '450 m in 1.0 s im Fahrzeug (heli)')).toBeCloseTo(2);
    expect(measureRatio('speedhack', '18.0 m/s zu Fuß über 3 s')).toBeCloseTo(1.5);
    expect(measureRatio('noclip', 'steigt zu Fuß 8.0 m/s über 3 s')).toBeCloseTo(2);
    expect(measureRatio('headshot_ratio', '90 % Kopftreffer bei 30 Treffern')).toBeCloseTo(1.5);
    expect(measureRatio('godmode_damage', '8× Treffer ohne Lebensverlust in 60 s (zuletzt 80 Schaden, Verlust 0)')).toBeCloseTo(2);
    expect(measureRatio('economy_money', '$500000 in 10 min (zuletzt „x“ +$1)')).toBeCloseTo(2);
    expect(measureRatio('economy_items', '2000 Items in 10 min (zuletzt Item 1 ×5)')).toBeCloseTo(2);
    expect(measureRatio('cpp_speed', '2.5 s statt mindestens 5.0 s für 193 m')).toBeCloseTo(2);
    // alter Text ohne verwertbaren Messwert, Prüfungen ohne Messwert
    expect(measureRatio('noclip', '7.1 m/s Ortsänderung bei 0.0 m/s Eigengeschwindigkeit')).toBeNull();
    expect(measureRatio('aimbot', '3 Spieler in 2 s aus ≥ 40 m getroffen')).toBeNull();
  });

  it('Vorschläge: zu scharf, knappe Treffer, Einzelfall', async () => {
    const { analyze, formatAcStats } = await import('../src/server/anticheat/stats');
    const row = (acc: number, detector: string, details: string, confirmed = 0) => ({ account_id: acc, detector, severity: 'soft', details, confirmed });
    const rows = [
      // Speedhack bei 6 von 20 Spielern, alle knapp über der Schwelle (12,5 m/s ≈ 1,04×)
      ...[1, 2, 3, 4, 5, 6].map((a) => row(a, 'speedhack', '12.5 m/s zu Fuß über 3 s')),
      // Teleport fast nur ein Account
      ...Array.from({ length: 9 }, () => row(7, 'teleport', '300 m in 1.0 s zu Fuß', 1)),
      row(8, 'teleport', '100 m in 1.0 s zu Fuß'),
    ];
    const r = analyze(rows, 20, 7);
    const speed = r.detectors.find((d) => d.detector === 'speedhack')!;
    expect(speed.accounts).toBe(6);
    expect(speed.share).toBeCloseTo(0.3);
    expect(speed.suggestions[0]).toContain('30 % aller aktiven Spieler');
    expect(speed.suggestions[0]).toContain('/acset move_speedhack');
    expect(speed.suggestions[1]).toContain('viele knappe Treffer');
    const tp = r.detectors.find((d) => d.detector === 'teleport')!;
    expect(tp.confirmed).toBe(9);
    expect(tp.suggestions.some((s) => s.includes('90 % der Treffer von einem Account'))).toBe(true);
    expect(tp.suggestions.some((s) => s.includes('knappe'))).toBe(false);
    const lines = formatAcStats(r);
    expect(lines[0]).toBe('Anti-Cheat letzte 7 Tage: 16 Erkennungen, 20 aktive Accounts.');
    expect(lines.some((l) => l.startsWith('Speedhack: 6 Treffer, 6 Spieler (30 %), bestätigt 0; soft 6; Messwert/Schwelle Median 1,04'))).toBe(true);
    expect(formatAcStats(analyze([], 0, 3))).toEqual(['Anti-Cheat letzte 3 Tage: 0 Erkennungen, aktive Accounts unbekannt (log_login leer).', 'Keine Erkennungen im Zeitraum.']);
  });

  it('wenige Betroffene oder unbekannte Spielerzahl: keine Anteils-Aussage', async () => {
    const { analyze } = await import('../src/server/anticheat/stats');
    const rows = [1, 2].map((a) => ({ account_id: a, detector: 'aimbot', severity: 'soft', details: 'x', confirmed: 0 }));
    expect(analyze(rows, 4, 7).detectors[0]!.suggestions).toEqual([]);
    expect(analyze(rows, 0, 7).detectors[0]!.share).toBeNull();
  });
});
