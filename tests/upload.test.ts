import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * UPLOAD (14.12.2026, docs/specs/UPLOAD-bilder.md): Bildprüfung (Magic Bytes, Abmessungen, Metadaten, angehängte
 * Daten), Tokens, Upload mit Größe/Abstand/Kontingent, HTTP-Auslieferung nur bekannter Tokens, Team-Löschung,
 * Aufräumen und Migration V095 – mit Ablage und Datenbank im Speicher.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const g = globalThis as Record<string, unknown>;
const convars: Record<string, string> = { web_baseUrl: 'test-abc123.users.cfx.re' };
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (n: string, fb: string) => convars[n] ?? fb,
  GetCurrentResourceName: () => 'islandv',
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
  GetEntityHeading: () => 0,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  GetVehiclePedIsIn: () => 0,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

/* ---------- Testbilder ---------- */

const seg = (marker: number, body: Buffer) => {
  const h = Buffer.alloc(4);
  h[0] = 0xff;
  h[1] = marker;
  h.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([h, body]);
};
/** JPEG mit JFIF, EXIF (GPS), Kommentar, SOF0 640×480, Bilddaten mit 0xFF00 und RST, EOI und angehängter ZIP-Kennung */
function jpeg(w = 640, h = 480, trailing = true, pad = 0): Buffer {
  const sof = Buffer.alloc(15);
  sof[0] = 8;
  sof.writeUInt16BE(h, 1);
  sof.writeUInt16BE(w, 3);
  sof[5] = 3;
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    seg(0xe1, Buffer.from('Exif\0\0GPSLatitude=52.52;GPSLongitude=13.40', 'latin1')),
    seg(0xfe, Buffer.from('Kommentar mit Name', 'latin1')),
    seg(0xdb, Buffer.alloc(65, 1)),
    seg(0xc0, sof),
    seg(0xc4, Buffer.alloc(20, 2)),
    ...Array.from({ length: pad }, () => seg(0xc4, Buffer.alloc(60_000, 3))),
    seg(0xda, Buffer.from([3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0])),
    Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78]),
    Buffer.from([0xff, 0xd9]),
    trailing ? Buffer.from('PK\x03\x04geheime-datei', 'latin1') : Buffer.alloc(0),
  ]);
}
const chunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
};
function png(w = 300, h = 200, extra: Buffer[] = []): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('tEXt', Buffer.from('Author\0Max Mustermann', 'latin1')),
    chunk('eXIf', Buffer.from('GPS', 'latin1')),
    ...extra,
    chunk('IDAT', Buffer.alloc(30, 7)),
    chunk('IEND', Buffer.alloc(0)),
    Buffer.from('ANGEHAENGT', 'latin1'),
  ]);
}
const riffChunk = (type: string, data: Buffer) => {
  const h = Buffer.alloc(8);
  h.write(type, 0, 'latin1');
  h.writeUInt32LE(data.length, 4);
  return Buffer.concat([h, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
};
function webp(flags = 0x08 | 0x04, w = 800, h = 600): Buffer {
  const vp8x = Buffer.alloc(10);
  vp8x[0] = flags;
  vp8x.writeUIntLE(w - 1, 4, 3);
  vp8x.writeUIntLE(h - 1, 7, 3);
  const vp8l = Buffer.alloc(9);
  vp8l[0] = 0x2f;
  vp8l.writeUInt32LE(((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14), 1);
  const body = Buffer.concat([riffChunk('VP8X', vp8x), riffChunk('VP8L', vp8l), riffChunk('EXIF', Buffer.from('GPS-Daten', 'latin1')), riffChunk('XMP ', Buffer.from('<x/>', 'latin1'))]);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, body, Buffer.from('DAHINTER', 'latin1')]);
}
const b64 = (b: Buffer, prefix = 'data:image/jpeg;base64,') => prefix + b.toString('base64');

/* ---------- Datenbank und Ablage im Speicher ---------- */

interface Img {
  id: number;
  token: string;
  character_id: number;
  account_id: number;
  purpose: string;
  format: string;
  bytes: number;
  width: number;
  height: number;
  created_at: Date;
  deleted_at: Date | null;
  deleted_by: number | null;
}
let images: Img[] = [];
let queries = 0;
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    queries++;
    const r = (rows: unknown[]) => rows as T[];
    if (sql.startsWith('SELECT (SELECT COUNT(*) FROM `uploaded_image`')) {
      const cid = params[0];
      return r([
        {
          today: images.filter((i) => i.character_id === cid && i.created_at.getTime() > Date.now() - 86_400_000).length,
          total: images.filter((i) => !i.deleted_at).reduce((s, i) => s + i.bytes, 0),
        },
      ]);
    }
    if (sql.startsWith('SELECT `id` FROM `uploaded_image` WHERE `token` = ? AND `character_id` = ?'))
      return r(images.filter((i) => i.token === params[0] && i.character_id === params[1] && i.purpose === params[2] && !i.deleted_at));
    if (sql.startsWith('SELECT `format` FROM `uploaded_image` WHERE `token` = ?')) return r(images.filter((i) => i.token === params[0] && !i.deleted_at));
    if (sql.startsWith('SELECT `id`, `character_id`, `account_id`, `purpose`, `format`, `deleted_at`')) return r(images.filter((i) => i.token === params[0]));
    if (sql.startsWith('SELECT `id`, `token`, `purpose`, `format` FROM `uploaded_image`')) {
      const [lastId, hours, limit] = params as [number, number, number];
      return r(images.filter((i) => !i.deleted_at && i.id > lastId && i.created_at.getTime() < Date.now() - hours * 3_600_000).slice(0, limit));
    }
    if (sql.startsWith('SELECT `token`, `format` FROM `uploaded_image` WHERE `deleted_at` IS NULL AND `token` IN')) return r(images.filter((i) => !i.deleted_at && params.includes(i.token)));
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    if (sql.startsWith('INSERT INTO `uploaded_image`')) {
      const [token, character_id, account_id, purpose, format, bytes, width, height] = params as [string, number, number, string, string, number, number, number];
      const id = images.length + 1;
      images.push({ id, token, character_id, account_id, purpose, format, bytes, width, height, created_at: new Date(), deleted_at: null, deleted_by: null });
      return { affectedRows: 1, insertId: id };
    }
    if (sql.startsWith('UPDATE `uploaded_image` SET `deleted_at` = NOW()')) {
      const img = images.find((i) => i.id === params[1] && !i.deleted_at);
      if (img) Object.assign(img, { deleted_at: new Date(), deleted_by: params[0] });
      return { affectedRows: img ? 1 : 0, insertId: 0 };
    }
    return { affectedRows: 1, insertId: 0 };
  },
};

