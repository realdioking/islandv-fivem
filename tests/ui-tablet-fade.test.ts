import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/** TABFADE 15.12.2026: altes Tablet wird erst außerhalb des sichtbaren Geräts durchsichtig */
describe('Tablet (Alt): Durchsichtig-Bereich = sichtbares Gerät', () => {
  const src = readFileSync('ui/src/components/window/Laptop.vue', 'utf8');
  it('nur .lap_hit und die Inhalte reagieren auf die Maus, nicht der ganze Bildrahmen', () => {
    expect(src).toContain(`<div class="lap_hit" v-else></div>`);
    expect(src).toContain('body:not(.theme-new-tablet) .lap_laptop { pointer-events: none; }');
    expect(src).toContain('body:not(.theme-new-tablet) .lap_hit { pointer-events: auto; }');
  });
  it('Maße von .lap_hit passen zum undurchsichtigen Teil von laptop.png (140 vh breit, cover)', () => {
    // gemessen 15.12.2026 (Alpha > 40): Bild 2071 × 1348 px, Gerät x 227–1849, y 0–1081
    const png = readFileSync('ui/src/assets/window/Laptop/laptop.png');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([2071, 1348]);
    const vh = 140 / 2071;
    const css = src.match(/\.lap_hit \{ position: absolute; left: ([\d.]+)vh; top: 0; width: ([\d.]+)vh; height: ([\d.]+)vh; \}/)!;
    expect(Number(css[1])).toBeCloseTo(227 * vh, 1);
    expect(Number(css[2])).toBeCloseTo((1849 - 227 + 1) * vh, 1);
    expect(Number(css[3])).toBeCloseTo(1082 * vh, 1);
  });
});
