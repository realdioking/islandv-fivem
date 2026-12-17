import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';
import { legacySha1 } from '../src/server/core/password';
import { md5 } from '../src/shared/md5';
import { createAccount, findAccountsSharingSteam, findAccountsSharingTokens, isSuffixVariant, sanitizeUsername, syncAccountName, uniqueUsername, withSuffix } from '../src/server/auth/registration';
import { createGuildChecker, discordAccountCreatedAt, discordCheckConfigured, loadDiscordAuthConfig, type DiscordAuthConfig } from '../src/server/auth/discord-guild';
import { connectionVerdict } from '../src/server/auth/connect';
import { AUTH_TEXT } from '../src/server/auth/messages';

/**
 * Account-Erstellung „First-Connect + Discord“ (Betreiberentscheidung 13.12.2026): Namensbereinigung, Neuanlage in
 * der Transaktion, Discord-Mitgliedsprüfung, Verbindungsprüfung, Ablauf mit nachgebildeter FiveM-Laufzeit.
 * Ersetzt keinen Test auf einem echten FXServer mit echter Discord-API.
 */

// ---------- FiveM-Globals ----------
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const dropped: { src: string; reason: string }[] = [];
const idents = new Map<string, string[]>();
const tokens = new Map<string, string[]>();
const convars = new Map<string, string>();
const webhooks: { url: string; body: string }[] = [];

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (n: string, fb: string) => convars.get(n) ?? fb,
  GetPlayerPed: () => 1,
  GetPlayerName: () => 'Fivem Anzeige',
  GetEntityCoords: () => [10, 20, 30],
  SetEntityCoords: () => undefined,
  SetEntityHeading: () => undefined,
  GetEntityHeading: () => 0,
  SetPlayerRoutingBucket: () => undefined,
  GetPlayerRoutingBucket: () => 0,
  Player: () => ({ state: { set: () => undefined } }),
  getPlayerIdentifiers: (src: string) => idents.get(String(src)) ?? [],
  getPlayerTokens: (src: string) => tokens.get(String(src)) ?? [],
  DropPlayer: (src: string, reason: string) => dropped.push({ src: String(src), reason }),
  SetPlayerModel: () => undefined,
  source: 0,
  fetch: async (url: string, init: { body?: string }) => {
    webhooks.push({ url, body: String(init?.body ?? '') });
    return { ok: true, status: 204 };
  },
});

// ---------- In-Memory-Accounts ----------
interface Acc {
  id: number;
  username: string;
  password: string;
  password_v2: string | null;
  adminLevel: number;
  banned: number;
  timeban: string | null;
  fivem_license: string | null;
  discordID: string;
  teamver: number;
  frakver: number;
}
let accounts: Acc[] = [];
let accountTokens: { account_id: number; token: string }[] = [];
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let lastId = 100;
let failNextInsertWith: { code: string; message: string } | null = null;
/** Namensabgleich: die nächsten n UPDATE username schlagen mit ER_DUP_ENTRY fehl */
let failNameUpdates = 0;
let identifierRows: { account_id: number; type: string; value: string }[] = [];

const acc = (a: Partial<Acc> & { id: number; username: string }): Acc => ({
  password: '',
  password_v2: null,
  adminLevel: 0,
  banned: 0,
  timeban: null,
  fivem_license: null,
  discordID: '0',
  teamver: 0,
  frakver: 0,
  ...a,
});
const lc = (s: unknown) => String(s).toLowerCase();

