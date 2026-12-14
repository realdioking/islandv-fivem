import { randomBytes } from 'node:crypto';

/**
 * Bild-Upload (UPLOAD, Migration V095, docs/specs/UPLOAD-bilder.md) – reine Logik ohne Datenbank/FiveM/Dateisystem:
 * Base64-Prüfung, Formaterkennung über Magic Bytes (nur JPEG/PNG/WebP – kein SVG, kein GIF), Abmessungen aus dem
 * Header, Entfernen eingebetteter Metadaten (EXIF/GPS, XMP, Kommentare, Text-Chunks) und Abschneiden angehängter
 * Daten hinter dem Bildende, zufällige Tokens. Getestet in tests/upload.test.ts.
 *
 * Die Oberfläche kodiert jedes Bild per Canvas neu (das entfernt Metadaten bereits). Der Server verlässt sich darauf
 * NICHT: ein veränderter Client könnte ein Originalfoto mit GPS-Daten schicken. Deshalb werden die Metadaten hier
 * verlustfrei auf Segment-/Chunk-Ebene entfernt (keine Neukodierung, keine zusätzliche Abhängigkeit).
 */

export type ImageFormat = 'jpeg' | 'png' | 'webp';

export const IMAGE_MIME: Readonly<Record<ImageFormat, string>> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
export const IMAGE_EXT: Readonly<Record<ImageFormat, string>> = { jpeg: 'jpg', png: 'png', webp: 'webp' };
export const isImageFormat = (v: unknown): v is ImageFormat => v === 'jpeg' || v === 'png' || v === 'webp';

/** Token: 24 Zufallsbytes (crypto) als base64url = 32 Zeichen, 192 Bit – nicht erratbar */
export const TOKEN_LENGTH = 32;
export const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;
export const isToken = (v: unknown): v is string => typeof v === 'string' && TOKEN_RE.test(v);
export function newToken(random: (n: number) => Buffer = randomBytes): string {
  return random(24).toString('base64url');
}

/** Dateiname im Upload-Ordner – ausschließlich aus Token und Format des Servers, nie aus Client-Daten */
export function storedFileName(token: string, format: ImageFormat): string {
  if (!isToken(token)) throw new Error('Ungültiger Bild-Token');
  return `${token}.${IMAGE_EXT[format]}`;
}
/** Dateinamen im Upload-Ordner, die zu einem Token gehören (für das Aufräumen verwaister Dateien) */
export const STORED_FILE_RE = /^([A-Za-z0-9_-]{32})\.(jpg|png|webp)$/;

/** Pfad der HTTP-Anfrage (relativ zur Ressource) → Token; nur /img/<token> mit optionaler Endung */
export function tokenFromPath(path: unknown): string | null {
  if (typeof path !== 'string') return null;
  const clean = path.split('?')[0]!.split('#')[0]!;
  const m = /^\/img\/([A-Za-z0-9_-]{32})(?:\.(?:jpg|jpeg|png|webp))?$/.exec(clean);
  return m ? m[1]! : null;
}

const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const DATA_URL_RE = /^data:image\/(?:jpeg|png|webp);base64,/;

/** Base64 (optional als data:-URL des Canvas) streng prüfen und dekodieren; null = ungültig */
export function decodeImageData(raw: string): Buffer | null {
  if (typeof raw !== 'string') return null;
  const b64 = raw.replace(DATA_URL_RE, '');
  if (b64.length === 0 || b64.length % 4 !== 0 || !B64_RE.test(b64)) return null;
  return Buffer.from(b64, 'base64');
}

/** Format nur aus den Magic Bytes (Dateiname/Typangabe des Clients zählen nicht) */
export function detectFormat(buf: Buffer): ImageFormat | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIGNATURE)) return 'png';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export interface CleanImage {
  format: ImageFormat;
  width: number;
  height: number;
  /** Bilddaten ohne Metadaten und ohne angehängte Daten */
  data: Buffer;
}

/* ---------- JPEG ---------- */

/** SOF-Marker (Baseline, progressiv, verlustfrei, arithmetisch) – enthalten die Abmessungen */
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
/** behaltene Anwendungssegmente: APP0 (JFIF) und APP14 (Adobe, nötig für die Farbumrechnung) */
const KEEP_APP = new Set([0xe0, 0xee]);

