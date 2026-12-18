import { createReadStream, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Queryable } from '../core/db';
import { RULEBOOK } from './rulebook';
import { accountIdByDiscord, loadStats, loadTeam, loadUcp, parseDynamic, type ServerStatus, type SiteStats, type TeamGroup } from './data';
import {
  authorizeUrl,
  clientIp,
  cookie,
  discordLoginConfigured,
  discordUserFromCode,
  mimeOf,
  parseCookies,
  RateLimit,
  randomToken,
  safeLink,
  sameToken,
  SECURITY_HEADERS,
  SessionStore,
  staticPath,
  type DiscordUser,
  seasonFor,
  type WebConfig,
} from './core';
import { acpHeaders, acpSecretValid } from '../core/acp-sign';

/**
 * WEBSITE 17.12.2026 (ADR-048): HTTP-Handler des Website-Backends.
 * - /api/site, /api/rules, /api/team, /api/stats, /api/server: öffentlich, nur lesend, kurz zwischengespeichert
 * - /auth/discord → /auth/callback: Discord-Login (OAuth2, nur Scope identify, state gegen CSRF), /auth/logout (POST)
 * - /api/me: UCP-Daten des angemeldeten Accounts
 * - /api/acp/…: Web-ACP; leitet signiert an den Spielserver weiter (ADR-049), der prüft Rechte und führt aus
 * - alles andere: gebautes Frontend (web/dist), unbekannte Seiten → index.html (Vue-Router)
 */

export interface WebDeps {
  config: WebConfig;
  db: Queryable | null;
  sessions: SessionStore;
  fetch: typeof fetch;
  now?: () => number;
  log?: { warn(msg: string): void; error(msg: string): void };
  /** Test: Discord-Nutzer ohne Netzwerk */
  discordUser?: (code: string) => Promise<DiscordUser | null>;
}

const SESSION_COOKIE = 'iv_session';
const STATE_COOKIE = 'iv_oauth_state';
/** WEBSESSION: eingeloggt bis zum Abmelden – 400 Tage ab letzter Nutzung (Browser-Höchstdauer für Cookies) */
export const SESSION_TTL_MS = 400 * 24 * 3600_000;
const CACHE_MS = 30_000;

