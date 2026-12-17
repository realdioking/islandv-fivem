import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** ACP 17.12.2026 (ADR-049): Signatur, Spielserver-Brücke und Weiterleitung durch das Website-Backend. */
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: () => undefined,
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerName: (src: string) => 'Spieler' + src,
  source: 0,
});

const SECRET = 'x'.repeat(40);
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const accounts: Record<number, { username: string; adminLevel: number; adminRankId: number | null; banned: number; timeban: string | null; roles: string | null }> = {
  1: { username: 'Chef', adminLevel: 8, adminRankId: 8, banned: 0, timeban: null, roles: null },
  2: { username: 'Supporter', adminLevel: 3, adminRankId: 3, banned: 0, timeban: null, roles: null },
  3: { username: 'Gesperrt', adminLevel: 8, adminRankId: 8, banned: 1, timeban: null, roles: null },
};
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
    if (sql.includes('FROM `account` a LEFT JOIN `account_roles`')) {
      const a = accounts[Number(p[0])];
      return (a ? [{ id: Number(p[0]), ...a, teamver: 0, frakver: 0 }] : []) as unknown as T[];
    }
    // Zielsuche nach Accountname (/sa im ACP)
    if (sql.includes('FROM `account` a LEFT JOIN `characters` c ON c.`account_id` = a.`id` WHERE a.`username` = ?') && p[0] === 'Neuling')
      return [{ account_id: 50, character_id: 500, firstname: 'Nils', lastname: 'Neu', username: 'Neuling' }] as unknown as T[];
    if (sql.includes('FROM `log_admin` l')) return [{ id: 9, time: new Date(0), type: 'Test', text: 'Chef (ACP) hat etwas', accID: 1, username: 'Chef' }] as unknown as T[];
    if (sql.includes('FROM `account` WHERE `adminLevel` > 0')) return [{ id: 1, username: 'Chef', adminLevel: 8, adminRankId: 8, teamver: 0, frakver: 0 }] as unknown as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: 0 };
  },
};

let sign: typeof import('../src/server/core/acp-sign');
let bridge: typeof import('../src/server/acp/bridge');
let settings: typeof import('../src/server/core/server-settings');
let http: typeof import('../src/server/core/http');
let deps: import('../src/server/acp/bridge').AcpDeps;
let t = 1_800_000_000_000;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  sign = await import('../src/server/core/acp-sign');
  settings = await import('../src/server/core/server-settings');
  http = await import('../src/server/core/http');
  settings.defineSetting({ key: 'acptest.wert', label: 'Testwert', category: 'Test', type: 'int', default: 5, min: 0, max: 10 });
  bridge = await import('../src/server/acp/bridge');
  deps = { secret: SECRET, q: () => fakeDb, now: () => t, guard: new sign.NonceGuard() };
});

const signed = (path: string, payload: unknown, secret = SECRET, at = t) => {
  const body = JSON.stringify(payload);
  return { method: 'POST', path, body, headers: sign.acpHeaders(secret, path, body, at), address: '1.2.3.4' };
};
const parse = (r: { body?: string | Buffer }) => JSON.parse(String(r.body)) as Record<string, unknown>;

describe('ACP-Signatur', () => {
  it('gültig einmal, Wiederholung, falsches Geheimnis, abgelaufen, manipulierter Body', () => {
    const guard = new sign.NonceGuard();
    const h = sign.acpHeaders(SECRET, '/acp/me', '{"a":1}', t);
    expect(sign.verifyAcp(SECRET, h, '/acp/me', '{"a":1}', t, guard)).toBeNull();
    expect(sign.verifyAcp(SECRET, h, '/acp/me', '{"a":1}', t, guard)).toBe('Wiederholung');
    expect(sign.verifyAcp(SECRET, sign.acpHeaders('y'.repeat(40), '/acp/me', '{}', t), '/acp/me', '{}', t, guard)).toBe('Signatur falsch');
    expect(sign.verifyAcp(SECRET, sign.acpHeaders(SECRET, '/acp/me', '{}', t - 120_000), '/acp/me', '{}', t, guard)).toBe('Zeitstempel abgelaufen');
    expect(sign.verifyAcp(SECRET, sign.acpHeaders(SECRET, '/acp/me', '{"a":1}', t), '/acp/me', '{"a":2}', t, guard)).toBe('Signatur falsch');
    expect(sign.verifyAcp('kurz', h, '/acp/me', '{"a":1}', t, guard)).toBe('kein Geheimnis');
    expect(sign.verifyAcp(SECRET, {}, '/acp/me', '', t, guard)).toBe('Kopfzeilen fehlen');
  });
});

