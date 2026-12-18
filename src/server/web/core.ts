import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { extname, normalize, sep } from 'node:path';
import type { Queryable } from '../core/db';

/**
 * WEBSITE 17.12.2026 (ADR-048): reine Hilfsfunktionen des Website-Backends (ohne Netzwerk/Datenbank, testbar).
 * Das Backend ist ein eigener Node-Prozess wie der Discord-Bot (dist/web.js), nicht im FXServer geladen.
 */

export interface WebConfig {
  host: string;
  port: number;
  /** öffentliche Basis-URL ohne / am Ende (Redirect-URI des Discord-Logins = publicUrl + /auth/callback) */
  publicUrl: string;
  /** Ordner mit dem gebauten Frontend (web/dist) */
  staticRoot: string;
  /** FXServer-Basis-URL für Spielerzahl (dynamic.json) */
  fivemUrl: string;
  /** „Jetzt spielen“: fivem://connect/… oder cfx.re/join/… (leer = Button aus) */
  connectUrl: string;
  discordInvite: string;
  discordClientId: string;
  discordClientSecret: string;
  /** Feiertags-Design: auto (nach Datum), aus, oder fest halloween / weihnachten / ostern (zum Testen) */
  season: SeasonMode;
  /** ACP: gemeinsames Geheimnis mit dem Spielserver (islandv_acp_secret, ≥ 32 Zeichen; leer = ACP aus) */
  acpSecret: string;
  /** Name der Spielserver-Ressource für die ACP-Brücke (/<ressource>/acp/…) */
  gameResource: string;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
/**
 * WEBHOST 18.12.2026: Adresse des Besuchers für das Ratenlimit. Hinter dem Reverse-Proxy (Caddy auf demselben Server)
 * kommt jede Verbindung von 127.0.0.1, die echte Adresse steht in X-Forwarded-For. Der Kopf wird nur von einer
 * Loopback-Verbindung angenommen, und nur der letzte Eintrag zählt: Den hängt der Proxy selbst an, alles davor kann
 * der Besucher vorgeben. Direkt aus dem Internet gesetzte Köpfe wirken daher nicht.
 */
export function clientIp(remote: string | undefined, forwarded: string | string[] | undefined): string {
  const peer = remote ?? '?';
  if (!LOOPBACK.has(peer) || forwarded === undefined) return peer;
  const parts = (Array.isArray(forwarded) ? forwarded.join(',') : forwarded).split(',').map((s) => s.trim()).filter(Boolean);
  const last = parts[parts.length - 1];
  return last && /^[0-9a-f:.]{2,45}$/i.test(last) ? last : peer;
}

export type Season = 'halloween' | 'weihnachten' | 'ostern';
export type SeasonMode = 'auto' | 'aus' | Season;
const SEASON_MODES: readonly SeasonMode[] = ['auto', 'aus', 'halloween', 'weihnachten', 'ostern'];

const str = (get: (k: string, d: string) => string, k: string, d = '') => get(k, d).trim();

export function loadWebConfig(get: (k: string, d: string) => string, staticDefault: string): WebConfig {
  const port = Number(str(get, 'islandv_web_port', '8090'));
  return {
    host: str(get, 'islandv_web_host', '127.0.0.1') || '127.0.0.1',
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 8090,
    publicUrl: (str(get, 'islandv_web_public_url') || `http://localhost:${Number.isInteger(port) ? port : 8090}`).replace(/\/+$/, ''),
    staticRoot: str(get, 'islandv_web_root') || staticDefault,
    fivemUrl: (str(get, 'islandv_web_fivem_url') || 'http://127.0.0.1:30120').replace(/\/+$/, ''),
    connectUrl: str(get, 'islandv_web_connect'),
    discordInvite: str(get, 'islandv_web_discord_invite'),
    discordClientId: str(get, 'islandv_discord_client_id'),
    discordClientSecret: str(get, 'islandv_discord_client_secret'),
    acpSecret: str(get, 'islandv_acp_secret'),
    gameResource: /^[a-z0-9_-]{1,64}$/i.test(str(get, 'islandv_web_resource', 'islandv')) ? str(get, 'islandv_web_resource', 'islandv') : 'islandv',
    season: SEASON_MODES.find((m) => m === str(get, 'islandv_web_season', 'auto').toLowerCase()) ?? 'auto',
  };
}

/** Ostersonntag (gregorianisch, Anonymer Algorithmus nach Meeus/Jones/Butcher) als [Monat 1–12, Tag] */
export function easterSunday(y: number): [number, number] {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return [month, ((h + l - 7 * m + 114) % 31) + 1];
}

/**
 * Feiertags-Design nach deutschem Kalenderdatum (Europe/Berlin):
 * Halloween 20.10.–01.11., Weihnachten 01.12.–26.12., Ostern Palmsonntag bis Ostermontag.
 */
export function seasonFor(now: Date, mode: SeasonMode = 'auto'): Season | null {
  if (mode === 'aus') return null;
  if (mode !== 'auto') return mode;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: 'numeric', day: 'numeric' })
    .formatToParts(now).map((x) => [x.type, Number(x.value)]));
  const y = p.year, m = p.month, d = p.day;
  if ((m === 10 && d >= 20) || (m === 11 && d === 1)) return 'halloween';
  if (m === 12 && d <= 26) return 'weihnachten';
  const [em, ed] = easterSunday(y);
  const day = Date.UTC(y, m - 1, d), easter = Date.UTC(y, em - 1, ed), DAY = 86_400_000;
  if (day >= easter - 7 * DAY && day <= easter + DAY) return 'ostern';
  return null;
}

