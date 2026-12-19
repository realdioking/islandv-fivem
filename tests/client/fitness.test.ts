import { describe, expect, it } from 'vitest';

/**
 * TRAIN2 19.12.2026: Trainingslevel → Laufgeschwindigkeit. 100 = GTA-Standard-Sprint, 125 = ×1.25, 90 = ×0.90.
 * Die Wirkung selbst (SetRunSprintMultiplierForPlayer / SetPedMoveRateOverride) ist nur ingame prüfbar.
 */
describe('TRAIN2 Fitness-Faktoren', () => {
  it('Sprint-Multiplikator ab 100 steigend, GTA-Grenze 1.49, darunter 1.0', async () => {
    const { fitnessMultiplier } = await import('../../src/client/core/player-state');
    expect(fitnessMultiplier(100)).toBe(1);
    expect(fitnessMultiplier(105)).toBeCloseTo(1.05);
    expect(fitnessMultiplier(125)).toBeCloseTo(1.25);
    expect(fitnessMultiplier(200)).toBe(1.49);
    expect(fitnessMultiplier(90)).toBe(1);
  });
  it('Bewegungsrate unter 100 sinkt mit dem Stand, nie unter 0.5', async () => {
    const { fitnessMoveRate } = await import('../../src/client/core/player-state');
    expect(fitnessMoveRate(100)).toBe(1);
    expect(fitnessMoveRate(125)).toBe(1);
    expect(fitnessMoveRate(95)).toBeCloseTo(0.95);
    expect(fitnessMoveRate(90)).toBeCloseTo(0.9);
    expect(fitnessMoveRate(10)).toBe(0.5);
  });
});
