#!/usr/bin/env node
/**
 * ICONALT 19.12.2026 (Betreiber: „für das alte, also aktuelle Design auch nochmal passende Icons … in /settings anpassbar“):
 * Das eigene SVG-Set (ui/public/icons/items, ICONS 15.12.2026) ist im Stil des neuen Designs gezeichnet (flach, kräftiger
 * dunkler Umriss, satte Farben). Im alten Design zeigt das UI deshalb die Original-Icons aus RageMP (PNG neben der SVG,
 * graue Waffen im Waffenrad-Stil, sonst plastische Bilder ohne Umriss). Für Items ohne Original erzeugt dieses Skript
 * eine Fassung im alten Stil nach ui/public/icons/items-alt/<gleicher Pfad>.svg:
 *   - Waffen/Aufsätze (weapon/, attachment/): Graustufen wie die Original-Waffenbilder, dunkler Umriss, leichter Schatten
 *   - alles andere: gedämpfte Farben, feiner halbtransparenter Umriss statt des kräftigen, Licht/Plastizität per
 *     SVG-Filter (Glanzlicht von links oben) und weicher Schlagschatten wie bei den Original-Bildern
 * Formen bleiben gleich (eine Quelle für beide Designs; Änderungen am Motiv nur im Grund-SVG, dann neu erzeugen).
 * Zusätzlich schreibt es das Verzeichnis ui/src/components/window/inventory/item-icon-alt-index.json:
 *   { png: [Pfade mit Original-PNG], alt: [Pfade unter items-alt] } (jeweils als .svg-Pfad des Grund-Sets).
 * Aufruf: node scripts/gen-item-icons-alt.mjs [--check]
 *   (--check prüft nur, ob items-alt und das Verzeichnis zum Grund-Set passen; ohne PNG-Originale im Checkout – sie
 *    liegen nur auf dem Server bzw. lokal – bleibt die PNG-Liste unverändert, damit das Skript überall gleich läuft)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ui = fileURLToPath(new URL('../ui/', import.meta.url));
const SRC = path.join(ui, 'public/icons/items');
const OUT = path.join(ui, 'public/icons/items-alt');
const INDEX = path.join(ui, 'src/components/window/inventory/item-icon-alt-index.json');
const CHECK = process.argv.includes('--check');

const walk = (d, ext, out = []) => {
  if (!fs.existsSync(d)) return out;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, ext, out);
    else if (e.name.toLowerCase().endsWith(ext)) out.push(path.relative(SRC, p).split(path.sep).join('/'));
  }
  return out;
};

// ---------- Farben ----------
const hex = (h) => {
  let s = h.replace('#', '');
  if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
};
const toHex = (rgb) => '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const lum = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;
/** Waffen: Graustufen, auf den Bereich der Original-Waffenbilder (#3c3c3c … #c8c8c8) gestaucht */
const grey = (h) => {
  const l = lum(hex(h));
  if (l < 40) return '#1b1b1b'; // Umriss/Schwarz bleibt dunkel
  const v = 60 + (l / 255) * 150;
  return toHex([v, v, v]);
};
/** Rest: Sättigung -25 %, etwas wärmer/dunkler wie die gerenderten Originale */
const muted = (h) => {
  const c = hex(h);
  const l = lum(c);
  if (l < 40) return h;
  return toHex(c.map((v) => (l + (v - l) * 0.75) * 0.95));
};

const FILTER_WEAPON =
  '<filter id="a" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="1.2" stdDeviation="1" flood-color="#000" flood-opacity=".45"/></filter>';
const FILTER_ITEM =
  '<filter id="a" x="-10%" y="-10%" width="120%" height="130%">' +
  '<feGaussianBlur in="SourceAlpha" stdDeviation="1.6" result="b"/>' +
  '<feSpecularLighting in="b" surfaceScale="2.5" specularConstant=".55" specularExponent="16" lighting-color="#fff" result="s"><feDistantLight azimuth="225" elevation="48"/></feSpecularLighting>' +
  '<feComposite in="s" in2="SourceAlpha" operator="in" result="sc"/>' +
  '<feComposite in="SourceGraphic" in2="sc" operator="arithmetic" k1="0" k2="1" k3=".5" k4="0" result="l"/>' +
  '<feDropShadow in="l" dx="0" dy="1.6" stdDeviation="1.4" flood-color="#000" flood-opacity=".5"/></filter>';

export function toAltStyle(svg, rel) {
  const weapon = /^(weapon|attachment)\//.test(rel);
  let body = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  body = body.replace(/(fill|stroke)="(#[0-9a-fA-F]{3,6})"/g, (m, attr, c) => {
    if (attr === 'stroke' && lum(hex(c)) < 40) return weapon ? 'stroke="#1b1b1b"' : 'stroke="#000" stroke-opacity=".38"';
    return `${attr}="${weapon ? grey(c) : muted(c)}"`;
  });
  // Umriss: Waffen etwas kräftiger (wie die Originale), sonst fein
  body = body.replace(/stroke-width="([\d.]+)"/g, (m, w) => `stroke-width="${weapon ? +w * 1.1 : Math.max(0.8, +w * 0.6)}"`);
  const head = svg.match(/^<svg[^>]*>/)?.[0] ?? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">';
  return `${head}<defs>${weapon ? FILTER_WEAPON : FILTER_ITEM}</defs><g filter="url(#a)">${body}</g></svg>\n`;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const svgs = walk(SRC, '.svg').sort();
  const pngsHere = new Set(walk(SRC, '.png').map((p) => p.replace(/\.png$/i, '.svg')));
  const prev = fs.existsSync(INDEX) ? JSON.parse(fs.readFileSync(INDEX, 'utf8')) : { png: [], alt: [] };
  // Ohne PNG-Originale im Checkout (z. B. frischer Klon): bisherige Liste behalten
  const png = pngsHere.size ? svgs.filter((s) => pngsHere.has(s)) : prev.png;
  const pngSet = new Set(png);
  const alt = svgs.filter((s) => !pngSet.has(s) && s !== 'blank.svg');
  let stale = 0;
  for (const rel of alt) {
    const text = toAltStyle(fs.readFileSync(path.join(SRC, rel), 'utf8').trim(), rel);
    const dest = path.join(OUT, rel);
    const cur = fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : '';
    if (cur === text) continue;
    stale++;
    if (!CHECK) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, text);
    }
  }
  const index = JSON.stringify({ png, alt }) + '\n';
  const curIndex = fs.existsSync(INDEX) ? fs.readFileSync(INDEX, 'utf8') : '';
  if (CHECK) {
    if (stale || curIndex !== index) {
      console.error('Item-Icons (alter Stil) veraltet – node scripts/gen-item-icons-alt.mjs ausführen');
      process.exit(1);
    }
  } else if (curIndex !== index) fs.writeFileSync(INDEX, index);
  console.log(`${png.length} Original-PNGs, ${alt.length} Icons im alten Stil${CHECK ? '' : ` (${stale} neu geschrieben)`}`);
}
