import { beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

(globalThis as Record<string, unknown>).GetConvar = (_n: string, fb: string) => fb;

/**
 * Log-Aufbewahrung (12.12.2026): Einordnung, Datumsspalte, Stapel-Löschung, Sicherungs-Sperre – mit Fake-DB.
 */
const cols = (table: string, list: [string, string, string | null][]) => list.map(([c, t, d]) => ({ table_name: table, column_name: c, data_type: t, column_default: d }));
const SCHEMA: Row[] = [
  ...cols('log_admin', [['id', 'bigint', null], ['time', 'datetime', 'current_timestamp()']]),
  ...cols('log_money', [['id', 'bigint', null], ['date', 'datetime', 'current_timestamp()']]),
  ...cols('log_keypresss', [['id', 'bigint', null], ['dateTime', 'datetime', 'current_timestamp()']]),
  ...cols('log_activity', [['characterID', 'bigint', null], ['day', 'int', null], ['month', 'int', null], ['year', 'int', null], ['time', 'int', null]]),
  ...cols('log_license_ban', [['ban_until', 'datetime', 'NULL'], ['created_at', 'datetime', 'current_timestamp()']]),
  ...cols('log_company_money', [['id', 'int', null], ['amount', 'bigint', null]]),
  ...cols('log_lifeinvader', [['time', 'datetime', 'current_timestamp()']]),
  ...cols('log_neu_von_morgen', [['time', 'datetime', 'current_timestamp()']]),
];

const executed: { sql: string; params: readonly SqlParam[] }[] = [];
/** Zeilen, die je Tabelle noch zu löschen sind */
let pending = new Map<string, number>();
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    if (sql.includes('information_schema')) return SCHEMA as T[];
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    const table = /DELETE FROM `([^`]+)`/.exec(sql)?.[1] ?? '';
    const left = pending.get(table) ?? 0;
    const n = Math.min(5000, left);
    pending.set(table, left - n);
    return { affectedRows: n, insertId: 0 };
  },
};
const settingsDb: Queryable = { query: async () => [], execute: async () => ({ affectedRows: 1, insertId: 0 }) };

const now = new Date(2026, 11, 12, 5, 0, 0);
const fresh = async () => new Date(2026, 11, 12, 1, 0, 0);

describe('Log-Aufbewahrung', () => {
  beforeEach(async () => {
    executed.length = 0;
    pending = new Map();
    (await import('../src/server/core/server-settings')).resetSettingValues();
  });

  it('jede Tabelle aus dem Code und der Live-DB ist eingeordnet; Standardfristen 90/30/7/1', async () => {
    const R = await import('../src/server/core/log-retention');
    const live = ['log_acp', 'log_acp_access', 'log_acp_failedlogin', 'log_acp_gamedesign', 'log_acp_general', 'log_acp_whitelist', 'log_activity', 'log_admin', 'log_anticheat', 'log_breaklock', 'log_bullets', 'log_businessname', 'log_business_money', 'log_company_money', 'log_damageevent', 'log_death', 'log_fractionactivity', 'log_fraction_money', 'log_funk', 'log_guncreate', 'log_itemdelete', 'log_itemgive', 'log_itemmove', 'log_itemsgiven', 'log_itemuse', 'log_keypresss', 'log_license_ban', 'log_license_issue', 'log_login', 'log_lspd_akten', 'log_money', 'log_namechange', 'log_packgun', 'log_service', 'log_socialclubchange', 'log_support', 'log_test', 'log_tow', 'log_vehicleenterexit', 'log_voice', 'log_weaponammunationcreated', 'log_weaponcreated'];
    expect(live.filter((t) => !R.LOG_TABLES[t])).toEqual([]);
    expect(R.OWN_RULE.log_lifeinvader).toBeDefined();
    expect([R.daysFor('admin'), R.daysFor('support'), R.daysFor('feature'), R.daysFor('other')]).toEqual([90, 30, 7, 1]);
    expect(R.LOG_TABLES.log_anticheat!.category).toBe('admin');
    expect(R.LOG_TABLES.log_money!.category).toBe('support');
    expect(R.LOG_TABLES.log_activity!.category).toBe('feature');
    expect(R.LOG_TABLES.log_keypresss!.category).toBe('other');
  });

  it('jede Tabelle, die der Servercode schreibt oder liest, ist eingeordnet', async () => {
    const { readFileSync, readdirSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const R = await import('../src/server/core/log-retention');
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? (f === 'migrations' ? [] : walk(join(d, f))) : f.endsWith('.ts') ? [join(d, f)] : []));
    const used = new Set<string>();
    for (const f of walk('src/server')) for (const m of readFileSync(f, 'utf8').matchAll(/(?:INTO|FROM|UPDATE|JOIN)\s+\\?`?(log_[A-Za-z0-9_]+)/g)) used.add(m[1]!.toLowerCase());
    expect(used.size).toBeGreaterThan(20);
    expect([...used].filter((t) => !R.LOG_TABLES[t] && !R.OWN_RULE[t])).toEqual([]);
  });

  it('Datumsspalte: Einfügezeitpunkt vor Namen; Tag/Monat/Jahr; sonst keine', async () => {
    const { dateKeyOf } = await import('../src/server/core/log-retention');
    const c = (column: string, type: string, def: string | null = null) => ({ table: 't', column, type, default: def });
    expect(dateKeyOf([c('ban_until', 'datetime', 'NULL'), c('created_at', 'datetime', 'current_timestamp()')])).toEqual({ kind: 'column', column: 'created_at' });
    expect(dateKeyOf([c('id', 'int'), c('time', 'timestamp')])).toEqual({ kind: 'column', column: 'time' });
    expect(dateKeyOf([c('day', 'int'), c('month', 'int'), c('year', 'int')])).toEqual({ kind: 'ymd' });
    expect(dateKeyOf([c('id', 'int'), c('amount', 'bigint')])).toBeNull();
  });

  it('löscht in Stapeln zu 5000 bis zum Ende, Frist je Kategorie als Parameter', async () => {
    const R = await import('../src/server/core/log-retention');
    pending.set('log_keypresss', 12_345);
    pending.set('log_admin', 10);
    const rep = await R.runLogRetention(fakeDb, { backupAt: fresh, now, pauseMs: 0 });
    expect(rep.skippedReason).toBeUndefined();
    const keypress = executed.filter((e) => e.sql.includes('`log_keypresss`'));
    expect(keypress).toHaveLength(3);
    expect(keypress[0]!.sql).toBe('DELETE FROM `log_keypresss` WHERE `dateTime` < (NOW() - INTERVAL ? DAY) LIMIT 5000');
    expect(keypress[0]!.params).toEqual([1]);
    expect(rep.deleted.find((d) => d.table === 'log_keypresss')!.rows).toBe(12_345);
    expect(executed.find((e) => e.sql.includes('`log_admin`'))!.params).toEqual([90]);
    expect(executed.find((e) => e.sql.includes('`log_money`'))!.params).toEqual([30]);
    const act = executed.find((e) => e.sql.includes('`log_activity`'))!;
    expect(act.sql).toContain("(`year` * 10000 + `month` * 100 + `day`) < CAST(DATE_FORMAT(CURDATE() - INTERVAL ? DAY, '%Y%m%d') AS UNSIGNED)");
    expect(act.params).toEqual([7]);
    expect(executed.find((e) => e.sql.includes('`log_license_ban`'))!.sql).toContain('`created_at` <');
    // ohne Datumsspalte, eigene Regel, unbekannte Tabelle: nie gelöscht, aber gemeldet
    expect(rep.noDateColumn).toEqual(['log_company_money']);
    expect(rep.ownRule).toEqual(['log_lifeinvader']);
    expect(rep.unclassified).toEqual(['log_neu_von_morgen']);
    expect(executed.some((e) => /log_company_money|log_lifeinvader|log_neu_von_morgen/.test(e.sql))).toBe(false);
  });

  it('ohne Sicherung < 24 h oder abgeschaltet wird nichts gelöscht', async () => {
    const R = await import('../src/server/core/log-retention');
    const S = await import('../src/server/core/server-settings');
    expect((await R.runLogRetention(fakeDb, { backupAt: async () => null, now })).skippedReason).toMatch(/keine Sicherung/);
    expect((await R.runLogRetention(fakeDb, { backupAt: async () => new Date(2026, 11, 11, 4, 0, 0), now })).skippedReason).toMatch(/zu alt/);
    await S.setSetting(settingsDb, 'logs.retentionEnabled', false, 1);
    expect((await R.runLogRetention(fakeDb, { backupAt: fresh, now })).skippedReason).toMatch(/abgeschaltet/);
    expect(executed.filter((e) => e.sql.startsWith('DELETE FROM `log_'))).toEqual([]);
  });

  it('Fristen sind Einstellungen mit Grenzen (Admin-Logs mindestens 30 Tage)', async () => {
    const R = await import('../src/server/core/log-retention');
    const S = await import('../src/server/core/server-settings');
    expect(await S.setSetting(settingsDb, 'logs.adminDays', 7, 1)).toEqual({ error: 'Erlaubt: 30–730.' });
    await S.setSetting(settingsDb, 'logs.otherDays', 3, 1);
    await R.runLogRetention(fakeDb, { backupAt: fresh, now, pauseMs: 0 });
    expect(executed.find((e) => e.sql.includes('`log_keypresss`'))!.params).toEqual([3]);
    expect(S.allSettings().filter((s) => s.category === 'Logs').map((s) => s.key)).toEqual(['logs.retentionEnabled', 'logs.adminDays', 'logs.supportDays', 'logs.featureDays', 'logs.otherDays']);
  });

  it('Zeitplan: nächster Lauf um 05:00', async () => {
    const { msUntilNextRun } = await import('../src/server/core/log-retention');
    expect(msUntilNextRun(new Date(2026, 11, 12, 4, 30, 0))).toBe(30 * 60_000);
    expect(msUntilNextRun(new Date(2026, 11, 12, 5, 0, 0))).toBe(24 * 3_600_000);
    expect(msUntilNextRun(new Date(2026, 11, 12, 23, 0, 0))).toBe(6 * 3_600_000);
  });
});