describe('ACP-Brücke im Spielserver', () => {
  it('ohne gültige Signatur passiert nichts', async () => {
    const r = await bridge.handleAcp(signed('/acp/settings/set', { accountId: 1, key: 'acptest.wert', value: '7' }, 'z'.repeat(40)), deps);
    expect(r.status).toBe(401);
    expect(settings.currentValue('acptest.wert')).toBe(5);
  });
  it('Rechte wie ingame: Projektleiter darf, Supporter nicht, gesperrte Accounts gar nicht', async () => {
    expect(parse(await bridge.handleAcp(signed('/acp/me', { accountId: 1 }), deps))).toMatchObject({ name: 'Chef', rights: { settings: true } });
    expect(parse(await bridge.handleAcp(signed('/acp/me', { accountId: 2 }), deps))).toMatchObject({ rights: { settings: false } });
    expect((await bridge.handleAcp(signed('/acp/settings', { accountId: 2 }), deps)).status).toBe(403);
    expect((await bridge.handleAcp(signed('/acp/me', { accountId: 3 }), deps)).status).toBe(403);
    expect((await bridge.handleAcp(signed('/acp/me', { accountId: 99 }), deps)).status).toBe(403);
  });
  it('Einstellung lesen, prüfen, setzen (sofort wirksam, Admin-Log mit ACP-Vermerk) und zurücksetzen', async () => {
    const list = parse(await bridge.handleAcp(signed('/acp/settings', { accountId: 1 }), deps)) as { categories: { name: string; settings: { key: string }[] }[] };
    expect(list.categories.find((c) => c.name === 'Test')?.settings.map((s) => s.key)).toContain('acptest.wert');
    const bad = await bridge.handleAcp(signed('/acp/settings/set', { accountId: 1, key: 'acptest.wert', value: '99' }), deps);
    expect(bad.status).toBe(400);
    expect(parse(bad).error).toContain('0–10');
    expect((await bridge.handleAcp(signed('/acp/settings/set', { accountId: 2, key: 'acptest.wert', value: '7' }), deps)).status).toBe(400);
    expect(settings.currentValue('acptest.wert')).toBe(5);
    expect((await bridge.handleAcp(signed('/acp/settings/set', { accountId: 1, key: 'acptest.wert', value: '7' }), deps)).status).toBe(200);
    expect(settings.currentValue('acptest.wert')).toBe(7);
    const logRow = executed.find((e) => e.sql.startsWith('INSERT INTO `log_admin`'));
    expect(String(logRow?.params[2])).toContain('Chef (ACP) hat „acptest.wert“ von 5 auf 7');
    expect(logRow?.params[0]).toBe(1);
    expect((await bridge.handleAcp(signed('/acp/settings/set', { accountId: 1, key: 'acptest.wert', value: null }), deps)).status).toBe(200);
    expect(settings.currentValue('acptest.wert')).toBe(5);
  });
  it('Werkzeuge: gleiche Vorlage und Prüfung wie /settings, „nur ingame“ bleibt ingame, Rechte', async () => {
    const tools = await import('../src/server/admin/settings-tools');
    const ran: string[][] = [];
    tools.defineSettingTool({
      key: 'acptest.tool',
      category: 'Test',
      label: 'Testwerkzeug',
      actions: () => [{ id: 'mk', label: 'Anlegen', command: '/testadmin anlegen {farbe} {name}', fields: [{ name: 'farbe', label: 'Farbe', type: 'choice', choices: [['rot', 'Rot']] }, { name: 'name', label: 'Name', type: 'text' }] }],
      run: async (a, words) => {
        ran.push([a.name, ...words]);
        return { ok: true, text: 'angelegt' };
      },
    });
    tools.defineSettingTool({ key: 'acptest.pos', category: 'Test', label: 'Nur ingame', actions: () => [{ id: 'here', label: 'Hier', command: '/x' }] });
    const list = parse(await bridge.handleAcp(signed('/acp/settings', { accountId: 1 }), deps)) as { categories: { name: string; tools: { key: string; web: boolean }[] }[]; rankEditor: unknown };
    expect(list.categories.find((c) => c.name === 'Test')?.tools.map((x) => [x.key, x.web])).toEqual([['acptest.tool', true], ['acptest.pos', false]]);
    expect(list.rankEditor).toBeTruthy();
    const ok = await bridge.handleAcp(signed('/acp/tool', { accountId: 1, key: 'acptest.tool', actionId: 'mk', values: { farbe: 'rot', name: 'Neue Gang' } }), deps);
    expect([ok.status, parse(ok).text]).toEqual([200, 'angelegt']);
    expect(ran).toEqual([['Chef', '/testadmin', 'anlegen', 'rot', 'Neue', 'Gang']]);
    const bad = await bridge.handleAcp(signed('/acp/tool', { accountId: 1, key: 'acptest.tool', actionId: 'mk', values: { farbe: 'lila; drop', name: 'x' } }), deps);
    expect([bad.status, parse(bad).error]).toEqual([400, 'Farbe: ungültige Auswahl.']);
    expect(parse(await bridge.handleAcp(signed('/acp/tool', { accountId: 1, key: 'acptest.tool', actionId: 'mk', values: { farbe: 'rot', name: '<script>' } }), deps)).error).toContain('ohne Sonderzeichen');
    expect(parse(await bridge.handleAcp(signed('/acp/tool', { accountId: 1, key: 'acptest.pos', actionId: 'here' }), deps)).error).toContain('nur ingame');
    expect((await bridge.handleAcp(signed('/acp/tool', { accountId: 2, key: 'acptest.tool', actionId: 'mk', values: { farbe: 'rot', name: 'x' } }), deps)).status).toBe(403);
    expect(ran).toHaveLength(1);
    expect((await bridge.handleAcp(signed('/acp/ranks', { accountId: 2, fractionId: 1 }), deps)).status).toBe(403);
    expect((await bridge.handleAcp(signed('/acp/ranks/save', { accountId: 1, fractionId: 0, names: {} }), deps)).status).toBe(400);
  });
  it('/adminrang und /fraktionadmin prüfen die Rechte auch ohne Spielfigur', async () => {
    const ranks = await import('../src/server/admin/ranks');
    const frac = await import('../src/server/fraction/manage');
    const actor = await import('../src/server/admin/actor');
    const sup = (await actor.loadAccountActor(fakeDb, 2))!;
    expect(await ranks.adminRankCommand(sup, ['/adminrang', 'liste'], 'x')).toEqual({ ok: false, text: 'Dazu fehlt dir das Recht.' });
    expect(await frac.fractionAdminCommand(sup, ['/fraktionadmin', 'archivieren', '9'], 'x', { characterId: 0, firstname: 'ACP', lastname: 'x' })).toEqual({ ok: false, text: 'Dazu fehlt dir das Recht.' });
    const chef = (await actor.loadAccountActor(fakeDb, 1))!;
    expect((await ranks.adminRankCommand(chef, ['/adminrang', 'quatsch'], 'x')).text).toContain('/adminrang liste');
  });
  it('ACP komplett: Bereiche je Recht, /sa, Rechte nur Projektleiter, Balancing, Admin-Log', async () => {
    const me = async (id: number) => parse(await bridge.handleAcp(signed('/acp/me', { accountId: id }), deps));
    const meOwner = (await me(1)) as { rights: Record<string, boolean> };
    expect(meOwner.rights).toMatchObject({ settings: true, rights: true, team: true, balance: true, anticheat: true, log: true });
    const meSup = (await me(2)) as { rights: Record<string, boolean> };
    expect(meSup.rights).toMatchObject({ rights: false, team: false, balance: false, log: false });
    // Rechte: nur Projektleiter
    expect((await bridge.handleAcp(signed('/acp/rights', { accountId: 2 }), deps)).status).toBe(403);
    expect((await bridge.handleAcp(signed('/acp/rights/set', { accountId: 2, key: 'acp.adminlog', minRank: 3 }), deps)).status).toBe(403);
    const rights = parse(await bridge.handleAcp(signed('/acp/rights', { accountId: 1 }), deps)) as { rights: { key: string }[] };
    expect(rights.rights.map((r) => r.key)).toContain('acp.adminlog');
    expect(parse(await bridge.handleAcp(signed('/acp/rights/set', { accountId: 1, key: 'gibts.nicht', minRank: 3 }), deps)).error).toBe('Unbekanntes Recht.');
    // Team
    const team = parse(await bridge.handleAcp(signed('/acp/team', { accountId: 1 }), deps)) as { members: { name: string }[]; stages: unknown[] };
    expect(team.members[0]!.name).toBe('Chef');
    expect((await bridge.handleAcp(signed('/acp/team/stage', { accountId: 2, target: 'Neuling', stage: 1 }), deps)).status).toBe(403);
    expect(parse(await bridge.handleAcp(signed('/acp/team/stage', { accountId: 1, target: 'Unbekannt', stage: 1 }), deps)).error).toContain('nicht gefunden');
    executed.length = 0;
    const set = await bridge.handleAcp(signed('/acp/team/stage', { accountId: 1, target: 'Neuling', stage: 1 }), deps);
    expect(set.status).toBe(200);
    expect(executed.some((e) => e.sql.startsWith('UPDATE `account` SET `adminLevel`') && e.params[3] === 50)).toBe(true);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `log_admin`') && String(e.params[2]).includes('Chef (ACP) hat Nils Neu'))).toBe(true);
    // Balancing
    expect((await bridge.handleAcp(signed('/acp/balance', { accountId: 2 }), deps)).status).toBe(403);
    expect(parse(await bridge.handleAcp(signed('/acp/balance/weapon', { accountId: 2, weapon: 'Pistol', value: '0.5' }), deps)).error).toBe('Keine Berechtigung');
    expect(parse(await bridge.handleAcp(signed('/acp/balance/weapon', { accountId: 1, weapon: 'Pistol', value: '9' }), deps)).error).toMatch(/Faktor/);
    expect((await bridge.handleAcp(signed('/acp/balance/weapon', { accountId: 1, weapon: 'Pistol', value: '0.5' }), deps)).status).toBe(200);
    // Admin-Log
    expect((await bridge.handleAcp(signed('/acp/log', { accountId: 2 }), deps)).status).toBe(403);
    const lg = parse(await bridge.handleAcp(signed('/acp/log', { accountId: 1, search: '100%_' }), deps)) as { entries: { admin: string }[]; more: boolean };
    expect([lg.entries[0]!.admin, lg.more]).toEqual(['Chef', false]);
    // Anti-Cheat ohne Treffer
    expect((await bridge.handleAcp(signed('/acp/ac/case', { accountId: 1, target: 'Niemand' }), deps)).status).toBe(404);
  });
  it('HTTP-Verteiler: POST nur für freigegebene Routen, Body-Grenze', async () => {
    http.resetHttpRoutes();
    http.registerHttpRoute('/img/', () => ({ status: 200, body: 'bild' }));
    http.registerHttpRoute('/acp/', (req) => bridge.handleAcp(req, deps), { post: true });
    expect((await http.dispatchHttp({ method: 'POST', path: '/img/a.jpg', body: '' })).status).toBe(405);
    expect((await http.dispatchHttp({ method: 'GET', path: '/acp/me' })).status).toBe(405);
    expect((await http.dispatchHttp({ method: 'POST', path: '/acp/me', body: 'x'.repeat(http.MAX_POST_BODY + 1) })).status).toBe(413);
    expect((await http.dispatchHttp(signed('/acp/me', { accountId: 1 }))).status).toBe(200);
  });
});

