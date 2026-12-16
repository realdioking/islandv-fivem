import { describe, expect, it } from 'vitest';
import { DROWN_SUBMERGED_LEVEL, isDrownedState } from '../../src/client/modules/vehicle-drown';

// DROWN 16.12.2026: Landfahrzeuge gehen unter Wasser aus, Boote/Amphibien nicht
describe('Fahrzeug ertrinkt (DROWN)', () => {
  const car = { inWater: true, submerged: 0.8, vehicleClass: 7, waterCapable: false };
  it('Landfahrzeug tief im Wasser ist ertrunken', () => {
    expect(isDrownedState(car)).toBe(true);
    expect(isDrownedState({ ...car, submerged: DROWN_SUBMERGED_LEVEL })).toBe(true);
  });
  it('nur Räder im Wasser oder an Land: nicht ertrunken', () => {
    expect(isDrownedState({ ...car, submerged: 0.3 })).toBe(false);
    expect(isDrownedState({ ...car, inWater: false })).toBe(false);
    expect(isDrownedState({ ...car, submerged: Number.NaN })).toBe(false);
  });
  it('Boote, U-Boote und Amphibienfahrzeuge sind ausgenommen', () => {
    expect(isDrownedState({ ...car, vehicleClass: 14 })).toBe(false);
    expect(isDrownedState({ ...car, waterCapable: true })).toBe(false);
  });
});
