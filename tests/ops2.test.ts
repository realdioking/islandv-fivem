import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';
import './support/sql-record';

/**
 * OPS2 (14.12.2026, docs/specs/OPS2-betrieb2.md): Konsistenz-Check samt Bereinigung, Dupe-Frühwarnung im
 * Wirtschaftsbericht, Wartungsmodus (Befehl, Einstellung, Verbindungsprüfung), Heartbeat, Migration V090.
 * Datenbank, Natives und HTTP sind nachgebildet – ersetzt weder einen Test gegen MariaDB noch den Ingame-Test.
 */
type Fn = (...a: unknown[]) => unknown;
const handlers = new Map<string, Fn[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const dropped: { src: string; reason: string }[] = [];
const identifiers = new Map<string, string[]>();
const convars: Record<string, string> = {};

Object.assign(globalThis, {
  RegisterCommand: () => undefined, // RULESROLE: Konsolenbefehl islandv_regelwerk_button (auth/connect.ts)
  on: (n: string, f: Fn) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: Fn) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (n: string, fb: string) => convars[n] ?? fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
  GetEntityHeading: () => 0,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  GetVehiclePedIsIn: () => 0,
  GetNumPlayerIdentifiers: (src: string) => identifiers.get(String(src))?.length ?? 0,
  GetPlayerIdentifier: (src: string, i: number) => identifiers.get(String(src))?.[i] ?? '',
  DropPlayer: (src: string, reason: string) => dropped.push({ src: String(src), reason }),
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});

/* ---------- Datenbank im Speicher (nur die benutzten Abfragen) ---------- */
type Answer = (sql: string, params: readonly SqlParam[]) => Row[] | undefined;
let answer: Answer = () => undefined;
const queried: { sql: string; params: readonly SqlParam[] }[] = [];
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let affected: (sql: string, params: readonly SqlParam[]) => number = () => 1;
const fakeDb = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    queried.push({ sql, params });
    return (answer(sql, params) ?? []) as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    return { affectedRows: affected(sql, params), insertId: 77 };
  },
  async transaction<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb as unknown as Queryable);
  },
};
const Q = fakeDb as unknown as Queryable;

let CO: typeof import('../src/server/ops/consistency');
let ER: typeof import('../src/server/ops/economy-report');
let IA: typeof import('../src/server/ops/item-anomalies');
let MT: typeof import('../src/server/ops/maintenance');
let HB: typeof import('../src/server/ops/heartbeat');
let reg: typeof import('../src/server/chat/registry');
let settings: typeof import('../src/server/core/server-settings');
let housing: typeof import('../src/server/housing/houses');
type Ch = import('../src/server/character/character').Character;
let lead: Ch; // Rang 8
let mod: Ch; // Rang 6
let sup: Ch; // Rang 1
let pl: Ch; // kein Team

const texts = (src: number) => emitted.filter((e) => e.target === src && e.name === 'notification_send').map((e) => JSON.parse(String(e.args[0])) as { header: string; text: string });
const say = async (c: Ch, message: string) => {
  const words = message.split(' ');
  await reg.commandHandler(words[0]!)!({ p: c.player, c, message, words, check: message.toLowerCase().split(' ') });
};

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  settings = await import('../src/server/core/server-settings');
  CO = await import('../src/server/ops/consistency');
  ER = await import('../src/server/ops/economy-report');
  IA = await import('../src/server/ops/item-anomalies');
  MT = await import('../src/server/ops/maintenance');
  HB = await import('../src/server/ops/heartbeat');
  reg = await import('../src/server/chat/registry');
  housing = await import('../src/server/housing/houses');
  (await import('../src/server/ops')).registerOps();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const { setAdminLevel } = await import('../src/server/core/permissions');
  const mk = (src: number, first: string, level: number): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = `${first}Acc`;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Test';
    c.loaded = true;
    c.online = true;
    chars.characters.set(p.accountId, c);
    setAdminLevel(p, level);
    return c;
  };
  lead = mk(1, 'Lea', 8);
  mod = mk(2, 'Mo', 6);
  sup = mk(3, 'Sue', 2); // ADMINLEITER: niedrigster Rang (Einreisebeamter)
  pl = mk(4, 'Paul', 0);
});

beforeEach(() => {
  emitted.length = 0;
  queried.length = 0;
  executed.length = 0;
  dropped.length = 0;
  answer = () => undefined;
  affected = () => 1;
  settings.resetSettingValues();
});

/* ---------- Migration V090 ---------- */

