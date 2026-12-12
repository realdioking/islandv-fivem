import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HAIR_OVERLAYS_FEMALE, HAIR_OVERLAYS_MALE, hairOverlayFor } from '../src/shared/hair-overlays';

/** Phase 3 Haaransätze: Tabelle = Frisurenliste der Creator-UI (keine abweichende Kopie) */
describe('Haaransätze', () => {
  it('stimmt mit der hairList der Creator-UI überein', () => {
    const src = readFileSync('ui/src/components/window/index.js', 'utf8');
    const start = src.indexOf('hairList: [');
    const text = src.slice(start + 10, src.indexOf('eyeColor:', start)).trim().replace(/,\s*$/, '');
    const list = new Function(`return (${text})`)() as { ID: number; Collection: string; Overlay: string }[][];
    const table = (l: { ID: number; Collection: string; Overlay: string }[]) => Object.fromEntries(l.map((x) => [x.ID, [x.Collection, x.Overlay]]));
    expect(HAIR_OVERLAYS_MALE).toEqual(table(list[0]!));
    expect(HAIR_OVERLAYS_FEMALE).toEqual(table(list[1]!));
  });
  it('liefert den Ansatz je Geschlecht oder null', () => {
    expect(hairOverlayFor(true, 0)).toEqual(['mpbeach_overlays', 'FM_Hair_Fuzz']);
    expect(hairOverlayFor(false, 77)).toEqual(['mpgunrunning_overlays', 'MP_Gunrunning_Hair_F_001_F']);
    expect(hairOverlayFor(true, 9999)).toBeNull();
  });
});
