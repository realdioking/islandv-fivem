import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_EDGE, MIN_BYTES, compareRgba, optimizeIcons, optimizePng, targetEdge } from '../scripts/optimize-icons.mjs';

/**
 * ICONS (14.12.2026): Symbole im gebauten UI-Ordner auf Anzeigegröße verkleinern – Namen/Endung bleiben, Alpha bleibt,
 * nur ersetzen bei ≥ 15 % Ersparnis, idempotent, Zwischenspeicher liefert bytegleiche Ergebnisse.
 */
const dirs: string[] = [];
function tmp() {
  const d = mkdtempSync(join(tmpdir(), 'islandv-icons-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** 512×512 RGBA: transparenter Rand, Kreis mit Farbverlauf und weicher Alpha-Kante – unkomprimiert gespeichert */
async function iconPng(size = 512) {
  const data = Buffer.alloc(size * size * 4);
  const c = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const r = Math.hypot(x - c, y - c);
      data[i] = (x * 255) / size;
      data[i + 1] = (y * 255) / size;
      data[i + 2] = 120;
      data[i + 3] = r < size * 0.35 ? 255 : r < size * 0.4 ? Math.round(255 * (1 - (r - size * 0.35) / (size * 0.05))) : 0;
    }
  }
  return sharp(data, { raw: { width: size, height: size, channels: 4 } }).png({ compressionLevel: 0 }).toBuffer();
}

/** Rauschen (RGB, ohne Alpha): kaum komprimierbar, Palette optisch kritisch */
async function noisePng(size: number) {
  const data = Buffer.alloc(size * size * 3);
  let s = 12345;
  for (let i = 0; i < data.length; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    data[i] = s >>> 24;
  }
  return sharp(data, { raw: { width: size, height: size, channels: 3 } }).png({ compressionLevel: 9 }).toBuffer();
}

async function alphaAt(buf: Buffer, x: number, y: number) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return data[(y * info.width + x) * 4 + 3];
}

function write(root: string, rel: string, buf: Buffer | string) {
  const p = join(root, rel);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, buf);
  return p;
}

function snapshot(root: string) {
  const out: Record<string, string> = {};
  const walk = (d: string, pre: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name), `${pre}${e.name}/`);
      else out[pre + e.name] = readFileSync(join(d, e.name)).toString('base64');
    }
  };
  walk(root, '');
  return out;
}

describe('optimize-icons: Einbindung', () => {
  it('läuft im UI-Build (postbuild) nach dem Aufräumen – damit auch im Update über build:ui, nicht doppelt', () => {
    const pkg = JSON.parse(readFileSync('ui/package.json', 'utf8')) as { scripts: Record<string, string> };
    expect(pkg.scripts.postbuild).toBe('node ../scripts/prune-ui-bundles.mjs && node ../scripts/optimize-icons.mjs');
    const root = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
    expect(root.scripts['build:ui']).not.toContain('optimize-icons');
  });
});

describe('optimize-icons: Zielkante je Ordner', () => {
  it('Item-Symbole 128, Laptop 288 (Apps 128), Radio 384, Unbekanntes vorsichtig', () => {
    expect(targetEdge('items/eat/burger.png')).toBe(128);
    expect(targetEdge('items\\weapon\\pistol.png')).toBe(128);
    expect(targetEdge('laptop/apps/velo.png')).toBe(128);
    expect(targetEdge('laptop/vehicles.png')).toBe(288);
    expect(targetEdge('smartphone/home_button.png')).toBe(192);
    expect(targetEdge('radio/FireFM.png')).toBe(384);
    expect(targetEdge('caseOpen/weapon/x.png')).toBe(DEFAULT_EDGE);
    expect(targetEdge('tuning/wheel.png')).toBe(DEFAULT_EDGE);
  });
});

describe('optimize-icons: Bildvergleich', () => {
  it('gleich → unendlich, Alpha-Abweichung wird gemeldet', () => {
    const a = Buffer.from([10, 20, 30, 255, 0, 0, 0, 0]);
    expect(compareRgba(a, Buffer.from(a)).psnr).toBe(Infinity);
    const b = Buffer.from([10, 20, 30, 200, 0, 0, 0, 0]);
    const r = compareRgba(a, b);
    expect(r.maxAlpha).toBe(55);
    expect(r.psnr).toBeLessThan(40);
  });
  it('voll transparente Pixel zählen unabhängig von ihrer (unsichtbaren) Farbe nicht', () => {
    expect(compareRgba(Buffer.from([0, 0, 0, 0]), Buffer.from([255, 255, 255, 0])).psnr).toBe(Infinity);
  });
});