describe('V090', () => {
  it('legt Tabellen an und Indizes nur bei vorhandener Tabelle und Spalte (wiederholbar)', async () => {
    const { OPS2_MIGRATIONS, OPS2_LOG_INDEXES } = await import('../src/server/migrations/v090-ops2');
    expect(OPS2_MIGRATIONS.map((m) => m.version)).toEqual([90]);
    const sqls: string[] = [];
    const ctx = {
      db: { execute: async (s: string) => (sqls.push(s), { affectedRows: 0, insertId: 0 }), query: async () => [] },
      allowStructural: true,
      log: () => undefined,
      tableExists: async (t: string) => t !== 'log_itemuse',
      columnExists: async (t: string, c: string) => !(t === 'log_itemdelete' && c === 'iA'),
      rowCount: async () => 0,
      addColumnIfMissing: async () => false,
    } as unknown as import('../src/server/core/migrations').MigrationContext;
    await OPS2_MIGRATIONS[0]!.up(ctx);
    for (const t of ['consistency_run', 'consistency_backup', 'ops_maintenance']) expect(sqls.some((s) => s.startsWith(`CREATE TABLE IF NOT EXISTS \`${t}\``))).toBe(true);
    for (const s of sqls.filter((x) => x.startsWith('CREATE TABLE'))) expect(s).toContain('utf8mb4_general_ci');
    const idx = sqls.filter((s) => s.startsWith('CREATE INDEX IF NOT EXISTS'));
    expect(idx).toContain('CREATE INDEX IF NOT EXISTS `idx_lim_char_time` ON `log_itemmove` (`charID`, `time`)');
    expect(idx.some((s) => s.includes('idx_liu_char_time'))).toBe(false); // Tabelle fehlt
    expect(idx.some((s) => s.includes('idx_lid_ia_time'))).toBe(false); // Spalte fehlt
    expect(idx).toHaveLength(OPS2_LOG_INDEXES.length - 2);
  });
});

/* ---------- 1. Konsistenz-Check ---------- */

