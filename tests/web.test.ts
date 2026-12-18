import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Queryable } from '../src/server/core/db';
import { authorizeUrl, clientIp, discordUserFromCode, easterSunday, loadWebConfig, seasonFor, parseCookies, RateLimit, safeLink, SessionStore, staticPath, type WebConfig } from '../src/server/web/core';
import { buildTeam, parseDynamic } from '../src/server/web/data';
import { createWebHandler } from '../src/server/web/server';

const ROOT = join(process.cwd(), '.tmp', 'web-test-dist');

describe('WEBSITE: Hilfsfunktionen (17.12.2026)', () => {
  it('WEBHOST: Besucher-IP hinter dem Proxy nur von Loopback und nur letzter Eintrag', () => {
    expect(clientIp('203.0.113.5', '1.2.3.4')).toBe('203.0.113.5');
    expect(clientIp('127.0.0.1', undefined)).toBe('127.0.0.1');
    expect(clientIp('127.0.0.1', '9.9.9.9, 198.51.100.7')).toBe('198.51.100.7');
    expect(clientIp('::1', '2001:db8::1')).toBe('2001:db8::1');
    expect(clientIp('127.0.0.1', 'kaputt<script>')).toBe('127.0.0.1');
    expect(clientIp(undefined, '1.2.3.4')).toBe('?');
  });
  it('Static-Pfade bleiben im Frontend-Ordner', () => {
    expect(staticPath('/srv/web', '/assets/a.js')).toBe(join('/srv/web', 'assets/a.js'));
    expect(staticPath('/srv/web', '/../secrets.cfg')).toBeNull();
    expect(staticPath('/srv/web', '/%2e%2e/secrets.cfg')).toBeNull();
    expect(staticPath('/srv/web', '/.env')).toBeNull();
    expect(staticPath('/srv/web', '/a%00.js')).toBeNull();
    expect(staticPath('/srv/web', '/%E0%A4%A')).toBeNull();
  });

  it('Cookies, sichere Links, Konfiguration', () => {
    expect(parseCookies('a=1; iv_session=x%20y; kaputt=%E0').get('iv_session')).toBe('x y');
    expect(safeLink('javascript:alert(1)')).toBe('');
    expect(safeLink('fivem://connect/abc')).toBe('fivem://connect/abc');
    expect(safeLink('http://x.de', ['https:'])).toBe('');
    const c = loadWebConfig((k, d) => ({ islandv_web_port: 'abc', islandv_web_public_url: 'https://islandv.de/' })[k] ?? d, '/w');
    expect([c.port, c.publicUrl, c.host, c.staticRoot]).toEqual([8090, 'https://islandv.de', '127.0.0.1', '/w']);
    expect(authorizeUrl({ ...c, discordClientId: '123456789012345678' }, 'S')).toContain('redirect_uri=https%3A%2F%2Fislandv.de%2Fauth%2Fcallback');
  });

  it('Sitzungen laufen ab (gleitend), Ratenlimit greift', async () => {
    let t = 0;
    const s = new SessionStore(1000, () => t);
    const tok = await s.create({ accountId: 5, discordId: '1', discordName: 'x', avatar: null });
    expect((await s.get(tok))?.accountId).toBe(5);
    expect(await s.get(tok + 'x')).toBeNull();
    t = 900;
    expect((await s.get(tok))?.accountId).toBe(5); // Nutzung verlängert
    t = 1800;
    expect((await s.get(tok))?.accountId).toBe(5);
    t = 2800;
    expect(await s.get(tok)).toBeNull();
    const r = new RateLimit(2, 1000, () => t);
    expect([r.take('a'), r.take('a'), r.take('a'), r.take('b')]).toEqual([true, true, false, true]);
  });

  it('Team: höchste Stufe zuerst, eigener Rang vor Grundrang, archiviert → Grundrang, Gamedesigner extra', () => {
    const ranks = [
      { id: 2, name: 'Einreisebeamter', position: 1, builtin: true },
      { id: 3, name: 'Supporter', position: 2, builtin: true },
      { id: 4, name: 'Moderator', position: 3, builtin: true },
      { id: 9, name: 'Senior Moderator', position: 4, builtin: false, color: 0x00ff00 },
      { id: 10, name: 'Alt', position: null, builtin: false, archived: true },
      { id: 8, name: 'Projektleiter', position: 9, builtin: true },
    ];
    const team = buildTeam(
      [
        { name: 'Zoe', adminLevel: 4, rankId: 9 },
        { name: 'Bea', adminLevel: 8, rankId: null },
        { name: 'Max', adminLevel: 3, rankId: 10 },
        { name: 'Ann', adminLevel: 3, rankId: null },
        { name: 'Gast', adminLevel: 0, rankId: null },
      ],
      ranks,
      ['Gd'],
    );
    expect(team).toEqual([
      // TEAMFARBE 18.12.2026: Grundränge ohne eigene Farbe → Standardfarbe der Stufe
      { rank: 'Projektleiter', color: '#e03232', members: ['Bea'] },
      { rank: 'Senior Moderator', color: '#00ff00', members: ['Zoe'] },
      { rank: 'Supporter', color: '#5db6e5', members: ['Ann', 'Max'] },
      { rank: 'Gamedesigner', color: '#e68fc8', members: ['Gd'] },
    ]);
  });

  it('Spielerzahl aus dynamic.json; Discord-Code-Tausch prüft Antworten', async () => {
    expect(parseDynamic({ clients: 12, sv_maxclients: '64' })).toEqual({ online: true, players: 12, maxPlayers: 64 });
    expect(parseDynamic(null).online).toBe(false);
    const cfg = { discordClientId: '123456789012345678', discordClientSecret: 'x'.repeat(32), publicUrl: 'http://localhost:8090' } as WebConfig;
    const calls: string[] = [];
    const f = async (url: string) => {
      calls.push(url);
      return url.endsWith('/token')
        ? { ok: true, status: 200, json: async () => ({ access_token: 'tok' }) }
        : { ok: true, status: 200, json: async () => ({ id: '111111111111111111', username: 'max', global_name: 'Max', avatar: '<script>' }) };
    };
    expect(await discordUserFromCode(cfg, 'abcdefghij12', f)).toEqual({ id: '111111111111111111', name: 'Max', avatar: null });
    expect(await discordUserFromCode(cfg, 'bad code!', f)).toBeNull();
    expect(calls).toHaveLength(2);
  });
});