function cleanJpeg(buf: Buffer): CleanImage | string {
  const out: Buffer[] = [buf.subarray(0, 2)];
  let pos = 2;
  let width = 0;
  let height = 0;
  let sawScan = false;
  while (pos < buf.length) {
    if (buf[pos] !== 0xff) return 'Das Bild ist beschädigt.';
    // Füllbytes 0xFF überspringen
    while (pos < buf.length && buf[pos] === 0xff) pos++;
    if (pos >= buf.length) break;
    const marker = buf[pos]!;
    const markerStart = pos - 1;
    pos++;
    if (marker === 0xd9) {
      // EOI: alles danach (angehängte Dateien/Daten) wird verworfen
      if (!sawScan || !width || !height) return 'Das Bild ist beschädigt.';
      out.push(Buffer.from([0xff, 0xd9]));
      return { format: 'jpeg', width, height, data: Buffer.concat(out) };
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xd8) return 'Das Bild ist beschädigt.';
    if (pos + 2 > buf.length) return 'Das Bild ist beschädigt.';
    const len = buf.readUInt16BE(pos);
    if (len < 2 || pos + len > buf.length) return 'Das Bild ist beschädigt.';
    const segEnd = pos + len;
    if (SOF.has(marker)) {
      if (len < 8) return 'Das Bild ist beschädigt.';
      height = buf.readUInt16BE(pos + 3);
      width = buf.readUInt16BE(pos + 5);
    }
    const drop = (marker >= 0xe1 && marker <= 0xef && !KEEP_APP.has(marker)) || marker === 0xfe; // APP1–15 (EXIF/XMP/ICC/…), COM
    if (!drop) out.push(buf.subarray(markerStart, segEnd));
    pos = segEnd;
    if (marker === 0xda) {
      // Bilddaten bis zum nächsten echten Marker (0xFF gefolgt von etwas anderem als 0x00 oder RST)
      sawScan = true;
      const scanStart = pos;
      while (pos < buf.length) {
        if (buf[pos] === 0xff && pos + 1 < buf.length) {
          const n = buf[pos + 1]!;
          if (n !== 0x00 && !(n >= 0xd0 && n <= 0xd7) && n !== 0xff) break;
        }
        pos++;
      }
      if (pos >= buf.length) return 'Das Bild ist unvollständig.';
      out.push(buf.subarray(scanStart, pos));
    }
  }
  return 'Das Bild ist unvollständig.';
}

/* ---------- PNG ---------- */

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** behaltene Chunks; Text (tEXt/zTXt/iTXt), eXIf, tIME, iCCP, Animation (acTL/fcTL/fdAT) und Unbekanntes fallen weg */
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'sBIT', 'bKGD', 'pHYs']);

function cleanPng(buf: Buffer): CleanImage | string {
  const out: Buffer[] = [PNG_SIGNATURE];
  let pos = 8;
  let width = 0;
  let height = 0;
  let sawData = false;
  let first = true;
  while (pos + 12 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const end = pos + 12 + len;
    if (!/^[A-Za-z]{4}$/.test(type) || end > buf.length) return 'Das Bild ist beschädigt.';
    if (first) {
      if (type !== 'IHDR' || len !== 13) return 'Das Bild ist beschädigt.';
      width = buf.readUInt32BE(pos + 8);
      height = buf.readUInt32BE(pos + 12);
      first = false;
    }
    const critical = type[0]! >= 'A' && type[0]! <= 'Z';
    if (PNG_KEEP.has(type)) out.push(buf.subarray(pos, end));
    else if (critical) return 'Das Bildformat wird nicht unterstützt.';
    if (type === 'IDAT') sawData = true;
    pos = end;
    if (type === 'IEND') {
      if (!sawData || !width || !height) return 'Das Bild ist beschädigt.';
      return { format: 'png', width, height, data: Buffer.concat(out) };
    }
  }
  return 'Das Bild ist unvollständig.';
}

/* ---------- WebP ---------- */

/** VP8X-Flags */
const WEBP_ICC = 0x20;
const WEBP_EXIF = 0x08;
const WEBP_XMP = 0x04;
const WEBP_ANIM = 0x02;