describe('OPS2 1 – Konsistenz-Check', () => {
  afterEach(() => CO.resetConsistencyForTests());

  it('Prüfliste: alle Fahrzeug-Nebentabellen, alle Inventar-Tabellen (Item-Katalog), eindeutige Schlüssel, Bericht-Prüfungen nie bereinigbar', async () => {
    const { VEHICLE_RECORD_TABLES } = await import('../src/server/vehicles/delete-records');
    const { BAG_TABLES } = await import('../src/server/inventory/bag');
    const keys = CO.CONSISTENCY_CHECKS.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const t of VEHICLE_RECORD_TABLES) expect(keys).toContain(`veh.${t.table}`);
    for (const t of Object.values(BAG_TABLES)) expect(keys).toContain(`item.${t.table}`);
    for (const k of ['house.renter.unsold', 'key.house_key.houseID', 'veh.business', 'money.characters']) expect(keys).toContain(k);
    for (const c of CO.CONSISTENCY_CHECKS.filter((x) => x.group === 'Geld' || x.key.startsWith('veh.') && !VEHICLE_RECORD_TABLES.some((t) => x.key === `veh.${t.table}`))) {
      expect(c.cleanable).toBe(false);
    }
    // jede Abfrage mit LIMIT, keine Werte im SQL
    for (const c of CO.CONSISTENCY_CHECKS) expect(CO.findSql(c)).toMatch(/ LIMIT \?$/);
    expect(CO.findSql(CO.findCheck('veh.vehicle_inventory')!.check)).toBe(
      'SELECT DISTINCT `vehicle_inventory`.`vehicle_ID` AS `ref` FROM `vehicle_inventory` WHERE NOT EXISTS (SELECT 1 FROM `character_vehicles` p WHERE p.`id` = `vehicle_inventory`.`vehicle_ID`) AND `vehicle_inventory`.`vehicle_ID` IS NOT NULL LIMIT ?',
    );
    expect(CO.findCheck('1')!.check.key).toBe(CO.CONSISTENCY_CHECKS[0]!.key);
    expect(CO.findCheck('999')).toBeNull();
    expect(CO.findCheck('gibtsnicht')).toBeNull();
  });

  it('Lauf: nur lesend, fehlende Tabellen übersprungen, Limit erkannt, Pause zwischen Prüfungen, Ergebnis gespeichert', async () => {
    const sleeps: number[] = [];
    answer = (sql) => {
      if (sql.includes('information_schema')) return [{ t: 'vehicle_inventory' }, { t: 'character_vehicles' }, { t: 'characters' }, { t: 'house_renter' }, { t: 'house' }];
      if (sql.startsWith('SELECT DISTINCT `vehicle_inventory`.`vehicle_ID`')) return Array.from({ length: CO.CHECK_LIMIT + 1 }, (_, i) => ({ ref: i + 1 }));
      if (sql.startsWith('SELECT DISTINCT `characters`.`id`')) return [{ ref: 7, info: 'Bar -5.00 / Bank 10.00' }];
      if (sql.startsWith('SELECT DISTINCT `house_renter`.`houseID`')) throw new Error('kaputt');
      return [];
    };
    const s = await CO.runConsistency(Q, 'nightly', null, new Date(2026, 11, 14, 4, 30), { gapMs: 5, sleep: async (ms) => void sleeps.push(ms) });
    expect(sleeps).toHaveLength(CO.CONSISTENCY_CHECKS.length - 1);
    expect(executed.filter((e) => !e.sql.startsWith('INSERT INTO `consistency_run`'))).toHaveLength(0); // nur lesend
    const run = executed.find((e) => e.sql.startsWith('INSERT INTO `consistency_run`'))!;
    expect(run.params.slice(0, 2)).toEqual(['nightly', '2026-12-14 04:30:00']);
    const veh = s.findings.find((f) => f.key === 'veh.vehicle_inventory')!;
    expect(veh).toMatchObject({ found: CO.CHECK_LIMIT, capped: true, cleanable: true });
    expect(veh.samples).toHaveLength(CO.SAMPLE_COUNT);
    expect(s.findings.find((f) => f.key === 'money.characters')!.samples).toEqual(['7 (Bar -5.00 / Bank 10.00)']);
    expect(s.findings.find((f) => f.key === 'house.renter.unsold')!.error).toBe('kaputt');
    const stored = JSON.parse(String(run.params[4])) as import('../src/server/ops/consistency').CheckResult[];
    expect(stored.find((r) => r.key === 'veh.camper_inv')!.skipped).toContain('camper_inv');
    expect(s.total).toBe(CO.CHECK_LIMIT + 1);
    const lines = CO.summaryLines(s);
    expect(lines[0]).toContain('2 von');
    expect(lines.some((l) => l.includes('200+ [bereinigbar]'))).toBe(true);
    expect(lines.some((l) => l.includes('Fehler bei der Prüfung (kaputt)'))).toBe(true);
  });

  it('Planer: erst zur Uhrzeit, einmal am Tag, verpasste Uhrzeit nachgeholt; abgeschaltet → nichts', async () => {
    answer = (sql) => (sql.includes('MAX(`started_at`)') ? [{ at: '2026-12-13 04:30:00' }] : undefined);
    await CO.consistencyTick(Q, new Date(2026, 11, 14, 4, 0), { gapMs: 0 });
    expect(executed).toHaveLength(0);
    await CO.consistencyTick(Q, new Date(2026, 11, 14, 9, 0), { gapMs: 0 });
    expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `consistency_run`'))).toHaveLength(1);
    await CO.consistencyTick(Q, new Date(2026, 11, 14, 9, 1), { gapMs: 0 });
    expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `consistency_run`'))).toHaveLength(1);
    CO.resetConsistencyForTests();
    executed.length = 0;
    await settings.setSetting(Q, 'ops.consistency', false, 10);
    executed.length = 0;
    await CO.consistencyTick(Q, new Date(2026, 11, 15, 9, 0), { gapMs: 0 });
    expect(executed).toHaveLength(0);
  });

  it('Bereinigung: Zeilen sperren, vollständig sichern, genau diese Zeilen löschen; Mieter: ownHouse in DB und Speicher', async () => {
    const check = CO.findCheck('house.renter.unsold')!.check;
    const h = housing.newHouse({ id: 5, sold: 1, ownerCharacterID: 999 });
    h.renters.set(400, 150);
    housing.setHouses([h]);
    pl.ownHouse = 5;
    answer = (sql) => {
      if (sql.startsWith('SELECT DISTINCT `house_renter`.`houseID`')) return [{ ref: 5 }];
      if (sql.startsWith('SELECT * FROM `house_renter`')) return [{ houseID: 5, characterID: 400, rent: 150 }];
      return undefined;
    };
    const r = await CO.cleanupCheck((fn) => fakeDb.transaction(fn), check, 10, new Date(2026, 11, 14, 12, 0));
    expect(r).toEqual({ runId: 77, deleted: 1, backedUp: 1, refs: 1 });
    const lock = queried.find((q) => q.sql.startsWith('SELECT * FROM `house_renter`'))!;
    expect(lock.sql).toMatch(/ FOR UPDATE$/);
    expect(lock.params).toEqual([5]);
    const order = executed.map((e) => e.sql.split(' ').slice(0, 3).join(' '));
    expect(order).toEqual(['INSERT INTO `consistency_run`', 'INSERT INTO `consistency_backup`', 'DELETE FROM `house_renter`', 'UPDATE `characters` SET']);
    const backup = executed[1]!;
    expect(backup.params).toEqual([77, 'house.renter.unsold', 'house_renter', JSON.stringify({ houseID: 5, characterID: 400, rent: 150 }), 10]);
    // Löschen mit derselben Bedingung wie Sichern (nur die gesperrten Bezüge)
    expect(executed[2]!.sql).toBe(`DELETE FROM \`house_renter\` WHERE ${lock.sql.slice('SELECT * FROM `house_renter` WHERE '.length, -' FOR UPDATE'.length)}`);
    expect(executed[3]!.params).toEqual([400, 5]);
    expect(h.renters.has(400)).toBe(false);
    expect(pl.ownHouse).toBe(0);
  });

  it('Bereinigung bricht ab, wenn gelöschte und gesicherte Zeilen nicht übereinstimmen; Bericht-Prüfungen nie', async () => {
    const check = CO.findCheck('item.storage_inventory')!.check;
    answer = (sql) => {
      if (sql.startsWith('SELECT DISTINCT')) return [{ ref: 9999 }];
      if (sql.startsWith('SELECT *')) return [{ storageID: 1, itemID: 9999, amount: 3 }, { storageID: 2, itemID: 9999, amount: 1 }];
      return undefined;
    };
    affected = (sql) => (sql.startsWith('DELETE') ? 1 : 1);
    await expect(CO.cleanupCheck((fn) => fakeDb.transaction(fn), check, 10)).rejects.toThrow(/abgebrochen/);
    await expect(CO.cleanupCheck((fn) => fakeDb.transaction(fn), CO.findCheck('money.characters')!.check, 10)).rejects.toThrow(/nicht bereinigbar/);
  });

  it('/konsistenz: Rechte, Bestätigungscode, Bericht-Prüfung abgelehnt, falscher Code ohne Wirkung', async () => {
    await say(pl, '/konsistenz');
    expect(texts(4)).toHaveLength(0);
    answer = (sql) => (sql.includes('FROM `consistency_run`') ? [] : undefined);
    await say(mod, '/konsistenz');
    expect(texts(2)[0]!.text).toContain('Noch keine Konsistenz-Prüfung');
    await say(mod, '/konsistenz bereinigen 1');
    expect(texts(2).at(-1)!.text).toBe('Dazu fehlt dir das Recht.');
    const moneyNo = CO.CONSISTENCY_CHECKS.findIndex((c) => c.key === 'money.characters') + 1;
    await say(lead, `/konsistenz bereinigen ${moneyNo}`);
    expect(texts(1).at(-1)!.text).toContain('reine Bericht-Prüfung');
    const no = CO.CONSISTENCY_CHECKS.findIndex((c) => c.key === 'key.storage_key.storageID') + 1;
    answer = (sql) => {
      if (sql.startsWith('SELECT DISTINCT `storage_key`.`storageID`')) return [{ ref: 3 }];
      if (sql.startsWith('SELECT COUNT(*)')) return [{ n: 2 }];
      if (sql.startsWith('SELECT * FROM `storage_key`')) return [{ storageID: 3, characterID: 100 }, { storageID: 3, characterID: 200 }];
      return undefined;
    };
    affected = (sql) => (sql.startsWith('DELETE') ? 2 : 1);
    await say(lead, `/konsistenz bereinigen ${no}`);
    const prompt = texts(1).at(-1)!.text;
    expect(prompt).toContain('2 Zeile(n)');
    expect(executed.filter((e) => e.sql.startsWith('DELETE'))).toHaveLength(0); // erst nach Bestätigung
    const code = /bestätigen (\d{4})/.exec(prompt)![1]!;
    await say(lead, `/konsistenz bestätigen ${code === '1000' ? '1001' : '1000'}`);
    expect(texts(1).at(-1)!.text).toContain('Kein gültiger Bestätigungscode');
    expect(executed.filter((e) => e.sql.startsWith('DELETE'))).toHaveLength(0);
    await say(lead, `/konsistenz bereinigen ${no}`);
    const code2 = /bestätigen (\d{4})/.exec(texts(1).at(-1)!.text)![1]!;
    await say(lead, `/konsistenz bestätigen ${code2}`);
    expect(executed.filter((e) => e.sql.startsWith('DELETE FROM `storage_key`'))).toHaveLength(1);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `log_admin`') && String(e.params[2]).includes('bereinigt'))).toBe(true);
    expect(texts(1).at(-1)!.text).toContain('2 Zeile(n) gelöscht');
    // Code nur einmal gültig
    executed.length = 0;
    await say(lead, `/konsistenz bestätigen ${code2}`);
    expect(executed.filter((e) => e.sql.startsWith('DELETE'))).toHaveLength(0);
  });
});

