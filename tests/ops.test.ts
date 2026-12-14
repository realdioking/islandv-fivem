import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';
import './support/sql-record';

/**
 * OPS – Betriebs-Paket (13.12.2026): Fehlertelemetrie-Server (ops/client-errors), Tagesbericht Wirtschaft
 * (ops/economy-report), Support-Kontext (ops/support-context) samt Einhängen in laptop/tickets. Datenbank und Natives
 * sind nachgebildet – ersetzt keinen Test gegen MariaDB und nicht den Ingame-Test.
 */
type Fn = (...a: unknown[]) => unknown;
const handlers = new Map<string, Fn[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const buckets = new Map<number, number>();
const hookCalls: { url: string; body: string }[] = [];
const convars: Record<string, string> = { islandv_webhook_errors: 'https://hook.invalid/errors', islandv_webhook_economy: 'https://hook.invalid/economy' };
let vehicleOf: Record<number, number> = {};

Object.assign(globalThis, {
  on: (n: string, f: Fn) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: Fn) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (n: string, fb: string) => convars[n] ?? fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  SetEntityCoords: (e: number, x: number, y: number, z: number) => coords.set(e, [x, y, z]),
  GetEntityHeading: () => 0,
  GetEntityHealth: () => 180,
  GetPedArmour: () => 25,
  GetPlayerRoutingBucket: (src: string) => buckets.get(Number(src)) ?? 0,
  SetPlayerRoutingBucket: () => undefined,
  GetVehiclePedIsIn: (ped: number) => vehicleOf[ped] ?? 0,
  GetPedInVehicleSeat: (veh: number, seat: number) => (seat === -1 && veh === 900 ? 2 : 0),
  GetEntityModel: () => 0x1234,
  GetVehicleNumberPlateText: () => ' IV 123 ',
  GetPlayerPing: () => 30,
  Player: () => ({ state: { set: () => undefined } }),
  fetch: async (url: string, init: { body: string }) => {
    hookCalls.push({ url, body: init.body });
    return { ok: true, status: 204 };
  },
  source: 0,
});

/* ---------- Datenbank im Speicher (nur die benutzten Abfragen) ---------- */
type Answer = (sql: string, params: readonly SqlParam[]) => Row[] | undefined;
let answer: Answer = () => undefined;
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let failExecute = false;
const fakeDb = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    return (answer(sql, params) ?? []) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    if (failExecute) throw new Error('DB weg');
    executed.push({ sql, params });
    return { affectedRows: 1, insertId: executed.length };
  },
  async transaction<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb as unknown as Queryable);
  },
};

let CE: typeof import('../src/server/ops/client-errors');
let ER: typeof import('../src/server/ops/economy-report');
let SC: typeof import('../src/server/ops/support-context');
let LD: typeof import('../src/server/ops/last-death');
let TK: typeof import('../src/server/laptop/tickets');
let reg: typeof import('../src/server/chat/registry');
let settings: typeof import('../src/server/core/server-settings');
type Ch = import('../src/server/character/character').Character;
let admin: Ch;
let pl: Ch;
let neighbour: Ch;
let farAway: Ch;
let otherDim: Ch;

const texts = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { header: string; text: string });
const call = async (name: string, src: number, ...args: unknown[]) => {
  (globalThis as { source: number }).source = src;
  for (const f of handlers.get(name) ?? []) await f(...args);
};
const say = async (c: Ch, message: string) => {
  const words = message.split(' ');
  await reg.commandHandler(words[0]!)!({ p: c.player, c, message, words, check: message.toLowerCase().split(' ') });
};

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  settings = await import('../src/server/core/server-settings');
  CE = await import('../src/server/ops/client-errors');
  ER = await import('../src/server/ops/economy-report');
  SC = await import('../src/server/ops/support-context');
  LD = await import('../src/server/ops/last-death');
  TK = await import('../src/server/laptop/tickets');
  reg = await import('../src/server/chat/registry');
  (await import('../src/server/ops')).registerOps();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const { setAdminLevel } = await import('../src/server/core/permissions');
  const mk = (src: number, first: string, acc: string, level: number, pos: number[]): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = acc;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    setAdminLevel(p, level);
    coords.set(src, pos);
    return c;
  };
  admin = mk(1, 'Ada', 'AdaAcc', 8, [500, 500, 10]);
  pl = mk(2, 'Udo', 'UdoAcc', 0, [100, 200, 30]);
  neighbour = mk(3, 'Nina', 'NinaAcc', 0, [103, 204, 30]);
  farAway = mk(4, 'Fritz', 'FritzAcc', 0, [400, 200, 30]);
  otherDim = mk(5, 'Dora', 'DoraAcc', 0, [101, 200, 30]);
  buckets.set(5, 7);
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  hookCalls.length = 0;
  failExecute = false;
  answer = () => undefined;
  settings.resetSettingValues();
});

