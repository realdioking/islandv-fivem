import { createReadStream, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Queryable } from '../core/db';
import { RULES_SECTIONS } from '../auth/rules-text';
import { accountIdByDiscord, loadStats, loadTeam, loadUcp, parseDynamic, type ServerStatus, type SiteStats, type TeamGroup } from './data';
import {
  authorizeUrl,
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

/**
 * WEBSITE 17.12.2026 (ADR-048): HTTP-Handler des Website-Backends.
 * - /api/site, /api/rules, /api/team, /api/stats, /api/server: öffentlich, nur lesend, kurz zwischengespeichert
 * - /auth/discord → /auth/callback: Discord-Login (OAuth2, nur Scope identify, state gegen CSRF), /auth/logout (POST)
 * - /api/me: UCP-Daten des angemeldeten Accounts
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
export const SESSION_TTL_MS = 7 * 24 * 3600_000;
const CACHE_MS = 30_000;

export function createWebHandler(d: WebDeps): (req: IncomingMessage, res: ServerResponse) => void {
  const now = d.now ?? Date.now;
  const secure = d.config.publicUrl.startsWith('https://');
  const authLimit = new RateLimit(20, 60_000, now);
  const apiLimit = new RateLimit(240, 60_000, now);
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
  const ipOf = (req: IncomingMessage) => req.socket.remoteAddress ?? '?';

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
    if (method === 'GET' && path === '/api/rules') return json(res, 200, RULES_SECTIONS);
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
      d.sessions.delete(cookies.get(SESSION_COOKIE)); // Sitzungsfixierung vermeiden
      const token = d.sessions.create({ accountId, discordId: user.id, discordName: user.name, avatar: user.avatar });
      return redirect(res, '/ucp', [clearState, cookie(SESSION_COOKIE, token, { maxAge: SESSION_TTL_MS / 1000, secure })]);
    }
    if (path === '/auth/logout') {
      if (method !== 'POST') return json(res, 405, { error: 'Nur POST' });
      const origin = req.headers.origin;
      if (origin && origin !== d.config.publicUrl && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return json(res, 403, { error: 'Fremde Herkunft' });
      d.sessions.delete(cookies.get(SESSION_COOKIE));
      return json(res, 200, { ok: true }, { 'Set-Cookie': cookie(SESSION_COOKIE, '', { maxAge: 0, secure }) });
    }
    if (method === 'GET' && path === '/api/me') {
      const s = d.sessions.get(cookies.get(SESSION_COOKIE));
      if (!s || !d.db) return json(res, 401, { error: 'Nicht angemeldet' });
      const data = await loadUcp(d.db, s.accountId);
      if (!data) {
        d.sessions.delete(cookies.get(SESSION_COOKIE));
        return json(res, 401, { error: 'Account nicht gefunden' });
      }
      return json(res, 200, { discord: { name: s.discordName, avatar: s.avatar }, ...data });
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

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}