const files = new Map<string, { data: Buffer; mtimeMs: number }>();
const memStore = {
  location: 'mem',
  async write(name: string, data: Buffer) {
    if (files.has(name)) throw new Error('EEXIST');
    files.set(name, { data, mtimeMs: Date.now() });
  },
  async read(name: string) {
    const f = files.get(name);
    if (!f) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    return f.data;
  },
  async remove(name: string) {
    files.delete(name);
  },
  async list() {
    return [...files.entries()].map(([name, f]) => ({ name, mtimeMs: f.mtimeMs }));
  },
  async probe() {},
};

type Ch = import('../src/server/character/character').Character;
let anna: Ch;
let mod: Ch;
let core: typeof import('../src/server/uploads/image-core');
let U: typeof import('../src/server/uploads/uploads');
let http: typeof import('../src/server/core/http');
let E: typeof import('../src/server/core/events');
let settings: typeof import('../src/server/core/server-settings');
let allowUpload: string | null = null;
let usedIds = new Set<number>();

const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const results = () => emitted.filter((e) => e.name === 'upload_image_result').map((e) => JSON.parse(String(e.args[1])) as { ok: boolean; token?: string; url?: string; error?: string });
const texts = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  core = await import('../src/server/uploads/image-core');
  U = await import('../src/server/uploads/uploads');
  http = await import('../src/server/core/http');
  E = await import('../src/server/core/events');
  settings = await import('../src/server/core/server-settings');
  U.registerUploadPurpose('test_post', { canUpload: () => allowUpload, usedIds: async (ids) => new Set(ids.filter((i) => usedIds.has(i))) });
  U.registerUploads();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const { setAdminLevel } = await import('../src/server/core/permissions');
  const mk = (src: number, first: string, level: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = `${first}Acc`;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    setAdminLevel(p, level);
    return c;
  };
  anna = mk(1, 'Anna', 0);
  mod = mk(3, 'Mona', 3);
});