describe('optimize-icons: einzelne Datei', () => {
  it('verkleinert auf Zielkante, PNG bleibt PNG, Alpha bleibt (Rand transparent, Mitte deckend)', async () => {
    const input = await iconPng();
    const r = await optimizePng(input, 128);
    expect(r.changed).toBe(true);
    expect(r.buf.length).toBeLessThan(input.length * 0.85);
    const m = await sharp(r.buf).metadata();
    expect(m.format).toBe('png');
    expect([m.width, m.height]).toEqual([128, 128]);
    expect(m.hasAlpha).toBe(true);
    expect(await alphaAt(r.buf, 0, 0)).toBe(0);
    expect(await alphaAt(r.buf, 64, 64)).toBe(255);
  });

  it('vergrößert nie; Seitenverhältnis bleibt', async () => {
    const wide = await sharp(await iconPng(400)).resize(400, 200, { fit: 'fill' }).png({ compressionLevel: 0 }).toBuffer();
    const r = await optimizePng(wide, 128);
    const m = await sharp(r.buf).metadata();
    expect([m.width, m.height]).toEqual([128, 64]);
    const small = await optimizePng(await iconPng(100), 256);
    expect((await sharp(small.buf).metadata()).width).toBe(100);
  });

  it('Palette wird bei optisch kritischem Inhalt verworfen (Rauschen → verlustfrei)', async () => {
    const r = await optimizePng(await noisePng(200), 128);
    expect(r.changed).toBe(true);
    expect(r.mode).toBe('truecolor');
  });

  it('weniger als 15 % Ersparnis → Original bleibt bytegleich', async () => {
    const input = await noisePng(100); // ~30 KB, nicht zu verkleinern, Palette optisch kritisch
    const r = await optimizePng(input, 256);
    expect(r.changed).toBe(false);
    expect(r.buf.equals(input)).toBe(true);
  });
});

describe('optimize-icons: Ordner', () => {
  it('fehlender Ordner wird sauber übersprungen', async () => {
    const s = await optimizeIcons(join(tmp(), 'gibt-es-nicht'));
    expect(s.skipped).toBe(true);
  });

  it('ersetzt nur große PNG, Namen bleiben, SVG/JPG/kleine Dateien unverändert; idempotent', async () => {
    const root = tmp();
    const cache = join(tmp(), 'cache');
    const icon = await iconPng();
    write(root, 'items/eat/burger.png', icon);
    write(root, 'caseOpen/weapon/burger.png', icon); // bytegleiches Doppel in anderem Ordner (andere Zielkante)
    write(root, 'items/valuables/ring.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
    const tiny = await sharp(await iconPng(32)).png().toBuffer();
    expect(tiny.length).toBeLessThan(MIN_BYTES);
    write(root, 'emoji/smile.png', tiny);
    const noise = await noisePng(100);
    write(root, 'slots/noise.png', noise);
    const before = snapshot(root);

    const s1 = await optimizeIcons(root, { cacheDir: cache });
    expect(s1.failed).toEqual([]);
    expect(s1.changed).toBe(2);
    const after1 = snapshot(root);
    expect(Object.keys(after1).sort()).toEqual(Object.keys(before).sort());
    expect(after1['items/valuables/ring.svg']).toBe(before['items/valuables/ring.svg']);
    expect(after1['emoji/smile.png']).toBe(before['emoji/smile.png']);
    expect(after1['slots/noise.png']).toBe(before['slots/noise.png']);
    expect((await sharp(join(root, 'items/eat/burger.png')).metadata()).width).toBe(128);
    expect((await sharp(join(root, 'caseOpen/weapon/burger.png')).metadata()).width).toBe(DEFAULT_EDGE);
    expect(statSync(join(root, 'items/eat/burger.png')).size).toBeLessThan(icon.length * 0.85);

    // zweiter Lauf auf dem Ergebnis: nichts ändert sich (mit und ohne Zwischenspeicher)
    const s2 = await optimizeIcons(root, { cacheDir: cache });
    expect(s2.changed).toBe(0);
    expect(s2.alreadyOptimized).toBe(2);
    expect(snapshot(root)).toEqual(after1);
    const s3 = await optimizeIcons(root, { cacheDir: null });
    expect(s3.changed).toBe(0);
    expect(snapshot(root)).toEqual(after1);
  });

  it('neuer Build (Originale wieder kopiert) → Ergebnis aus dem Zwischenspeicher, bytegleich', async () => {
    const cache = join(tmp(), 'cache');
    const icon = await iconPng();
    const a = tmp();
    write(a, 'items/x.png', icon);
    await optimizeIcons(a, { cacheDir: cache });
    await optimizeIcons(a, { cacheDir: cache }); // Lauf auf schon optimiertem Ordner darf den Speicher nicht leeren
    const b = tmp();
    write(b, 'items/x.png', icon);
    const s = await optimizeIcons(b, { cacheDir: cache });
    expect(s.cached).toBe(1);
    expect(readFileSync(join(b, 'items/x.png')).equals(readFileSync(join(a, 'items/x.png')))).toBe(true);
  });

  it('Probelauf schreibt nichts', async () => {
    const root = tmp();
    write(root, 'items/x.png', await iconPng());
    const before = snapshot(root);
    const s = await optimizeIcons(root, { dryRun: true });
    expect(s.changed).toBe(1);
    expect(snapshot(root)).toEqual(before);
  });

  it('nicht lesbare PNG wird gemeldet und bleibt unverändert', async () => {
    const root = tmp();
    const broken = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(MIN_BYTES)]);
    write(root, 'items/kaputt.png', broken);
    const s = await optimizeIcons(root);
    expect(s.failed.length).toBe(1);
    expect(readFileSync(join(root, 'items/kaputt.png')).equals(broken)).toBe(true);
  });
});
