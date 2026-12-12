import { describe, expect, it } from 'vitest';

/** Helikamera-Suchscheinwerfer: Reichweite 150, Lichtfleck am Ziel etwa gleich groß (UX-02). */
describe('spotParams', () => {
  it('Reichweite fest 150; Fixierung löst sich bei Fahrzeugen ab 150 m, bei Spielern zu Fuß ab 50 m', async () => {
    const { spotParams, lockLost } = await import('../../src/client/modules/helicam');
    expect(spotParams(100).distance).toBe(150);
    expect(spotParams(2000).distance).toBe(150);
    expect(lockLost(150, 'vehicle')).toBe(false);
    expect(lockLost(150.5, 'vehicle')).toBe(true);
    expect(lockLost(120, 'player', true)).toBe(false); // Spieler im Fahrzeug: wie Fahrzeug
    expect(lockLost(50, 'player')).toBe(false);
    expect(lockLost(50.5, 'player')).toBe(true);
  });
  it('Kegel wird mit der Entfernung enger, Fleck ≈ 2,5 m', async () => {
    const { spotParams } = await import('../../src/client/modules/helicam');
    const near = spotParams(50);
    const far = spotParams(300);
    expect(far.radius).toBeLessThan(near.radius);
    for (const len of [50, 150, 230]) {
      const spot = Math.tan((spotParams(len).radius * Math.PI) / 180) * len;
      expect(spot).toBeCloseTo(2.5, 1);
    }
    expect(Math.tan((spotParams(300).radius * Math.PI) / 180) * 300).toBeLessThan(3.2); // Untergrenze 0,6° (sichtbar)
    expect(spotParams(5).radius).toBe(9); // ganz nah: nicht breiter als im Bestand
    expect(spotParams(50).brightness).toBe(8);
  });
});
