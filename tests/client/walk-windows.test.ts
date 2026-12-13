import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WALK_WINDOW_NAMES } from '../../src/shared/walk-windows.js';

/**
 * Laufen bei offenem Fenster (13.12.2026): Client (core/nui.ts) und UI (window/Window.vue) nutzen dieselbe Liste aus
 * shared/walk-windows.js. Vorher fehlte CharacterClothMenu in der UI-Liste – Window.vue setzte beim Öffnen
 * player_freeze, obwohl der Client das Laufen erlaubte.
 */
describe('WALK_WINDOWS', () => {
  it('gemeinsame Liste enthält das Kleidungsmenü', () => {
    expect([...WALK_WINDOW_NAMES]).toEqual(['Smartphone', 'Laptop', 'Funk', 'Animation', 'CharacterClothMenu']);
  });
  it('Client und UI beziehen die Liste aus shared/walk-windows.js (keine eigene Kopie)', () => {
    const nui = readFileSync('src/client/core/nui.ts', 'utf8');
    expect(nui).toMatch(/import \{ WALK_WINDOW_NAMES \} from '\.\.\/\.\.\/shared\/walk-windows\.js'/);
    expect(nui).toMatch(/export const WALK_WINDOWS: ReadonlySet<string> = new Set\(WALK_WINDOW_NAMES\)/);
    const vue = readFileSync('ui/src/components/window/Window.vue', 'utf8');
    expect(vue).toMatch(/import \{ WALK_WINDOW_NAMES \} from "\.\.\/\.\.\/\.\.\/\.\.\/src\/shared\/walk-windows\.js"/);
    expect(vue).toMatch(/const WALK_WINDOWS = WALK_WINDOW_NAMES\b/);
    // keine zweite, abweichende Liste in der UI
    expect(vue).not.toMatch(/WALK_WINDOWS = \[/);
  });
});
