#!/usr/bin/env node
/**
 * ICONS (14.12.2026): Symbole der NUI im GEBAUTEN UI-Ordner auf Anzeigegröße verkleinern.
 *
 * Hintergrund: `ui/public/icons/**` (aus RageMP, nicht im Git) ist ~39 MB groß; die 359 Item-Symbole sind fast alle
 * 512 × 512 px, angezeigt werden sie mit höchstens 5 vh (≈ 108 px bei 4K). Alles unter `html/**` lädt jeder Spieler
 * beim Verbinden herunter (`files { 'html/**\/*' }`).
 *
 * Arbeitsweise:
 * - Läuft NUR auf der Build-Ausgabe `resources/[islandv]/islandv/html/icons` (der UI-Build – seit Vue-3-Migration Schritt 1 Vite, vorher Vue-CLI – kopiert `ui/public` bei jedem
 *   Build 1:1 dorthin). Die Originale in `ui/public/icons` werden nie angefasst (Backup-Regel) – ein neuer Build
 *   stellt sie im Ausgabeordner wieder her, dieses Skript verkleinert sie danach erneut (aus dem Zwischenspeicher).
 * - Dateiname und Endung bleiben gleich (.png bleibt PNG) → keine Verweisänderungen; viele Pfade sind dynamisch
 *   (`'icons/items/' + img` aus Item-Daten/DB).
 * - Nur PNG ab MIN_BYTES; SVG, JPG und kleine Dateien bleiben unverändert.
 * - Zielkante je Ordner aus der größten tatsächlichen Anzeigegröße im UI (siehe RULES; Begründung in
 *   docs/reviews/2026-12-14-bilder.md, Abschnitt ICONS). Verkleinert wird nur, nie vergrößert (Lanczos3, Seitenverhältnis
 *   bleibt, Alpha wird von sharp vormultipliziert skaliert → keine dunklen Ränder).
 * - Palette (PNG-8 mit Alpha, libimagequant) nur, wenn sie optisch unkritisch ist: Abstand zur verlustfreien Fassung
 *   PSNR ≥ MIN_PSNR (Farbe vormultipliziert mit Alpha, plus Alpha-Kanal) und keine Alpha-Abweichung > MAX_ALPHA_DIFF.
 *   Sonst verlustfreie Truecolor-PNG (zlib 9, adaptive Filter).
 * - Ersetzt wird nur, wenn das Ergebnis mindestens MIN_SAVING (15 %) kleiner ist.
 * - Zwischenspeicher `.tmp/optimize-icons/` (Hash der Eingabe + Zielkante → Ergebnis): wiederholte Läufe sind schnell
 *   und liefern bytegleiche Dateien (wichtig für `rsync --checksum` in deploy/server/update.sh). Bereits optimierte
 *   Dateien werden am Hash erkannt und übersprungen (idempotent).
 * - Fehlt der Ordner, wird sauber übersprungen. Ein Fehler des Skripts (z. B. sharp fehlt) bricht den Build sichtbar
 *   ab; eine einzelne nicht lesbare Bilddatei wird als WARNUNG gemeldet und unverändert ausgeliefert (wie bisher).
 *
 * Aufruf: node scripts/optimize-icons.mjs [Ordner] [--dry-run] [--no-cache]
 *         (ohne Ordner: resources/[islandv]/islandv/html/icons; läuft automatisch als postbuild von ui/package.json)
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import sharp from 'sharp';

// Windows: sharp hält sonst Dateien offen; Eingaben werden ohnehin als Puffer übergeben
sharp.cache(false);

/** Änderung an Verfahren/Parametern → neue Version, damit der Zwischenspeicher neu aufgebaut wird */
export const SETTINGS_VERSION = 1;
export const MIN_BYTES = 10 * 1024;
export const MIN_SAVING = 0.15;
export const MIN_PSNR = 40;
export const MAX_ALPHA_DIFF = 48;
export const DEFAULT_EDGE = 256;

/**
 * Zielkante (längere Seite, px) je Unterordner von icons/ – erste passende Regel gilt.
 * Anzeigegrößen in vh; FiveM rendert die NUI in Spielauflösung (1 vh = 10,8 px bei 1080p, 14,4 px bei 1440p,
 * 21,6 px bei 4K). Zielkante ≥ größte Anzeigegröße bei 4K inkl. Hover-Vergrößerung, aufgerundet.
 */