/* ---------- 2. Dupe-Frühwarnung und Wirtschaftsbericht ---------- */

function reportAnswers(extra: Answer = () => undefined): Answer {
  return (sql, params) => {
    const x = extra(sql, params);
    if (x) return x;
    if (sql.includes('FROM `characters`') && sql.includes('SUM(`moneyHand`)')) return [{ hand: 100, bank: 200, n: 3 }];
    if (sql.includes('FROM `fraction`') || sql.includes('FROM `business`')) return [{ money: 0 }];
    return undefined;
  };
}

describe('OPS2 2 – Dupe-Frühwarnung im Tagesbericht', () => {
  it('Abfragen mit Zeitfenster, Schwelle und LIMIT; Weitergabe und Entnahme zusammengeführt', async () => {
    answer = (sql) => {
      if (sql.includes('FROM `log_itemsgiven`')) return [{ name: 'Gabi Geber', itemID: 1, total: 900, n: 3 }];
      if (sql.includes('`toInventory` IN (0, 1)')) return [{ charID: 400, itemID: 2, total: 1500, n: 40, firstname: 'Paul', lastname: 'Test' }];
      if (sql.includes('HAVING COUNT(*) >= ?')) return [{ charID: 400, n: 2000, total: 5000, firstname: 'Paul', lastname: 'Test' }];
      return undefined;
    };
    const r = await IA.itemAnomalies(Q, 24, 500, 1000, 5);
    expect(queried.map((q) => q.params)).toEqual([
      [24, 500, 5],
      [24, 500, 5],
      [24, 1000, 5],
    ]);
    for (const q of queried) expect(q.sql).toMatch(/NOW\(\) - INTERVAL \? HOUR/);
    expect(r.gains.map((g) => [g.via, g.amount])).toEqual([
      ['Entnahme', 1500],
      ['Weitergabe', 900],
    ]);
    const lines = IA.itemAnomalyLines(r);
    expect(lines[0]).toBe('Paul Test (#400): +1500× Item 2 (ID 2) per Entnahme in 40 Vorgängen');
    expect(lines[2]).toContain('2000 Verschiebungen');
    expect(IA.itemAnomalyLines({ ...r, gains: [], moves: [] })).toEqual(['keine Auffälligkeiten']);
  });

  it('Bericht enthält Dupe-Frühwarnung und Konsistenz; Schwellen aus den Einstellungen; Fehler dort verhindert den Bericht nicht', async () => {
    await settings.setSetting(Q, 'ops.itemAnomalyAmount', 50, 10);
    answer = reportAnswers((sql) => {
      if (sql.includes('FROM `log_itemsgiven`')) return [{ name: 'Gabi Geber', itemID: 1, total: 60, n: 1 }];
      if (sql.includes('FROM `consistency_run`')) {
        return [{ id: 3, kind: 'nightly', started_at: '2026-12-14 04:30:00', findings: 2, result: JSON.stringify([{ no: 1, key: 'veh.vehicle_inventory', group: 'Fahrzeuge', label: 'vehicle_inventory: Zeilen ohne Fahrzeug', cleanable: true, found: 2, capped: false, samples: ['4', '9'] }]) }];
      }
      return undefined;
    });
    const r = await ER.buildEconomyReport(Q, { kind: 'manual', now: new Date(2026, 11, 14, 6, 0), online: 0, peak: 0, anomalyThreshold: 1_000, top: 5 });
    expect(queried.find((q) => q.sql.includes('FROM `log_itemsgiven`'))!.params).toEqual([24, 50, 5]);
    const s = ER.reportSections(r);
    expect(s).toHaveLength(8);
    expect(s[6]!.title).toContain('Dupe-Frühwarnung ab 50 Stück');
    expect(s[6]!.alert).toBe(true);
    expect(s[7]).toMatchObject({ title: 'Datenkonsistenz', alert: true });
    expect(s[7]!.lines[1]).toBe('#1 vehicle_inventory: Zeilen ohne Fahrzeug: 2 [bereinigbar] – z. B. 4, 9');
    expect(ER.reportEmbeds(r)[6]!.color).toBe('15158332');
    // gespeicherte Berichte von vor OPS2 (ohne Felder) bleiben bei 6 Abschnitten
    const old = { ...r } as Partial<typeof r>;
    delete old.items;
    delete old.consistency;
    expect(ER.reportSections(old as typeof r)).toHaveLength(6);
    // Item-Logs fehlen → Abschnitt meldet den Fehler, Geldbericht bleibt
    answer = reportAnswers((sql) => {
      if (sql.includes('FROM `log_itemsgiven`')) throw new Error('Tabelle fehlt');
      return undefined;
    });
    const warn = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const r2 = await ER.buildEconomyReport(Q, { kind: 'manual', now: new Date(2026, 11, 14, 6, 0), online: 0, peak: 0, anomalyThreshold: 1_000, top: 5 });
    warn.mockRestore();
    expect(r2.items).toBeNull();
    expect(r2.totals.total).toBe(300);
    expect(ER.reportSections(r2)[6]!.lines).toEqual(['Auswertung fehlgeschlagen (siehe Server-Log)']);
    expect(ER.reportSections(r2)[7]!.lines).toEqual(['Noch keine Konsistenz-Prüfung gelaufen.']);
  });
});

