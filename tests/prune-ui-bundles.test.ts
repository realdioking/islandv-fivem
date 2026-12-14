import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { planPrune } from '../scripts/prune-ui-bundles.mjs';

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