export const RULES = [
  // Inventar/Shop/Warenübersicht 4 vh, Kleidungsladen 5 vh (108 px bei 4K), Ziehen 48 px fest
  { prefix: 'items/', edge: 128 },
  // XMenu .m6: 4 vh (86 px bei 4K)
  { prefix: 'menu/', edge: 128 },
  // Laptop-Leiste (hud/Laptop.vue): 20 bzw. 32 px fest → 128 mit viel Reserve
  { prefix: 'laptop/apps/', edge: 128 },
  // Laptop-Startseite .lap_laptop_icon: 12,3 vh altes Design (266 px bei 4K), 7,6 vh × 1,06 neues Design; Logos 3 vh
  { prefix: 'laptop/', edge: 288 },
  // Handy: App-Symbole 4,5 vh (× 1,07 Hover), Home-Knopf 7 vh breit (151 px bei 4K)
  { prefix: 'smartphone/', edge: 192 },
  // Boombox-Logo .shoprob_logo 15 vh (324 px bei 4K) – Originale 359 px, daher nur Neukodierung
  { prefix: 'radio/', edge: 384 },
  // Spielautomat: Rollenfelder 133 × 90 px fest, Originale 100 px – nur Neukodierung
  { prefix: 'slots/', edge: 256 },
  // Emojis: 22–48 px fest, Originale 67 px (und < MIN_BYTES) – nur Neukodierung
  { prefix: 'emoji/', edge: 128 },
  // caseOpen/ und tuning/ werden im UI derzeit nicht verwendet → vorsichtig DEFAULT_EDGE (unbekannte Größe)
];

/** Zielkante für einen Pfad relativ zu icons/ (mit „/“) */
export function targetEdge(rel) {
  const p = rel.replace(/\\/g, '/');
  for (const r of RULES) if (p.startsWith(r.prefix)) return r.edge;
  return DEFAULT_EDGE;
}

export function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

/** RGBA-Rohdaten (8 Bit) einer Bilddatei */
async function rawRgba(buf) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/**
 * Bildvergleich zweier gleich großer RGBA-Puffer: PSNR über vormultiplizierte Farbe + Alpha (dB, Infinity = gleich)
 * und größte Alpha-Abweichung.
 */
export function compareRgba(a, b) {
  if (a.length !== b.length) throw new Error('compareRgba: unterschiedliche Größe');
  let sum = 0;
  let maxAlpha = 0;
  for (let i = 0; i < a.length; i += 4) {
    const aa = a[i + 3];
    const ba = b[i + 3];
    for (let c = 0; c < 3; c++) {
      const d = (a[i + c] * aa - b[i + c] * ba) / 255;
      sum += d * d;
    }
    const da = aa - ba;
    sum += da * da;
    if (Math.abs(da) > maxAlpha) maxAlpha = Math.abs(da);
  }
  const mse = sum / a.length;
  return { psnr: mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse), maxAlpha };
}

/**
 * Optimiert eine PNG-Datei. Liefert { buf, changed, reason, width, height, mode, psnr }.
 * changed=false → Original behalten (buf ist das Original).
 */
export async function optimizePng(input, edge) {
  const meta = await sharp(input).metadata();
  if (meta.format !== 'png') return { buf: input, changed: false, reason: 'keine PNG' };
  if ((meta.pages ?? 1) > 1) return { buf: input, changed: false, reason: 'animiert' };
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  const resize = Math.max(w, h) > edge;
  const base = () => {
    const img = sharp(input);
    return resize ? img.resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true, kernel: 'lanczos3' }) : img;
  };
  const lossless = await base().png({ compressionLevel: 9, adaptiveFiltering: true, palette: false }).toBuffer();
  let best = lossless;
  let mode = 'truecolor';
  let psnr = Infinity;
  const pal = await base().png({ palette: true, quality: 90, effort: 10, compressionLevel: 9, dither: 1 }).toBuffer();
  if (pal.length < lossless.length) {
    const [ra, rb] = await Promise.all([rawRgba(lossless), rawRgba(pal)]);
    const cmp = compareRgba(ra.data, rb.data);
    if (cmp.psnr >= MIN_PSNR && cmp.maxAlpha <= MAX_ALPHA_DIFF) {
      best = pal;
      mode = 'palette';
      psnr = cmp.psnr;
    }
  }
  const outMeta = await sharp(best).metadata();
  const info = { width: outMeta.width, height: outMeta.height, mode, psnr };
  if (best.length > input.length * (1 - MIN_SAVING)) return { buf: input, changed: false, reason: 'zu wenig Ersparnis', ...info };
  return { buf: best, changed: true, reason: resize ? 'verkleinert' : 'neu kodiert', ...info };
}

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out.sort();
}

function loadManifest(cacheDir) {
  const empty = { version: SETTINGS_VERSION, entries: {}, outputs: [] };
  if (!cacheDir) return empty;
  try {
    const m = JSON.parse(readFileSync(join(cacheDir, 'manifest.json'), 'utf8'));
    return m && m.version === SETTINGS_VERSION && m.entries ? { ...empty, ...m } : empty;
  } catch {
    return empty;
  }
}

/**
 * Optimiert alle PNG unter `dir` (in place). Optionen: cacheDir (Zwischenspeicher, null = ohne), dryRun, log.
 * Liefert Zahlen für den Bericht.
 */
