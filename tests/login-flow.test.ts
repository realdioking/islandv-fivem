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
  // 13.12.2026: Discord-Pflicht (First-Connect + Discord)
  getPlayerIdentifiers: () => ['license2:abc', 'license:old', 'discord:123456789012345678', 'ip:1.2.3.4'],
  getPlayerTokens: () => ['4:tok'],
  DropPlayer: (src: string, reason: string) => dropped.push({ src, reason }),
  SetPlayerModel: (_s: string, m: unknown) => models.push(m),
  source: 0,
});

const PW = md5('geheim');
const account = { id: 7, username: 'Tester', password: legacySha1(PW), password_v2: null as string | null, adminLevel: 2, banned: 0, timeban: null, fivem_license: null as string | null };
const account2 = { id: 8, username: 'Zweit', password: legacySha1(PW), password_v2: null as string | null, adminLevel: 0, banned: 0, timeban: null, fivem_license: null as string | null };
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
/** Speichern der Position künstlich verzögern (schneller Reconnect) */
let saveDelayMs = 0;

const fakeDb = {
  async query(sql: string, p: readonly SqlParam[] = []): Promise<Row[]> {
    if (sql.includes('FROM `account` WHERE `username`')) return p[0] === 'Tester' ? [{ ...account }] : p[0] === 'Zweit' ? [{ ...account2 }] : [];
    if (sql.includes('FROM `account` WHERE `fivem_license`')) return account.fivem_license === p[0] ? [{ ...account }] : [];
    if (sql.includes('FROM `characters` WHERE `account_id`')) return [{ id: 3, firstname: 'Max', lastname: 'Muster', moneyHand: 5, moneyBank: 6, level: 1, exp: 0, gender: 1 }];
    if (sql.includes('FROM `characters` WHERE `id` = ? AND `account_id`')) return p[0] === 3 && p[1] === 7 ? [{ id: 3 }] : [];
    if (sql.startsWith('SELECT * FROM `characters`')) return [{ id: 3, firstname: 'Max', lastname: 'Muster', created: 1, moneyHand: 5, x: 1, y: 2, z: 3, gender: 1 }];
    if (sql.includes('FROM `account` WHERE `id`')) return [{ adminJail: 0 }];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    if (saveDelayMs > 0 && sql.startsWith('UPDATE `characters`')) await sleep(saveDelayMs);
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
    // 13.12.2026: Auswahl-Daten als Objekt (Charakteranlage) – Liste unter characters
    const selectData = JSON.parse(String(charSelect!.args[1]));
    expect(selectData.characters[0]).toMatchObject({ id: 3, name: 'Max Muster', gender: true, cloth: [], skin: null });
    expect(typeof selectData.canCreate).toBe('boolean');
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `log_login`') && e.params[0] === 'Tester' && e.params[1] === 1)).toBe(true);
    expect(executed.filter((e) => e.sql.includes('account_identifiers')).map((e) => e.params)).toEqual([
      [7, 'license2', 'abc'],
      [7, 'license', 'old'],
      [7, 'discord', '123456789012345678'],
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
    await sleep(300); // Audit 12.12.2026: Position wird erst nach setStats (250 ms) gespeichert
    executed.length = 0;
    await fire('playerDropped', 2);
    await sleep(20);
    expect(characters.size).toBe(0);
    expect(executed.some((e) => e.sql.startsWith('UPDATE `characters` SET `x`') && e.params[0] === 10)).toBe(true);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `log_login`') && e.params[1] === 0)).toBe(true);
  });

  it('erkannte Lizenz: automatischer Login ohne Login-Fenster (13.12.2026), Doppel-Login-Schutz greift', async () => {
    await fire('iv:auth:clientReady', 5);
    // Lizenz ist seit dem Login von Spieler 2 an „Tester“ gebunden → kein Passwortfenster, direkt anmelden;
    // „Tester“ ist im Test noch von Spieler 2 belegt → Doppel-Login
    expect(emitted.some((e) => e.target === 5 && e.name === 'window_show' && e.args[0] === 'Login')).toBe(false);
    expect(dropped.at(-1)).toEqual({ src: '5', reason: 'Dieser Account ist bereits eingeloggt!' });
    await fire('login_sendInformation', 5, PW, 'Niemand');
    expect(namesTo(5)).not.toContain('login_failed');
  });
});

describe('Verlassen, Reconnect, Doppel-Login, Restart (Audit 12.12.2026)', () => {
  it('zwei gleichzeitige Logins auf denselben Account: genau einer kommt durch', async () => {
    const before = dropped.length;
    await Promise.all([fire('login_sendInformation', 40, PW, 'Zweit'), fire('login_sendInformation', 41, PW, 'Zweit')]);
    await sleep(600);
    const kicked = dropped.slice(before).filter((d) => d.reason === 'Dieser Account ist bereits eingeloggt!').map((d) => d.src);
    expect(kicked).toHaveLength(1);
    const ok = kicked[0] === '40' ? 41 : 40;
    expect(players.find(ok)!.accountId).toBe(8);
  });

  it('Verlassen läuft einmal; leaveSettled wartet auf das Speichern; neuer Charakter wird nicht ausgetragen', async () => {
    const L = await import('../src/server/character/lifecycle');
    const { Character } = await import('../src/server/character/character');
    const { hooks } = await import('../src/server/core/hooks');
    let hookRuns = 0;
    hooks.playerLeaving.add('test-count', () => void hookRuns++);
    const p = players.get(50);
    p.accountId = 50;
    const c = new Character(p, 50, 500);
    c.loaded = true;
    c.online = true;
    characters.set(50, c);
    saveDelayMs = 40;
    const first = L.leavePlayer(p, 50);
    const second = L.leavePlayer(p, 50);
    let settled = false;
    void L.leaveSettled(50).then(() => (settled = true));
    await sleep(10);
    expect(settled).toBe(false); // Speichern läuft noch
    expect(characters.get(50)).toBe(c);
    await Promise.all([first, second]);
    await sleep(0);
    expect(settled).toBe(true);
    expect(hookRuns).toBe(1);
    expect(characters.has(50)).toBe(false);
    // Neuer Charakter während des Speicherns bleibt eingetragen
    const p2 = players.get(51);
    p2.accountId = 51;
    const old = new Character(p2, 51, 510);
    characters.set(51, old);
    const job = L.leavePlayer(p2, 51);
    await sleep(5);
    const fresh = new Character(players.get(52), 51, 511);
    characters.set(51, fresh);
    await job;
    expect(characters.get(51)).toBe(fresh);
    saveDelayMs = 0;
  });

  it('Auto-Restart führt die Verlassen-Hooks vor dem Speichern aus', async () => {
    const { vi } = await import('vitest');
    const { hooks } = await import('../src/server/core/hooks');
    const { Character } = await import('../src/server/character/character');
    const seen: number[] = [];
    hooks.playerLeaving.add('test-restart', (p) => void seen.push(p.id));
    const p = players.get(60);
    p.accountId = 60;
    const c = new Character(p, 60, 600);
    c.loaded = true;
    c.online = true;
    characters.set(60, c);
    vi.useFakeTimers();
    try {
      const { scheduleRestart } = await import('../src/server/admin/restart');
      let quit = false;
      scheduleRestart(1, () => (quit = true));
      await vi.advanceTimersByTimeAsync(60_000);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(seen).toContain(60);
      expect(characters.has(60)).toBe(false);
      expect(quit).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