beforeEach(() => {
  emitted.length = 0;
  images = [];
  files.clear();
  queries = 0;
  allowUpload = null;
  usedIds = new Set();
  settings.resetSettingValues();
  U.setImageStore(memStore, true);
  U.resetUploadState();
  for (const c of [anna, mod]) E.clearPlayerEventState(c.player);
});

/* ---------- reine Prüfung ---------- */

describe('Bildprüfung (image-core)', () => {
  const limits = { maxBytes: 1024 * 1024, maxEdge: 2048 };

  it('Format nur aus Magic Bytes: JPEG/PNG/WebP ja, SVG/GIF/Text nein', () => {
    expect(core.detectFormat(jpeg())).toBe('jpeg');
    expect(core.detectFormat(png())).toBe('png');
    expect(core.detectFormat(webp())).toBe('webp');
    expect(core.validateImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), limits)).toBe('Nur JPEG-, PNG- oder WebP-Bilder sind erlaubt.');
    expect(core.validateImage(Buffer.from('GIF89a\x01\0\x01\0', 'latin1'), limits)).toBe('Nur JPEG-, PNG- oder WebP-Bilder sind erlaubt.');
    expect(core.validateImage(Buffer.alloc(0), limits)).toBe('Nur JPEG-, PNG- oder WebP-Bilder sind erlaubt.');
  });

  it('JPEG: Abmessungen aus SOF, EXIF/GPS und Kommentar entfernt, Daten hinter EOI abgeschnitten, Bilddaten unverändert', () => {
    const res = core.validateImage(jpeg(), limits);
    if (typeof res === 'string') throw new Error(res);
    expect([res.format, res.width, res.height]).toEqual(['jpeg', 640, 480]);
    const s = res.data.toString('latin1');
    expect(s).not.toContain('GPS');
    expect(s).not.toContain('Exif');
    expect(s).not.toContain('Kommentar');
    expect(s).not.toContain('geheime-datei');
    expect(s).toContain('JFIF');
    expect(res.data.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    // Scan-Daten inkl. Stopfbyte und RST erhalten
    expect(res.data.includes(Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78]))).toBe(true);
  });

  it('JPEG: abgeschnittene oder kaputte Dateien werden abgelehnt', () => {
    const full = jpeg(640, 480, false);
    expect(core.validateImage(full.subarray(0, full.length - 2), limits)).toBe('Das Bild ist unvollständig.');
    expect(core.validateImage(full.subarray(0, 40), limits)).toMatch(/beschädigt|unvollständig/);
    expect(core.validateImage(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), limits)).toBe('Das Bild ist beschädigt.');
  });

  it('PNG: Abmessungen aus IHDR, Text-/EXIF-Chunks entfernt, unbekannte kritische Chunks abgelehnt', () => {
    const res = core.validateImage(png(), limits);
    if (typeof res === 'string') throw new Error(res);
    expect([res.format, res.width, res.height]).toEqual(['png', 300, 200]);
    const s = res.data.toString('latin1');
    expect(s).not.toContain('Mustermann');
    expect(s).not.toContain('eXIf');
    expect(s).not.toContain('ANGEHAENGT');
    expect(s.endsWith('IEND\0\0\0\0')).toBe(true);
    expect(core.validateImage(png(300, 200, [chunk('XBAD', Buffer.alloc(1))]), limits)).toBe('Das Bildformat wird nicht unterstützt.');
  });

  it('WebP: Abmessungen aus VP8X, EXIF/XMP entfernt und Flags gelöscht, Animation abgelehnt', () => {
    const res = core.validateImage(webp(), limits);
    if (typeof res === 'string') throw new Error(res);
    expect([res.format, res.width, res.height]).toEqual(['webp', 800, 600]);
    const s = res.data.toString('latin1');
    expect(s).not.toContain('GPS');
    expect(s).not.toContain('XMP ');
    expect(s).not.toContain('DAHINTER');
    expect(res.data.readUInt32LE(4)).toBe(res.data.length - 8);
    expect(res.data[20]! & 0x2c).toBe(0); // VP8X-Flags ohne ICC/EXIF/XMP
    expect(core.validateImage(webp(0x02), limits)).toBe('Animierte Bilder werden nicht unterstützt.');
  });

  it('Größe nach dem Bereinigen und Kantenlänge begrenzt', () => {
    expect(core.validateImage(jpeg(4000, 300), limits)).toBe('Das Bild ist zu groß (höchstens 2048 Pixel Kantenlänge).');
    expect(core.validateImage(jpeg(), { maxBytes: 100, maxEdge: 2048 })).toBe('Das Bild ist zu groß (höchstens 0 KB).');
    expect(typeof core.validateImage(jpeg(2048, 2048), limits)).toBe('object');
  });

  it('Base64 streng (nur Alphabet, Länge, optional data:-URL für JPEG/PNG/WebP)', () => {
    expect(core.decodeImageData(b64(jpeg()))?.equals(jpeg())).toBe(true);
    expect(core.decodeImageData(jpeg().toString('base64'))?.equals(jpeg())).toBe(true);
    expect(core.decodeImageData('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();
    expect(core.decodeImageData('abc')).toBeNull();
    expect(core.decodeImageData('ab$=')).toBeNull();
    expect(core.decodeImageData('')).toBeNull();
  });

  it('Token: 32 Zeichen base64url aus Zufallsbytes, Dateiname nur aus Token+Format, Pfad der HTTP-Anfrage', () => {
    const t = core.newToken();
    expect(t).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(core.newToken()).not.toBe(t);
    expect(core.isToken(t)).toBe(true);
    expect(core.isToken('../../etc/passwd')).toBe(false);
    expect(core.storedFileName(t, 'png')).toBe(`${t}.png`);
    expect(() => core.storedFileName('../x', 'jpeg')).toThrow();
    expect(core.tokenFromPath(`/img/${t}.jpg`)).toBe(t);
    expect(core.tokenFromPath(`/img/${t}?v=1`)).toBe(t);
    expect(core.tokenFromPath(`/img/../${t}.jpg`)).toBeNull();
    expect(core.tokenFromPath(`/img/${t}.svg`)).toBeNull();
    expect(core.tokenFromPath('/img/kurz.jpg')).toBeNull();
  });

  it('Anzeige-Basis nur https: eigene Adresse oder web_baseUrl', () => {
    expect(core.publicImageBase('', 'abc-123.users.cfx.re', 'islandv')).toBe('https://abc-123.users.cfx.re/islandv/img/');
    expect(core.publicImageBase('https://bilder.example.de/islandv/img', '', 'islandv')).toBe('https://bilder.example.de/islandv/img/');
    expect(core.publicImageBase('http://1.2.3.4:30120/islandv/img/', 'x.users.cfx.re', 'islandv')).toBeNull();
    expect(core.publicImageBase('', '', 'islandv')).toBeNull();
    expect(core.publicImageBase('', 'evil.re/"x', 'islandv')).toBeNull();
  });
});