describe('Website leitet das ACP signiert weiter', () => {
  let server: Server;
  let base = '';
  let token = '';
  beforeAll(async () => {
    const web = await import('../src/server/web/server');
    const core = await import('../src/server/web/core');
    const config = core.loadWebConfig((k, d) => ({ islandv_acp_secret: SECRET, islandv_web_fivem_url: 'http://game' })[k] ?? d, '/nirgends');
    const sessions = new core.SessionStore(3_600_000, () => t);
    token = await sessions.create({ accountId: 1, discordId: '1', discordName: 'Chef', avatar: null });
    // „Spielserver“: ruft die echte Brücke mit dem, was die Website schickt
    const gameFetch = async (url: string, init: { headers: Record<string, string>; body: string }) => {
      const path = new URL(url).pathname.replace(/^\/islandv/, '');
      const r = await bridge.handleAcp({ method: 'POST', path, headers: init.headers, body: init.body }, deps);
      return { status: r.status, ok: r.status < 300, json: async () => JSON.parse(String(r.body)) };
    };
    server = createServer(web.createWebHandler({ config, db: fakeDb, sessions, fetch: gameFetch as never, now: () => t }));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const a = server.address();
    base = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('ohne Anmeldung 401, mit Anmeldung Daten vom Spielserver; Änderung nur per POST mit JSON und eigener Herkunft', async () => {
    expect((await fetch(base + '/api/acp/me')).status).toBe(401);
    const cookie = `iv_session=${token}`;
    expect(await (await fetch(base + '/api/acp/me', { headers: { cookie } })).json()).toMatchObject({ name: 'Chef', rights: { settings: true } });
    const post = (body: string, headers: Record<string, string> = {}) => fetch(base + '/api/acp/settings', { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...headers }, body });
    expect((await post('{"key":"acptest.wert","value":"8"}', { origin: 'https://boese.example' })).status).toBe(403);
    expect((await post('key=acptest.wert', { 'content-type': 'application/x-www-form-urlencoded' })).status).toBe(415);
    expect((await post('{"key":"acptest.wert","value":"8"}')).status).toBe(200);
    expect(settings.currentValue('acptest.wert')).toBe(8);
    const tool = await fetch(base + '/api/acp/tool', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ key: 'acptest.tool', actionId: 'mk', values: { farbe: 'rot', name: 'Web' }, accountId: 2 }) });
    expect(await tool.json()).toEqual({ ok: true, text: 'angelegt' }); // accountId aus dem Body zählt nicht, nur die Sitzung
    expect((await fetch(base + '/api/acp/ranks?fraktion=0', { headers: { cookie } })).status).toBe(400);
  });
});
