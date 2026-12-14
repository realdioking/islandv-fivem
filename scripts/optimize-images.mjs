#!/usr/bin/env node
/**
 * Große UI-Bilder (ui/src/assets, > 200 KB) nach WebP umwandeln (14.12.2026, Betreiberfreigabe für sharp).
 *
 * - WebP mit Transparenz, Qualität 88 (Fotos/Hintergründe) – CEF/Chromium von FiveM zeigt WebP an.
 * - Bilder, die größer als MAX_EDGE sind, werden auf MAX_EDGE (längere Kante) verkleinert; die UI zeigt sie
 *   höchstens bildschirmgroß (1920×1080 bzw. 2560×1440) an.
 * - Die Datei wird nur ersetzt, wenn die WebP-Datei mindestens 20 % kleiner ist.
 * - Alle Verweise in ui/src (*.vue, *.js, *.css) werden von „name.png/.jpg“ auf „name.webp“ umgestellt.
 * - Das Original wird gelöscht (es bleibt in der Git-Historie erhalten).
 *
 * Aufruf: node scripts/optimize-images.mjs            → Probelauf (zeigt nur an)
 *         node scripts/optimize-images.mjs --write    → umwandeln und Verweise anpassen
 */
import { readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, extname, join, relative } from 'node:path';
import sharp from 'sharp';

// Windows: sharp hält sonst Dateien offen (EPERM beim Löschen) – Eingabe als Puffer übergeben, Cache aus
sharp.cache(false);

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const ASSETS = join(ROOT, 'ui/src/assets');
const SRC = join(ROOT, 'ui/src');
const MIN_BYTES = 200 * 1024;
const MAX_EDGE = 2048;
const QUALITY = 88;
const MIN_SAVING = 0.2;
const write = process.argv.includes('--write');

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const images = walk(ASSETS).filter((f) => /\.(png|jpe?g)$/i.test(f) && statSync(f).size > MIN_BYTES);
const sources = walk(SRC).filter((f) => /\.(vue|js|css)$/i.test(f));
let before = 0;
let after = 0;

for (const file of images) {
  const input = readFileSync(file);
  const meta = await sharp(input).metadata();
  const edge = Math.max(meta.width ?? 0, meta.height ?? 0);
  let img = sharp(input);
  if (edge > MAX_EDGE) img = img.resize({ width: meta.width >= meta.height ? MAX_EDGE : undefined, height: meta.height > meta.width ? MAX_EDGE : undefined });
  const out = await img.webp({ quality: QUALITY, alphaQuality: 100, effort: 6 }).toBuffer();
  const size = statSync(file).size;
  const rel = relative(ROOT, file).replace(/\\/g, '/');
  if (out.length > size * (1 - MIN_SAVING)) {
    console.log(`übersprungen (zu wenig Ersparnis): ${rel}`);
    continue;
  }
  before += size;
  after += out.length;
  const name = basename(file);
  const webpName = name.slice(0, -extname(name).length) + '.webp';
  console.log(`${rel}: ${(size / 1024).toFixed(0)} KB → ${(out.length / 1024).toFixed(0)} KB${edge > MAX_EDGE ? ` (verkleinert auf ${MAX_EDGE} px)` : ''}`);
  if (!write) continue;
  writeFileSync(file.slice(0, -extname(file).length) + '.webp', out);
  unlinkSync(file);
  // Verweise mit Verzeichnis-Anteil umstellen, damit gleichnamige Dateien in anderen Ordnern unberührt bleiben
  const dirPart = relative(ASSETS, file).replace(/\\/g, '/').slice(0, -name.length);
  const needle = dirPart + name;
  for (const s of sources) {
    const text = readFileSync(s, 'utf8');
    if (text.includes(needle)) writeFileSync(s, text.split(needle).join(dirPart + webpName));
    // dynamische Listen (z. B. wallpapers.js: FILES = ['bg1.png', …] + Ordner-Präfix)
    if (dirPart && text.includes(dirPart) && text.includes(`'${name}'`)) {
      const t2 = readFileSync(s, 'utf8');
      writeFileSync(s, t2.split(`'${name}'`).join(`'${webpName}'`));
    }
  }
}
console.log(`${write ? 'Umgewandelt' : 'Probelauf'}: ${(before / 1048576).toFixed(2)} MB → ${(after / 1048576).toFixed(2)} MB`);
