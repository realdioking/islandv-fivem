import { beforeEach, describe, expect, it } from 'vitest';

/**
 * HANDLING2/CHIPTUNE 19.12.2026 (client/modules/balance.ts applySpeedCap, shared/handling-units.ts):
 * normaler Speedcap unverändert, Höchstgeschwindigkeit aus dem Balancing wird erreicht (Motor angehoben),
 * Chip-Tuning +5 km/h, Einheiten handling.meta ↔ Spiel.
 */
const maxSpeed: number[] = [];
const flat = new Map<number, number>();
let estimated = 50; // m/s → 240 km/h Tacho (×4,8)
Object.assign(globalThis, {
  onNet: () => undefined,
  on: () => undefined,
  emitNet: () => undefined,
  SendNuiMessage: () => undefined,
  SetVehicleMaxSpeed: (_v: number, s: number) => maxSpeed.push(s),
  GetVehicleEstimatedMaxSpeed: () => estimated,
  GetVehicleHandlingFloat: (v: number) => flat.get(v) ?? 40,
  SetVehicleHandlingFloat: (v: number, _c: string, _f: string, x: number) => flat.set(v, x),
  GetEntityModel: () => 7,
});

const T = 4.8;
let B: typeof import('../../src/client/modules/balance');
let U: typeof import('../../src/shared/handling-units');
beforeEach(async () => {
  B ??= await import('../../src/client/modules/balance');
  U ??= await import('../../src/shared/handling-units');
  maxSpeed.length = 0;
  flat.clear();
  estimated = 50;
});

describe('Speedcap', () => {
  it('normaler Speedcap: nur begrenzen wie bisher', () => {
    expect(B.applySpeedCap(1, 200, false, 0, T)).toBe(200);
    expect(maxSpeed.at(-1)).toBeCloseTo(200 / T);
    expect(flat.has(1)).toBe(false);
  });
  it('Höchstgeschwindigkeit aus dem Balancing über der Motorleistung: Motor wird angehoben', () => {
    expect(B.applySpeedCap(2, 280, true, 0, T)).toBe(280);
    expect(flat.get(2)).toBeCloseTo(40 * (280 / 240));
    expect(maxSpeed.at(-1)).toBeCloseTo(280 / T);
  });
  it('Chip-Tuning: +5 auf den Speedcap, auch ohne Speedcap auf die Motorleistung', () => {
    expect(B.applySpeedCap(3, 200, false, 5, T)).toBe(205);
    expect(B.applySpeedCap(4, 0, false, 5, T)).toBe(245);
    expect(flat.get(4)).toBeCloseTo(40 * (245 / 240));
  });
  it('erneutes Anwenden stellt den angehobenen Motorwert zuerst zurück', () => {
    B.applySpeedCap(5, 280, true, 0, T);
    B.applySpeedCap(5, 200, false, 0, T);
    expect(flat.get(5)).toBe(40);
  });
});

describe('handling.meta-Einheiten', () => {
  it('Endgeschwindigkeit km/h ↔ m/s, Lenkwinkel Grad ↔ Bogenmaß, Rest unverändert', () => {
    expect(U.handlingToGame('fInitialDriveMaxFlatVel', 180)).toBeCloseTo(50);
    expect(U.handlingToMeta('fInitialDriveMaxFlatVel', 50)).toBeCloseTo(180);
    expect(U.handlingToGame('fSteeringLock', 180)).toBeCloseTo(Math.PI);
    expect(U.handlingToGame('fMass', 1500)).toBe(1500);
  });
});
