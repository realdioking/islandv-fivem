// Gesamtprüfung 13.12.2026 (Performance-Fund 5): verlustfreie PNG-Neukompression nur mit Node-Bordmitteln (zlib).
//
// Was passiert: Die IDAT-Daten (gefilterte Bildzeilen) werden entpackt und mit zlib Stufe 9 (memLevel 9, Strategien
// DEFAULT und FILTERED – die kleinere gewinnt) neu gepackt, als EIN IDAT-Block an der Stelle des ersten. Die
// Zeilenfilter und damit die entpackten Bytes bleiben exakt gleich (wird je Datei nachgeprüft) → Pixel identisch.
// Alle anderen Blöcke (PLTE, tRNS, gAMA, iCCP, sRGB, Text …) bleiben unverändert und in derselben Reihenfolge.
// Übersprungen: animierte PNG (acTL), defekte Dateien, Dateien ohne Ersparnis.
//
// Keine neue Abhängigkeit, kein Download. Standard ist der Probelauf – geschrieben wird nur mit --write.
// Aufruf: node scripts/png-recompress.mjs [--dry-run|--write] [--min-kb=0] [Pfade …]
//         (ohne Pfade: ui/src/assets und ui/public)
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import zlib from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

let crcTable = null;
/** CRC-32 wie im PNG-Standard (zlib.crc32 ab Node 20.15/22.2, sonst eigene Tabelle) */
export function crc32(buf) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Blöcke einer PNG-Datei; null, wenn keine gültige PNG (Signatur, Längen, CRC, IEND) */
export function parseChunks(buf) {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIGNATURE)) return null;
  const chunks = [];
  let off = 8;
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    if (off + 12 + len > buf.length) return null;
    const type = buf.toString('latin1', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (crc32(buf.subarray(off + 4, off + 8 + len)) !== buf.readUInt32BE(off + 8 + len)) return null;
    chunks.push({ type, data });
    off += 12 + len;
    if (type === 'IEND') return chunks;
  }
  return null;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/**
 * Packt die Bilddaten neu. Liefert { buf, before, after, skipped? }; buf ist die neue Datei (oder die alte, wenn
 * nichts gespart wird bzw. übersprungen).
 */
export function recompressPng(buf) {
  const chunks = parseChunks(buf);
  if (!chunks) return { buf, before: buf.length, after: buf.length, skipped: 'keine gültige PNG' };
  if (chunks.some((c) => c.type === 'acTL' || c.type === 'fdAT')) return { buf, before: buf.length, after: buf.length, skipped: 'animiert (APNG)' };
  const idat = chunks.filter((c) => c.type === 'IDAT');
  if (!idat.length) return { buf, before: buf.length, after: buf.length, skipped: 'ohne Bilddaten' };
  let raw;
  try {
    raw = zlib.inflateSync(Buffer.concat(idat.map((c) => c.data)));
  } catch {
    return { buf, before: buf.length, after: buf.length, skipped: 'Bilddaten nicht entpackbar' };
  }
  let best = null;
  for (const strategy of [zlib.constants.Z_DEFAULT_STRATEGY, zlib.constants.Z_FILTERED]) {
    const packed = zlib.deflateSync(raw, { level: 9, memLevel: 9, windowBits: 15, strategy });
    if (!best || packed.length < best.length) best = packed;
  }
  // Nachweis: entpackt exakt dieselben (gefilterten) Zeilen → identische Pixel
  if (!zlib.inflateSync(best).equals(raw)) return { buf, before: buf.length, after: buf.length, skipped: 'Prüfung fehlgeschlagen' };
  const parts = [SIGNATURE];
  let placed = false;
  for (const c of chunks) {
    if (c.type === 'IDAT') {
      if (!placed) parts.push(chunk('IDAT', best));
      placed = true;
    } else {
      parts.push(chunk(c.type, c.data));
    }
  }
  const out = Buffer.concat(parts);
  if (out.length >= buf.length) return { buf, before: buf.length, after: buf.length, skipped: 'keine Ersparnis' };
  return { buf: out, before: buf.length, after: out.length };
}

function pngFiles(p) {
  const st = statSync(p);
  if (!st.isDirectory()) return /\.png$/i.test(p) ? [p] : [];
  return readdirSync(p).sort().flatMap((f) => pngFiles(join(p, f)));
}

const isMain = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('scripts/png-recompress.mjs');
if (isMain) {
  const root = join(import.meta.dirname, '..');
  const args = process.argv.slice(2);
  const write = args.includes('--write');
  const minKb = Number((args.find((a) => a.startsWith('--min-kb=')) ?? '--min-kb=0').split('=')[1]) || 0;
  const paths = args.filter((a) => !a.startsWith('--'));
  const targets = (paths.length ? paths : [join(root, 'ui', 'src', 'assets'), join(root, 'ui', 'public')]).flatMap(pngFiles);
  let before = 0;
  let after = 0;
  let changed = 0;
  for (const f of targets) {
    const size = statSync(f).size;
    if (size < minKb * 1024) continue;
    const r = recompressPng(readFileSync(f));
    before += r.before;
    after += r.after;
    if (r.skipped) continue;
    changed++;
    if (write) writeFileSync(f, r.buf);
    if (r.before - r.after >= 10 * 1024) {
      console.log(`${relative(root, f).replace(/\\/g, '/')}: ${(r.before / 1024).toFixed(0)} → ${(r.after / 1024).toFixed(0)} KB`);
    }
  }
  const mb = (n) => (n / 1024 / 1024).toFixed(2);
  console.log(
    `${write ? 'Neu komprimiert' : 'Probelauf (nichts geschrieben)'}: ${changed} von ${targets.length} PNG kleiner, ` +
      `${mb(before)} → ${mb(after)} MB (−${mb(before - after)} MB, ${before ? (((before - after) / before) * 100).toFixed(1) : 0} %)`,
  );
}
