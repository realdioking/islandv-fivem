import { describe, expect, it, vi } from 'vitest';
import { WEAPON_CATALOG, civilItemId, officerItemId, catalogWeapon } from '../../src/shared/weapon-catalog';

/** WAFFEN2 19.12.2026: Waffenbilder aus den GTA-Texturen – nur vorhandene Texturen, Rest bleibt SVG */
describe('WAFFEN2 Waffenbilder aus dem Spiel', () => {
  it('jede Katalogwaffe hat ein Modell als Kandidat', async () => {
    const m = await import('../../src/client/modules/game-icons');
    expect(WEAPON_CATALOG.filter((w) => !m.WEAPON_MODELS[w.name]).map((w) => w.name)).toEqual([]);
    expect(m.textureCandidates('Pistol')).toEqual(['w_pi_pistol', 'weapon_pistol']);
  });
  it('Treffer → nui-img für Zivil- und Beamten-ID, fehlende Texturen (4×4) bleiben weg', async () => {
    const g = globalThis as Record<string, unknown>;
    const freed: string[] = [];
    let t = 0;
    Object.assign(g, {
      RequestStreamedTextureDict: vi.fn(),
      HasStreamedTextureDictLoaded: (d: string) => d !== 'mpweaponsunusedfornow',
      GetGameTimer: () => (t += 100),
      GetTextureResolution: (d: string, n: string) => (d === 'mpweaponsgang0' && n === 'w_pi_pistol' ? [256, 128, 0] : [4, 4, 0]),
      SetStreamedTextureDictAsNoLongerNeeded: (d: string) => freed.push(d),
    });
    const m = await import('../../src/client/modules/game-icons');
    const r = await m.detectGameIcons();
    const pistol = catalogWeapon('Pistol')!;
    expect(r.icons[civilItemId(pistol)]).toBe('https://nui-img/mpweaponsgang0/w_pi_pistol');
    expect(r.icons[officerItemId(pistol)]).toBe('https://nui-img/mpweaponsgang0/w_pi_pistol');
    expect(r.found).toEqual(['Pistol']);
    expect(r.missing.length).toBe(WEAPON_CATALOG.length - 1);
    expect(freed).not.toContain('mpweaponsgang0');
    expect(freed).toContain('mpweaponscommon');
  });
});
