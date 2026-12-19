import { describe, expect, it } from 'vitest';
import { nextSirenStep } from '../../src/client/modules/siren-control';

/** SIRENE-E 19.12.2026: E-Stufen aus → Blaulicht+Sirene → nur Blaulicht → aus */
describe('SIRENE-E Stufen', () => {
  it('E schaltet der Reihe nach durch', () => {
    let s = { lights: false, muted: false };
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      s = nextSirenStep(s.lights, s.muted);
      seen.push(`${s.lights ? 'Licht' : 'aus'}${s.lights && !s.muted ? '+Sirene' : ''}`);
    }
    expect(seen).toEqual(['Licht+Sirene', 'Licht', 'aus', 'Licht+Sirene']);
  });
  it('Blaulicht an mit per J stumm geschalteter Sirene → E schaltet aus', () => {
    expect(nextSirenStep(true, true)).toEqual({ lights: false, muted: false });
  });
});