export const discordLoginConfigured = (c: WebConfig): boolean => /^\d{17,20}$/.test(c.discordClientId) && c.discordClientSecret.length >= 16;

/** Nur sichere Ziele für Links auf der Seite (kein javascript: o. ä.) */
export function safeLink(url: string, schemes: readonly string[] = ['https:', 'fivem:']): string {
  try {
    return schemes.includes(new URL(url).protocol) ? url : '';
  } catch {
    return '';
  }
}

export function parseCookies(header: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    try {
      out.set(k, decodeURIComponent(v));
    } catch {
      /* kaputter Cookie wird ignoriert */
    }
  }
  return out;
}

export interface CookieOpts {
  maxAge: number;
  secure: boolean;
  path?: string;
}
export const cookie = (name: string, value: string, o: CookieOpts): string =>
  `${name}=${encodeURIComponent(value)}; Path=${o.path ?? '/'}; Max-Age=${Math.max(0, Math.floor(o.maxAge))}; HttpOnly; SameSite=Lax${o.secure ? '; Secure' : ''}`;

export const randomToken = (): string => randomBytes(32).toString('base64url');

export function sameToken(a: string, b: string): boolean {
  const x = createHash('sha256').update(a).digest();
  const y = createHash('sha256').update(b).digest();
  return a.length > 0 && b.length > 0 && timingSafeEqual(x, y);
}

/** Pfad im Frontend-Ordner oder null (kein Ausbruch per ../, keine versteckten Dateien) */
export function staticPath(root: string, urlPath: string): string | null {
  let p: string;
  try {
    p = decodeURIComponent(urlPath.split('?')[0]!);
  } catch {
    return null;
  }
  if (p.includes('\0') || p.split('/').some((s) => s.startsWith('.'))) return null;
  const full = normalize(root + sep + p.replace(/^\/+/, ''));
  const base = normalize(root + sep);
  return full.startsWith(base) ? full : null;
}

export const MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};
export const mimeOf = (file: string): string => MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';

/** Sicherheits-Header für jede Antwort */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: https://cdn.discordapp.com; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

// ---------- Sitzungen ----------

export interface WebSession {
  accountId: number;
  discordId: string;
  discordName: string;
  avatar: string | null;
  expires: number;
}