/* ---------- Upload über das Event ---------- */

describe('Upload (Event upload_image)', () => {
  it('speichert bereinigtes Bild unter zufälligem Token, liefert https-URL', async () => {
    await call('upload_image', 1, 'test_post', 7, b64(jpeg()));
    const [res] = results();
    expect(res).toMatchObject({ ok: true });
    expect(res!.url).toBe(`https://test-abc123.users.cfx.re/islandv/img/${res!.token}.jpg`);
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({ token: res!.token, character_id: anna.characterId, account_id: anna.accountId, purpose: 'test_post', format: 'jpeg', width: 640, height: 480 });
    const stored = files.get(`${res!.token}.jpg`)!.data;
    expect(stored.toString('latin1')).not.toContain('GPS');
    expect(images[0]!.bytes).toBe(stored.length);
    expect(emitted.find((e) => e.name === 'upload_image_result')!.args[0]).toBe(7);
  });

  it('lehnt unbekannten Zweck, verweigerten Zweck, SVG und ungültige Daten ab', async () => {
    await call('upload_image', 1, 'unbekannt', 1, b64(jpeg()));
    allowUpload = 'Dafür brauchst du ein Tablet.';
    await call('upload_image', 1, 'test_post', 2, b64(jpeg()));
    allowUpload = null;
    await call('upload_image', 1, 'test_post', 3, b64(Buffer.from('<svg/>'), 'data:image/png;base64,'));
    await call('upload_image', 1, 'test_post', 4, 'kein base64!');
    expect(results().map((r) => r.error)).toEqual(['Unbekannter Upload.', 'Dafür brauchst du ein Tablet.', 'Nur JPEG-, PNG- oder WebP-Bilder sind erlaubt.', 'Die Bilddaten sind ungültig.']);
    expect(images).toHaveLength(0);
    expect(files.size).toBe(0);
  });

  it('Abstand je Charakter (abgelehnte Uploads zählen nicht) und Tageskontingent (Einstellungen)', async () => {
    await call('upload_image', 1, 'test_post', 1, 'kaputt');
    await call('upload_image', 1, 'test_post', 2, b64(jpeg()));
    await call('upload_image', 1, 'test_post', 3, b64(jpeg()));
    expect(results().map((r) => r.ok)).toEqual([false, true, false]);
    expect(results()[2]!.error).toMatch(/^Bitte warte noch \d+ Sekunden/);
    await settings.setSetting(fakeDb, 'upload.cooldownSeconds', 0, 0);
    await settings.setSetting(fakeDb, 'upload.perDay', 2, 0);
    E.clearPlayerEventState(anna.player); // Event-Ratenlimit (cost 10) nicht Gegenstand dieses Tests
    emitted.length = 0;
    await call('upload_image', 1, 'test_post', 4, b64(jpeg()));
    await call('upload_image', 1, 'test_post', 5, b64(jpeg()));
    expect(results().map((r) => r.ok)).toEqual([true, false]);
    expect(results()[1]!.error).toBe('Du hast in den letzten 24 Stunden schon 2 Bilder hochgeladen.');
  });

  it('Größe nach Einstellung, Gesamtspeicher, Upload aus ohne Ablage/https-Adresse/Einstellung', async () => {
    await settings.setSetting(fakeDb, 'upload.cooldownSeconds', 0, 0);
    await settings.setSetting(fakeDb, 'upload.maxKb', 100, 0);
    await call('upload_image', 1, 'test_post', 1, b64(jpeg(640, 480, false, 2)));
    expect(results()[0]!.error).toBe('Das Bild ist zu groß (höchstens 100 KB).');
    images.push({ id: 99, token: 'x'.repeat(32), character_id: 5, account_id: 5, purpose: 'test_post', format: 'jpeg', bytes: 6000 * 1024 * 1024, width: 1, height: 1, created_at: new Date(0), deleted_at: null, deleted_by: null });
    await call('upload_image', 1, 'test_post', 2, b64(jpeg()));
    expect(results()[1]!.error).toBe('Der Bildspeicher des Servers ist voll. Bitte melde dich beim Team.');
    E.clearPlayerEventState(anna.player);
    U.setImageStore(null);
    await call('upload_image', 1, 'test_post', 3, b64(jpeg()));
    expect(results()[2]!.error).toBe('Bild-Upload ist auf diesem Server nicht eingerichtet.');
    U.setImageStore(memStore, true);
    convars.web_baseUrl = '';
    await call('upload_image', 1, 'test_post', 4, b64(jpeg()));
    convars.web_baseUrl = 'test-abc123.users.cfx.re';
    expect(results()[3]!.error).toMatch(/keine https-Adresse/);
    await settings.setSetting(fakeDb, 'upload.enabled', false, 0);
    await call('upload_image', 1, 'test_post', 5, b64(jpeg()));
    expect(results()[4]!.error).toBe('Der Bild-Upload ist zurzeit abgeschaltet.');
  });

  it('nur eigene, nicht gelöschte Bilder des passenden Zwecks lassen sich verwenden', async () => {
    await call('upload_image', 1, 'test_post', 1, b64(jpeg()));
    const token = results()[0]!.token!;
    expect(await U.resolveOwnImage(anna, 'test_post', token)).toEqual({ id: 1 });
    expect(await U.resolveOwnImage(mod, 'test_post', token)).toHaveProperty('error');
    expect(await U.resolveOwnImage(anna, 'anderer_zweck', token)).toHaveProperty('error');
    expect(await U.resolveOwnImage(anna, 'test_post', 'kein-token')).toHaveProperty('error');
    images[0]!.deleted_at = new Date();
    expect(await U.resolveOwnImage(anna, 'test_post', token)).toHaveProperty('error');
  });
});

