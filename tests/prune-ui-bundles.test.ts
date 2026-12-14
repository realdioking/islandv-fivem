import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HASHED, HASHED_ASSET, planPrune } from '../scripts/prune-ui-bundles.mjs';

/**
 * Gesamtprüfung 13.12.2026 (Performance-Fund 6): Aufräumen der NUI-Build-Ausgabe auch für img/ und fonts/ –
 * nur gehashte Dateien, auf die weder index.html noch ein verbleibendes Bundle verweist.
 */
const H = 'html';
const files: Record<string, string> = {
  [join(H, 'index.html')]: '<link href="css/app.11111111.css"><script src="js/chunk-vendors.33333333.js"></script><script src="js/app.22222222.js"></script>',
  [join(H, 'css', 'app.11111111.css')]: '.a{background:url(../img/bg.aaaaaaaa.png)} @font-face{src:url(../fonts/fa-solid-900.cccccccc.woff2)}',
  [join(H, 'css', 'app.99999999.css')]: '.a{background:url(../img/bg.bbbbbbbb.png)}', // altes Bundle
  [join(H, 'js', 'app.22222222.js')]: 'n.p+"img/logo.dddddddd.png"',
  [join(H, 'js', 'app.22222222.js.map')]: 'img/alt.eeeeeeee.png',
  [join(H, 'js', 'chunk-vendors.33333333.js')]: '',
  [join(H, 'js', 'app.88888888.js')]: '"img/alt.eeeeeeee.png"', // altes Bundle
};
const dirs: Record<string, string[]> = {
  [join(H, 'js')]: ['app.22222222.js', 'app.22222222.js.map', 'chunk-vendors.33333333.js', 'app.88888888.js'],
  [join(H, 'css')]: ['app.11111111.css', 'app.99999999.css'],
  [join(H, 'img')]: ['bg.aaaaaaaa.png', 'bg.bbbbbbbb.png', 'logo.dddddddd.png', 'alt.eeeeeeee.png', 'ohne-hash.png'],
  [join(H, 'fonts')]: ['fa-solid-900.cccccccc.woff2', 'fa-solid-900.ffffffff.woff2'],
};
const fakeFs = {
  readdirSync: (d: string) => dirs[d] ?? [],
  readFileSync: (f: string) => {
    if (!(f in files)) throw new Error('nicht vorhanden: ' + f);
    return files[f]!;
  },
  existsSync: (p: string) => p in dirs || p in files,
};

describe('prune-ui-bundles', () => {
  it('räumt alte Bundles sowie nicht mehr referenzierte Bilder und Schriften auf', () => {
    const plan = planPrune(H, fakeFs);
    expect(plan.bundles.sort()).toEqual(['css/app.99999999.css', 'js/app.88888888.js']);
    // bg.bbbbbbbb und alt.eeeeeeee nur noch in alten Bundles/Source-Maps referenziert → weg; ungehashte Dateien bleiben
    expect(plan.assets.sort()).toEqual(['fonts/fa-solid-900.ffffffff.woff2', 'img/alt.eeeeeeee.png', 'img/bg.bbbbbbbb.png']);
  });
  it('ohne img/fonts-Ordner nur Bundles', () => {
    const plan = planPrune(H, { ...fakeFs, existsSync: (p: string) => !p.endsWith('img') && !p.endsWith('fonts') && fakeFs.existsSync(p) });
    expect(plan.assets).toEqual([]);
  });
  it('ui-Build räumt selbst auf (postbuild), nicht nur npm run build:ui', async () => {
    const pkg = JSON.parse((await import('node:fs')).readFileSync('ui/package.json', 'utf8')) as { scripts: Record<string, string> };
    // ICONS 14.12.2026: danach folgt optimize-icons.mjs (eigener Test in optimize-icons.test.ts)
    expect(pkg.scripts.postbuild).toMatch(/^node \.\.\/scripts\/prune-ui-bundles\.mjs( && |$)/);
  });
});