/* ---------- 1. Fehlertelemetrie ---------- */

function storeWithClock(start = Date.UTC(2026, 11, 13, 10, 0, 0)) {
  let now = start;
  const alerts: import('../src/server/core/discord').DiscordEmbed[] = [];
  const warns: string[] = [];
  const store = new CE.ClientErrorStore({
    now: () => now,
    settings: () => ({ minIntervalMs: 8_000, alertCooldownMs: 24 * CE.HOUR_MS, alertsPerHour: 3, alerts: true }),
    alert: (e) => alerts.push(e),
    logWarn: (m) => warns.push(m),
    logDebug: () => undefined,
  });
  return { store, alerts, warns, advance: (ms: number) => (now += ms), now: () => now };
}
const reporter = (playerId: number, accountId: number | null = playerId * 10) => ({ playerId, accountId, accountName: `Acc${playerId}`, characterId: accountId ? playerId * 100 : null, characterName: accountId ? `Name ${playerId}` : '' });
const rep = (...entries: Partial<import('../src/shared/error-telemetry').ErrorEntry>[]) => ({
  version: '0.1.0',
  dropped: 0,
  entries: entries.map((e) => ({ source: 'nui' as const, origin: 'vue', message: 'Fehler', stack: '', window: 'Phone', count: 1, ...e })),
});

