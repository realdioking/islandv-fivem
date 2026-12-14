import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { crc32, parseChunks, recompressPng } from '../scripts/png-recompress.mjs';

/**
 * Gesamtprüfung 13.12.2026 (Performance-Fund 5): verlustfreie PNG-Neukompression mit zlib – Bilddaten (gefilterte
 * Zeilen) bleiben bitgenau gleich, alle anderen Blöcke unverändert in derselben Reihenfolge.
 */
function chunk(type: string, data: Buffer) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}
/** Kleine RGBA-PNG mit gemischten Zeilenfiltern, schwach gepackt und auf zwei IDAT verteilt */
function makePng(extra: Buffer[] = []) {
  const w = 64;
  const h = 64;
  const rows: Buffer[] = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 4);
    row[0] = y % 5; // Filtertyp 0–4 (Bytes sind beliebig – es geht nur um verlustfreies Umpacken)
    for (let x = 0; x < w * 4; x++) row[1 + x] = (x * 7 + y * 3) & 0xff;
    rows.push(row);
  }
  const raw = Buffer.concat(rows);
  const packed = zlib.deflateSync(raw, { level: 1 });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const half = Math.floor(packed.length / 2);
  const png = Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('gAMA', Buffer.from([0, 0, 0xb1, 0x8f])),
    ...extra,
    chunk('IDAT', packed.subarray(0, half)),
    chunk('IDAT', packed.subarray(half)),
    chunk('tEXt', Buffer.from('Comment\0Test', 'latin1')),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return { png, raw };
}

describe('PNG verlustfrei neu packen', () => {
  it('Bilddaten identisch, Blöcke in gleicher Reihenfolge, CRC gültig, kleiner', () => {
    const { png, raw } = makePng();
    const r = recompressPng(png);
    expect(r.skipped).toBeUndefined();
    expect(r.after).toBeLessThan(r.before);
    const chunks = parseChunks(r.buf);
    expect(chunks).not.toBeNull();
    expect(chunks!.map((c) => c.type)).toEqual(['IHDR', 'gAMA', 'IDAT', 'tEXt', 'IEND']);
    const idat = chunks!.filter((c) => c.type === 'IDAT').map((c) => c.data);
    expect(zlib.inflateSync(Buffer.concat(idat)).equals(raw)).toBe(true);
    // alle anderen Blöcke bytegleich
    const before = parseChunks(png)!.filter((c) => c.type !== 'IDAT');
    const after = chunks!.filter((c) => c.type !== 'IDAT');
    expect(after.map((c) => c.data.toString('hex'))).toEqual(before.map((c) => c.data.toString('hex')));
    // zweiter Durchlauf: nichts mehr zu holen
    expect(recompressPng(r.buf).skipped).toBe('keine Ersparnis');
  });
  it('überspringt APNG, kaputte Dateien und Nicht-PNG unverändert', () => {
    const apng = makePng([chunk('acTL', Buffer.alloc(8))]).png;
    expect(recompressPng(apng)).toMatchObject({ skipped: 'animiert (APNG)', buf: apng });
    const broken = Buffer.from(makePng().png);
    broken[40] ^= 0xff; // CRC passt nicht mehr
    expect(recompressPng(broken).skipped).toBe('keine gültige PNG');
    expect(recompressPng(Buffer.from('GIF89a')).skipped).toBe('keine gültige PNG');
  });
  it('CRC-32 nach PNG-Standard', () => {
    expect(crc32(Buffer.from('IEND', 'latin1'))).toBe(0xae426082);
  });
});