describe('WEBSITE: HTTP-Handler', () => {
  let server: Server;
  let base = '';
  const sessions = new SessionStore(60_000);
  const queries: string[] = [];
  const db: Queryable = {
    async query(sql: string, params: readonly unknown[] = []) {
      queries.push(sql);
      if (sql.includes('WHERE `discordID` = ?')) return (params[0] === '222222222222222222' ? [{ id: 7 }] : []) as never;
      if (sql.includes('FROM `account` WHERE `id` = ?')) return [{ id: 7, username: 'Max', regDate: '2026-12-01 10:00:00', adminLevel: 0, warns: 1, maxCharacters: 2, teamver: 0, frakver: 1 }] as never;
      if (sql.includes('FROM `account_roles` WHERE')) return [{ role: 'eventver' }] as never;
      if (sql.startsWith('SELECT COUNT(*)')) return [{ n: sql.includes('adminLevel') ? 2 : sql.includes('fraction') ? 13 : sql.includes('characters') ? 40 : 30 }] as never;
      if (sql.includes('FROM `characters` c')) return [{ id: 3, firstname: 'Max', lastname: 'Muster', level: 4, moneyHand: 100, moneyBank: 2000, fracName: 'SAPD', fracRank: 2, createdDate: null, lastLogin: null }] as never;
      return [] as never;
    },
    async execute() {
      throw new Error('Website schreibt nicht');
    },
  };
  const config = loadWebConfig((k, d) => ({ islandv_discord_client_id: '123456789012345678', islandv_discord_client_secret: 's'.repeat(32), islandv_web_connect: 'javascript:alert(1)', islandv_web_season: 'weihnachten' })[k] ?? d, ROOT);

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'assets'), { recursive: true });
    writeFileSync(join(ROOT, 'index.html'), '<!doctype html><title>IV</title>');
    writeFileSync(join(ROOT, 'assets', 'app-abcdef12.js'), 'console.log(1)');
    const handler = createWebHandler({
      config,
      db,
      sessions,
      fetch: (async () => ({ ok: true, json: async () => ({ clients: 3, sv_maxclients: 64 }) })) as never,
      discordUser: async (code) => (code === 'good' ? { id: '222222222222222222', name: 'Max', avatar: null } : code === 'nobody' ? { id: '333333333333333333', name: 'X', avatar: null } : null),
    });
    server = createServer(handler);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const a = server.address();
    base = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const get = (p: string, cookie = '') => fetch(base + p, { redirect: 'manual', headers: cookie ? { cookie } : {} });
  const setCookies = (r: Response) => r.headers.getSetCookie();

  it('öffentliche API, Sicherheits-Header, Frontend mit SPA-Fallback', async () => {
    const site = await (await get('/api/site')).json();
    expect(site).toEqual({ connectUrl: '', discordInvite: '', loginAvailable: true, season: 'weihnachten' });
    const rules = await get('/api/rules');
    expect(rules.headers.get('x-frame-options')).toBe('DENY');
    expect(rules.headers.get('content-security-policy')).toContain("script-src 'self'");
    // REGELWERK2 18.12.2026: vier Kategorien mit Abschnitten und Regeln
    const book = (await rules.json()) as { id: string; sections: { rules: string[] }[] }[];
    expect(book.map((c) => c.id)).toEqual(['allgemein', 'discord', 'ingame', 'fraktionen']);
    expect(book.every((c) => c.sections.length > 0 && c.sections.every((x) => x.rules.length > 0))).toBe(true);
    expect(await (await get('/api/server')).json()).toEqual({ online: true, players: 3, maxPlayers: 64 });
    expect(await (await get('/api/stats')).json()).toEqual({ accounts: 30, characters: 40, factions: 13, team: 2 });
    expect((await get('/ucp')).headers.get('content-type')).toContain('text/html');
    const asset = await get('/assets/app-abcdef12.js');
    expect(asset.headers.get('cache-control')).toContain('immutable');
    expect((await get('/api/gibtsnicht')).status).toBe(404);
    // roher Pfad (fetch würde ihn normalisieren)
    const raw = await new Promise<number>((r) => request(base + '/', { path: '/..%2fpackage.json' }, (x) => r(x.statusCode ?? 0)).end());
    expect(raw).toBe(400);
    expect((await get('/api/me')).status).toBe(401);
  });

  it('Discord-Login: state-Prüfung, kein Account, Erfolg → UCP-Daten, Abmelden', async () => {
    const start = await get('/auth/discord');
    expect(start.status).toBe(302);
    const loc = new URL(start.headers.get('location')!);
    expect(loc.host).toBe('discord.com');
    expect(loc.searchParams.get('scope')).toBe('identify');
    const state = loc.searchParams.get('state')!;
    const stateCookie = `iv_oauth_state=${state}`;
    expect(setCookies(start)[0]).toMatch(/HttpOnly; SameSite=Lax/);

    expect((await get(`/auth/callback?code=good&state=falsch`, stateCookie)).headers.get('location')).toBe('/ucp?fehler=sitzung');
    expect((await get(`/auth/callback?code=nobody&state=${state}`, stateCookie)).headers.get('location')).toBe('/ucp?fehler=kein-account');
    expect((await get(`/auth/callback?code=kaputt&state=${state}`, stateCookie)).headers.get('location')).toBe('/ucp?fehler=discord');

    const ok = await get(`/auth/callback?code=good&state=${state}`, stateCookie);
    expect(ok.headers.get('location')).toBe('/ucp');
    const session = setCookies(ok).find((c) => c.startsWith('iv_session='))!.split(';')[0]!;
    const me = (await (await get('/api/me', session)).json()) as { account: unknown; characters: unknown[] };
    expect(me.account).toMatchObject({ id: 7, name: 'Max', roles: ['Fraktionsverwaltung', 'Eventverwaltung'], warns: 1, rank: null });
    expect(me.characters[0]).toMatchObject({ name: 'Max Muster', bank: 2000, fraction: 'SAPD' });

    expect((await fetch(base + '/auth/logout', { method: 'POST', headers: { cookie: session, origin: 'https://boese.example' } })).status).toBe(403);
    expect((await get('/auth/logout', session)).status).toBe(405);
    expect((await fetch(base + '/auth/logout', { method: 'POST', headers: { cookie: session } })).status).toBe(200);
    expect((await get('/api/me', session)).status).toBe(401);
    expect(queries.every((q) => !/UPDATE|INSERT|DELETE/i.test(q))).toBe(true);
  });
});

