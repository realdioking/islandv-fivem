import { beforeAll, describe, expect, it } from 'vitest';
import type { Row, SqlParam } from '../src/server/core/db';
import { legacySha1 } from '../src/server/core/password';
import { md5 } from '../src/shared/md5';

/**
 * Ablauftest für AUTH-01/02 und CORE-01 mit nachgebildeten FiveM-Globals und Datenbank.
 * Ersetzt keinen Test auf einem echten FXServer (siehe docs/STATUS.md).
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const dropped: { src: string; reason: string }[] = [];
const state = new Map<string, Map<string, unknown>>();
const buckets = new Map<string, number>();
const models: unknown[] = [];

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: () => 1,
  GetPlayerName: () => 'Anzeige',
  GetEntityCoords: () => [10, 20, 30],
  SetEntityCoords: () => undefined,
  SetEntityHeading: () => undefined,
  GetEntityHeading: () => 0,
  GetPedArmour: () => 0,
  SetPedArmour: () => undefined,
  GetEntityHealth: () => 200,
  SetPlayerRoutingBucket: (src: string, b: number) => buckets.set(src, b),
  GetPlayerRoutingBucket: (src: string) => buckets.get(src) ?? 0,
  Player: (src: string) => {
    if (!state.has(src)) state.set(src, new Map());
    const m = state.get(src)!;
    return { state: { set: (k: string, v: unknown) => m.set(k, v) } };
  },
  getPlayerIdentifiers: () => ['license2:abc', 'license:old', 'ip:1.2.3.4'],
  getPlayerTokens: () => ['4:tok'],
  DropPlayer: (src: string, reason: string) => dropped.push({ src, reason }),
  SetPlayerModel: (_s: string, m: unknown) => models.push(m),
  source: 0,
});

const PW = md5('geheim');
const account = { id: 7, username: 'Tester', password: legacySha1(PW), password_v2: null as string | null, adminLevel: 2, banned: 0, timeban: null, fivem_license: null as string | null };
const executed: { sql: string; params: readonly SqlParam[] }[] = [];

const fakeDb = {
  async query(sql: string, p: readonly SqlParam[] = []): Promise<Row[]> {
    if (sql.includes('FROM `account` WHERE `username`')) return p[0] === 'Tester' ? [{ ...account }] : [];
    if (sql.includes('FROM `account` WHERE `fivem_license`')) return account.fivem_license === p[0] ? [{ ...account }] : [];
    if (sql.includes('FROM `characters` WHERE `account_id`')) return [{ id: 3, firstname: 'Max', lastname: 'Muster', moneyHand: 5, moneyBank: 6, level: 1, exp: 0, gender: 1 }];
    if (sql.includes('FROM `characters` WHERE `id` = ? AND `account_id`')) return p[0] === 3 && p[1] === 7 ? [{ id: 3 }] : [];
    if (sql.startsWith('SELECT * FROM `characters`')) return [{ id: 3, firstname: 'Max', lastname: 'Muster', created: 1, moneyHand: 5, x: 1, y: 2, z: 3, gender: 1 }];
    if (sql.includes('FROM `account` WHERE `id`')) return [{ adminJail: 0 }];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.startsWith('UPDATE `account` SET `fivem_license`')) account.fivem_license = String(params[0]);
    if (sql.startsWith('UPDATE `account` SET `password_v2`')) account.password_v2 = String(params[0]);
    return { affectedRows: 1, insertId: 0 };
  },
};

const joined = new Set<number>();
async function fire(name: string, src: number, ...args: unknown[]): Promise<void> {
  // Erstes Event eines Spielers: Verbinden nachstellen (main.ts legt ihn bei playerJoining an).
  if (!joined.has(src)) {
    joined.add(src);
    players.get(src);
  }
  g.source = src;
  for (const h of handlers.get(name) ?? []) await h(...args);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const namesTo = (src: number) => emitted.filter((e) => e.target === src).map((e) => e.name);

let players: typeof import('../src/server/core/player').players;
let characters: typeof import('../src/server/character/character').characters;

beforeAll(async () => {
  const dbMod = await import('../src/server/core/db');
  dbMod.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  ({ players } = await import('../src/server/core/player'));
  ({ characters } = await import('../src/server/character/character'));
  (await import('../src/server/auth/login')).registerLogin();
  (await import('../src/server/character/lifecycle')).registerCharacterLifecycle();
});

describe('Login-Ablauf', () => {
  it('zeigt den Login-Bildschirm nur einmal', async () => {
    await fire('iv:auth:clientReady', 1);
    await fire('iv:auth:clientReady', 1);
    const names = namesTo(1);
    expect(names.filter((n) => n === 'window_show')).toHaveLength(1);
    expect(names).toEqual(expect.arrayContaining(['window_show', 'mouse_set', 'player_weather', 'freeze_set', 'cam_setpos']));
    expect(buckets.get('1')).toBeGreaterThanOrEqual(10000);
  });

  it('ignoriert login_select vor dem Login', async () => {
    await fire('login_select', 1, 3);
    expect(characters.size).toBe(0);
  });

  it('falsches Passwort und unbekannter Name zählen als Fehlversuch', async () => {
    await fire('login_sendInformation', 1, md5('falsch'), 'Tester');
    await fire('login_sendInformation', 1, PW, 'Niemand');
    await fire('login_sendInformation', 1, 'keinhash', 'Tester');
    expect(namesTo(1).filter((n) => n === 'login_failed')).toHaveLength(3);
    expect(players.find(1)!.accountId).toBeNull();
  });

  it('erfolgreicher Login bindet die Lizenz, rüstet den Hash auf und zeigt die Charakterauswahl', async () => {
    await fire('login_sendInformation', 2, PW, 'Tester');
    await sleep(600);
    const p = players.find(2)!;
    expect(p.accountId).toBe(7);
    expect(account.fivem_license).toBe('license2:abc');
    expect(account.password_v2).toMatch(/^scrypt\$/);
    expect(buckets.get('2')).toBe(7);
    const charSelect = emitted.find((e) => e.target === 2 && e.name === 'window_show' && e.args[0] === 'CharSelect');
    expect(JSON.parse(String(charSelect!.args[1]))[0]).toMatchObject({ id: 3, name: 'Max Muster', gender: true, cloth: [], skin: null });
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `log_login`') && e.params[0] === 'Tester' && e.params[1] === 1)).toBe(true);
    expect(executed.filter((e) => e.sql.includes('account_identifiers')).map((e) => e.params)).toEqual([
      [7, 'license2', 'abc'],
      [7, 'license', 'old'],
    ]);
    expect(state.get('2')!.get('adminRank')).toBe(2);
  });

  it('zweiter Login auf denselben Account wird getrennt', async () => {
    await fire('login_sendInformation', 3, PW, 'Tester');
    expect(dropped.at(-1)).toEqual({ src: '3', reason: 'Dieser Account ist bereits eingeloggt!' });
  });

  it('Login versteckt den eigenen Ped; Vorschau nur für eigene Charaktere, volles Aussehen, am Boden (12.12.2026)', async () => {
    expect(emitted.find((e) => e.name === 'iv:login:pedVisible')!.args).toEqual([false]); // Login-Bildschirm (Spieler 1)
    const skins = () => emitted.filter((e) => e.target === 2 && e.name === 'iv:skin:apply');
    const before = skins().length;
    await fire('charselect_preview', 2, 99);
    expect(skins()).toHaveLength(before);
    await fire('charselect_preview', 2, 3);
    const data = JSON.parse(String(skins().at(-1)!.args[0]));
    expect(data.appearance).toMatchObject({ deco: [], faceFeature: expect.any(Array), headOverlay: expect.any(Object), prop: expect.any(Object) });
    expect(data.at).toMatchObject({ ground: true });
    expect(emitted.filter((e) => e.target === 2 && e.name === 'iv:login:pedVisible').at(-1)!.args).toEqual([true]);
  });

  it('fremder Charakter wird abgelehnt, eigener genau einmal geladen, erneute Auswahl verworfen', async () => {
    await fire('login_select', 2, 99);
    expect(characters.size).toBe(0);
    // Zwei schnelle Auswahlen gleichzeitig: nur eine darf laden (Sperre vor dem await)
    const forced = () => namesTo(2).filter((n) => n === 'window_force').length;
    const before = forced();
    await Promise.all([fire('login_select', 2, 3), fire('login_select', 2, 3)]);
    expect(forced() - before).toBe(1);
    const c = characters.get(7)!;
    expect(c.fullName).toBe('Max Muster');
    expect(namesTo(2)).toEqual(expect.arrayContaining(['window_force', 'hud_show', 'chat_enable', 'cam_stop', 'moveSkyCamera']));
    expect(buckets.get('2')).toBe(0);
    await fire('login_select', 2, 3);
    expect(characters.get(7)).toBe(c);
  });

  it('Disconnect speichert und entfernt den Charakter', async () => {
    executed.length = 0;
    await fire('playerDropped', 2);
    await sleep(20);
    expect(characters.size).toBe(0);
    expect(executed.some((e) => e.sql.startsWith('UPDATE `characters` SET `x`') && e.params[0] === 10)).toBe(true);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `log_login`') && e.params[1] === 0)).toBe(true);
  });

  it('erkannter Account: Login-Fenster mit gesperrtem Namen, Server ignoriert einen anderen Namen', async () => {
    await fire('iv:auth:clientReady', 5);
    const show = emitted.find((e) => e.target === 5 && e.name === 'window_show' && e.args[0] === 'Login');
    expect(show!.args[1]).toBe('Tester');
    await fire('login_sendInformation', 5, PW, 'Niemand');
    // Name „Niemand“ wäre ein Fehlversuch; der Server nimmt „Tester“ (im Test noch von Spieler 2 belegt → Doppel-Login)
    expect(namesTo(5)).not.toContain('login_failed');
    expect(dropped.at(-1)).toEqual({ src: '5', reason: 'Dieser Account ist bereits eingeloggt!' });
  });
});