/**
 * Website-Sitzungen. Gespeichert wird nur der SHA-256 des Cookie-Werts.
 * WEBSESSION 17.12.2026 (Betreiber: „eingeloggt bleiben, bis man sich abmeldet“): mit Datenbank (V122 `web_session`)
 * überstehen Sitzungen Neustarts; der Speicher ist nur Zwischenspeicher. Gültig bleibt eine Sitzung, solange sie
 * innerhalb von ttlMs (400 Tage, Höchstdauer eines Cookies in Browsern) wieder benutzt wird – also praktisch bis zum Abmelden.
 * Ohne DB oder ohne Tabelle (Migration noch nicht gelaufen) läuft alles nur im Speicher weiter.
 */
export interface SessionLog {
  warn(msg: string): void;
}
export class SessionStore {
  private readonly map = new Map<string, WebSession>();
  /** wann „zuletzt gesehen“ zuletzt in die DB geschrieben wurde */
  private readonly touched = new Map<string, number>();
  private dbOk: boolean;
  constructor(
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
    private readonly q: Queryable | null = null,
    private readonly log: SessionLog | null = null,
  ) {
    this.dbOk = q !== null;
  }
  private static key(token: string): string {
    return createHash('sha256').update(token).digest('base64url');
  }
  private dbFailed(e: unknown): void {
    const code = (e as { code?: string })?.code;
    if (code === 'ER_NO_SUCH_TABLE') {
      this.dbOk = false;
      this.log?.warn('Tabelle web_session fehlt (Migration V122 läuft beim nächsten FXServer-Start) – Sitzungen nur im Speicher');
    } else this.log?.warn(`Sitzungen: DB-Fehler (${code ?? (e as Error)?.message ?? e})`);
  }
  async create(s: Omit<WebSession, 'expires'>): Promise<string> {
    const token = randomToken();
    const k = SessionStore.key(token);
    this.map.set(k, { ...s, expires: this.now() + this.ttlMs });
    this.touched.set(k, this.now());
    if (this.q && this.dbOk) {
      await this.q
        .execute('INSERT INTO `web_session` (`token_hash`, `account_id`, `discord_id`, `discord_name`, `avatar`) VALUES (?, ?, ?, ?, ?)', [k, s.accountId, s.discordId, s.discordName.slice(0, 64), s.avatar ? s.avatar.slice(0, 255) : null])
        .catch((e: unknown) => this.dbFailed(e));
    }
    return token;
  }
  async get(token: string | undefined): Promise<WebSession | null> {
    if (!token) return null;
    const k = SessionStore.key(token);
    const t = this.now();
    let s = this.map.get(k);
    if (!s && this.q && this.dbOk) {
      try {
        const rows = await this.q.query<{ account_id: number; discord_id: string; discord_name: string; avatar: string | null; last_seen: Date | string }>(
          'SELECT `account_id`, `discord_id`, `discord_name`, `avatar`, `last_seen` FROM `web_session` WHERE `token_hash` = ? LIMIT 1',
          [k],
        );
        const r = rows[0];
        if (r) {
          s = { accountId: Number(r.account_id), discordId: String(r.discord_id), discordName: String(r.discord_name), avatar: r.avatar ?? null, expires: new Date(r.last_seen).getTime() + this.ttlMs };
          this.map.set(k, s);
          this.touched.set(k, new Date(r.last_seen).getTime());
        }
      } catch (e) {
        this.dbFailed(e);
      }
    }
    if (!s) return null;
    if (s.expires <= t) {
      await this.delete(token);
      return null;
    }
    // gleitend: jede Nutzung verlängert; in die DB höchstens stündlich
    s.expires = t + this.ttlMs;
    if (this.q && this.dbOk && t - (this.touched.get(k) ?? 0) > 3_600_000) {
      this.touched.set(k, t);
      void this.q.execute('UPDATE `web_session` SET `last_seen` = NOW() WHERE `token_hash` = ?', [k]).catch((e: unknown) => this.dbFailed(e));
    }
    return s;
  }
  async delete(token: string | undefined): Promise<void> {
    if (!token) return;
    const k = SessionStore.key(token);
    this.map.delete(k);
    this.touched.delete(k);
    if (this.q && this.dbOk) await this.q.execute('DELETE FROM `web_session` WHERE `token_hash` = ?', [k]).catch((e: unknown) => this.dbFailed(e));
  }
  /** Abgelaufene entfernen; Speicher außerdem leeren, was die DB jederzeit nachladen kann (Speicher klein halten) */
  async prune(): Promise<void> {
    const t = this.now();
    for (const [k, s] of this.map) {
      if (s.expires <= t || (this.q && this.dbOk && t - (this.touched.get(k) ?? 0) > 6 * 3_600_000)) {
        this.map.delete(k);
        this.touched.delete(k);
      }
    }
    if (this.q && this.dbOk) {
      await this.q.execute('DELETE FROM `web_session` WHERE `last_seen` < ?', [new Date(t - this.ttlMs)]).catch((e: unknown) => this.dbFailed(e));
    }
  }
  get size(): number {
    return this.map.size;
  }
}