describe('Feiertags-Design (Website)', () => {
  const at = (iso: string) => new Date(iso);
  it('Ostersonntag stimmt für bekannte Jahre', () => {
    expect(easterSunday(2024)).toEqual([3, 31]);
    expect(easterSunday(2025)).toEqual([4, 20]);
    expect(easterSunday(2026)).toEqual([4, 5]);
    expect(easterSunday(2027)).toEqual([3, 28]);
  });
  it('Zeiträume nach deutscher Zeit', () => {
    expect(seasonFor(at('2026-10-19T12:00:00Z'))).toBeNull();
    expect(seasonFor(at('2026-10-19T22:30:00Z'))).toBe('halloween'); // 20.10. 00:30 in Berlin
    expect(seasonFor(at('2026-11-01T12:00:00Z'))).toBe('halloween');
    expect(seasonFor(at('2026-11-02T12:00:00Z'))).toBeNull();
    expect(seasonFor(at('2026-12-01T08:00:00Z'))).toBe('weihnachten');
    expect(seasonFor(at('2026-12-26T20:00:00Z'))).toBe('weihnachten');
    expect(seasonFor(at('2026-12-27T08:00:00Z'))).toBeNull();
    expect(seasonFor(at('2026-03-28T12:00:00Z'))).toBeNull(); // Samstag vor Palmsonntag
    expect(seasonFor(at('2026-03-29T12:00:00Z'))).toBe('ostern'); // Palmsonntag
    expect(seasonFor(at('2026-04-06T12:00:00Z'))).toBe('ostern'); // Ostermontag
    expect(seasonFor(at('2026-04-07T12:00:00Z'))).toBeNull();
  });
  it('Betreiber kann abschalten oder erzwingen; ungültige Werte = auto', () => {
    expect(seasonFor(at('2026-12-10T12:00:00Z'), 'aus')).toBeNull();
    expect(seasonFor(at('2026-06-10T12:00:00Z'), 'ostern')).toBe('ostern');
    expect(loadWebConfig((k, d) => ({ islandv_web_season: 'Halloween' })[k] ?? d, '/w').season).toBe('halloween');
    expect(loadWebConfig((k, d) => ({ islandv_web_season: 'quatsch' })[k] ?? d, '/w').season).toBe('auto');
  });
});

