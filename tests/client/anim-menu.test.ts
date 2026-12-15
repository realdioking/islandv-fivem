import { describe, expect, it } from 'vitest';

/** N-Menü (player.js getAnimItems) aus den Slotdaten des Servers. */
describe('animMenuItems', () => {
  it('Abbrechen + 9 Slots, leere Slots mit dot.png', async () => {
    const g = globalThis as Record<string, unknown>;
    for (const k of ['onNet', 'RegisterCommand', 'RegisterKeyMapping', 'RegisterNuiCallback']) g[k] ??= () => undefined;
    const anim = await import('../../src/client/modules/animation');
    anim.setKeybindsForTests(JSON.stringify([{ displayName: 'Umarmung', keybind: 1 }, ...[2, 3, 4, 5, 6, 7, 8, 9].map((k) => ({ displayName: ' ', keybind: k }))]));
    const { animMenuItems } = await import('../../src/client/modules/interaction');
    const items = animMenuItems(anim.slotTitles());
    expect(items).toHaveLength(10);
    expect(items[0]).toEqual({ id: 1, title: 'Animation Abbrechen', image: 'close.png', command: 'menu_Anim_StopAnim' });
    expect(items[1]).toEqual({ id: 2, title: 'Umarmung', image: 'anim.png', command: 'menu_Anim_Play1' });
    expect(items[9]).toEqual({ id: 10, title: 'Keine Animation gespeichert', image: 'dot.png', command: 'menu_Anim_Play9' });
  });
});

describe('cuffPoseNeeded (15.12.2026)', () => {
  it('Gefesselt ohne Haltung → setzen; tot, getragen, im Fahrzeug, Ragdoll, laufende Festnahme → nicht', async () => {
    const { cuffPoseNeeded } = await import('../../src/client/modules/interaction');
    const base = { cuffed: true, dead: false, carried: false, inVehicle: false, ragdoll: false, playingPose: false, playingArrest: false };
    expect(cuffPoseNeeded(base)).toBe(true);
    for (const k of ['dead', 'carried', 'inVehicle', 'ragdoll', 'playingPose', 'playingArrest'] as const) expect(cuffPoseNeeded({ ...base, [k]: true })).toBe(false);
    expect(cuffPoseNeeded({ ...base, cuffed: false })).toBe(false);
  });
});
