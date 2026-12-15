import { describe, expect, it } from 'vitest';

/** NATIVEDMG 15.12.2026: Schadensfaktoren der Waffen für den Client */
describe('Waffen-Schadensfaktoren', () => {
  it('nur gültige Paare, Faktor auf 0–1 begrenzt', async () => {
    const { parseDamageFactors } = await import('../../src/client/modules/weapons');
    expect(parseDamageFactors('[[123,0.35],[5,"x"],[7,3],"y"]')).toEqual([[123, 0.35], [7, 1]]);
    expect(parseDamageFactors('kaputt')).toEqual([]);
  });
});
