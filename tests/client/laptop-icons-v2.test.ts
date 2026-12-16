import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error – reines JS-Modul der Vue-UI ohne Typdeklaration
import * as I from '../../ui/src/components/window/laptopApps/laptop-icon.js';

/**
 * ICONS-v2 (15.12.2026, Betreiberfreigabe): Tablet-Symbole kommen aus ui/public/icons/v2/laptop/<Basisname>.svg
 * (docs/specs/ICONS-v2.md). Statische Prüfung – ersetzt keinen Ingame-Test.
 */
const root = join(import.meta.dirname, '..', '..');
const APPS = join(root, 'ui', 'src', 'components', 'window', 'laptopApps');
const exists = (url: string) => existsSync(join(root, 'ui', 'public', url));
/** SPECIAL.vue bearbeitet ein anderer Helfer (Kopfzeile dort noch alt, im Bericht gemeldet) */
const NOT_YET = new Set<string>();

describe('ICONS-v2 Tablet', () => {
  it('laptopIcon bildet Basisnamen auf v2-SVG ab (Endung egal) und weist unsichere Namen ab', () => {
    expect(I.laptopIcon('lspd.png')).toBe('icons/v2/laptop/lspd.svg');
    expect(I.laptopIcon('army.svg')).toBe('icons/v2/laptop/army.svg');
    expect(I.laptopIcon('akten')).toBe('icons/v2/laptop/akten.svg');
    expect(I.laptopIcon('LCN.svg')).toBe('icons/v2/laptop/LCN.svg');
    for (const bad of ['../secrets.png', 'a/b.svg', '', undefined, null, 'x y.png']) {
      expect(I.laptopIcon(bad)).toBe(I.LAPTOP_ICON_FALLBACK);
    }
    expect(exists(I.LAPTOP_ICON_FALLBACK)).toBe(true);
  });

  it('jedes vom Server vergebene Symbol existiert in v2; GOV ≠ ARMY, GIFTS ≠ Support', () => {
    const server = ['core.ts', 'service-apps.ts']
      .map((f) => readFileSync(join(root, 'src', 'server', 'laptop', f), 'utf8'))
      .join('\n');
    const names = [...server.matchAll(/'([A-Za-z0-9_-]+\.(?:png|svg))'/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(15);
    for (const n of names) expect(exists(I.laptopIcon(n)), n).toBe(true);
    expect(server).toContain("['GOV', 'GOVERMENT', 'goverment.svg']");
    expect(server).toContain("['U.S.ARMY', 'ARMY', 'army.svg']");
    expect(server).toContain("['GIFTS', 'GIFTS', 'gifts.svg']");
    expect(server).not.toContain("'usms.png'");
  });

  it('Kopfzeilen der Tablet-Apps nutzen laptopIcon und vorhandene v2-Symbole', () => {
    const files = readdirSync(APPS).filter((f) => f.endsWith('.vue') && !NOT_YET.has(f));
    for (const f of files) {
      const src = readFileSync(join(APPS, f), 'utf8');
      expect(src, f).not.toContain("'icons/laptop/");
      for (const m of src.matchAll(/\bpath\('([^']+)'\)/g)) expect(exists(I.laptopIcon(m[1])), `${f}: ${m[1]}`).toBe(true);
    }
    expect(readFileSync(join(APPS, 'ARMY.vue'), 'utf8')).toContain("path('army.svg')");
    expect(readFileSync(join(APPS, 'GIFTS.vue'), 'utf8')).toContain("path('gifts.svg')");
    expect(readFileSync(join(APPS, 'SOCIAL.vue'), 'utf8')).toContain(`laptopIcon('islapic')`);
    const laptop = readFileSync(join(root, 'ui', 'src', 'components', 'window', 'Laptop.vue'), 'utf8');
    expect(laptop).toMatch(/path: function \(img\) \{\s*return laptopIcon\(img\)/);
    expect(laptop).not.toContain("'icons/laptop/'");
  });

  it('kleinere Kacheln: ≈ 60 % in beiden Designs (Alt 8 statt 6 Spalten, Neu 11 statt 9 bei 16:9)', () => {
    const laptop = readFileSync(join(root, 'ui', 'src', 'components', 'window', 'Laptop.vue'), 'utf8');
    expect(laptop).toMatch(/body\.theme-new-tablet \.lap_laptop_icon \{\s*width: 4\.6vh;\s*height: 4\.6vh;/);
    const css = readFileSync(join(root, 'ui', 'src', 'style', 'laptop.css'), 'utf8');
    expect(css).toMatch(/\.lap_laptop_icon \{\s*width: 7\.4vh;\s*height: 7\.4vh;/);
    // Design „Neu“: Raster bei 16:9 gemessen 112vh breit (Vorschau 1920×1080); Spalte 8vh, Abstand 2.4vh
    const cols = (inner: number, col: number, gap: number) => Math.floor((inner + gap) / (col + gap));
    expect(laptop).toMatch(/body\.theme-new-tablet \.tab_grid \{ gap: 2\.2vh 2\.4vh; \}/);
    expect(cols(112, 8, 2.4)).toBe(11);
    expect(cols(112, 9, 3.4)).toBe(9); // bisher
    // Design „Alt“: 102vh, Spalte 8.4vh + 2 × 2vh Rand
    expect(Math.floor(102 / (8.4 + 4))).toBe(8);
  });
});