describe('OPS 1 – Fehlertelemetrie (Server)', () => {
  it('fasst gleiche Fehler zusammen, zählt Accounts, meldet neue Fehlerart einmal je Zeitraum an Discord', () => {
    const { store, alerts, warns, advance } = storeWithClock();
    expect(store.accept(reporter(1), rep({ message: 'Cannot read x of 1', count: 3 }))).toBe('ok');
    advance(10_000);
    expect(store.accept(reporter(2), rep({ message: 'Cannot read x of 2', count: 2 }))).toBe('ok');
    expect(warns.filter((w) => w.startsWith('Neue Fehlerart'))).toHaveLength(1);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.description).toContain('Cannot read x of 1');
    const top = store.top(24, 10);
    expect(top).toHaveLength(1);
    expect(top[0]).toMatchObject({ count: 5, accounts: 2, source: 'nui', window: 'Phone' });
    // nach Ablauf des Zeitraums wieder eine Meldung
    advance(24 * CE.HOUR_MS);
    store.accept(reporter(1), rep({ message: 'Cannot read x of 3' }));
    expect(alerts).toHaveLength(2);
  });

  it('Ratenlimit je Spieler, Obergrenze Discord-Meldungen je Stunde, leere Meldungen', () => {
    const { store, alerts, advance } = storeWithClock();
    expect(store.accept(reporter(1), rep({ message: 'A' }))).toBe('ok');
    expect(store.accept(reporter(1), rep({ message: 'B' }))).toBe('rateLimited');
    expect(store.takeRateLimited()).toBe(1);
    expect(store.accept(reporter(2), rep({ message: 'C' }, { message: 'D', source: 'client' }, { message: 'E' }))).toBe('ok');
    expect(alerts).toHaveLength(3); // alertsPerHour = 3
    advance(9_000);
    expect(store.accept(reporter(1), { version: '', entries: [], dropped: 0 })).toBe('empty');
    store.forgetPlayer(1);
    expect(store.accept(reporter(1), rep({ message: 'F' }))).toBe('ok');
    expect(alerts).toHaveLength(3);
  });

  it('Stundenzähler: top(1) nur die letzte Stunde; ausstehende Zeilen je Fehlerart und Stunde; Wiederherstellen', () => {
    const { store, advance } = storeWithClock();
    store.accept(reporter(1), rep({ message: 'alt', count: 7 }));
    advance(2 * CE.HOUR_MS);
    store.accept(reporter(1), rep({ message: 'neu', count: 2 }));
    expect(store.top(1, 10).map((t) => t.message)).toEqual(['neu']);
    expect(store.top(24, 10).map((t) => `${t.message}:${t.count}`)).toEqual(['alt:7', 'neu:2']);
    const rows = store.takePending();
    expect(rows).toHaveLength(2);
    expect(store.takePending()).toHaveLength(0);
    store.restorePending(rows);
    expect(store.takePending().reduce((a, r) => a + r.count, 0)).toBe(9);
  });

  it('letzte Fehler je Account (für den Support-Kontext), höchstens RECENT_PER_ACCOUNT, nicht eingeloggt ohne Eintrag', () => {
    const { store, advance } = storeWithClock();
    for (let i = 0; i < CE.RECENT_PER_ACCOUNT + 2; i++) {
      store.accept(reporter(1), rep({ message: `Fehler Nummer ${'abcdefghij'[i]}` }));
      advance(10_000);
    }
    expect(store.recentOf(10)).toHaveLength(CE.RECENT_PER_ACCOUNT);
    expect(store.recentOf(10)[0]!.message).toBe('Fehler Nummer g');
    store.accept(reporter(3, null), rep({ message: 'Login kaputt' }));
    expect(store.top(1, 10).find((t) => t.message === 'Login kaputt')!.accounts).toBe(0);
  });

  it('Event ops_clientErrors (auch ohne Login): bereinigt, Account vom Server, Speichern stapelweise, /fehler mit Recht', async () => {
    CE.startClientErrors({ ...CE.realStoreDeps(), settings: () => ({ minIntervalMs: 0, alertCooldownMs: CE.HOUR_MS, alertsPerHour: 20, alerts: true }) });
    try {
      const payload = JSON.stringify({ version: '0.1.0', entries: [{ source: 'client', origin: 'event x', message: 'kaputt password=geheim', stack: 'at f (client.js:1:2)', window: 'Inventory', count: 2, accountId: 999 }] });
      await call('ops_clientErrors', 2, payload);
      await call('ops_clientErrors', 2, 'kein json');
      const store = CE.clientErrorStore()!;
      expect(store.recentOf(20)[0]).toMatchObject({ message: 'kaputt password=[entfernt]', count: 2, window: 'Inventory' });
      expect(store.recentOf(999)).toHaveLength(0);
      await CE.flushClientErrors();
      const ins = executed.find((e) => e.sql.startsWith('INSERT INTO `log_client_error`'))!;
      expect(ins.sql).toContain('ON DUPLICATE KEY UPDATE `count` = `count` + VALUES(`count`)');
      expect(ins.params).toContain(20); // last_account_id vom Server
      expect(ins.params.join(' ')).not.toContain('geheim');
      // ohne Recht: nichts
      await say(pl, '/fehler');
      expect(texts(2)).toHaveLength(0);
      answer = (sql) => (sql.includes('FROM `log_client_error`') ? [{ fingerprint: 'abcdef0123456789', source: 'client', origin: 'event x', message: 'kaputt', window_name: 'Inventory', total: 5, last: '2026-12-13 10:00:00' }] : undefined);
      await say(admin, '/fehler');
      const t = texts(1);
      expect(t[0]!.text).toContain('Häufigste Fehler der letzten 24 h (Datenbank)');
      expect(t[1]).toMatchObject({ header: 'abcdef01 · 5×' });
      await say(admin, '/fehler 99');
      expect(texts(1).at(-1)!.text).toContain('Verwendung');
      // Datenbankfehler: Zähler bleiben im Speicher
      await call('ops_clientErrors', 2, payload);
      failExecute = true;
      await CE.flushClientErrors();
      failExecute = false;
      await CE.flushClientErrors();
      expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `log_client_error`'))).toHaveLength(2);
      // Discord gesammelt, URL nur aus Convar, ohne Geheimnisse
      await vi.waitFor(() => expect(hookCalls.some((h) => h.url === 'https://hook.invalid/errors')).toBe(true), { timeout: CE.ALERT_FLUSH_MS + 2_000 });
      expect(hookCalls.map((h) => h.body).join('')).not.toContain('geheim');
    } finally {
      CE.stopClientErrors();
    }
  }, 20_000);

  it('topFromDb rechnet Stundenbeginn und liefert Kennung/Zähler', async () => {
    let seen: readonly SqlParam[] = [];
    const q = {
      query: async (_sql: string, params: readonly SqlParam[]) => {
        seen = params;
        return [{ fingerprint: '0011223344556677', source: 'nui', message: 'x', total: '12', last: '2026-12-13 09:59:00' }];
      },
      execute: async () => ({ affectedRows: 0, insertId: 0 }),
    } as unknown as Queryable;
    const r = await CE.topFromDb(q, 24, 5, new Date(2026, 11, 13, 10, 30).getTime());
    expect(seen).toEqual(['2026-12-12 11:00:00', 5]);
    expect(r[0]).toMatchObject({ id: '00112233', source: 'nui', count: 12, lastSeen: '13.12.2026 09:59:00' });
  });
});

