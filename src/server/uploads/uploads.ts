import { mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { characterOf, characters, type Character } from '../character/character';
import { rpLabel } from '../character/lookup';
import { logAdmin } from '../admin/log';
import { command } from '../chat/registry';
import { db, type SqlParam } from '../core/db';
import { onClient } from '../core/events';
import { registerHttpRoute, type HttpReply, type HttpRequest } from '../core/http';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { scaledSetting, SECONDS_MS } from '../core/tuning';
import { Cooldown } from '../laptop/social-core';
import { dayKey, isDue } from '../ops/schedule';
import { arg, cleanText } from '../../shared/validation';
import { decodeImageData, IMAGE_MIME, isImageFormat, isToken, newToken, publicImageBase, STORED_FILE_RE, storedFileName, tokenFromPath, validateImage, type ImageFormat } from './image-core';

/**
 * Bild-Upload vom eigenen PC (Betreiberwunsch 14.12.2026 „mach das man bilder von seinem PC hochladen kann“,
 * docs/specs/UPLOAD-bilder.md, Migration V095).
 *
 * Ablauf: NUI wählt ein Bild (Dateidialog oder Strg+V), verkleinert und kodiert es per Canvas neu → NUI-Callback →
 * Client → TriggerLatentServerEvent (gedrosselt) → `upload_image(Zweck, Anfrage-ID, Base64)`. Der Server prüft Größe,
 * Magic Bytes, Abmessungen, entfernt Metadaten (image-core.ts), prüft Abstand, Tageskontingent und Gesamtspeicher,
 * speichert die Datei unter einem zufälligen Token im Upload-Ordner und die Metadaten in `uploaded_image`.
 * Ausgeliefert wird über den HTTP-Endpunkt der Ressource (core/http.ts): /<ressource>/img/<token>.jpg – nur bekannte,
 * nicht gelöschte Tokens, Content-Type aus dem gespeicherten Format, nosniff.
 *
 * Zwecke (z. B. IslaPic-Beitrag/-Profilbild) meldet das nutzende System mit registerUploadPurpose an: es entscheidet,
 * wer hochladen darf, und meldet beim Aufräumen, welche Bilder noch verwendet werden. Unbenutzte Bilder werden nach
 * `upload.unusedHours` gelöscht, verwaiste Dateien (ohne gültigen DB-Eintrag) nachts entfernt.
 *
 * Moderation: Team (Recht `bilder.delete`) löscht per /bildloeschen <Bild-ID> <Grund> oder in der App; die Datei wird
 * entfernt, die Zeile bleibt (deleted_at/deleted_by), Admin-Log Typ „Bild“.
 *
 * FXServer-Sandbox (BUG-148, docs.fivem.net/docs/developers/sandbox): Schreiben ist nur im eigenen Ressourcenordner
 * oder – mit `add_filesystem_permission islandv write <ressource>` – in einem anderen Ressourcenordner erlaubt; außerhalb
 * von Ressourcen (z. B. neben den Backups) ist es grundsätzlich gesperrt. Der eigene Ordner von islandv wird bei jedem
 * Update ersetzt. Standard-Ablage ist deshalb die reine Daten-Ressource `islandv_uploads` (Unterordner img), siehe Spec §5.
 */
const log = createLogger('uploads');
const HEADER = 'Bilder';

export const UPLOAD_RIGHTS = defineRights('Bilder', {
  delete: { label: '/bildloeschen – hochgeladene Bilder löschen (Datei wird entfernt, mit Grund)', minRank: 3 },
});

const CAT = 'Bilder-Upload';
const S_ENABLED = defineSetting({ key: 'upload.enabled', label: 'Bild-Upload vom PC erlaubt', category: CAT, type: 'bool', default: true });
const S_MAX_KB = defineSetting({ key: 'upload.maxKb', label: 'Höchstgröße je Bild nach Verkleinerung (KB)', category: CAT, type: 'int', default: 1024, min: 100, max: 3072 });
const S_MAX_EDGE = defineSetting({ key: 'upload.maxEdge', label: 'Längste Bildkante (Pixel)', category: CAT, hint: 'die App verkleinert auf höchstens 1280', type: 'int', default: 2048, min: 256, max: 4096 });
const S_PER_DAY = defineSetting({ key: 'upload.perDay', label: 'Uploads je Charakter in 24 Stunden (max.)', category: CAT, hint: 'gelöschte zählen mit', type: 'int', default: 20, min: 1, max: 500 });
const S_TOTAL_MB = defineSetting({ key: 'upload.totalMb', label: 'Speicher für alle Bilder zusammen (MB)', category: CAT, hint: 'darüber sind keine Uploads mehr möglich', type: 'int', default: 5120, min: 100, max: 1_000_000 });
const S_UNUSED_HOURS = defineSetting({ key: 'upload.unusedHours', label: 'Unbenutzte Bilder löschen nach (Stunden)', category: CAT, hint: 'hochgeladen, aber nie in Beitrag/Profil verwendet', type: 'int', default: 24, min: 1, max: 720 });
const S_CLEAN_HOUR = defineSetting({ key: 'upload.cleanupHour', label: 'Nächtliches Aufräumen um (Uhr)', category: CAT, type: 'int', default: 4, min: 0, max: 23 });
const cooldownMs = scaledSetting('upload.cooldownSeconds', 'Abstand zwischen zwei Uploads je Charakter', CAT, SECONDS_MS, 20_000, { min: 0, max: 3_600 }, '0 = ohne Abstand');

/** Obergrenze der Base64-Länge im Event (größte einstellbare Bildgröße + Metadaten-Spielraum + data:-Präfix) */
export const MAX_UPLOAD_CHARS = Math.ceil(((3072 + 512) * 1024 * 4) / 3) + 64;
/** Rohdaten dürfen die Grenze vor dem Entfernen der Metadaten um so viel überschreiten */
const METADATA_SLACK = 256 * 1024;
/** Zweck-Schlüssel */
const PURPOSE_RE = /^[a-z][a-z0-9_]{1,31}$/;

/* ---------- Zwecke ---------- */

export interface UploadPurpose {
  /** Darf der Charakter jetzt für diesen Zweck hochladen? Fehlertext oder null */
  canUpload(p: IvPlayer, c: Character): Promise<string | null> | string | null;
  /** Welche dieser Bild-IDs werden noch verwendet? (Aufräumen unbenutzter Bilder) */
  usedIds(ids: number[]): Promise<Set<number>>;
}
const purposes = new Map<string, UploadPurpose>();
export function registerUploadPurpose(key: string, purpose: UploadPurpose): void {
  if (!PURPOSE_RE.test(key)) throw new Error(`Ungültiger Upload-Zweck: ${key}`);
  if (purposes.has(key)) throw new Error(`Upload-Zweck ${key} ist bereits registriert`);
  purposes.set(key, purpose);
}

/* ---------- Ablage (Dateisystem, austauschbar für Tests) ---------- */

export interface ImageStore {
  readonly location: string;
  write(name: string, data: Buffer): Promise<void>;
  read(name: string): Promise<Buffer>;
  remove(name: string): Promise<void>;
  list(): Promise<{ name: string; mtimeMs: number }[]>;
  /** Ordner anlegen und Schreib-/Löschrecht prüfen */
  probe(): Promise<void>;
}

/** Datei-Ablage in einem Ordner; Namen kommen ausschließlich vom Server (Token + Endung) */
export function fsStore(dir: string): ImageStore {
  const path = (name: string) => {
    if (!STORED_FILE_RE.test(name) && name !== '.probe') throw new Error('Ungültiger Dateiname');
    return join(dir, name);
  };
  return {
    location: dir,
    async write(name, data) {
      await writeFile(path(name), data, { flag: 'wx' });
    },
    async read(name) {
      return readFile(path(name));
    },
    async remove(name) {
      try {
        await unlink(path(name));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
    },
    async list() {
      const out: { name: string; mtimeMs: number }[] = [];
      for (const name of await readdir(dir)) {
        if (!STORED_FILE_RE.test(name)) continue;
        try {
          out.push({ name, mtimeMs: (await stat(join(dir, name))).mtimeMs });
        } catch {
          // inzwischen gelöscht
        }
      }
      return out;
    },
    async probe() {
      await mkdir(dir, { recursive: true });
      await writeFile(path('.probe'), 'ok');
      await unlink(path('.probe'));
    },
  };
}

/**
 * Upload-Ordner: Convar `islandv_upload_dir`, sonst Ordner „img“ der Daten-Ressource `islandv_uploads`.
 * null = weder gesetzt noch Ressource vorhanden.
 */
export function resolveUploadDir(get: (n: string, fb: string) => string, resourcePath: (r: string) => string | null | undefined): string | null {
  const configured = get('islandv_upload_dir', '').trim();
  if (configured) return configured;
  let rp: string | null | undefined = null;
  try {
    rp = resourcePath('islandv_uploads');
  } catch {
    rp = null;
  }
  return typeof rp === 'string' && rp.trim() ? join(rp, 'img') : null;
}

let store: ImageStore | null = null;
let storeOk = false;
let storeProblem = 'Bild-Upload ist auf diesem Server nicht eingerichtet.';

/** Für Tests: Ablage direkt setzen (ok = Prüfung bestanden) */
export function setImageStore(s: ImageStore | null, ok = s !== null): void {
  store = s;
  storeOk = ok;
}

const convar = (n: string, fb: string): string => {
  const g = globalThis as { GetConvar?: (n: string, fb: string) => string };
  return typeof g.GetConvar === 'function' ? g.GetConvar(n, fb) : fb;
};
const resourceName = (): string => {
  const g = globalThis as { GetCurrentResourceName?: () => string };
  return typeof g.GetCurrentResourceName === 'function' ? g.GetCurrentResourceName() : 'islandv';
};

/** https-Basis der Bild-URLs oder null (dann sind Uploads aus, siehe publicImageBase) – bei jedem Aufruf neu gelesen */
export function imageBaseUrl(): string | null {
  return publicImageBase(convar('islandv_upload_public_url', ''), convar('web_baseUrl', ''), resourceName());
}

/** Warum gerade kein Upload möglich ist (null = möglich) */
export function uploadUnavailable(): string | null {
  if (!S_ENABLED.get()) return 'Der Bild-Upload ist zurzeit abgeschaltet.';
  if (!store || !storeOk) return storeProblem;
  if (!imageBaseUrl()) return 'Bild-Upload ist auf diesem Server nicht eingerichtet (keine https-Adresse).';
  return null;
}

/** Angaben für die Oberfläche (App) */
export function uploadClientInfo(): { enabled: boolean; reason: string; maxKb: number; maxEdge: number; base: string } {
  const reason = uploadUnavailable();
  return { enabled: reason === null, reason: reason ?? '', maxKb: S_MAX_KB.get(), maxEdge: Math.min(1280, S_MAX_EDGE.get()), base: imageBaseUrl() ?? '' };
}

/** Öffentliche URL eines Tokens (oder '' ohne https-Basis) */
export function imageUrl(token: string): string {
  const base = imageBaseUrl();
  return base && isToken(token) ? `${base}${token}.jpg` : '';
}

/* ---------- Upload ---------- */

const cooldown = new Cooldown();

export type UploadResult = { error: string } | { token: string; url: string; width: number; height: number };

/** Ein Bild speichern (alle Prüfungen serverseitig). Abstand wird vor dem ersten await reserviert. */
export async function saveUpload(p: IvPlayer, c: Character, purposeKey: string, raw: string): Promise<UploadResult> {
  const unavailable = uploadUnavailable();
  if (unavailable) return { error: unavailable };
  const purpose = purposes.get(purposeKey);
  if (!purpose) return { error: 'Unbekannter Upload.' };
  const maxBytes = S_MAX_KB.get() * 1024;
  if (raw.length > Math.ceil(((maxBytes + METADATA_SLACK) * 4) / 3) + 64) return { error: `Das Bild ist zu groß (höchstens ${S_MAX_KB.get()} KB).` };
  const cid = c.characterId;
  const wait = cooldown.left(cid, cooldownMs());
  if (wait > 0) return { error: `Bitte warte noch ${wait} Sekunden bis zum nächsten Upload.` };
  const restore = cooldown.reserve(cid, cooldownMs());
  const fail = (error: string): UploadResult => {
    restore();
    return { error };
  };
  try {
    const decoded = decodeImageData(raw);
    if (!decoded) return fail('Die Bilddaten sind ungültig.');
    const img = validateImage(decoded, { maxBytes, maxEdge: S_MAX_EDGE.get() });
    if (typeof img === 'string') return fail(img);
    const denied = await purpose.canUpload(p, c);
    if (denied) return fail(denied);
    const [q] = await db().query(
      'SELECT (SELECT COUNT(*) FROM `uploaded_image` WHERE `character_id` = ? AND `created_at` > DATE_SUB(NOW(), INTERVAL 1 DAY)) AS `today`, (SELECT COALESCE(SUM(`bytes`), 0) FROM `uploaded_image` WHERE `deleted_at` IS NULL) AS `total`',
      [cid],
    );
    const perDay = S_PER_DAY.get();
    if (Number(q?.today ?? 0) >= perDay) return fail(`Du hast in den letzten 24 Stunden schon ${perDay} Bilder hochgeladen.`);
    if (Number(q?.total ?? 0) + img.data.length > S_TOTAL_MB.get() * 1024 * 1024) {
      log.warn(`Upload-Speicher voll (upload.totalMb = ${S_TOTAL_MB.get()} MB) – Upload von Charakter ${cid} abgelehnt`);
      return fail('Der Bildspeicher des Servers ist voll. Bitte melde dich beim Team.');
    }
    const token = newToken();
    const name = storedFileName(token, img.format);
    const s = store!;
    await s.write(name, img.data);
    try {
      await db().execute(
        'INSERT INTO `uploaded_image` (`token`, `character_id`, `account_id`, `purpose`, `format`, `bytes`, `width`, `height`, `created_at`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())',
        [token, cid, c.accountId, purposeKey, img.format, img.data.length, img.width, img.height],
      );
    } catch (e) {
      await s.remove(name).catch(() => undefined);
      throw e;
    }
    log.info(`Bild ${token} (${purposeKey}, ${img.width}×${img.height}, ${Math.ceil(img.data.length / 1024)} KB) von Charakter ${cid} gespeichert`);
    return { token, url: imageUrl(token), width: img.width, height: img.height };
  } catch (e) {
    restore();
    throw e;
  }
}

/**
 * Eigenes, nicht gelöschtes Bild eines Zwecks → ID. Damit kann niemand fremde Bilder in eigene Beiträge/Profile
 * einsetzen. Fehlertext, wenn nicht gefunden.
 */
export async function resolveOwnImage(c: Character, purposeKey: string, token: string): Promise<{ id: number } | { error: string }> {
  if (!isToken(token)) return { error: 'Das Bild wurde nicht gefunden – bitte erneut hochladen.' };
  const [r] = await db().query('SELECT `id` FROM `uploaded_image` WHERE `token` = ? AND `character_id` = ? AND `purpose` = ? AND `deleted_at` IS NULL LIMIT 1', [token, c.characterId, purposeKey]);
  return r ? { id: Number(r.id) } : { error: 'Das Bild wurde nicht gefunden – bitte erneut hochladen.' };
}

/* ---------- Auslieferung ---------- */

/** gültige Tokens im Speicher (spart DB-Abfragen bei häufig angezeigten Bildern), begrenzt */
const known = new Map<string, ImageFormat>();
const KNOWN_MAX = 2_000;
/** DB-Abfragen für unbekannte Tokens je Sekunde (Schutz vor Raten/Flut am öffentlichen Port) */
export const LOOKUPS_PER_SECOND = 50;
let lookupWindow = { second: 0, count: 0 };

/** Cache-Dauer im Browser (privat – keine geteilten Caches, damit Löschungen schnell greifen) */
export const IMAGE_CACHE_SECONDS = 86_400;

export async function serveImage(req: HttpRequest, now = Date.now()): Promise<HttpReply> {
  const notFound: HttpReply = { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, body: 'Not Found' };
  const token = tokenFromPath(req.path);
  if (!token || !store || !storeOk) return notFound;
  let format = known.get(token);
  if (!format) {
    const second = Math.floor(now / 1000);
    if (lookupWindow.second !== second) lookupWindow = { second, count: 0 };
    if (++lookupWindow.count > LOOKUPS_PER_SECOND) return { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '1' }, body: 'Busy' };
    const [r] = await db().query('SELECT `format` FROM `uploaded_image` WHERE `token` = ? AND `deleted_at` IS NULL LIMIT 1', [token]);
    if (!r || !isImageFormat(r.format)) return notFound;
    format = r.format;
    if (known.size >= KNOWN_MAX) known.delete(known.keys().next().value!);
    known.set(token, format);
  }
  let body: Buffer;
  try {
    body = await store.read(storedFileName(token, format));
  } catch {
    known.delete(token);
    return notFound;
  }
  return {
    status: 200,
    headers: {
      'Content-Type': IMAGE_MIME[format],
      'Cache-Control': `private, max-age=${IMAGE_CACHE_SECONDS}`,
      'Content-Disposition': 'inline',
    },
    body,
  };
}

/* ---------- Löschen (Team) ---------- */

type DeleteListener = (token: string) => void;
const deleteListeners: DeleteListener[] = [];
/** Systeme, die Bilder anzeigen, können auf Löschungen reagieren */
export function onImageDeleted(fn: DeleteListener): void {
  deleteListeners.push(fn);
}

/** Datei und Zuordnung entfernen; Zeile bleibt mit deleted_at/deleted_by (0 = automatisch) */
async function removeImage(id: number, token: string, format: ImageFormat, deletedBy: number): Promise<boolean> {
  const res = await db().execute('UPDATE `uploaded_image` SET `deleted_at` = NOW(), `deleted_by` = ? WHERE `id` = ? AND `deleted_at` IS NULL', [deletedBy, id]);
  if (res.affectedRows === 0) return false;
  known.delete(token);
  try {
    await store?.remove(storedFileName(token, format));
  } catch (e) {
    // Datei bleibt liegen → das nächtliche Aufräumen entfernt sie (kein gültiger Eintrag mehr)
    log.error(`Bilddatei ${token} konnte nicht gelöscht werden`, e);
  }
  for (const fn of deleteListeners) {
    try {
      fn(token);
    } catch (e) {
      log.error('Listener nach Bildlöschung fehlgeschlagen', e);
    }
  }
  return true;
}

/** Bild durch das Team löschen (Recht bilder.delete, Grund Pflicht) */
export async function deleteImageByTeam(p: IvPlayer, c: Character, tokenRaw: string, reasonRaw: string): Promise<string | null> {
  if (!can(p, UPLOAD_RIGHTS.delete)) return 'Keine Berechtigung';
  const token = String(tokenRaw ?? '').trim();
  if (!isToken(token)) return 'Ungültige Bild-ID.';
  const reason = cleanText(reasonRaw, 255);
  if (reason.length < 3) return 'Bitte einen Grund angeben (mind. 3 Zeichen).';
  const [r] = await db().query('SELECT `id`, `character_id`, `account_id`, `purpose`, `format`, `deleted_at` FROM `uploaded_image` WHERE `token` = ? LIMIT 1', [token]);
  if (!r) return 'Bild nicht gefunden.';
  if (r.deleted_at !== null && r.deleted_at !== undefined) return 'Das Bild wurde bereits gelöscht.';
  if (!isImageFormat(r.format)) return 'Bild nicht gefunden.';
  if (!(await removeImage(Number(r.id), token, r.format, p.accountId ?? 0))) return 'Das Bild wurde bereits gelöscht.';
  logAdmin(p, 'Bild', `${rpLabel(c)} hat das Bild ${token} (${String(r.purpose)}) gelöscht. Grund: ${reason}`, false, { targetAccount: Number(r.account_id), before: token });
  for (const t of characters.values()) {
    if (t.loaded && t.characterId === Number(r.character_id)) notify(t.player, 'orange', HEADER, `Ein Bild von dir wurde vom Team entfernt. Grund: ${reason}`, 20);
  }
  return null;
}

/* ---------- Aufräumen ---------- */

const BATCH = 500;
/** Dateien ohne gültigen Eintrag erst nach dieser Zeit löschen (Upload zwischen Datei und DB-Eintrag) */
export const ORPHAN_GRACE_MS = 60 * 60_000;

/** Unbenutzte Bilder (älter als upload.unusedHours, von keinem Zweck verwendet) löschen; liefert die Anzahl */
export async function cleanupUnused(): Promise<number> {
  let removed = 0;
  let lastId = 0;
  for (;;) {
    const rows = await db().query(
      'SELECT `id`, `token`, `purpose`, `format` FROM `uploaded_image` WHERE `deleted_at` IS NULL AND `id` > ? AND `created_at` < DATE_SUB(NOW(), INTERVAL ? HOUR) ORDER BY `id` LIMIT ?',
      [lastId, S_UNUSED_HOURS.get(), BATCH],
    );
    if (!rows.length) break;
    lastId = Number(rows[rows.length - 1]!.id);
    const byPurpose = new Map<string, typeof rows>();
    for (const r of rows) byPurpose.set(String(r.purpose), [...(byPurpose.get(String(r.purpose)) ?? []), r]);
    for (const [key, list] of byPurpose) {
      const purpose = purposes.get(key);
      // Unbekannter Zweck (System entfernt/umbenannt): nichts löschen – lieber Speicher als Datenverlust
      if (!purpose) continue;
      const used = await purpose.usedIds(list.map((r) => Number(r.id)));
      for (const r of list) {
        if (used.has(Number(r.id)) || !isImageFormat(r.format) || !isToken(r.token)) continue;
        if (await removeImage(Number(r.id), String(r.token), r.format, 0)) removed++;
      }
    }
    if (rows.length < BATCH) break;
  }
  return removed;
}

/** Dateien im Upload-Ordner ohne gültigen (nicht gelöschten) Eintrag entfernen; liefert die Anzahl */
export async function cleanupOrphanFiles(now = Date.now()): Promise<number> {
  if (!store || !storeOk) return 0;
  const files = (await store.list()).filter((f) => now - f.mtimeMs > ORPHAN_GRACE_MS);
  let removed = 0;
  for (let i = 0; i < files.length; i += BATCH) {
    const chunk = files.slice(i, i + BATCH).map((f) => ({ ...f, m: STORED_FILE_RE.exec(f.name) }));
    const tokens = chunk.map((f) => f.m?.[1]).filter((t): t is string => !!t);
    if (!tokens.length) continue;
    const rows = await db().query(`SELECT \`token\`, \`format\` FROM \`uploaded_image\` WHERE \`deleted_at\` IS NULL AND \`token\` IN (${tokens.map(() => '?').join(', ')})`, tokens as SqlParam[]);
    const valid = new Set(rows.filter((r) => isImageFormat(r.format)).map((r) => storedFileName(String(r.token), r.format as ImageFormat)));
    for (const f of chunk) {
      if (!f.m || valid.has(f.name)) continue;
      await store.remove(f.name);
      removed++;
    }
  }
  return removed;
}

let lastCleanupDay: string | null = null;
async function cleanupTick(now = new Date()): Promise<void> {
  if (!isDue(now, S_CLEAN_HOUR.get(), 0, lastCleanupDay)) return;
  lastCleanupDay = dayKey(now);
  const unused = await cleanupUnused();
  const orphans = await cleanupOrphanFiles();
  if (unused || orphans) log.info(`Bild-Aufräumen: ${unused} unbenutzte Bilder und ${orphans} verwaiste Dateien entfernt`);
}

/** Nur für Tests */
export function resetUploadState(): void {
  cooldown.clear();
  known.clear();
  lookupWindow = { second: 0, count: 0 };
  lastCleanupDay = null;
}

/* ---------- Registrierung ---------- */

async function initStore(): Promise<void> {
  const g = globalThis as { GetResourcePath?: (r: string) => string };
  const dir = resolveUploadDir(convar, (r) => (typeof g.GetResourcePath === 'function' ? g.GetResourcePath(r) : null));
  if (!dir) {
    storeProblem = 'Bild-Upload ist auf diesem Server nicht eingerichtet.';
    log.warn('Bild-Upload aus: weder Convar islandv_upload_dir gesetzt noch Ressource islandv_uploads vorhanden (docs/specs/UPLOAD-bilder.md §5)');
    return;
  }
  const s = fsStore(dir);
  try {
    await s.probe();
    setImageStore(s, true);
    log.info(`Bild-Upload: Ablage ${dir}${imageBaseUrl() ? '' : ' – noch keine https-Adresse (web_baseUrl/islandv_upload_public_url), Uploads bis dahin aus'}`);
  } catch (e) {
    setImageStore(s, false);
    storeProblem = 'Bild-Upload ist auf diesem Server nicht eingerichtet.';
    const denied = /permission|ERR_ACCESS_DENIED|EACCES|EPERM/i.test(`${(e as Error)?.message ?? ''} ${(e as NodeJS.ErrnoException)?.code ?? ''}`);
    log.error(
      denied
        ? `Bild-Upload aus: FXServer erlaubt das Schreiben nach ${dir} nicht (server.cfg: add_filesystem_permission islandv write islandv_uploads; Ordner muss in einer Ressource liegen)`
        : `Bild-Upload aus: Ablage ${dir} nicht beschreibbar`,
      e,
    );
  }
}

export function registerUploads(): void {
  initStore().catch((e: unknown) => log.error('Bild-Upload: Ablage konnte nicht geprüft werden', e));
  registerHttpRoute('/img/', (req) => serveImage(req));

  onClient(
    'upload_image',
    [arg.str(32, 2), arg.int(1, 2_147_483_647), arg.str(MAX_UPLOAD_CHARS, 1)] as const,
    async (p, purpose, requestId, data) => {
      const c = characterOf(p);
      if (!c) return;
      const reply = (payload: unknown) => p.triggerEvent('upload_image_result', requestId, JSON.stringify(payload));
      try {
        const res = await saveUpload(p, c, purpose, data);
        reply('error' in res ? { ok: false, error: res.error } : { ok: true, token: res.token, url: res.url });
      } catch (e) {
        log.error('Bild-Upload fehlgeschlagen', e);
        reply({ ok: false, error: 'Der Upload ist fehlgeschlagen. Bitte später erneut versuchen.' });
      }
    },
    // ein Upload kostet ein Viertel des Event-Kontingents; Abstand/Kontingent je Charakter regeln die Einstellungen
    { cost: 10 },
  );

  onClient(
    'upload_image_delete',
    [arg.str(40, 1), arg.str(510)] as const,
    async (p, token, reason) => {
      const c = characterOf(p);
      if (!c) return;
      const err = await deleteImageByTeam(p, c, token, reason);
      if (err) return notify(p, 'red', HEADER, err);
      notify(p, 'green', HEADER, 'Bild gelöscht.');
      p.triggerEvent('upload_image_deleted', token.trim());
    },
    { cost: 3 },
  );

  command(
    '/bildloeschen',
    async ({ p, c, words }) => {
      if (words.length < 3) return notify(p, 'red', HEADER, 'Benutzung: /bildloeschen <Bild-ID> <Grund>');
      const err = await deleteImageByTeam(p, c, words[1]!, words.slice(2).join(' '));
      if (err) return notify(p, 'red', HEADER, err);
      notify(p, 'green', HEADER, `Bild ${words[1]!} gelöscht.`);
    },
    { group: 'Team', usage: '/bildloeschen <Bild-ID> <Grund>', right: UPLOAD_RIGHTS.delete, desc: 'hochgeladenes Bild löschen (Datei wird entfernt, Admin-Log)' },
  );

  every('upload-cleanup', 5 * 60_000, () => cleanupTick());
}