/* ---------- 3. Wartungsmodus ---------- */

const TEAM_LICENSE = 'license:' + 'a'.repeat(40);
const USER_LICENSE = 'license:' + 'b'.repeat(40);
const DISCORD = '123456789012345678';
function accountAnswers(): Answer {
  return (sql, params) => {
    if (sql.includes('WHERE `fivem_license` = ?')) {
      if (params[0] === TEAM_LICENSE) return [{ id: 1, username: 'Team', adminLevel: 2, banned: 0, timeban: null, fivem_license: TEAM_LICENSE, teamver: 0, frakver: 0, discordID: DISCORD }];
      if (params[0] === USER_LICENSE) return [{ id: 2, username: 'User', adminLevel: 0, banned: 0, timeban: null, fivem_license: USER_LICENSE, teamver: 0, frakver: 0, discordID: '223456789012345678' }];
      return [];
    }
    if (sql.includes('WHERE `discordID` = ?') && params[0] === DISCORD) return [{ id: 1, username: 'Team', adminLevel: 3, banned: 0, timeban: null, fivem_license: null, teamver: 0, frakver: 0, discordID: DISCORD }];
    return undefined;
  };
}

describe('OPS2 3 – Wartungsmodus', () => {
  beforeEach(() => MT.resetMaintenanceForTests(() => Date.now()));
  afterEach(() => {
    MT.stopMaintenance();
    vi.useRealTimers();
  });

  it('Verbindungsprüfung: ohne Wartung keine Abfrage; während Wartung nur mit Recht (Lizenz oder eindeutige Discord-ID)', async () => {
    answer = accountAnswers();
    expect(await MT.maintenanceConnectVerdict(Q, [USER_LICENSE, `discord:${DISCORD}`])).toBeNull();
    expect(queried).toHaveLength(0);
    await settings.setSetting(Q, MT.MAINTENANCE_KEY, true, 10);
    expect(await MT.maintenanceConnectVerdict(Q, [TEAM_LICENSE])).toBeNull();
    const deny = await MT.maintenanceConnectVerdict(Q, [USER_LICENSE]);
    expect(deny).toContain('Wartungsmodus');
    expect(deny).toContain('Ende ist noch offen');
    expect(await MT.maintenanceConnectVerdict(Q, ['license:' + 'c'.repeat(40), `discord:${DISCORD}`])).toBeNull();
    expect(await MT.maintenanceConnectVerdict(Q, ['license:' + 'c'.repeat(40)])).toContain('Wartungsmodus');
  });

  it('auth/connect: Abweisung mit Grund und Dauer nach den Bann-Prüfungen, Teammitglied kommt durch', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 14, 14, 0) });
    MT.resetMaintenanceForTests(() => Date.now());
    const { registerConnectionChecks } = await import('../src/server/auth/connect');
    const { world } = await import('../src/server/core/world');
    world.ready = true;
    if (!handlers.has('playerConnecting')) registerConnectionChecks();
    await MT.startMaintenance(Q);
    answer = accountAnswers();
    await MT.scheduleMaintenance(0, 45, 'Datenbank-Umzug', 10);
    const connect = async (src: string, ids: string[]) => {
      identifiers.set(src, ids);
      let result: string | undefined | null = null;
      (globalThis as { source: unknown }).source = src;
      const def = { defer: () => undefined, update: () => undefined, done: (r?: string) => void (result = r) };
      for (const f of handlers.get('playerConnecting')!) f('Name', () => undefined, def);
      await vi.advanceTimersByTimeAsync(1);
      return result;
    };
    const denied = await connect('50', [USER_LICENSE, 'discord:223456789012345678']);
    expect(denied).toBe('Der Server ist im Wartungsmodus. Grund: Datenbank-Umzug. Voraussichtlich bis 14:45 Uhr (noch ca. 45 Minuten).');
    expect(await connect('51', [TEAM_LICENSE, `discord:${DISCORD}`])).toBeUndefined();
    vi.setSystemTime(new Date(2026, 11, 14, 15, 30));
    expect(await connect('52', [USER_LICENSE, 'discord:223456789012345678'])).toContain('länger als geplant');
  });

  it('/wartung an mit Countdown: Ankündigung je Minute, danach Einstellung an, Spieler ohne Recht getrennt; aus = wieder offen', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 14, 20, 0) });
    MT.resetMaintenanceForTests(() => Date.now());
    await MT.startMaintenance(Q);
    await say(sup, '/wartung an 2 30 Update');
    expect(texts(3)).toHaveLength(0); // Rang 1 darf nicht
    await say(mod, '/wartung an 2 30 Server-Update auf Version 2');
    expect(MT.maintenancePending()).toBe(true);
    expect(MT.maintenanceState()).toMatchObject({ reason: 'Server-Update auf Version 2' });
    expect(texts(4).at(-1)!.text).toContain('Wartung in 2 Minuten: Server-Update auf Version 2. Voraussichtlich bis 20:32 Uhr.');
    const save = executed.find((e) => e.sql.startsWith('INSERT INTO `ops_maintenance`'))!;
    expect(save.params).toEqual(['Server-Update auf Version 2', '2026-12-14 20:02:00', '2026-12-14 20:32:00', 20]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(texts(4).at(-1)!.text).toContain('Wartung in 1 Minute:');
    expect(MT.isMaintenanceActive()).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(MT.isMaintenanceActive()).toBe(true);
    expect(dropped.map((d) => d.src).sort()).toEqual(['4']); // nur Spieler ohne Teamrecht
    expect(dropped[0]!.reason).toContain('Server-Update auf Version 2');
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `server_setting`') && e.params[0] === 'ops.maintenance')).toBe(true);
    await say(mod, '/wartung an 0 nochmal');
    expect(texts(2).at(-1)!.text).toContain('läuft bereits');
    await say(mod, '/wartung aus');
    expect(MT.isMaintenanceActive()).toBe(false);
    expect(executed.some((e) => e.sql === 'DELETE FROM `ops_maintenance` WHERE `id` = 1')).toBe(true);
    expect(texts(4).at(-1)!.text).toContain('wieder für alle geöffnet');
    expect(executed.filter((e) => e.sql.startsWith('INSERT INTO `log_admin`'))).toHaveLength(2);
  });

  it('Eingaben geprüft; Ankündigung absagen; Schalter in /settings wirkt sofort (Trennen abschaltbar)', async () => {
    await MT.startMaintenance(Q);
    expect(await MT.scheduleMaintenance(181, null, 'Grund', 1)).toContain('Vorlauf');
    expect(await MT.scheduleMaintenance(5, 0, 'Grund', 1)).toContain('Dauer');
    expect(await MT.scheduleMaintenance(5, null, ' x ', 1)).toContain('Grund');
    await say(mod, '/wartung an fünf Grund');
    expect(texts(2).at(-1)!.text).toContain('/wartung an <Minuten>');
    await say(mod, '/wartung an 10 Kurz');
    expect(MT.maintenancePending()).toBe(true);
    await say(mod, '/wartung aus');
    expect(MT.maintenancePending()).toBe(false);
    expect(texts(4).at(-1)!.text).toContain('abgesagt');
    await say(mod, '/wartung aus');
    expect(texts(2).at(-1)!.text).toContain('keine Wartung');
    await settings.setSetting(Q, 'ops.maintenanceKick', false, 10);
    await settings.setSetting(Q, MT.MAINTENANCE_KEY, true, 10);
    expect(dropped).toHaveLength(0);
    expect(MT.maintenanceState().reason).toBe(MT.DEFAULT_REASON);
    expect(executed.some((e) => e.sql.startsWith('INSERT INTO `ops_maintenance`'))).toBe(true);
    await settings.setSetting(Q, MT.MAINTENANCE_KEY, false, 10);
  });

  it('Neustart: laufende Ankündigung wird mit Restzeit fortgesetzt; Beginn verpasst → sofort', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 14, 21, 0) });
    MT.resetMaintenanceForTests(() => Date.now());
    answer = (sql) => (sql.includes('FROM `ops_maintenance`') ? [{ reason: 'Hardware', starts_at: '2026-12-14 21:03:00', expected_end: null, account_id: 20 }] : undefined);
    await MT.startMaintenance(Q);
    expect(MT.maintenancePending()).toBe(true);
    expect(texts(4).at(-1)!.text).toContain('Wartung in 3 Minuten: Hardware');
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(MT.isMaintenanceActive()).toBe(true);
    await settings.setSetting(Q, MT.MAINTENANCE_KEY, false, 10);
    MT.resetMaintenanceForTests(() => Date.now());
    settings.resetSettingValues();
    answer = (sql) => (sql.includes('FROM `ops_maintenance`') ? [{ reason: 'Hardware', starts_at: '2026-12-14 20:00:00', expected_end: null, account_id: 20 }] : undefined);
    await MT.startMaintenance(Q);
    await vi.advanceTimersByTimeAsync(10);
    expect(MT.isMaintenanceActive()).toBe(true);
    await settings.setSetting(Q, MT.MAINTENANCE_KEY, false, 10);
  });
});