/* ---------- 2. Tagesbericht Wirtschaft ---------- */

function economyAnswers(prev: Row | null, extra: Partial<Record<string, Row[]>> = {}): Answer {
  return (sql) => {
    if (sql.includes('FROM `characters`') && sql.includes('SUM(`moneyHand`)')) return [{ hand: 100_000.4, bank: 900_000, n: 12 }];
    if (sql.includes('FROM `fraction`')) return [{ money: 500_000 }];
    if (sql.includes('FROM `business`')) return [{ money: 250_000 }];
    if (sql.includes('FROM `economy_snapshot`') && sql.includes('`day` < ?')) return prev ? [prev] : [];
    if (sql.includes('MAX(`day`)')) return extra.maxDay ?? [{ day: null }];
    if (sql.includes('GROUP BY `reason`') && sql.includes('`amount` > 0')) return [{ reason: 'Payday', total: 40_000, n: 20 }, { reason: 'Gehalt # $', total: 10_000, n: 5 }];
    if (sql.includes('GROUP BY `reason`') && sql.includes('`amount` < 0')) return [{ reason: 'Fahrzeugkauf', total: -30_000, n: 2 }];
    if (sql.includes('FROM `log_money`') && sql.includes('`inSum`')) return [{ inSum: 50_000, outSum: 30_000, n: 27 }];
    if (sql.includes('FROM `log_fraction_money`')) return [{ inSum: 2_000, outSum: 500, n: 3 }];
    if (sql.includes('FROM `log_business_money`')) return [{ inSum: 1_000, outSum: 0, n: 1 }];
    if (sql.includes('ORDER BY `net` DESC LIMIT') && sql.includes('JOIN `characters`')) return [{ characterID: 200, net: 300_000, n: 4, firstname: 'Udo', lastname: 'Test', username: 'UdoAcc' }, { characterID: 300, net: 5_000, n: 1, firstname: 'Nina', lastname: 'Test', username: 'NinaAcc' }];
    if (sql.includes('ORDER BY `net` ASC LIMIT') && sql.includes('JOIN `characters`')) return [{ characterID: 400, net: -20_000, n: 2, firstname: 'Fritz', lastname: 'Test', username: 'FritzAcc' }, { characterID: 300, net: 5_000, n: 1 }];
    if (sql.includes('HAVING SUM(`amount`) >= ?')) return [{ n: 1 }];
    if (sql.includes('FROM `log_login`')) return [{ n: 9 }];
    return undefined;
  };
}

