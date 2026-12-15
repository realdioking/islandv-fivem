import { describe, expect, it } from 'vitest';

/** HITREACT 15.12.2026: Trefferreaktion beim Opfer (der Server bricht den nativen Treffer ab) */
describe('Trefferreaktion', () => {
  it('Nahkampf → Reaktion, außer tot/Fahrzeug/Ragdoll/gefesselt/in Animation/zu kurz nach der letzten', async () => {
    const { hitReactionAllowed, HIT_DICT, HIT_ANIM } = await import('../../src/client/modules/weapons');
    const base = { kind: 'melee', dead: false, inVehicle: false, ragdoll: false, cuffed: false, busy: false, sinceLast: 5000 };
    expect(hitReactionAllowed(base)).toBe(true);
    for (const k of ['dead', 'inVehicle', 'ragdoll', 'cuffed', 'busy'] as const) expect(hitReactionAllowed({ ...base, [k]: true }), k).toBe(false);
    expect(hitReactionAllowed({ ...base, sinceLast: 100 })).toBe(false);
    expect(hitReactionAllowed({ ...base, kind: 'gun' })).toBe(false);
    expect([HIT_DICT, HIT_ANIM]).toEqual(['reaction@shove', 'shoved_back']);
  });
});