describe('Dauerhafte Sitzungen (WEBSESSION)', () => {
  it('überstehen einen Neustart, Abmelden löscht, DB kennt nur den Hash, fehlende Tabelle → nur Speicher', async () => {
    const rows = new Map<string, { account_id: number; discord_id: string; discord_name: string; avatar: string | null; last_seen: Date }>();
    const q = {
      async query(sql: string, p: unknown[]) {
        const r = rows.get(String(p[0]));
        return sql.includes('FROM `web_session`') && r ? [r] : [];
      },
      async execute(sql: string, p: unknown[]) {
        if (sql.startsWith('INSERT INTO `web_session`')) rows.set(String(p[0]), { account_id: Number(p[1]), discord_id: String(p[2]), discord_name: String(p[3]), avatar: null, last_seen: new Date() });
        if (sql.startsWith('DELETE FROM `web_session` WHERE `token_hash`')) rows.delete(String(p[0]));
        return { affectedRows: 1, insertId: 0 };
      },
    } as never;
    const a = new SessionStore(400 * 86_400_000, Date.now, q);
    const tok = await a.create({ accountId: 7, discordId: '123456789012345678', discordName: 'Max', avatar: null });
    expect([...rows.keys()][0]).not.toBe(tok); // nur Hash
    const b = new SessionStore(400 * 86_400_000, Date.now, q); // „Neustart“
    expect((await b.get(tok))?.accountId).toBe(7);
    await b.delete(tok);
    expect(rows.size).toBe(0);
    expect(await new SessionStore(400 * 86_400_000, Date.now, q).get(tok)).toBeNull();
    const warns: string[] = [];
    const noTable = { query: async () => Promise.reject(Object.assign(new Error('x'), { code: 'ER_NO_SUCH_TABLE' })), execute: async () => Promise.reject(Object.assign(new Error('x'), { code: 'ER_NO_SUCH_TABLE' })) } as never;
    const c = new SessionStore(1000, Date.now, noTable, { warn: (m) => warns.push(m) });
    const t2 = await c.create({ accountId: 8, discordId: '1', discordName: 'x', avatar: null });
    expect((await c.get(t2))?.accountId).toBe(8);
    expect(warns[0]).toContain('V122');
  });
});