describe('OPS 2 – Tagesbericht Wirtschaft', () => {
  afterEach(() => ER.resetEconomySchedulerForTests());

  it('Kennzahlen, Veränderung zum Vortag, Quellen, Auffälligkeiten, Spieler', async () => {
    answer = economyAnswers({ day: '2026-12-12', money_hand: 90_000, money_bank: 800_000, money_fraction: 500_000, money_business: 260_000 });
    const r = await ER.buildEconomyReport(fakeDb as unknown as Queryable, { kind: 'daily', now: new Date(2026, 11, 13, 6, 0), online: 4, peak: 11, anomalyThreshold: 250_000, top: 5 });
    expect(r.day).toBe('2026-12-13');
    expect(r.totals).toEqual({ hand: 100_000, bank: 900_000, fraction: 500_000, business: 250_000, total: 1_750_000 });
    expect(r.delta).toEqual({ hand: 10_000, bank: 100_000, fraction: 0, business: -10_000, total: 100_000 });
    expect(r.topIn[0]).toEqual({ reason: 'Payday', total: 40_000, count: 20 });
    expect(r.topOut[0]!.total).toBe(-30_000);
    expect(r.gainers.map((g) => g.flagged)).toEqual([true, false]);
    expect(r.losers.map((l) => l.characterId)).toEqual([400]);
    expect(r).toMatchObject({ anomalies: 1, characters: 12, players: { online: 4, peak: 11, uniqueLogins: 9 } });
    const sections = ER.reportSections(r);
    expect(sections[0]!.lines[0]).toBe('Gesamt 1.750.000 $ · +100.000 $ (+6,1 %) zum 12.12.2026');
    expect(sections[4]!.lines[0]).toContain('[auffällig]');
    expect(ER.reportEmbeds(r)).toHaveLength(8); // OPS2 14.12.2026: + Dupe-Frühwarnung, Datenkonsistenz
    expect(ER.packEmbeds(ER.reportEmbeds(r))).toHaveLength(1); // kleiner Bericht: eine Nachricht
  });

  it('Gesamtprüfung 13.12.2026: Discord-Grenze 6000 Zeichen je Nachricht – große Berichte auf mehrere Nachrichten verteilt', () => {
    const big = (i: number) => ({ title: `Abschnitt ${i}`, description: 'x'.repeat(3_990), color: '3447003' });
    const batches = ER.packEmbeds([big(1), big(2), big(3), { title: 'klein', description: 'y', color: '1' }]);
    expect(batches.map((b) => b.map((e) => e.title))).toEqual([['Abschnitt 1'], ['Abschnitt 2'], ['Abschnitt 3', 'klein']]);
    for (const b of batches) expect(b.reduce((s, e) => s + e.title.length + e.description.length, 0)).toBeLessThanOrEqual(ER.DISCORD_MESSAGE_LIMIT);
    // höchstens 10 Embeds je Nachricht
    const many = Array.from({ length: 12 }, (_, i) => ({ title: `t${i}`, description: 'd', color: '1' }));
    expect(ER.packEmbeds(many).map((b) => b.length)).toEqual([10, 2]);
    expect(ER.packEmbeds([])).toEqual([]);
  });

  it('ohne Vortag kein Vergleich; Geldformat', async () => {
    answer = economyAnswers(null);
    const r = await ER.buildEconomyReport(fakeDb as unknown as Queryable, { kind: 'manual', now: new Date(2026, 11, 13, 6, 0), online: 0, peak: 0, anomalyThreshold: 1_000_000, top: 3 });
    expect(r.delta).toBeNull();
    expect(ER.reportSections(r)[0]!.lines[0]).toContain('kein Vortagswert');
    expect(ER.fmtMoney(1234567.5)).toBe('1.234.568 $');
    expect(ER.fmtMoney(-1000)).toBe('-1.000 $');
    expect(ER.fmtMoney(0)).toBe('0 $');
  });

  it('isDue: erst ab Uhrzeit, einmal je Tag', () => {
    const at = (h: number, m: number) => new Date(2026, 11, 13, h, m);
    expect(ER.isDue(at(5, 59), 6, 0, null)).toBe(false);
    expect(ER.isDue(at(6, 0), 6, 0, null)).toBe(true);
    expect(ER.isDue(at(23, 0), 6, 0, '2026-12-12')).toBe(true);
    expect(ER.isDue(at(23, 0), 6, 0, '2026-12-13')).toBe(false);
  });

  it('Planer: holt verpassten Bericht nach, speichert Schnappschuss, sendet Discord, danach nicht erneut', async () => {
    answer = economyAnswers(null, { maxDay: [{ day: '2026-12-12' }] });
    await ER.schedulerTick(fakeDb as unknown as Queryable, new Date(2026, 11, 13, 5, 0));
    expect(executed).toHaveLength(0);
    await ER.schedulerTick(fakeDb as unknown as Queryable, new Date(2026, 11, 13, 9, 30));
    const snap = executed.filter((e) => e.sql.startsWith('INSERT INTO `economy_snapshot`'));
    expect(snap).toHaveLength(1);
    expect(snap[0]!.params.slice(0, 7)).toEqual(['2026-12-13', 'daily', 100_000, 900_000, 500_000, 250_000, 1_750_000]);
    await vi.waitFor(() => expect(hookCalls.some((h) => h.url === 'https://hook.invalid/economy')).toBe(true));
    await ER.schedulerTick(fakeDb as unknown as Queryable, new Date(2026, 11, 13, 9, 31));
    expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `economy_snapshot`'))).toHaveLength(1);
  });

  it('Planer: Fehler → Wartezeit statt Fehler je Minute; abgeschaltet → nichts', async () => {
    failExecute = true;
    answer = economyAnswers(null);
    const warn = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await ER.schedulerTick(fakeDb as unknown as Queryable, new Date(2026, 11, 13, 7, 0));
    failExecute = false;
    await ER.schedulerTick(fakeDb as unknown as Queryable, new Date(2026, 11, 13, 7, 1));
    expect(executed).toHaveLength(0);
    await ER.schedulerTick(fakeDb as unknown as Queryable, new Date(2026, 11, 13, 7, 0 + ER.RETRY_MS / 60_000 + 1));
    expect(executed).toHaveLength(1);
    warn.mockRestore();
    ER.resetEconomySchedulerForTests();
    await settings.setSetting(fakeDb as unknown as Queryable, 'ops.economyReport', false, 10);
    executed.length = 0;
    await ER.schedulerTick(fakeDb as unknown as Queryable, new Date(2026, 11, 13, 9, 0));
    expect(executed).toHaveLength(0);
  });

  it('/wirtschaft nur mit Recht; „neu“ erstellt manuellen Bericht ohne Discord, sonst letzter gespeicherter', async () => {
    answer = economyAnswers(null);
    await say(pl, '/wirtschaft neu');
    expect(texts(2)).toHaveLength(0);
    await say(admin, '/wirtschaft neu');
    const snap = executed.find((e) => e.sql.startsWith('INSERT INTO `economy_snapshot`'))!;
    expect(snap.params[1]).toBe('manual');
    expect(texts(1)[0]!.text).toContain('Bericht 13.12.2026'.slice(0, 7));
    expect(texts(1).length).toBeGreaterThanOrEqual(6);
    await new Promise((r) => setTimeout(r, 50));
    expect(hookCalls.filter((h) => h.url === 'https://hook.invalid/economy')).toHaveLength(0);
    emitted.length = 0;
    answer = (sql) => (sql.includes('SELECT `report` FROM `economy_snapshot`') ? [] : undefined);
    await say(admin, '/wirtschaft');
    expect(texts(1)[0]!.text).toContain('Noch kein Bericht');
  });
});