/* ---------- 4. Heartbeat ---------- */

describe('OPS2 4 – Heartbeat', () => {
  const status = (dbMs: number | null) => ({ players: 12, dbMs });

  it('URL-Prüfung, Schwärzen, Dienst-Erkennung, Aufruf je Dienst', () => {
    expect(HB.parseHeartbeatUrl('')).toBeNull();
    expect(HB.parseHeartbeatUrl('ftp://x.invalid/a')).toBeNull();
    expect(HB.parseHeartbeatUrl('kein url')).toBeNull();
    const kuma = HB.parseHeartbeatUrl('https://kuma.invalid/api/push/GEHEIM?status=up&msg=OK&ping=')!;
    expect(HB.redactUrl(kuma)).toBe('https://kuma.invalid/…');
    expect(HB.flavorOf(kuma)).toBe('kuma');
    const k = new URL(HB.buildHeartbeat(kuma, status(8)).url);
    expect([k.searchParams.get('status'), k.searchParams.get('msg'), k.searchParams.get('ping')]).toEqual(['up', 'Spieler 12, DB ok (8 ms)', '8']);
    expect(HB.buildHeartbeat(kuma, status(8)).method).toBe('GET');
    expect(new URL(HB.buildHeartbeat(kuma, status(null)).url).searchParams.get('status')).toBe('down');
    const hc = HB.parseHeartbeatUrl('https://hc-ping.com/0c1d2e3f-1111-2222-3333-444455556666')!;
    expect(HB.flavorOf(hc)).toBe('healthchecks');
    expect(HB.buildHeartbeat(hc, status(5))).toEqual({ url: 'https://hc-ping.com/0c1d2e3f-1111-2222-3333-444455556666', method: 'POST', body: 'Spieler 12, DB ok (5 ms)' });
    expect(HB.buildHeartbeat(hc, status(null)).url).toBe('https://hc-ping.com/0c1d2e3f-1111-2222-3333-444455556666/fail');
    expect(HB.flavorOf(HB.parseHeartbeatUrl('https://hc.example.invalid/ping/abc/server')!)).toBe('healthchecks');
    const gen = HB.parseHeartbeatUrl('https://monitor.invalid/hook/xyz')!;
    expect(HB.buildHeartbeat(gen, status(null))).toEqual({ url: 'https://monitor.invalid/hook/xyz', method: 'POST', body: 'Spieler 12, DB nicht erreichbar' });
  });

  it('sendet nur mit URL und Schalter, loggt nur Zustandswechsel und nie die URL', async () => {
    let url = '';
    let enabled = true;
    let ok = true;
    let throwSend = false;
    const sent: import('../src/server/ops/heartbeat').HeartbeatRequest[] = [];
    const logs: string[] = [];
    const hb = new HB.Heartbeat({
      url: () => url,
      enabled: () => enabled,
      playerCount: () => 3,
      dbPing: async () => undefined,
      now: () => 1000,
      send: async (r) => {
        if (throwSend) throw Object.assign(new Error('x'), { name: 'AbortError' });
        sent.push(r);
        return { ok, status: ok ? 200 : 500 };
      },
      logInfo: (m) => logs.push(m),
      logWarn: (m) => logs.push(m),
    });
    expect(await hb.beat()).toBeNull();
    url = 'nicht gültig';
    expect(await hb.beat()).toBeNull();
    expect(await hb.beat()).toBeNull();
    expect(logs.filter((l) => l.includes('keine gültige'))).toHaveLength(1);
    url = 'https://kuma.invalid/api/push/GEHEIMTOKEN';
    expect(await hb.beat()).toBe(true);
    expect(await hb.beat()).toBe(true);
    ok = false;
    expect(await hb.beat()).toBe(false);
    expect(await hb.beat()).toBe(false);
    throwSend = true;
    expect(await hb.beat()).toBe(false);
    throwSend = false;
    ok = true;
    expect(await hb.beat()).toBe(true);
    expect(logs).toHaveLength(4); // ungültig, zugestellt, fehlgeschlagen, wieder zugestellt
    for (const l of logs) expect(l).not.toContain('GEHEIMTOKEN');
    expect(sent.length).toBe(5);
    enabled = false;
    expect(await hb.beat()).toBeNull();
  });

  it('DB nicht erreichbar → Status „down“', async () => {
    const sent: import('../src/server/ops/heartbeat').HeartbeatRequest[] = [];
    const hb = new HB.Heartbeat({
      url: () => 'https://kuma.invalid/api/push/T',
      enabled: () => true,
      playerCount: () => 0,
      dbPing: async () => {
        throw new Error('weg');
      },
      now: () => 0,
      send: async (r) => (sent.push(r), { ok: true, status: 200 }),
      logInfo: () => undefined,
      logWarn: () => undefined,
    });
    await hb.beat();
    expect(new URL(sent[0]!.url).searchParams.get('status')).toBe('down');
    expect(new URL(sent[0]!.url).searchParams.get('msg')).toBe('Spieler 0, DB nicht erreichbar');
  });
});