describe('UCP-Daten (UCP2)', () => {
  it('Fahrzeuge, Häuser, Verwarnungen, Sperre und Zusatzrollen je Account', async () => {
    const { loadUcp } = await import('../src/server/web/data');
    const seen: string[] = [];
    const q = {
      async query(sql: string) {
        seen.push(sql);
        if (sql.includes('FROM `account` WHERE')) return [{ id: 5, username: 'Max', regDate: null, adminLevel: 0, warns: 1, maxCharacters: 2, teamver: 1, frakver: 0, banned: 0, timeban: '2099-01-01 00:00:00' }];
        if (sql.includes('FROM `account_roles`')) return [{ role: 'gamedesign' }];
        if (sql.includes('FROM `characters` c')) return [{ id: 3, firstname: 'Max', lastname: 'Muster', level: 4, moneyHand: 1, moneyBank: 2, fracName: null, fracRank: 0, createdDate: null, lastLogin: null }];
        if (sql.includes('FROM `character_vehicles` cv')) return [{ owner: 3, name: 'Sultan', plate: 'IV 123', inGarage: 1, km: 12.6 }];
        if (sql.includes('UNION ALL')) return [{ who: 3, id: 17, rel: 'Eigentümer' }, { who: 3, id: 20, rel: 'Mieter' }];
        if (sql.includes('FROM `account_warn`')) return [{ reason: 'RDM', created_at: '2026-12-01 10:00:00', revoked_at: null }, { reason: 'Alt', created_at: '2026-01-01 10:00:00', revoked_at: '2026-02-01 10:00:00' }];
        return [];
      },
      async execute() {
        throw new Error('Website schreibt nicht');
      },
    };
    const u = await loadUcp(q as never, 5);
    expect(u?.account.roles).toEqual(['Teamverwaltung', 'Gamedesigner']);
    expect(new Date(String(u?.account.ban?.until)).getFullYear()).toBeGreaterThan(2090);
    expect(u?.account.warnList.map((w) => [w.reason, w.active])).toEqual([['RDM', true], ['Alt', false]]);
    expect(u?.characters[0]?.vehicles).toEqual([{ name: 'Sultan', plate: 'IV 123', inGarage: true, km: 13 }]);
    expect(u?.characters[0]?.houses).toEqual([{ id: 17, relation: 'Eigentümer' }, { id: 20, relation: 'Mieter' }]);
    // nur Lesen, Fraktions-/Firmenfahrzeuge ausgeschlossen
    expect(seen.find((s) => s.includes('character_vehicles'))).toContain('COALESCE(cv.`fractionID`, 0) = 0');
  });
});