/* ---------- HTTP-Auslieferung ---------- */

describe('HTTP-Auslieferung /islandv/img/<token>', () => {
  const upload = async () => {
    await call('upload_image', 1, 'test_post', 1, b64(png(), 'data:image/png;base64,'));
    return results()[0]!.token!;
  };

  it('bekannter Token: Bild mit festem Content-Type, nosniff, privatem Cache; HEAD ohne Inhalt', async () => {
    const token = await upload();
    const reply = await http.dispatchHttp({ method: 'GET', path: `/img/${token}.jpg` });
    expect(reply.status).toBe(200);
    expect(reply.headers).toMatchObject({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400' });
    expect(Buffer.isBuffer(reply.body) && reply.body.equals(files.get(`${token}.png`)!.data)).toBe(true);
    expect(http.BASE_HEADERS['X-Content-Type-Options']).toBe('nosniff');
    expect((await http.dispatchHttp({ method: 'HEAD', path: `/img/${token}` })).status).toBe(200);
  });

  it('unbekannte, gelöschte und ungültige Tokens → 404; andere Methoden/Pfade abgelehnt; Raten wird gebremst', async () => {
    const token = await upload();
    expect((await http.dispatchHttp({ method: 'GET', path: `/img/${'A'.repeat(32)}.jpg` })).status).toBe(404);
    expect((await http.dispatchHttp({ method: 'GET', path: `/img/${token.toLowerCase() === token ? token.toUpperCase() : token.toLowerCase()}.jpg` })).status).toBe(404);
    expect((await http.dispatchHttp({ method: 'GET', path: '/img/../server.cfg' })).status).toBe(404);
    expect((await http.dispatchHttp({ method: 'GET', path: '/sonstwas' })).status).toBe(404);
    expect((await http.dispatchHttp({ method: 'POST', path: `/img/${token}.jpg` })).status).toBe(405);
    images[0]!.deleted_at = new Date();
    U.resetUploadState(); // Speicher der bekannten Tokens leeren
    expect((await http.dispatchHttp({ method: 'GET', path: `/img/${token}.jpg` })).status).toBe(404);
    // ungültiges Format → keine DB-Abfrage
    queries = 0;
    await http.dispatchHttp({ method: 'GET', path: '/img/nicht-gültig.jpg' });
    expect(queries).toBe(0);
    // höchstens LOOKUPS_PER_SECOND unbekannte Tokens je Sekunde
    U.resetUploadState();
    const now = Date.now();
    const statuses: number[] = [];
    for (let i = 0; i <= U.LOOKUPS_PER_SECOND; i++) statuses.push((await U.serveImage({ method: 'GET', path: `/img/${String(i).padStart(32, 'Z')}` }, now)).status);
    expect(statuses.at(-1)).toBe(503);
    expect(statuses.filter((s) => s === 404)).toHaveLength(U.LOOKUPS_PER_SECOND);
  });
});

/* ---------- Löschen und Aufräumen ---------- */

describe('Team-Löschung und Aufräumen', () => {
  it('Löschen nur mit Recht und Grund: Datei weg, Zeile weich gelöscht, nicht mehr ausgeliefert, Listener informiert', async () => {
    await call('upload_image', 1, 'test_post', 1, b64(jpeg()));
    const token = results()[0]!.token!;
    const seen: string[] = [];
    U.onImageDeleted((t) => seen.push(t));
    await call('upload_image_delete', 1, token, 'Grund genug');
    expect(texts(1)).toContain('Keine Berechtigung');
    await call('upload_image_delete', 3, token, 'x');
    expect(texts(3)).toContain('Bitte einen Grund angeben (mind. 3 Zeichen).');
    expect(files.size).toBe(1);
    await call('upload_image_delete', 3, token, 'unangemessen');
    expect(texts(3)).toContain('Bild gelöscht.');
    expect(files.size).toBe(0);
    expect(images[0]).toMatchObject({ deleted_by: mod.accountId });
    expect(seen).toEqual([token]);
    expect(emitted.some((e) => e.target === 3 && e.name === 'upload_image_deleted' && e.args[0] === token)).toBe(true);
    expect(texts(1).some((t) => t.includes('Ein Bild von dir wurde vom Team entfernt. Grund: unangemessen'))).toBe(true);
    expect((await http.dispatchHttp({ method: 'GET', path: `/img/${token}.jpg` })).status).toBe(404);
    await call('upload_image_delete', 3, token, 'nochmal');
    expect(texts(3)).toContain('Das Bild wurde bereits gelöscht.');
  });

  it('/bildloeschen <Bild-ID> <Grund> über das Befehlsregister (Team, Recht)', async () => {
    await call('upload_image', 1, 'test_post', 1, b64(jpeg()));
    const token = results()[0]!.token!;
    const { commandHandler, commandMeta, canUse } = await import('../src/server/chat/registry');
    expect(commandMeta('/bildloeschen')).toMatchObject({ group: 'Team', right: U.UPLOAD_RIGHTS.delete });
    expect(canUse(anna.player, anna, '/bildloeschen')).toBe(false);
    expect(canUse(mod.player, mod, '/bildloeschen')).toBe(true);
    const run = commandHandler('/bildloeschen')!;
    const msg = `/bildloeschen ${token} Spam-Bild`;
    await run({ p: mod.player, c: mod, message: msg, words: msg.split(' '), check: msg.toLowerCase().split(' ') });
    expect(texts(3)).toContain(`Bild ${token} gelöscht.`);
    expect(files.size).toBe(0);
  });

  it('unbenutzte Bilder nach Ablauf entfernen, verwendete und frische behalten; verwaiste Dateien entfernen', async () => {
    await settings.setSetting(fakeDb, 'upload.cooldownSeconds', 0, 0);
    for (let i = 1; i <= 3; i++) await call('upload_image', 1, 'test_post', i, b64(jpeg()));
    const [a, b, c] = images;
    a!.created_at = new Date(Date.now() - 48 * 3_600_000);
    b!.created_at = new Date(Date.now() - 48 * 3_600_000);
    usedIds = new Set([b!.id]);
    expect(await U.cleanupUnused()).toBe(1);
    expect(a!.deleted_at).not.toBeNull();
    expect(a!.deleted_by).toBe(0);
    expect(b!.deleted_at).toBeNull();
    expect(c!.deleted_at).toBeNull();
    expect(files.has(`${a!.token}.jpg`)).toBe(false);
    // verwaiste Datei (kein Eintrag) – erst nach Karenzzeit
    const orphan = `${'Q'.repeat(32)}.jpg`;
    files.set(orphan, { data: Buffer.from('x'), mtimeMs: Date.now() });
    expect(await U.cleanupOrphanFiles()).toBe(0);
    expect(await U.cleanupOrphanFiles(Date.now() + U.ORPHAN_GRACE_MS + 1000)).toBe(1);
    expect(files.has(orphan)).toBe(false);
    expect(files.has(`${b!.token}.jpg`) && files.has(`${c!.token}.jpg`)).toBe(true);
  });
});

/* ---------- Migration und Ablage ---------- */

describe('Migration V095 und Upload-Ordner', () => {
  it('legt uploaded_image an (Token ascii_bin, eindeutig) und ergänzt die IslaPic-Spalten samt Index', async () => {
    const { UPLOAD_MIGRATIONS, UPLOAD_SOCIAL_COLUMNS } = await import('../src/server/migrations/v095-uploaded-image');
    const sql: string[] = [];
    const added: string[] = [];
    await UPLOAD_MIGRATIONS[0]!.up({
      db: { query: async () => [], execute: async (s: string) => (sql.push(s), { affectedRows: 0, insertId: 0 }) },
      allowStructural: false,
      columnExists: async () => false,
      tableExists: async () => true,
      rowCount: async () => 0,
      addColumnIfMissing: async (t: string, c: string) => (added.push(`${t}.${c}`), true),
      log: () => undefined,
    });
    expect(UPLOAD_MIGRATIONS[0]!.version).toBe(95);
    expect(sql[0]).toContain('CREATE TABLE IF NOT EXISTS `uploaded_image`');
    expect(sql[0]).toContain('CHARACTER SET ascii COLLATE ascii_bin');
    expect(sql[0]).toContain('UNIQUE KEY `uq_uploaded_image_token`');
    for (const col of ['token', 'character_id', 'account_id', 'purpose', 'bytes', 'width', 'height', 'created_at', 'deleted_at', 'deleted_by']) expect(sql[0]).toContain(`\`${col}\``);
    expect(added).toEqual(UPLOAD_SOCIAL_COLUMNS.map(([t, c]) => `${t}.${c}`));
    expect(sql.filter((s) => s.startsWith('CREATE INDEX IF NOT EXISTS'))).toHaveLength(2);
  });

  it('Ordner: Convar islandv_upload_dir, sonst Ressource islandv_uploads/img, sonst keiner', () => {
    expect(U.resolveUploadDir((n, fb) => (n === 'islandv_upload_dir' ? '/srv/uploads' : fb), () => '/res/islandv_uploads')).toBe('/srv/uploads');
    expect(U.resolveUploadDir((_n, fb) => fb, () => '/res/islandv_uploads')?.replace(/\\/g, '/')).toBe('/res/islandv_uploads/img');
    expect(U.resolveUploadDir((_n, fb) => fb, () => null)).toBeNull();
  });

  it('Datei-Ablage nimmt nur Dateinamen aus Token und Endung an', async () => {
    const s = U.fsStore('/nirgendwo');
    await expect(s.write('../../server.cfg', Buffer.from('x'))).rejects.toThrow('Ungültiger Dateiname');
    await expect(s.read('a.svg')).rejects.toThrow('Ungültiger Dateiname');
  });
});
