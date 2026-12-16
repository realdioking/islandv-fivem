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
/** Gesamtprüfung 13.12.2026: so viele Charakter-Updates schlagen fehl (kurze DB-Störung) */
let failCharUpdates = 0;
/** Gesamtprüfung 13.12.2026 (Perf.): gleichzeitige Charakter-Updates messen; DB komplett weg (auch SELECT 1) */
let inflight = 0;
let maxInflight = 0;
let dbDown = false;

const fakeDb = {
  async query(sql: string, p: readonly SqlParam[] = []): Promise<Row[]> {
    if (dbDown && sql === 'SELECT 1') throw new Error('DB weg');
    if (sql.includes('FROM `account` WHERE `username`')) return p[0] === 'Tester' ? [{ ...account }] : p[0] === 'Zweit' ? [{ ...account2 }] : [];
    if (sql.includes('FROM `account` WHERE `fivem_license`')) return account.fivem_license === p[0] ? [{ ...account }] : [];
    if (sql.includes('FROM `characters` WHERE `account_id`')) return [{ id: 3, firstname: 'Max', lastname: 'Muster', moneyHand: 5, moneyBank: 6, level: 1, exp: 0, gender: 1 }];
    if (sql.includes('FROM `characters` WHERE `id` = ? AND `account_id`')) return p[0] === 3 && p[1] === 7 ? [{ id: 3 }] : [];
    if (sql.startsWith('SELECT * FROM `characters`')) return [{ id: 3, firstname: 'Max', lastname: 'Muster', created: 1, moneyHand: 5, x: 1, y: 2, z: 3, gender: 1 }];
    if (sql.includes('FROM `account` WHERE `id`')) return [{ adminJail: 0 }];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    if (saveDelayMs > 0 && sql.startsWith('UPDATE `characters`')) {
      inflight++;
      maxInflight = Math.max(maxInflight, inflight);
      await sleep(saveDelayMs);
      inflight--;
    }
    if (failCharUpdates > 0 && sql.startsWith('UPDATE `characters`')) {
      failCharUpdates--;
      throw new Error('DB kurz weg');
    }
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
  // Gesamtprüfung 13.12.2026: login_sendInformation gilt nur nach dem Login-Fenster (loginMode link/choose) – nachstellen
  if (name === 'login_sendInformation' && !players.get(src).data.has('loginMode')) players.get(src).data.set('loginMode', 'choose');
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
    const visibleBefore = emitted.filter((e) => e.target === 2 && e.name === 'iv:login:pedVisible').length;
    await Promise.all([fire('login_select', 2, 3), fire('login_select', 2, 3)]);
    expect(forced() - before).toBe(1);
    // 15.12.2026: das Laden blendet den eigenen Ped serverseitig wieder ein (nicht nur Vorschau/Client)
    const visibleAfter = emitted.filter((e) => e.target === 2 && e.name === 'iv:login:pedVisible').slice(visibleBefore);
    expect(visibleAfter.map((e) => e.args[0])).toEqual([true]);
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

describe('Gesamtprüfung 13.12.2026: Login-Sperren', () => {
  it('login_sendInformation vor dem Login-Fenster (ohne loginMode) wird verworfen', async () => {
    players.get(70);
    g.source = 70;
    for (const h of handlers.get('login_sendInformation') ?? []) await h(PW, 'Zweit');
    await sleep(50);
    expect(players.find(70)!.accountId).toBeNull();
    expect(namesTo(70)).not.toContain('login_failed');
  });

  it('nach dem 3. Fehlversuch wird bis zum Kick kein weiteres Passwort geprüft', async () => {
    const before = executed.length;
    await fire('login_sendInformation', 1, PW, 'Tester'); // Spieler 1 hat bereits 3 Fehlversuche
    expect(players.find(1)!.accountId).toBeNull();
    expect(executed.length).toBe(before);
  });

  it('Lizenz eines anderen Accounts wird nicht ein zweites Mal gebunden', async () => {
    const { bindLicense } = await import('../src/server/auth/accounts');
    const q = {
      query: async () => [{ id: 7 }],
      execute: async () => {
        throw new Error('darf nicht schreiben');
      },
    };
    expect(await bindLicense(q as never, 8, 'license2:abc')).toBe(false);
  });

  it('Fehler beim Login-Bildschirm: Markierung zurück, Kick mit Meldung statt 5 min Hängen', async () => {
    const orig = fakeDb.query;
    fakeDb.query = async () => {
      throw new Error('DB weg');
    };
    try {
      await fire('iv:auth:clientReady', 71);
    } finally {
      fakeDb.query = orig;
    }
    expect(dropped.find((d) => d.src === '71')!.reason).toContain('Serverfehler');
    expect(players.get(71).data.has('loginScreenShown')).toBe(false);
  });

  it('Fehler während der Anmeldung: Kick mit Meldung, loginBusy wird freigegeben', async () => {
    const orig = fakeDb.query;
    fakeDb.query = async () => {
      throw new Error('DB weg');
    };
    try {
      await fire('login_sendInformation', 72, PW, 'Tester');
    } finally {
      fakeDb.query = orig;
    }
    expect(dropped.find((d) => d.src === '72')!.reason).toContain('Serverfehler');
    expect(players.get(72).data.has('loginBusy')).toBe(false);
  });
});

describe('Verlassen, Reconnect, Doppel-Login, Restart (Audit 12.12.2026)', () => {
  it('zwei gleichzeitige Logins auf denselben Account: genau einer kommt durch', async () => {
    const before = dropped.length;
    // Gesamtprüfung 13.12.2026: dieselbe Lizenz darf nicht an einen zweiten Account gebunden werden – alle Testspieler
    // teilen sich eine Lizenz, daher ist Account 8 hier schon an sie gebunden
    account2.fivem_license = 'license2:abc';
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

  it('Gesamtprüfung 13.12.2026: Speicherfehler beim Verlassen → begrenzte Wiederholung, Reconnect wartet', async () => {
    const { vi } = await import('vitest');
    const L = await import('../src/server/character/lifecycle');
    const { Character } = await import('../src/server/character/character');
    const p = players.get(55);
    p.accountId = 55;
    const c = new Character(p, 55, 550);
    c.loaded = true;
    c.online = true;
    characters.set(55, c);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      failCharUpdates = 2; // die ersten beiden Versuche scheitern
      const before = executed.length;
      const job = L.leavePlayer(p, 55);
      let settled = false;
      void L.leaveSettled(55).then(() => (settled = true));
      await vi.advanceTimersByTimeAsync(0);
      expect(characters.get(55)).toBe(c); // noch nicht ausgetragen
      await vi.advanceTimersByTimeAsync(L.LEAVE_SAVE_RETRY_MS);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(L.LEAVE_SAVE_RETRY_MS);
      await job;
      expect(failCharUpdates).toBe(0);
      expect(executed.slice(before).some((e) => e.sql.startsWith('UPDATE `characters`'))).toBe(true); // 3. Versuch gespeichert
      expect(characters.has(55)).toBe(false);
      // dauerhaft gestört: nach 3 Versuchen aufgeben (keine Endlosschleife), trotzdem austragen
      const p2 = players.get(56);
      p2.accountId = 56;
      const c2 = new Character(p2, 56, 560);
      c2.loaded = true;
      c2.online = true;
      characters.set(56, c2);
      failCharUpdates = 99;
      const job2 = L.leavePlayer(p2, 56);
      await vi.advanceTimersByTimeAsync(L.LEAVE_SAVE_RETRY_MS * (L.LEAVE_SAVE_RETRIES + 1));
      await job2;
      expect(failCharUpdates).toBe(99 - (L.LEAVE_SAVE_RETRIES + 1));
      expect(characters.has(56)).toBe(false);
    } finally {
      failCharUpdates = 0;
      vi.useRealTimers();
    }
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
  it('QUITFAIL: scheitert das Beenden, sind Verbindungen wieder offen und die Kennung ist markiert', async () => {
    const { vi } = await import('vitest');
    vi.useFakeTimers();
    try {
      const { scheduleRestart, restartQuitFailed, QUIT_CHECK_MS } = await import('../src/server/admin/restart');
      const { world } = await import('../src/server/core/world');
      let quit = 0;
      const id = scheduleRestart(1, () => quit++);
      await vi.advanceTimersByTimeAsync(60_000);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(quit).toBe(1);
      expect(world.allowConnect).toBe(false);
      expect(restartQuitFailed(id)).toBe(false);
      await vi.advanceTimersByTimeAsync(QUIT_CHECK_MS);
      expect(world.allowConnect).toBe(true);
      expect(restartQuitFailed(id)).toBe(true);
      expect(quit).toBe(1); // kein zweiter Versuch von selbst
    } finally {
      vi.useRealTimers();
    }
  });
  it('UPDATERESTART: Countdown gezielt abbrechbar, ein neuerer /restart bleibt unberührt', async () => {
    const { vi } = await import('vitest');
    vi.useFakeTimers();
    try {
      const { scheduleRestart, cancelRestart, restartPending } = await import('../src/server/admin/restart');
      let quit = 0;
      const a = scheduleRestart(1, () => quit++);
      expect(restartPending(a)).toBe(true);
      expect(cancelRestart(a)).toBe(true);
      expect(restartPending(a)).toBe(false);
      await vi.advanceTimersByTimeAsync(70_000);
      expect(quit).toBe(0);
      // A geplant, dann /restart (B) – Abbruch von A darf B nicht treffen
      const a2 = scheduleRestart(5, () => quit++);
      const b = scheduleRestart(5, () => quit++);
      expect(cancelRestart(a2)).toBe(false);
      expect(restartPending(b)).toBe(true);
      expect(cancelRestart(b)).toBe(true);
      expect(cancelRestart()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
  it('Gesamtprüfung 13.12.2026 (Perf.): Neustart speichert begrenzt parallel, Hooks je Spieler vor dem Speichern', async () => {
    const { hooks } = await import('../src/server/core/hooks');
    const { Character } = await import('../src/server/character/character');
    const R = await import('../src/server/admin/restart');
    const order: string[] = [];
    hooks.playerLeaving.add('test-order', (p) => void order.push('hook:' + p.id));
    const mine: number[] = [];
    for (let i = 0; i < 20; i++) {
      const p = players.get(700 + i);
      p.accountId = 700 + i;
      const c = new Character(p, 700 + i, 7000 + i);
      c.loaded = true;
      c.online = true;
      characters.set(700 + i, c);
      mine.push(700 + i);
    }
    saveDelayMs = 20;
    inflight = maxInflight = 0;
    const before = executed.length;
    const t0 = Date.now();
    try {
      const r = await R.saveAllForRestart();
      expect(r.aborted).toBe(false);
      expect(r.unsaved).toEqual([]);
    } finally {
      saveDelayMs = 0;
    }
    expect(maxInflight).toBeGreaterThan(1);
    expect(maxInflight).toBeLessThanOrEqual(R.RESTART_SAVE_CONCURRENCY);
    expect(Date.now() - t0).toBeLessThan(20 * 20 * 3); // seriell wären es mehrere Anweisungen × 20 ms × 20 Spieler
    for (const acc of mine) expect(characters.has(acc)).toBe(false);
    // je Spieler: Hook vor dem eigenen Charakter-Update
    const saved = executed.slice(before).filter((e) => e.sql.startsWith('UPDATE `characters`'));
    for (const acc of mine) expect(saved.some((e) => e.params.includes(acc - 700 + 7000))).toBe(true);
    expect(order.filter((x) => x.startsWith('hook:7')).length).toBe(20);
  });

  it('Gesamtprüfung 13.12.2026 (Perf.): Neustart bei DB-Ausfall bricht global ab statt je Spieler zu wiederholen', async () => {
    const { Character } = await import('../src/server/character/character');
    const R = await import('../src/server/admin/restart');
    for (let i = 0; i < 30; i++) {
      const p = players.get(800 + i);
      p.accountId = 800 + i;
      const c = new Character(p, 800 + i, 8000 + i);
      c.loaded = true;
      c.online = true;
      characters.set(800 + i, c);
    }
    failCharUpdates = 100_000;
    dbDown = true;
    const t0 = Date.now();
    try {
      const r = await R.saveAllForRestart();
      expect(r.aborted).toBe(true);
      // keine 2-s-Wartezeiten je Spieler (vorher 30 × 2 × 2 s)
      expect(Date.now() - t0).toBeLessThan(1500);
      // höchstens die bereits gestarteten Spieler haben einen Versuch gemacht, niemand wurde wiederholt
      expect(100_000 - failCharUpdates).toBeLessThanOrEqual(R.RESTART_SAVE_CONCURRENCY);
      // nicht gestartete Charaktere bleiben eingetragen und werden gemeldet
      expect(r.unsaved.length).toBeGreaterThanOrEqual(30 - R.RESTART_SAVE_CONCURRENCY);
    } finally {
      failCharUpdates = 0;
      dbDown = false;
      for (let i = 0; i < 30; i++) characters.delete(800 + i);
    }
  });
});