export function createWebHandler(d: WebDeps): (req: IncomingMessage, res: ServerResponse) => void {
  const now = d.now ?? Date.now;
  const secure = d.config.publicUrl.startsWith('https://');
  const authLimit = new RateLimit(20, 60_000, now);
  const apiLimit = new RateLimit(240, 60_000, now);
  const acpLimit = new RateLimit(60, 60_000, now);
  const cache = new Map<string, { until: number; value: unknown }>();
  const cached = async <T>(key: string, load: () => Promise<T>): Promise<T> => {
    const c = cache.get(key);
    if (c && c.until > now()) return c.value as T;
    const value = await load();
    cache.set(key, { until: now() + CACHE_MS, value });
    return value;
  };

  const send = (res: ServerResponse, status: number, body: string | Buffer, type: string, extra: Record<string, string | string[]> = {}) => {
    res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
    res.end(body);
  };
  const json = (res: ServerResponse, status: number, data: unknown, extra: Record<string, string | string[]> = {}) => send(res, status, JSON.stringify(data), 'application/json; charset=utf-8', extra);
  const redirect = (res: ServerResponse, to: string, cookies: string[] = []) => {
    res.writeHead(302, { ...SECURITY_HEADERS, Location: to, 'Cache-Control': 'no-store', ...(cookies.length ? { 'Set-Cookie': cookies } : {}) });
    res.end();
  };
  const ipOf = (req: IncomingMessage) => clientIp(req.socket.remoteAddress, req.headers['x-forwarded-for']);
  const foreignOrigin = (req: IncomingMessage) => {
    const origin = req.headers.origin;
    return !!origin && origin !== d.config.publicUrl && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  };
  /** ACP: Anfrage signiert an den Spielserver; Antwort (Status + JSON) unverändert zurück */
  const callGame = async (path: string, payload: Record<string, unknown>): Promise<{ status: number; data: unknown }> => {
    const body = JSON.stringify(payload);
    const full = `/acp/${path}`;
    try {
      const r = await d.fetch(`${d.config.fivemUrl}/${d.config.gameResource}${full}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...acpHeaders(d.config.acpSecret, full, body, now()) },
        body,
        signal: AbortSignal.timeout(8000),
      });
      const data: unknown = await r.json().catch(() => ({}));
      if (r.status === 401) return { status: 502, data: { error: 'Spielserver lehnt das ACP ab (Geheimnis prüfen).' } };
      if (r.status === 404 && !(data && typeof data === 'object' && 'error' in data)) return { status: 503, data: { error: 'ACP im Spielserver nicht aktiv.' } };
      return { status: r.status, data };
    } catch {
      return { status: 503, data: { error: 'Spielserver nicht erreichbar. Das ACP funktioniert nur, wenn der Server läuft.' } };
    }
  };

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://x');
    const path = url.pathname;
    const method = req.method ?? 'GET';
    const cookies = parseCookies(req.headers.cookie);

    if (path.startsWith('/api/') || path.startsWith('/auth/')) {
      if (!apiLimit.take(ipOf(req))) return json(res, 429, { error: 'Zu viele Anfragen – bitte kurz warten.' });
    }

    if (method === 'GET' && path === '/api/site') {
      return json(res, 200, {
        connectUrl: safeLink(d.config.connectUrl),
        discordInvite: safeLink(d.config.discordInvite, ['https:']),
        loginAvailable: discordLoginConfigured(d.config) && d.db !== null,
        season: seasonFor(new Date(), d.config.season),
      });
    }
    // REGELWERK2 18.12.2026: kategorisiertes Regelwerk der Website (web/rulebook.ts)
    if (method === 'GET' && path === '/api/rules') return json(res, 200, RULEBOOK);
    if (method === 'GET' && path === '/api/team') {
      if (!d.db) return json(res, 503, { error: 'Datenbank nicht verbunden' });
      const db = d.db;
      return json(res, 200, await cached<TeamGroup[]>('team', () => loadTeam(db)));
    }
    if (method === 'GET' && path === '/api/stats') {
      if (!d.db) return json(res, 503, { error: 'Datenbank nicht verbunden' });
      const db = d.db;
      return json(res, 200, await cached<SiteStats>('stats', () => loadStats(db)));
    }
    if (method === 'GET' && path === '/api/server') {
      const status = await cached<ServerStatus>('server', async () => {
        try {
          const r = await d.fetch(`${d.config.fivemUrl}/dynamic.json`, { signal: AbortSignal.timeout(3000) });
          return r.ok ? parseDynamic(await r.json()) : { online: false, players: 0, maxPlayers: 0 };
        } catch {
          return { online: false, players: 0, maxPlayers: 0 };
        }
      });
      return json(res, 200, status);
    }

    // ---------- Anmeldung ----------
    if (method === 'GET' && path === '/auth/discord') {
      if (!authLimit.take(ipOf(req))) return redirect(res, '/ucp?fehler=limit');
      if (!discordLoginConfigured(d.config) || !d.db) return redirect(res, '/ucp?fehler=nicht-eingerichtet');
      const state = randomToken();
      return redirect(res, authorizeUrl(d.config, state), [cookie(STATE_COOKIE, state, { maxAge: 600, secure, path: '/auth' })]);
    }
    if (method === 'GET' && path === '/auth/callback') {
      const clearState = cookie(STATE_COOKIE, '', { maxAge: 0, secure, path: '/auth' });
      if (!authLimit.take(ipOf(req))) return redirect(res, '/ucp?fehler=limit', [clearState]);
      const state = url.searchParams.get('state') ?? '';
      if (!sameToken(state, cookies.get(STATE_COOKIE) ?? '')) return redirect(res, '/ucp?fehler=sitzung', [clearState]);
      const code = url.searchParams.get('code') ?? '';
      if (!code || !d.db) return redirect(res, '/ucp?fehler=abgebrochen', [clearState]);
      let user: DiscordUser | null = null;
      try {
        user = d.discordUser ? await d.discordUser(code) : await discordUserFromCode(d.config, code, d.fetch as never);
      } catch {
        user = null;
      }
      if (!user) return redirect(res, '/ucp?fehler=discord', [clearState]);
      const accountId = await accountIdByDiscord(d.db, user.id);
      if (accountId === null) return redirect(res, '/ucp?fehler=kein-account', [clearState]);
      await d.sessions.delete(cookies.get(SESSION_COOKIE)); // Sitzungsfixierung vermeiden
      const token = await d.sessions.create({ accountId, discordId: user.id, discordName: user.name, avatar: user.avatar });
      return redirect(res, '/ucp', [clearState, cookie(SESSION_COOKIE, token, { maxAge: SESSION_TTL_MS / 1000, secure })]);
    }
    if (path === '/auth/logout') {
      if (method !== 'POST') return json(res, 405, { error: 'Nur POST' });
      if (foreignOrigin(req)) return json(res, 403, { error: 'Fremde Herkunft' });
      await d.sessions.delete(cookies.get(SESSION_COOKIE));
      return json(res, 200, { ok: true }, { 'Set-Cookie': cookie(SESSION_COOKIE, '', { maxAge: 0, secure }) });
    }
    if (method === 'GET' && path === '/api/me') {
      const s = await d.sessions.get(cookies.get(SESSION_COOKIE));
      if (!s || !d.db) return json(res, 401, { error: 'Nicht angemeldet' });
      const data = await loadUcp(d.db, s.accountId);
      if (!data) {
        await d.sessions.delete(cookies.get(SESSION_COOKIE));
        return json(res, 401, { error: 'Account nicht gefunden' });
      }
      // gleitend: Cookie bei jedem Besuch erneuern, damit man angemeldet bleibt
      return json(res, 200, { discord: { name: s.discordName, avatar: s.avatar }, ...data }, { 'Set-Cookie': cookie(SESSION_COOKIE, cookies.get(SESSION_COOKIE) ?? '', { maxAge: SESSION_TTL_MS / 1000, secure }) });
    }
    // ---------- ACP (über den Spielserver) ----------
    if (path.startsWith('/api/acp/') || path.startsWith('/api/ucp/')) {
      const s = await d.sessions.get(cookies.get(SESSION_COOKIE));
      if (!s) return json(res, 401, { error: 'Nicht angemeldet' });
      if (!acpSecretValid(d.config.acpSecret)) return json(res, 503, { error: 'ACP ist noch nicht eingerichtet (islandv_acp_secret).' });
      if (!acpLimit.take(`acc:${s.accountId}`)) return json(res, 429, { error: 'Zu viele Anfragen – bitte kurz warten.' });
      // UCP3: /api/ucp/… geht an dieselbe Brücke (Pfad ucp/…), nur eigene Daten des angemeldeten Accounts
      const sub = path.startsWith('/api/ucp/') ? `ucp/${path.slice('/api/ucp/'.length)}` : path.slice('/api/acp/'.length);
      // ACP 18.12.2026: Lesen per GET (Query → Felder), Ändern per POST (JSON). Welche Pfade es gibt, bestimmt diese
      // Liste; die Brücke im Spielserver prüft Rechte und Werte. Der Account kommt immer aus der Sitzung.
      const GETS: Record<string, string> = { me: 'me', settings: 'settings', ranks: 'ranks', rights: 'rights', team: 'team', balance: 'balance', ac: 'ac', 'ac/case': 'ac/case', 'ac/stats': 'ac/stats', log: 'log', 'ucp/live': 'ucp/live', 'ucp/referral': 'ucp/referral',
        // ACPEDIT 18.12.2026: Verwaltung
        'verwaltung/spieler': 'manage/players', 'verwaltung/spieler/detail': 'manage/player', 'verwaltung/spieler/datenauskunft': 'manage/player/export', 'verwaltung/spieler/loeschung': 'manage/player/erase-plan', 'verwaltung/business': 'manage/businesses', 'verwaltung/business/detail': 'manage/business',
        'verwaltung/fahrzeuge': 'manage/vehicles', 'verwaltung/fraktionen': 'manage/fractions', 'verwaltung/fraktionen/detail': 'manage/fraction' };
      const POSTS: Record<string, string> = {
        settings: 'settings/set',
        tool: 'tool',
        ranks: 'ranks/save',
        'rights/set': 'rights/set',
        'rights/reset': 'rights/reset',
        'rights/role': 'rights/role',
        'team/stage': 'team/stage',
        'team/ver': 'team/ver',
        'balance/weapon': 'balance/weapon',
        'balance/handling': 'balance/handling',
        'balance/undo': 'balance/undo',
        'ac/action': 'ac/action',
        'ac/set': 'ac/set',
        'ucp/referral': 'ucp/referral/enter',
        'verwaltung/spieler': 'manage/player/action',
        'verwaltung/business': 'manage/business/action',
        'verwaltung/fahrzeuge': 'manage/vehicle/action',
        'verwaltung/fraktionen': 'manage/fraction/action',
      };
      const QUERY: Record<string, string> = { fraktion: 'fractionId', ziel: 'target', tage: 'days', seite: 'page', suche: 'search', id: 'id' };
      if (method === 'GET' && Object.hasOwn(GETS, sub)) {
        const fields: Record<string, unknown> = {};
        for (const [q, k] of Object.entries(QUERY)) {
          const v = url.searchParams.get(q);
          if (v !== null) fields[k] = k === 'fractionId' || k === 'days' || k === 'page' || k === 'id' ? Number(v) : v.slice(0, 64);
        }
        const r = await callGame(GETS[sub]!, { ...fields, accountId: s.accountId });
        return json(res, r.status, r.data);
      }
      if (method === 'POST' && Object.hasOwn(POSTS, sub)) {
        if (foreignOrigin(req)) return json(res, 403, { error: 'Fremde Herkunft' });
        if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return json(res, 415, { error: 'Nur JSON' });
        const raw = await readBody(req, 8 * 1024);
        let b: Record<string, unknown> | null = null;
        try {
          const p: unknown = raw === null ? null : JSON.parse(raw);
          if (p && typeof p === 'object' && !Array.isArray(p)) b = p as Record<string, unknown>;
        } catch {
          b = null;
        }
        if (!b) return json(res, 400, { error: 'Ungültige Eingabe.' });
        const r = await callGame(POSTS[sub]!, { ...b, accountId: s.accountId });
        return json(res, r.status, r.data);
      }
      return json(res, 404, { error: 'Nicht gefunden' });
    }
    if (path.startsWith('/api/') || path.startsWith('/auth/')) return json(res, 404, { error: 'Nicht gefunden' });

    // ---------- Frontend ----------
    if (method !== 'GET' && method !== 'HEAD') return send(res, 405, 'Methode nicht erlaubt', 'text/plain; charset=utf-8');
    const file = staticPath(d.config.staticRoot, path);
    if (file === null) return send(res, 400, 'Ungültiger Pfad', 'text/plain; charset=utf-8');
    const target = isFile(file) ? file : staticPath(d.config.staticRoot, '/index.html');
    if (!target || !isFile(target)) return send(res, 503, 'Frontend nicht gebaut (npm --prefix web run build)', 'text/plain; charset=utf-8');
    const immutable = target.includes(`${'assets'}`) && /-[\w-]{8,}\.\w+$/.test(target);
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': mimeOf(target), 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
    if (method === 'HEAD') return void res.end();
    createReadStream(target).pipe(res);
  }

  return (req, res) => {
    route(req, res).catch((e: unknown) => {
      d.log?.error(`Web: ${(e as Error)?.message ?? e}`);
      if (!res.headersSent) json(res, 500, { error: 'Interner Fehler' });
      else res.end();
    });
  };
}

/** Request-Body mit Obergrenze lesen (zu groß → null) */
function readBody(req: IncomingMessage, max: number): Promise<string | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (v: string | null) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > max) {
        finish(null);
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => finish(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => finish(null));
  });
}

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}