function cleanWebp(buf: Buffer): CleanImage | string {
  const riffSize = buf.readUInt32LE(4);
  if (riffSize + 8 > buf.length || riffSize < 4) return 'Das Bild ist unvollständig.';
  const end = riffSize + 8; // alles dahinter (angehängte Daten) fällt weg
  const chunks: Buffer[] = [];
  let pos = 12;
  let width = 0;
  let height = 0;
  let sawData = false;
  while (pos + 8 <= end) {
    const type = buf.toString('latin1', pos, pos + 4);
    const len = buf.readUInt32LE(pos + 4);
    const dataStart = pos + 8;
    const next = dataStart + len + (len % 2);
    if (dataStart + len > end) return 'Das Bild ist beschädigt.';
    if (type === 'VP8X') {
      if (len < 10) return 'Das Bild ist beschädigt.';
      const flags = buf[dataStart]!;
      if (flags & WEBP_ANIM) return 'Animierte Bilder werden nicht unterstützt.';
      width = buf.readUIntLE(dataStart + 4, 3) + 1;
      height = buf.readUIntLE(dataStart + 7, 3) + 1;
      const chunk = Buffer.from(buf.subarray(pos, next));
      chunk[8] = flags & ~(WEBP_ICC | WEBP_EXIF | WEBP_XMP); // Metadaten-Flags löschen (Chunks fallen unten weg)
      chunks.push(chunk);
    } else if (type === 'VP8 ') {
      if (len < 10 || buf[dataStart + 3] !== 0x9d || buf[dataStart + 4] !== 0x01 || buf[dataStart + 5] !== 0x2a) return 'Das Bild ist beschädigt.';
      if (!width) {
        width = buf.readUInt16LE(dataStart + 6) & 0x3fff;
        height = buf.readUInt16LE(dataStart + 8) & 0x3fff;
      }
      sawData = true;
      chunks.push(buf.subarray(pos, next));
    } else if (type === 'VP8L') {
      if (len < 5 || buf[dataStart] !== 0x2f) return 'Das Bild ist beschädigt.';
      if (!width) {
        const bits = buf.readUInt32LE(dataStart + 1);
        width = (bits & 0x3fff) + 1;
        height = ((bits >>> 14) & 0x3fff) + 1;
      }
      sawData = true;
      chunks.push(buf.subarray(pos, next));
    } else if (type === 'ALPH') {
      chunks.push(buf.subarray(pos, next));
    } else if (type === 'ANIM' || type === 'ANMF') {
      return 'Animierte Bilder werden nicht unterstützt.';
    }
    // EXIF, XMP , ICCP und unbekannte Chunks fallen weg
    pos = next;
  }
  if (!sawData || !width || !height) return 'Das Bild ist beschädigt.';
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'latin1');
  return { format: 'webp', width, height, data: Buffer.concat([header, body]) };
}

export interface ImageLimits {
  /** Höchstgröße NACH dem Entfernen der Metadaten (Bytes) */
  maxBytes: number;
  /** längste erlaubte Kante (Pixel) */
  maxEdge: number;
}

/**
 * Vollständige Prüfung eines hochgeladenen Bildes: Format (Magic Bytes), Struktur, Abmessungen, Größe.
 * Liefert das bereinigte Bild oder einen Fehlertext für den Spieler.
 */
export function validateImage(buf: Buffer, limits: ImageLimits): CleanImage | string {
  const format = detectFormat(buf);
  if (!format) return 'Nur JPEG-, PNG- oder WebP-Bilder sind erlaubt.';
  let res: CleanImage | string;
  try {
    res = format === 'jpeg' ? cleanJpeg(buf) : format === 'png' ? cleanPng(buf) : cleanWebp(buf);
  } catch {
    // Lesezugriffe außerhalb des Puffers (RangeError) bei kaputten Dateien
    return 'Das Bild ist beschädigt.';
  }
  if (typeof res === 'string') return res;
  if (res.width < 1 || res.height < 1) return 'Das Bild ist beschädigt.';
  if (res.width > limits.maxEdge || res.height > limits.maxEdge) return `Das Bild ist zu groß (höchstens ${limits.maxEdge} Pixel Kantenlänge).`;
  if (res.data.length > limits.maxBytes) return `Das Bild ist zu groß (höchstens ${Math.floor(limits.maxBytes / 1024)} KB).`;
  return res;
}

/**
 * Anzeige-Basis der Bilder (https, endet auf „/“). `override` = Convar islandv_upload_public_url (eigene Domain),
 * sonst `web_baseUrl` (vom Server bei cfx.re registrierter https-Proxy, z. B. „name-abc123.users.cfx.re“).
 * null = keine https-Adresse bekannt → Bilder wären in der NUI (https-Origin) als Mixed Content blockiert.
 */
export function publicImageBase(override: string, webBaseUrl: string, resource: string): string | null {
  const o = override.trim();
  if (o) {
    if (!/^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?(?:\/[A-Za-z0-9._~\-/]*)?$/.test(o)) return null;
    return o.endsWith('/') ? o : `${o}/`;
  }
  const host = webBaseUrl
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
  if (!host || !/^[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(host) || !/^[A-Za-z0-9_-]+$/.test(resource)) return null;
  return `https://${host}/${resource}/img/`;
}