const fakeDb = {
  async query<T extends Row = Row>(sql: string, p: readonly SqlParam[] = []): Promise<T[]> {
    const out = (rows: object[]) => rows.map((r) => ({ ...r })) as unknown as T[];
    if (sql.includes('FROM `account_tokens` t JOIN `account` a')) {
      const own = Number(p[p.length - 1]);
      const list = p.slice(0, -1).map(String);
      const ids = [...new Set(accountTokens.filter((t) => list.includes(t.token) && t.account_id !== own).map((t) => t.account_id))];
      return out(accounts.filter((a) => ids.includes(a.id)));
    }
    if (sql.includes('FROM `account_identifiers` i JOIN `account` a')) {
      const ids = identifierRows.filter((r) => r.type === p[0] && r.value === p[1]).map((r) => r.account_id);
      return out(accounts.filter((a) => ids.includes(a.id)).sort((x, y) => x.id - y.id));
    }
    if (sql.includes('WHERE `username` = ? AND `id` <> ?')) return out(accounts.filter((a) => lc(a.username) === lc(p[0]) && a.id !== p[1]));
    if (sql.includes('WHERE `fivem_license` = ?')) return out(accounts.filter((a) => a.fivem_license === p[0]));
    if (sql.includes('WHERE `discordID` = ? AND `id` <> ?')) return out(accounts.filter((a) => a.discordID === String(p[0]) && a.id !== p[1]));
    if (sql.includes('WHERE `discordID` = ?')) return out(accounts.filter((a) => a.discordID === String(p[0])));
    if (sql.includes('WHERE `username` = ?')) return out(accounts.filter((a) => lc(a.username) === lc(p[0])));
    if (sql.includes('FROM `account` WHERE `id` = ?')) return out(accounts.filter((a) => a.id === p[0]));
    if (sql.includes('FROM `account` WHERE `id`')) return out([{ adminJail: 0 }]);
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.startsWith('INSERT INTO `account` ')) {
      if (failNextInsertWith) {
        const e = Object.assign(new Error(failNextInsertWith.message), { code: failNextInsertWith.code });
        failNextInsertWith = null;
        throw e;
      }
      const id = ++lastId;
      accounts.push(acc({ id, username: String(params[0]), discordID: String(params[1]), fivem_license: String(params[2]) }));
      return { affectedRows: 1, insertId: id };
    }
    if (sql.startsWith('UPDATE `account` SET `discordID`')) {
      const a = accounts.find((x) => x.id === params[1] && x.discordID === '0');
      if (a) a.discordID = String(params[0]);
      return { affectedRows: a ? 1 : 0, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `account` SET `fivem_license`')) {
      const a = accounts.find((x) => x.id === params[1] && x.fivem_license === null);
      if (a) a.fivem_license = String(params[0]);
      return { affectedRows: a ? 1 : 0, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `account` SET `username`')) {
      if (failNameUpdates > 0) {
        failNameUpdates--;
        throw Object.assign(new Error("Duplicate entry 'x' for key 'uq_account_username'"), { code: 'ER_DUP_ENTRY' });
      }
      const a = accounts.find((x) => x.id === params[1]);
      if (a) a.username = String(params[0]);
      return { affectedRows: a ? 1 : 0, insertId: 0 };
    }
    if (sql.startsWith('INSERT INTO `account_identifiers`')) {
      const [account_id, type, value] = [Number(params[0]), String(params[1]), String(params[2])];
      if (!identifierRows.some((r) => r.account_id === account_id && r.type === type && r.value === value)) identifierRows.push({ account_id, type, value });
    }
    if (sql.startsWith('INSERT INTO `account_tokens`')) accountTokens.push({ account_id: Number(params[0]), token: String(params[1]) });
    return { affectedRows: 1, insertId: 0 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb as unknown as Queryable);
  },
};
const q = fakeDb as unknown as Queryable;

const D1 = '123456789012345678';
const D2 = '223456789012345678';
const D3 = '323456789012345678';
const D4 = '423456789012345678';

// ---------- reine Funktionen ----------
describe('Accountname aus Discord', () => {
  it('bereinigt auf erlaubte Zeichen und Länge', () => {
    expect(sanitizeUsername('Max Mustermann')).toBe('Max_Mustermann');
    expect(sanitizeUsername('  ✨ 𝓙𝓸𝓷𝓪𝓼 ✨ ')).toBe('Jonas');
    expect(sanitizeUsername('Jürgen-Ölmann')).toBe('Jürgen-Ölmann');
    expect(sanitizeUsername("x'; DROP TABLE account; --")).toBe('x_DROP_TABLE_account');
    expect(sanitizeUsername('__..--')).toBe('Spieler');
    expect(sanitizeUsername('\u0000​')).toBe('Spieler');
    const long = sanitizeUsername('a'.repeat(50));
    expect(Array.from(long)).toHaveLength(32);
    expect(Array.from(withSuffix('ä'.repeat(32), 12))).toHaveLength(32);
    expect(withSuffix('ä'.repeat(32), 12).endsWith('12')).toBe(true);
  });

  it('macht Namen eindeutig (ohne Rücksicht auf Groß-/Kleinschreibung)', async () => {
    accounts = [acc({ id: 1, username: 'Max' }), acc({ id: 2, username: 'max2' })];
    expect(await uniqueUsername(q, 'Neu')).toBe('Neu');
    expect(await uniqueUsername(q, 'MAX')).toBe('MAX3');
  });
});

describe('Neuanlage in der Transaktion', () => {
  beforeEach(() => {
    accounts = [acc({ id: 1, username: 'Max', discordID: D1, fivem_license: 'license2:a' })];
    executed.length = 0;
  });

  it('legt den Account mit Lizenz, Discord-ID, leerem Passwort und eindeutigem Namen an', async () => {
    const r = await createAccount(fakeDb, { name: 'max', discordId: D2, license: 'license2:b' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.account).toMatchObject({ username: 'max2', fivem_license: 'license2:b', discordID: D2 });
    const ins = executed.find((e) => e.sql.startsWith('INSERT INTO `account` '))!;
    expect(ins.sql).toContain("VALUES (?, '', ?, '', ?, NOW())");
    expect(ins.params).toEqual(['max2', D2, 'license2:b']);
  });

  it('bricht ohne Schreiben ab, wenn Lizenz oder Discord-ID vergeben sind', async () => {
    expect(await createAccount(fakeDb, { name: 'x', discordId: D2, license: 'license2:a' })).toEqual({ ok: false, reason: 'license' });
    expect(await createAccount(fakeDb, { name: 'x', discordId: D1, license: 'license2:z' })).toEqual({ ok: false, reason: 'discord' });
    expect(executed.some((e) => e.sql.startsWith('INSERT'))).toBe(false);
  });

  it('UNIQUE-Konflikt: Name → neuer Versuch, Discord-ID → Abbruch', async () => {
    failNextInsertWith = { code: 'ER_DUP_ENTRY', message: "Duplicate entry 'Neu' for key 'uq_account_username'" };
    const r = await createAccount(fakeDb, { name: 'Neu', discordId: D2, license: 'license2:b' });
    expect(r.ok).toBe(true);
    failNextInsertWith = { code: 'ER_DUP_ENTRY', message: "Duplicate entry '4234' for key 'uq_account_discord'" };
    expect(await createAccount(fakeDb, { name: 'Neu', discordId: D3, license: 'license2:c' })).toEqual({ ok: false, reason: 'discord' });
  });

  it('gleichzeitige Neuanlagen mit derselben Discord-ID: genau eine gelingt', async () => {
    const [a, b] = await Promise.all([
      createAccount(fakeDb, { name: 'A', discordId: D3, license: 'license2:x' }),
      createAccount(fakeDb, { name: 'B', discordId: D3, license: 'license2:y' }),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
  });

  it('findet Accounts mit gleichen Geräte-Kennungen (ohne den eigenen)', async () => {
    accounts.push(acc({ id: 2, username: 'Gebannt', banned: 1 }));
    accountTokens = [
      { account_id: 1, token: '3:aaa' },
      { account_id: 2, token: '4:bbb' },
      { account_id: 9, token: '5:own' },
    ];
    const found = await findAccountsSharingTokens(q, 9, ['3:aaa', '4:bbb', '5:own', '3:aaa']);
    expect(found).toEqual([
      { id: 1, username: 'Max', banned: false },
      { id: 2, username: 'Gebannt', banned: true },
    ]);
    expect(await findAccountsSharingTokens(q, 9, [])).toEqual([]);
  });
});

describe('Discord-Mitgliedsprüfung (Bot, REST)', () => {
  const cfg: DiscordAuthConfig = { botToken: 'TESTTOKEN', guildId: '987654321098765432', invite: '' };
  const res = (status: number, body: unknown) => ({ status, ok: status < 300, json: async () => body }) as unknown as Response;

  it('Mitglied: Anzeigename aus global_name, sonst username; Ergebnis wird kurz gespeichert', async () => {
    const calls: { url: string; auth: string }[] = [];
    let t = 0;
    const checker = createGuildChecker(cfg, {
      now: () => t,
      fetch: (async (url: string, init: { headers: Record<string, string> }) => {
        calls.push({ url, auth: init.headers.Authorization! });
        return res(200, { user: { username: 'maxi', global_name: 'Max M' } });
      }) as unknown as typeof fetch,
    });
    expect(await checker.check(D1)).toEqual({ status: 'member', name: 'Max M', roles: [] });
    expect(await checker.check(D1)).toEqual({ status: 'member', name: 'Max M', roles: [] });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`https://discord.com/api/v10/guilds/${cfg.guildId}/members/${D1}`);
    expect(calls[0]!.auth).toBe('Bot TESTTOKEN');
    t = 61_000;
    await checker.check(D1);
    expect(calls).toHaveLength(2);
  });

  it('kein Mitglied (10007), unbekannter Server, Token ungültig, Ratenlimit, Zeitüberschreitung', async () => {
    const seq = [res(404, { code: 10007 }), res(404, { code: 10004 }), res(401, {}), res(429, {})];
    const checker = createGuildChecker(cfg, { fetch: (async () => seq.shift()!) as unknown as typeof fetch });
    expect(await checker.check(D1)).toEqual({ status: 'notMember' });
    expect((await checker.check(D2)).status).toBe('error');
    expect((await checker.check(D3)).status).toBe('error');
    expect((await checker.check(D4)).status).toBe('error');

    const hanging = createGuildChecker(cfg, {
      timeoutMs: 20,
      fetch: ((_u: string, init: { signal: AbortSignal }) =>
        new Promise((_r, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof fetch,
    });
    const r = await hanging.check(D1);
    expect(r).toMatchObject({ status: 'error' });
    expect((r as { detail: string }).detail).toContain('Zeitüberschreitung');
  });

  it('Fehler werden nicht gespeichert; ohne Konfiguration „unconfigured“; Token nicht in der Ausgabe', async () => {
    let n = 0;
    const checker = createGuildChecker(cfg, { fetch: (async () => (n++ === 0 ? res(500, {}) : res(200, { user: { username: 'u' } }))) as unknown as typeof fetch });
    expect((await checker.check(D1)).status).toBe('error');
    expect(await checker.check(D1)).toEqual({ status: 'member', name: 'u', roles: [] });
    expect(await createGuildChecker({ ...cfg, botToken: '' }).check(D1)).toEqual({ status: 'unconfigured' });
    expect(discordCheckConfigured({ ...cfg, guildId: 'abc' })).toBe(false);
    const loaded = loadDiscordAuthConfig((n2, fb) => ({ islandv_discord_bot_token: ' tok ', islandv_discord_guild_id: '987654321098765432' })[n2] ?? fb);
    expect(loaded).toEqual({ botToken: 'tok', guildId: '987654321098765432', invite: '' });
  });

  it('Alter des Discord-Kontos aus der ID', () => {
    // 175928847299117063 = 2016-04-30T11:18:25.796Z (Beispiel aus der Discord-Doku)
    expect(discordAccountCreatedAt('175928847299117063')!.toISOString()).toBe('2016-04-30T11:18:25.796Z');
    expect(discordAccountCreatedAt('0')).toBeNull();
  });
});

describe('Verbindungsprüfung (Deferrals)', () => {
  beforeEach(() => {
    accounts = [
      acc({ id: 1, username: 'Gebunden', fivem_license: 'license2:a', discordID: D1 }),
      acc({ id: 2, username: 'OhneDiscord', fivem_license: 'license2:b' }),
      acc({ id: 3, username: 'Gesperrt', discordID: D3, banned: 1 }),
      acc({ id: 4, username: 'Alt', discordID: D4, fivem_license: 'license2:alt' }),
    ];
  });
  it('Lizenz und Discord sind Pflicht', async () => {
    expect(await connectionVerdict(q, ['discord:' + D2])).toBe(AUTH_TEXT.noLicense);
    expect(await connectionVerdict(q, ['license2:neu'])).toBe(AUTH_TEXT.discordMissing);
  });
  it('passt / neu / Bann über Discord-ID / falsche Discord-ID / Discord vergeben / andere Lizenz', async () => {
    expect(await connectionVerdict(q, ['license2:a', 'discord:' + D1])).toBeNull();
    expect(await connectionVerdict(q, ['license2:neu', 'discord:' + D2])).toBeNull();
    expect(await connectionVerdict(q, ['license2:neu', 'discord:' + D3])).toBe('Du bist gebannt!');
    expect(await connectionVerdict(q, ['license2:a', 'discord:' + D2])).toBe(AUTH_TEXT.discordMismatch);
    expect(await connectionVerdict(q, ['license2:b', 'discord:' + D1])).toBe(AUTH_TEXT.discordTaken);
    expect(await connectionVerdict(q, ['license2:b', 'discord:' + D2])).toBeNull();
    expect(await connectionVerdict(q, ['license2:neu', 'discord:' + D4])).toBe(AUTH_TEXT.discordOtherLicense);
  });
});

// ---------- Ablauf mit nachgebildeter Laufzeit ----------
let players: typeof import('../src/server/core/player').players;
let setDiscordAuth: typeof import('../src/server/auth/discord-guild').setDiscordAuth;
let settings: typeof import('../src/server/core/server-settings');
const RULES_ROLE = '1456731947564007458';
let memberResult: import('../src/server/auth/discord-guild').MemberCheck = { status: 'member', name: 'Discord Name', roles: [RULES_ROLE] };
const BOT: DiscordAuthConfig = { botToken: 'TESTTOKEN', guildId: '987654321098765432', invite: 'https://discord.gg/islandv' };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let nextSrc = 200;
async function connect(ids: string[], toks: string[] = []): Promise<number> {
  const src = nextSrc++;
  idents.set(String(src), ids);
  tokens.set(String(src), toks);
  players.get(src);
  g.source = src;
  for (const h of handlers.get('iv:auth:clientReady') ?? []) await h();
  return src;
}
async function fire(name: string, src: number, ...args: unknown[]): Promise<void> {
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
}
const kickOf = (src: number) => dropped.find((d) => d.src === String(src))?.reason;
const shown = (src: number, win: string) => emitted.filter((e) => e.target === src && e.name === 'window_show' && e.args[0] === win);

beforeAll(async () => {
  const dbMod = await import('../src/server/core/db');
  dbMod.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  ({ players } = await import('../src/server/core/player'));
  ({ setDiscordAuth } = await import('../src/server/auth/discord-guild'));
  settings = await import('../src/server/core/server-settings');
  (await import('../src/server/auth/login')).registerLogin();
});

describe('Anmeldeablauf First-Connect + Discord', () => {
  beforeEach(() => {
    accountTokens = [];
    executed.length = 0;
    convars.clear();
    memberResult = { status: 'member', name: 'Discord Name', roles: [RULES_ROLE] };
    setDiscordAuth(BOT, { check: async () => memberResult, clearCache: () => undefined, forget: () => undefined });
    settings.resetSettingValues();
  });

  it('bekannte Lizenz + passende Discord-ID: automatischer Login ohne Login-Fenster', async () => {
    accounts = [acc({ id: 11, username: 'Auto', fivem_license: 'license2:auto', discordID: D1 })];
    const src = await connect(['license2:auto', 'discord:' + D1], ['3:dev']);
    await sleep(600);
    expect(players.find(src)!.accountId).toBe(11);
    expect(shown(src, 'Login')).toHaveLength(0);
    expect(shown(src, 'CharSelect')).toHaveLength(1);
    expect(emitted.some((e) => e.target === src && e.name === 'iv:auth:loggedIn')).toBe(true);
    expect(accountTokens).toContainEqual({ account_id: 11, token: '3:dev' });
    // Passwort-Login ist bei erkannter Lizenz gesperrt
    await fire('login_sendInformation', src, md5('x'), 'Auto');
    expect(emitted.some((e) => e.target === src && e.name === 'login_failed')).toBe(false);
  });

  it('Lizenz-Account ohne Discord-ID: Discord wird gebunden; fremde Discord-ID → Abweisung', async () => {
    accounts = [acc({ id: 12, username: 'NochOhne', fivem_license: 'license2:ohne' }), acc({ id: 13, username: 'Andere', discordID: D3 })];
    const ok = await connect(['license2:ohne', 'discord:' + D2]);
    expect(players.find(ok)!.accountId).toBe(12);
    expect(accounts[0]!.discordID).toBe(D2);

    accounts.push(acc({ id: 14, username: 'Ohne2', fivem_license: 'license2:ohne2' }));
    const bad = await connect(['license2:ohne2', 'discord:' + D3]);
    expect(kickOf(bad)).toBe(AUTH_TEXT.discordTaken);
    expect(accounts.find((a) => a.id === 14)!.discordID).toBe('0');

    accounts.push(acc({ id: 15, username: 'Fremd', fivem_license: 'license2:fremd', discordID: D4 }));
    const mismatch = await connect(['license2:fremd', 'discord:' + D1]);
    expect(kickOf(mismatch)).toBe(AUTH_TEXT.discordMismatch);
  });

  it('ohne Discord-Identifier: Abweisung mit Hinweis auf die Desktop-App', async () => {
    accounts = [];
    const src = await connect(['license2:nodiscord']);
    expect(kickOf(src)).toBe(AUTH_TEXT.discordMissing);
  });

  it('RageMP-Account (Discord-ID bekannt, keine Lizenz): einmalig Passwort, danach Lizenz gebunden', async () => {
    const PW = md5('geheim');
    accounts = [acc({ id: 16, username: 'Altspieler', password: legacySha1(PW), discordID: D1 })];
    const src = await connect(['license2:altneu', 'discord:' + D1]);
    const win = shown(src, 'Login');
    expect(JSON.parse(String(win[0]!.args[1]))).toEqual({ mode: 'link', name: 'Altspieler' });
    // Neuanlage ist in diesem Modus nicht möglich
    await fire('login_createAccount', src);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `account` '))).toBe(false);
    await fire('login_sendInformation', src, PW, 'Egal');
    await sleep(600);
    expect(players.find(src)!.accountId).toBe(16);
    expect(accounts[0]!.fivem_license).toBe('license2:altneu');
    expect(accounts[0]!.password_v2).toBeNull(); // Fake-DB speichert den Hash nicht; Aufruf geprüft:
    expect(executed.some((e) => e.sql.startsWith('UPDATE `account` SET `password_v2`'))).toBe(true);
  });

  it('RageMP-Account ohne Discord-ID über die Auswahl verknüpfen: Lizenz und Discord werden gebunden', async () => {
    const PW = md5('alt');
    accounts = [acc({ id: 17, username: 'OhneAlles', password: legacySha1(PW) })];
    const src = await connect(['license2:l17', 'discord:' + D2]);
    expect(JSON.parse(String(shown(src, 'Login')[0]!.args[1]))).toEqual({ mode: 'choose', name: '' });
    await fire('login_sendInformation', src, PW, 'OhneAlles');
    expect(players.find(src)!.accountId).toBe(17);
    expect(accounts[0]).toMatchObject({ fivem_license: 'license2:l17', discordID: D2 });
  });

  it('Neuanlage: Mitglied → Account mit Discord-Namen, automatischer Login', async () => {
    accounts = [acc({ id: 18, username: 'Discord_Name' })];
    const src = await connect(['license2:neu1', 'discord:' + D3], ['3:new']);
    await fire('login_createAccount', src);
    await sleep(600);
    const created = accounts.find((a) => a.fivem_license === 'license2:neu1')!;
    expect(created).toMatchObject({ username: 'Discord_Name2', discordID: D3 });
    expect(players.find(src)!.accountId).toBe(created.id);
    expect(shown(src, 'CharSelect')).toHaveLength(1);
    // zweiter Klick legt nichts mehr an
    await fire('login_createAccount', src);
    expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `account` '))).toHaveLength(1);
  });

  it('Neuanlage: kein Mitglied → Einladungslink; Discord-Störung → später erneut', async () => {
    accounts = [];
    memberResult = { status: 'notMember' };
    const a = await connect(['license2:neu2', 'discord:' + D1]);
    await fire('login_createAccount', a);
    expect(kickOf(a)).toContain('https://discord.gg/islandv');
    memberResult = { status: 'error', detail: 'HTTP 500' };
    const b = await connect(['license2:neu3', 'discord:' + D2]);
    await fire('login_createAccount', b);
    expect(kickOf(b)).toBe(AUTH_TEXT.discordUnavailable);
    expect(accounts).toHaveLength(0);
  });

  it('RULESROLE: ohne Regelwerk-Rolle → Link zum Regelwerk; nach dem Klick (Rolle da) → angelegt; Einstellung aus → angelegt', async () => {
    accounts = [];
    memberResult = { status: 'member', name: 'Ohne Rolle', roles: ['111111111111111111'] };
    const a = await connect(['license2:rule1', 'discord:' + D1]);
    await fire('login_createAccount', a);
    expect(kickOf(a)).toContain('Regelwerk');
    expect(kickOf(a)).toContain('https://discord.com/channels/987654321098765432/892457691287527494/1583204198680633534');
    expect(kickOf(a)).toContain('Akzeptieren');
    expect(accounts).toHaveLength(0);
    memberResult = { status: 'member', name: 'Mit Rolle', roles: [RULES_ROLE] }; // Button geklickt, Bot hat die Rolle vergeben
    const b = await connect(['license2:rule2', 'discord:' + D2]);
    await fire('login_createAccount', b);
    await sleep(600);
    expect(accounts.find((x) => x.fivem_license === 'license2:rule2')).toBeTruthy();
    memberResult = { status: 'member', name: 'Ohne Rolle', roles: [] };
    await settings.setSetting(fakeDb as never, 'auth.rulesRoleRequired', false, 1);
    const c = await connect(['license2:rule3', 'discord:' + D3]);
    await fire('login_createAccount', c);
    await sleep(600);
    expect(accounts.find((x) => x.fivem_license === 'license2:rule3')).toBeTruthy();
  });

  it('RULESROLE: Zwischenspeicher noch ohne Rolle (gerade geklickt) → frische Nachfrage bei Discord, angelegt', async () => {
    accounts = [];
    let fresh = false;
    const forgotten: string[] = [];
    setDiscordAuth(BOT, {
      check: async () => (fresh ? { status: 'member', name: 'Frisch', roles: [RULES_ROLE] } : { status: 'member', name: 'Alt', roles: [] }),
      clearCache: () => undefined,
      forget: (id) => {
        forgotten.push(id);
        fresh = true;
      },
    });
    const a = await connect(['license2:rule4', 'discord:' + D1]);
    await fire('login_createAccount', a);
    await sleep(600);
    expect(forgotten).toEqual([D1]);
    expect(accounts.find((x) => x.fivem_license === 'license2:rule4')).toBeTruthy();
  });

  it('ohne Bot-Konfiguration: live abgewiesen, Testserver legt an (Name aus FiveM) und verweist aufs Team', async () => {
    accounts = [];
    setDiscordAuth({ botToken: '', guildId: '', invite: '' }, { check: async () => ({ status: 'unconfigured' }), clearCache: () => undefined, forget: () => undefined });
    const live = await connect(['license2:neu4', 'discord:' + D1]);
    await fire('login_createAccount', live);
    expect(kickOf(live)).toBe(AUTH_TEXT.creationDisabled);
    expect(accounts).toHaveLength(0);

    convars.set('islandv_testserver', 'true');
    const test = await connect(['license2:neu5', 'discord:' + D2]);
    await fire('login_createAccount', test);
    expect(accounts[0]).toMatchObject({ username: 'Fivem_Anzeige', discordID: D2, fivem_license: 'license2:neu5' });
    expect(kickOf(test)).toContain('Fivem_Anzeige');
    expect(kickOf(test)).toContain('Testserver ist nur für Teammitglieder');
  });

  it('Mindestalter des Discord-Kontos (Einstellung, Standard aus)', async () => {
    accounts = [];
    await settings.setSetting(q, 'auth.discordMinAgeDays', 36500 / 10, 1);
    const young = await connect(['license2:neu6', 'discord:' + '1182000000000000000']); // Dez. 2023
    await fire('login_createAccount', young);
    expect(kickOf(young)).toContain('3650 Tage');
    await settings.setSetting(q, 'auth.discordMinAgeDays', 30, 1);
    const old = await connect(['license2:neu7', 'discord:' + '175928847299117063']); // April 2016
    await fire('login_createAccount', old);
    expect(accounts).toHaveLength(1);
  });

  it('Multiaccount: gleiche Geräte-Kennung → Account trotzdem angelegt, Hinweis an Team, log_anticheat, Webhook', async () => {
    accounts = [acc({ id: 30, username: 'Erstaccount', fivem_license: 'license2:erst', discordID: D1 })];
    accountTokens = [{ account_id: 30, token: '3:same' }];
    convars.set('islandv_webhook_anticheat', 'https://example.invalid/hook');
    // Admin mit geladenem Charakter (Teamhinweise gehen an Level ≥ 3)
    const { characters } = await import('../src/server/character/character');
    const admin = players.get(399);
    admin.data.set('adminlevel', 5);
    characters.set(399, { player: admin, toggleChat: false } as unknown as import('../src/server/character/character').Character);
    webhooks.length = 0;
    try {
      const src = await connect(['license2:zweit', 'discord:' + D2], ['3:same', '4:other']);
      await fire('login_createAccount', src);
      const created = accounts.find((a) => a.fivem_license === 'license2:zweit')!;
      expect(created).toBeTruthy();
      expect(players.find(src)!.accountId).toBe(created.id);
      expect(kickOf(src)).toBeUndefined();
      const note = emitted.find((e) => e.target === 399 && e.name === 'notification_send');
      expect(String(note!.args[0])).toContain('Erstaccount (Acc 30)');
      const ac = executed.find((e) => e.sql.startsWith('INSERT INTO `log_anticheat`'))!;
      expect(ac.params[0]).toBe(created.id);
      expect(String(ac.params[2])).toContain('Multiaccount-Hinweis');
      expect(webhooks.some((w) => w.url === 'https://example.invalid/hook' && w.body.includes('Erstaccount'))).toBe(true);
    } finally {
      characters.delete(399);
    }
  });

  it('Bann gilt weiter: gesperrter Account per Lizenz und per Discord-ID', async () => {
    accounts = [acc({ id: 40, username: 'Bann', fivem_license: 'license2:bann', discordID: D1, banned: 1 }), acc({ id: 41, username: 'Gesperrt2', discordID: D2, banned: 1 })];
    const a = await connect(['license2:bann', 'discord:' + D1]);
    expect(kickOf(a)).toBe('Du bist gebannt!');
    // Discord-ID eines gebannten (nicht gebundenen) Accounts: Verknüpfung angeboten, Neuanlage abgewiesen
    accounts.push(acc({ id: 42, username: 'Neben', fivem_license: 'license2:neben' }));
    const b = await connect(['license2:neben', 'discord:' + D2]);
    expect(kickOf(b)).toBe('Du bist gebannt!');
  });

  it('Doppel-Login-Schutz bleibt: zweiter automatischer Login auf denselben Account wird getrennt', async () => {
    accounts = [acc({ id: 50, username: 'Doppelt', fivem_license: 'license2:dop', discordID: D1 })];
    const [a, b] = await Promise.all([connect(['license2:dop', 'discord:' + D1]), connect(['license2:dop', 'discord:' + D1])]);
    const kicked = [a, b].filter((s) => kickOf(s) === 'Dieser Account ist bereits eingeloggt!');
    expect(kicked).toHaveLength(1);
  });

  it('Neuanlage-Event ohne Auswahl-Modus (z. B. manipulierter Client vor dem Login-Fenster) wird ignoriert', async () => {
    accounts = [];
    const src = nextSrc++;
    idents.set(String(src), ['license2:direct', 'discord:' + D1]);
    players.get(src);
    await fire('login_createAccount', src);
    expect(accounts).toHaveLength(0);
  });
});

// ---------- Nachtrag 13.12.2026: Accountname folgt Discord, Steam-ID ----------
const S1 = '110000100000001';
const S2 = '110000100000002';

describe('Namensabgleich Accountname ↔ Discord (syncAccountName)', () => {
  beforeEach(() => {
    executed.length = 0;
    failNameUpdates = 0;
  });

  it('geänderter Discord-Name → Account umbenannt, log_admin mit vorher/nachher', async () => {
    accounts = [acc({ id: 60, username: 'AlterName', discordID: D1 })];
    expect(await syncAccountName(fakeDb, 60, 'Neuer Name')).toEqual({ status: 'renamed', username: 'Neuer_Name', before: 'AlterName' });
    expect(accounts[0]!.username).toBe('Neuer_Name');
    const logRow = executed.find((e) => e.sql.startsWith('INSERT INTO `log_admin`'))!;
    expect(logRow.params).toEqual([60, 'Accountname', expect.stringContaining('AlterName → Neuer_Name'), 60, 'AlterName', 'Neuer_Name']);
  });

  it('gleicher Name → nichts geschrieben; Groß-/Kleinschreibung wird übernommen', async () => {
    accounts = [acc({ id: 61, username: 'Max', discordID: D1 })];
    expect(await syncAccountName(fakeDb, 61, 'Max')).toEqual({ status: 'unchanged', username: 'Max' });
    expect(executed.some((e) => e.sql.startsWith('UPDATE') || e.sql.startsWith('INSERT'))).toBe(false);
    expect(await syncAccountName(fakeDb, 61, 'MAX')).toMatchObject({ status: 'renamed', username: 'MAX' });
  });

  it('Name belegt → Zahl angehängt; Variante bleibt beim nächsten Abgleich stabil', async () => {
    accounts = [acc({ id: 62, username: 'Max' }), acc({ id: 63, username: 'Andere', discordID: D2 })];
    expect(await syncAccountName(fakeDb, 63, 'max')).toMatchObject({ status: 'renamed', username: 'max2' });
    executed.length = 0;
    expect(await syncAccountName(fakeDb, 63, 'max')).toEqual({ status: 'unchanged', username: 'max2' });
    expect(executed).toHaveLength(0);
    // Wird „Max“ frei, darf die Variante bleiben? Nein – Ziel ist der Discord-Name selbst
    accounts[0]!.username = 'Weg';
    expect(await syncAccountName(fakeDb, 63, 'max')).toMatchObject({ status: 'renamed', username: 'max' });
  });

  it('UNIQUE-Konflikt: neuer Versuch, nach drei Konflikten bleibt der Name', async () => {
    accounts = [acc({ id: 64, username: 'Vorher', discordID: D1 })];
    failNameUpdates = 1;
    expect(await syncAccountName(fakeDb, 64, 'Nachher')).toMatchObject({ status: 'renamed', username: 'Nachher' });
    accounts[0]!.username = 'Vorher';
    failNameUpdates = 3;
    expect(await syncAccountName(fakeDb, 64, 'Nachher')).toMatchObject({ status: 'failed', username: 'Vorher' });
    expect(accounts[0]!.username).toBe('Vorher');
    expect(await syncAccountName(fakeDb, 64, '   ')).toMatchObject({ status: 'failed' });
  });

  it('Zahl-Varianten erkennen', () => {
    expect(isSuffixVariant('Max2', 'Max')).toBe(true);
    expect(isSuffixVariant('Max12345', 'Max')).toBe(true);
    expect(isSuffixVariant('Max', 'Max')).toBe(false);
    expect(isSuffixVariant('Max1', 'Max')).toBe(false);
    expect(isSuffixVariant('Maxi2', 'Max')).toBe(false);
    expect(isSuffixVariant('Agent0072', 'Agent007')).toBe(true);
    expect(isSuffixVariant(withSuffix('a'.repeat(32), 7), 'a'.repeat(32))).toBe(true);
  });
});

describe('Namensabgleich beim Login', () => {
  beforeEach(() => {
    executed.length = 0;
    failNameUpdates = 0;
    identifierRows = [];
    convars.clear();
    memberResult = { status: 'member', name: 'Discord Neu', roles: [RULES_ROLE] };
    setDiscordAuth(BOT, { check: async () => memberResult, clearCache: () => undefined, forget: () => undefined });
    settings.resetSettingValues();
  });

  it('automatischer Login übernimmt den neuen Discord-Namen (Spieler-Objekt, Login-Log)', async () => {
    accounts = [acc({ id: 70, username: 'AltName', fivem_license: 'license2:n70', discordID: D1 })];
    const src = await connect(['license2:n70', 'discord:' + D1]);
    expect(players.find(src)!.accountId).toBe(70);
    expect(players.find(src)!.accountName).toBe('Discord_Neu');
    expect(accounts[0]!.username).toBe('Discord_Neu');
    const login = executed.find((e) => e.sql.startsWith('INSERT INTO `log_login`'))!;
    expect(login.params[0]).toBe('Discord_Neu');
  });

  it('Bot nicht eingerichtet, Discord-Störung oder kein Mitglied → Name bleibt, Login klappt', async () => {
    accounts = [acc({ id: 71, username: 'Bleibt', fivem_license: 'license2:n71', discordID: D1 })];
    setDiscordAuth({ botToken: '', guildId: '', invite: '' }, { check: async () => ({ status: 'unconfigured' }), clearCache: () => undefined, forget: () => undefined });
    const a = await connect(['license2:n71', 'discord:' + D1]);
    expect(players.find(a)!.accountName).toBe('Bleibt');
    players.find(a)!.accountId = null; // Sitzung beenden (Doppel-Login-Schutz)

    setDiscordAuth(BOT, { check: async () => memberResult, clearCache: () => undefined, forget: () => undefined });
    for (const r of [{ status: 'error', detail: 'HTTP 500' }, { status: 'notMember' }] as const) {
      memberResult = r;
      const s = await connect(['license2:n71', 'discord:' + D1]);
      expect(players.find(s)!.accountId).toBe(71);
      expect(players.find(s)!.accountName).toBe('Bleibt');
      players.find(s)!.accountId = null;
    }
    expect(accounts[0]!.username).toBe('Bleibt');
    expect(executed.some((e) => e.sql.startsWith('UPDATE `account` SET `username`'))).toBe(false);
  });

  it('Discord antwortet nicht → Login nach kurzer Wartezeit ohne Abgleich', async () => {
    accounts = [acc({ id: 72, username: 'Langsam', fivem_license: 'license2:n72', discordID: D1 })];
    setDiscordAuth(BOT, { check: () => new Promise(() => undefined), clearCache: () => undefined, forget: () => undefined });
    const t0 = Date.now();
    const src = await connect(['license2:n72', 'discord:' + D1]);
    expect(Date.now() - t0).toBeLessThan(4000);
    expect(players.find(src)!.accountId).toBe(72);
    expect(players.find(src)!.accountName).toBe('Langsam');
  });

  it('Einstellung auth.discordNameSync aus → kein Abgleich', async () => {
    accounts = [acc({ id: 73, username: 'Fest', fivem_license: 'license2:n73', discordID: D1 })];
    await settings.setSetting(q, 'auth.discordNameSync', false, 1);
    const src = await connect(['license2:n73', 'discord:' + D1]);
    expect(players.find(src)!.accountName).toBe('Fest');
    expect(accounts[0]!.username).toBe('Fest');
  });
});

describe('Steam-ID (freiwillig): Bann und Multiaccount-Hinweis', () => {
  beforeEach(() => {
    executed.length = 0;
    identifierRows = [];
    convars.clear();
    setDiscordAuth(BOT, { check: async () => ({ status: 'member', name: '' }), clearCache: () => undefined, forget: () => undefined });
    settings.resetSettingValues();
  });

  it('Bann über die Steam-ID beim Verbinden (Perma- und Zeitbann); ohne Steam keine Prüfung', async () => {
    accounts = [acc({ id: 80, username: 'Gebannt', banned: 1, discordID: D3 }), acc({ id: 81, username: 'Zeit', timeban: '2099-01-01 00:00:00', discordID: D4 })];
    identifierRows = [
      { account_id: 80, type: 'steam', value: S1 },
      { account_id: 81, type: 'steam', value: S2 },
    ];
    expect(await connectionVerdict(q, ['license2:s1', 'discord:' + D1, 'steam:' + S1])).toBe('Du bist gebannt!');
    expect(await connectionVerdict(q, ['license2:s2', 'discord:' + D2, 'steam:' + S2])).toContain('Du hast noch einen Bann!');
    expect(await connectionVerdict(q, ['license2:s1', 'discord:' + D1])).toBeNull();
    expect(await connectionVerdict(q, ['license2:s1', 'discord:' + D1, 'steam:110000100000099'])).toBeNull();
    // Ungültiger Steam-Wert wird nicht abgefragt
    expect(await connectionVerdict(q, ['license2:s1', 'discord:' + D1, 'steam:xyz'])).toBeNull();
  });

  it('Steam-ID schon an anderem Account → Hinweis (log_anticheat, Webhook), Login klappt; nur beim ersten Mal', async () => {
    accounts = [acc({ id: 82, username: 'Erster' }), acc({ id: 83, username: 'Zweiter', fivem_license: 'license2:s83', discordID: D2 })];
    identifierRows = [{ account_id: 82, type: 'steam', value: S1 }];
    convars.set('islandv_webhook_anticheat', 'https://example.invalid/hook');
    webhooks.length = 0;
    const src = await connect(['license2:s83', 'discord:' + D2, 'steam:' + S1]);
    expect(players.find(src)!.accountId).toBe(83);
    expect(kickOf(src)).toBeUndefined();
    const ac = executed.filter((e) => e.sql.startsWith('INSERT INTO `log_anticheat`'));
    expect(ac).toHaveLength(1);
    expect(ac[0]!.params[0]).toBe(83);
    expect(String(ac[0]!.params[2])).toContain('Steam-ID');
    expect(String(ac[0]!.params[2])).toContain('Erster (Acc 82)');
    expect(String(ac[0]!.params[2])).not.toContain(S1);
    expect(webhooks.some((w) => w.url === 'https://example.invalid/hook' && w.body.includes('Steam-ID'))).toBe(true);
    // Paar jetzt gespeichert → beim nächsten Login kein neuer Hinweis
    expect(identifierRows).toContainEqual({ account_id: 83, type: 'steam', value: S1 });
    expect(await findAccountsSharingSteam(q, 83, S1)).toEqual([]);
    // Ein dritter Account mit derselben Steam-ID meldet wieder (beide bisherigen)
    expect((await findAccountsSharingSteam(q, 84, S1)).map((a) => a.id)).toEqual([82, 83]);
  });

  it('ohne Steam: kein Hinweis, kein Bann, Login normal', async () => {
    accounts = [acc({ id: 85, username: 'OhneSteam', fivem_license: 'license2:s85', discordID: D1 })];
    const src = await connect(['license2:s85', 'discord:' + D1]);
    expect(players.find(src)!.accountId).toBe(85);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `log_anticheat`'))).toBe(false);
    expect(await findAccountsSharingSteam(q, 85, undefined)).toEqual([]);
  });

  it('Bann über Steam-ID greift auch beim Login (gebannter Zweitaccount)', async () => {
    accounts = [acc({ id: 86, username: 'Gesperrt', banned: 1 }), acc({ id: 87, username: 'Neben', fivem_license: 'license2:s87', discordID: D1 })];
    identifierRows = [{ account_id: 86, type: 'steam', value: S2 }];
    const src = await connect(['license2:s87', 'discord:' + D1, 'steam:' + S2]);
    expect(kickOf(src)).toBe('Du bist gebannt!');
    expect(players.find(src)?.accountId ?? null).toBeNull();
  });
});