/** Einfaches Ratenlimit je Schlüssel (z. B. IP) im festen Zeitfenster */
export class RateLimit {
  private readonly hits = new Map<string, { n: number; until: number }>();
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}
  take(key: string): boolean {
    const t = this.now();
    const h = this.hits.get(key);
    if (!h || h.until <= t) {
      if (this.hits.size > 10_000) this.hits.clear();
      this.hits.set(key, { n: 1, until: t + this.windowMs });
      return true;
    }
    return ++h.n <= this.max;
  }
}

// ---------- Discord-OAuth2 ----------

export const DISCORD_API = 'https://discord.com/api/v10';

export function authorizeUrl(c: WebConfig, state: string): string {
  const q = new URLSearchParams({ client_id: c.discordClientId, response_type: 'code', redirect_uri: `${c.publicUrl}/auth/callback`, scope: 'identify', state, prompt: 'none' });
  return `https://discord.com/oauth2/authorize?${q}`;
}

export interface DiscordUser {
  id: string;
  name: string;
  avatar: string | null;
}

type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** Code gegen Token tauschen und den Discord-Nutzer lesen; null bei jedem Fehler (Details nie an den Browser) */
export async function discordUserFromCode(c: WebConfig, code: string, fetchFn: Fetch): Promise<DiscordUser | null> {
  if (!/^[A-Za-z0-9]{10,100}$/.test(code)) return null;
  const tok = await fetchFn(`${DISCORD_API}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.discordClientId, client_secret: c.discordClientSecret, grant_type: 'authorization_code', code, redirect_uri: `${c.publicUrl}/auth/callback` }).toString(),
    signal: AbortSignal.timeout(8000),
  });
  if (!tok.ok) return null;
  const t = (await tok.json()) as { access_token?: unknown; token_type?: unknown };
  if (typeof t.access_token !== 'string') return null;
  const me = await fetchFn(`${DISCORD_API}/users/@me`, { headers: { Authorization: `Bearer ${t.access_token}` }, signal: AbortSignal.timeout(8000) });
  if (!me.ok) return null;
  const u = (await me.json()) as { id?: unknown; username?: unknown; global_name?: unknown; avatar?: unknown };
  if (typeof u.id !== 'string' || !/^\d{17,20}$/.test(u.id)) return null;
  const name = typeof u.global_name === 'string' && u.global_name ? u.global_name : typeof u.username === 'string' ? u.username : 'Discord';
  const avatar = typeof u.avatar === 'string' && /^(a_)?[0-9a-f]{32}$/.test(u.avatar) ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128` : null;
  return { id: u.id, name: name.slice(0, 64), avatar };
}