/* ---------- 3. Support-Kontext ---------- */

describe('OPS 3 – Support-Kontext', () => {
  it('erfasst Zustand, Spieler in der Nähe nur gleiche Dimension, letzte Todesursache, Fahrzeug', () => {
    LD.rememberDeath(pl.characterId, 0x1b06d571, 'Nina Test', new Date(2026, 11, 13, 9, 0).getTime());
    vehicleOf = { 2: 900 };
    pl.moneyHand = 1234.5;
    pl.moneyBank = 99;
    const ctx = SC.buildSupportContext(pl.player, pl, new Date(2026, 11, 13, 10, 0));
    vehicleOf = {};
    expect(ctx.at).toBe('13.12.2026 10:00:00');
    expect(ctx.position).toEqual({ x: 100, y: 200, z: 30 });
    expect(ctx).toMatchObject({ dimension: 0, health: 80, armor: 25, dead: false, moneyHand: 1235, moneyBank: 99, location: null });
    expect(ctx.nearby.map((n) => n.name)).toEqual(['Nina Test']);
    expect(ctx.nearby[0]!.distance).toBe(5);
    expect(ctx.lastDeath).toMatchObject({ at: '13.12.2026 09:00:00', killer: 'Nina Test' });
    expect(ctx.lastDeath!.cause).not.toBe('');
    expect(ctx.vehicle).toEqual({ name: 'Modell 4660', plate: 'IV 123', id: null, driver: true });
    expect(farAway && otherDim && neighbour).toBeTruthy();
  });

  it('serializeContext kürzt zuerst Fehler, dann Spieler', () => {
    const ctx = SC.buildSupportContext(pl.player, pl);
    ctx.errors = Array.from({ length: 5 }, () => ({ at: '', source: 'UI', message: 'x'.repeat(200), window: '', count: 1 }));
    ctx.nearby = Array.from({ length: 15 }, (_, i) => ({ name: 'n'.repeat(600) + i, account: 'a', distance: 1 }));
    const json = SC.serializeContext(ctx);
    expect(json.length).toBeLessThanOrEqual(SC.CONTEXT_MAX_LENGTH);
    const back = JSON.parse(json) as import('../src/server/ops/support-context').SupportContext;
    expect(back.errors).toHaveLength(0);
    expect(back.nearby.length).toBeGreaterThan(0);
    expect(back.nearby.length).toBeLessThan(15);
  });

  it('/support-Ticket: Kontext wird gespeichert, Ort beim Client angefragt, Antwort nur mit Erwartung; Ticketansicht lädt ihn', async () => {
    answer = (sql) => (sql.includes('FROM `support_tickets`') ? [] : undefined);
    const id = await TK.submitSupportRequest(pl.player, pl, { text: 'Hilfe', nearby: '', pos: { x: 100, y: 200, z: 30 }, liveText: 'Hilfe' });
    expect(id).not.toBeNull();
    await vi.waitFor(() => expect(executed.some((e) => e.sql.startsWith('INSERT INTO `support_ticket_context`'))).toBe(true));
    const saved = executed.find((e) => e.sql.startsWith('INSERT INTO `support_ticket_context`'))!;
    expect(saved.params[0]).toBe(id);
    await vi.waitFor(() => expect(emitted.some((e) => e.target === 2 && e.name === 'ops_supportLocation')).toBe(true));
    // fremder Spieler ohne Erwartung: verworfen
    await call('ops_supportLocationReply', 3, 'Fake', 'Fake');
    expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `support_ticket_context`'))).toHaveLength(1);
    await call('ops_supportLocationReply', 2, 'Sandy Shores\u0007', 'Algonquin Blvd');
    const all = executed.filter((e) => e.sql.startsWith('INSERT INTO `support_ticket_context`'));
    expect(all).toHaveLength(2);
    const ctx = JSON.parse(String(all[1]!.params[1])) as import('../src/server/ops/support-context').SupportContext;
    expect(ctx.location).toEqual({ zone: 'Sandy Shores', street: 'Algonquin Blvd' });
    // zweite Antwort zählt nicht
    await call('ops_supportLocationReply', 2, 'X', 'Y');
    expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `support_ticket_context`'))).toHaveLength(2);
    // Ticketansicht
    answer = (sql) => (sql.includes('FROM `support_ticket_context`') ? [{ context: all[1]!.params[1] as string }] : undefined);
    const detail = await TK.ticketDetail(admin.player, {
      id: id!,
      accountId: 20,
      characterId: 200,
      accountName: 'UdoAcc',
      characterName: 'Udo Test',
      text: 'Hilfe',
      nearby: '',
      x: 0,
      y: 0,
      z: 0,
      status: 'open',
      assigneeAccountId: null,
      assigneeName: '',
      createdAt: '',
      updatedAt: '',
      closedAt: '',
    });
    expect((detail.context as { location: unknown }).location).toEqual({ zone: 'Sandy Shores', street: 'Algonquin Blvd' });
  });

  it('abgeschaltet: kein Kontext; kaputtes JSON in der Tabelle = null', async () => {
    await settings.setSetting(fakeDb as unknown as Queryable, 'ops.supportContext', false, 10);
    const before = executed.length;
    await SC.attachSupportContext(pl.player, pl, 77);
    expect(executed.length).toBe(before);
    answer = (sql) => (sql.includes('FROM `support_ticket_context`') ? [{ context: '{kaputt' }] : undefined);
    expect(await SC.loadContext(fakeDb as unknown as Queryable, 77)).toBeNull();
  });
});