export async function optimizeIcons(dir, { cacheDir = null, dryRun = false, log = () => {} } = {}) {
  const stats = { skipped: false, files: 0, png: 0, changed: 0, cached: 0, alreadyOptimized: 0, failed: [], before: 0, after: 0 };
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    stats.skipped = true;
    return stats;
  }
  const old = loadManifest(cacheDir);
  const knownOutputs = new Set(old.outputs);
  const entries = {};
  const outputs = new Set();
  if (cacheDir && !dryRun) mkdirSync(cacheDir, { recursive: true });

  for (const file of walk(dir)) {
    stats.files++;
    const size = statSync(file).size;
    stats.before += size;
    stats.after += size;
    if (!/\.png$/i.test(file)) continue;
    const rel = relative(dir, file).replace(/\\/g, '/');
    const input = readFileSync(file);
    const hash = sha256(input);
    if (knownOutputs.has(hash)) {
      // Bereits Ergebnis eines früheren Laufs (z. B. Build ohne Neukopie von ui/public) → nichts zu tun
      outputs.add(hash);
      stats.png++;
      stats.alreadyOptimized++;
      continue;
    }
    if (size < MIN_BYTES) continue;
    stats.png++;
    const edge = targetEdge(rel);
    const key = `${hash}:${edge}`;
    let out = null;
    const hit = old.entries[key];
    if (hit !== undefined && cacheDir) {
      if (hit === null) {
        entries[key] = null;
        continue;
      }
      const blobPath = join(cacheDir, `${hit}.png`);
      if (existsSync(blobPath)) {
        const blob = readFileSync(blobPath);
        if (sha256(blob) === hit) {
          out = blob;
          stats.cached++;
        }
      }
    }
    if (!out) {
      let r;
      try {
        r = await optimizePng(input, edge);
      } catch (e) {
        stats.failed.push(`${rel}: ${e && e.message ? e.message : e}`);
        continue;
      }
      if (!r.changed) {
        entries[key] = null;
        continue;
      }
      out = r.buf;
      log(`${rel}: ${(size / 1024).toFixed(0)} → ${(out.length / 1024).toFixed(0)} KB (${r.width}×${r.height}, ${r.mode}${r.mode === 'palette' ? `, PSNR ${r.psnr.toFixed(1)} dB` : ''})`);
    }
    const outHash = sha256(out);
    entries[key] = outHash;
    outputs.add(outHash);
    stats.changed++;
    stats.after += out.length - size;
    if (dryRun) continue;
    writeFileSync(file, out);
    if (cacheDir && !existsSync(join(cacheDir, `${outHash}.png`))) writeFileSync(join(cacheDir, `${outHash}.png`), out);
  }

  if (cacheDir && !dryRun) {
    // Einträge behalten, deren Ergebnis in diesem Lauf vorkam (auch wenn die Datei schon optimiert vorlag) – sonst
    // ginge nach einem Lauf auf bereits optimierten Dateien der Zwischenspeicher für die Originale verloren.
    // „Original behalten“-Einträge (null) sind winzig und bleiben ebenfalls.
    for (const [k, v] of Object.entries(old.entries)) if (!(k in entries) && (v === null || outputs.has(v))) entries[k] = v;
    writeFileSync(join(cacheDir, 'manifest.json'), JSON.stringify({ version: SETTINGS_VERSION, entries, outputs: [...outputs].sort() }));
    // Nicht mehr benötigte Ergebnisse entfernen (Icon geändert/entfernt), damit der Zwischenspeicher nicht wächst
    for (const name of readdirSync(cacheDir)) {
      const m = /^([0-9a-f]{64})\.png$/.exec(name);
      if (m && !outputs.has(m[1])) rmSync(join(cacheDir, name));
    }
  }
  return stats;
}

const isMain = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('scripts/optimize-icons.mjs');
if (isMain) {
  const root = join(import.meta.dirname, '..');
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const noCache = args.includes('--no-cache');
  const dir = args.find((a) => !a.startsWith('--')) ?? join(root, 'resources', '[islandv]', 'islandv', 'html', 'icons');
  const verbose = args.includes('--verbose');
  const t0 = Date.now();
  const s = await optimizeIcons(dir, {
    cacheDir: noCache ? null : join(root, '.tmp', 'optimize-icons'),
    dryRun,
    log: verbose ? (m) => console.log(m) : () => {},
  });
  if (s.skipped) {
    console.log(`Icons optimieren: Ordner ${relative(root, dir) || dir} fehlt – übersprungen`);
  } else {
    for (const f of s.failed) console.warn(`WARNUNG Icons optimieren: nicht lesbar, unverändert ausgeliefert – ${f}`);
    const mb = (n) => (n / 1048576).toFixed(2);
    console.log(
      `Icons optimiert${dryRun ? ' (Probelauf, nichts geschrieben)' : ''}: ${s.changed} von ${s.png} PNG ${dryRun ? 'würden ersetzt' : 'ersetzt'}` +
        ` (${s.cached} aus Zwischenspeicher, ${s.alreadyOptimized} bereits optimiert), Ordner ${mb(s.before)} → ${mb(s.after)} MB` +
        ` in ${((Date.now() - t0) / 1000).toFixed(1)} s`,
    );
  }
}