/**
 * Vue-3-Migration Schritt 1 (14.12.2026): Build mit Vite (ui/vite.config.mjs) statt vue-cli. Die Dateinamen bleiben
 * nach demselben Muster (app/chunk-vendors, 8 Hex-Zeichen, js/ css/ img/ fonts/), index.html bindet sie als
 * <script type="module"> und <link rel="modulepreload"> ein.
 */
describe('prune-ui-bundles mit Vite-Ausgabe', () => {
  const cfg = readFileSync('ui/vite.config.mjs', 'utf8');
  it('Vite-Konfiguration erzeugt Namen nach dem Muster von HASHED/HASHED_ASSET', () => {
    expect(cfg).toMatch(/hashCharacters:\s*'hex'/);
    expect(cfg).toMatch(/entryFileNames:\s*'js\/\[name\]\.\[hash\]\.js'/);
    expect(cfg).toMatch(/chunkFileNames:\s*'js\/\[name\]\.\[hash\]\.js'/);
    expect(cfg).toMatch(/assetFileNames:.*\/\[name\]\.\[hash\]\[extname\]/);
    expect(cfg).toMatch(/input:\s*\{\s*app:/);
    expect(cfg).toMatch(/return 'chunk-vendors'/);
    // --no-clean: andere Dateien im Ausgabeordner (icons/, sounds/, alte Bundles bis zum Aufräumen) bleiben
    expect(cfg).toMatch(/emptyOutDir:\s*false/);
    // keine dynamischen Importe: weitere Chunks wären nur aus app.js referenziert und würden als „alt“ gelöscht
    expect(cfg).not.toMatch(/inlineDynamicImports:\s*false/);
    for (const name of ['app.0a1b2c3d.js', 'chunk-vendors.9f8e7d6c.js', 'app.0a1b2c3d.css']) expect(HASHED.test(name)).toBe(true);
    for (const name of ['bg1.0a1b2c3d.webp', 'fa-solid-900.0a1b2c3d.woff2', 'HelveticaNeue.0a1b2c3d.woff']) expect(HASHED_ASSET.test(name)).toBe(true);
  });
  it('räumt nach dem Umstieg alte vue-cli-Dateien auf, behält die per Modul/Modulepreload eingebundenen', () => {
    const V = 'v';
    const vf: Record<string, string> = {
      [join(V, 'index.html')]:
        '<script type="module" crossorigin src="./js/app.0a1b2c3d.js"></script><link rel="modulepreload" crossorigin href="./js/chunk-vendors.4e5f6a7b.js"><link rel="stylesheet" crossorigin href="./css/app.8c9d0e1f.css">',
      [join(V, 'js', 'app.0a1b2c3d.js')]: 'new URL("../img/bg1.11aa22bb.webp",import.meta.url)',
      [join(V, 'js', 'chunk-vendors.4e5f6a7b.js')]: '',
      [join(V, 'css', 'app.8c9d0e1f.css')]: '.a{background:url(../img/bg.33cc44dd.png)}',
    };
    const vd: Record<string, string[]> = {
      [join(V, 'js')]: ['app.0a1b2c3d.js', 'chunk-vendors.4e5f6a7b.js', 'app.366ba29c.js', 'chunk-vendors.3922a732.js'],
      [join(V, 'css')]: ['app.8c9d0e1f.css', 'app.10cdd4e6.css'],
      [join(V, 'img')]: ['bg1.11aa22bb.webp', 'bg.33cc44dd.png', 'bg1.871269a6.webp'],
    };
    const fs = {
      readdirSync: (d: string) => vd[d] ?? [],
      readFileSync: (f: string) => {
        if (!(f in vf)) throw new Error('nicht vorhanden: ' + f);
        return vf[f]!;
      },
      existsSync: (p: string) => p in vd || p in vf,
    };
    const plan = planPrune(V, fs);
    expect(plan.bundles.sort()).toEqual(['css/app.10cdd4e6.css', 'js/app.366ba29c.js', 'js/chunk-vendors.3922a732.js']);
    expect(plan.assets).toEqual(['img/bg1.871269a6.webp']);
  });
});
