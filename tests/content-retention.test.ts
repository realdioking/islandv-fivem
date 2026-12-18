import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

(globalThis as Record<string, unknown>).GetConvar = (_n: string, fb: string) => fb;

/** PRIVACY 18.12.2026: Aufbewahrungsfristen für Chats, IslaPic, Anzeigen, Tickets – Fake-DB, nur die SQL-Schritte */
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
let selectRows: Record<string, number[]> = {};
let missing = new Set<string>();
const tableOf = (sql: string) => /(?:FROM|INTO|UPDATE) `([^`]+)`/.exec(sql)?.[1] ?? '';
const fakeDb: Queryable = {
  async query<T extends Row = Row>(sql: string): Promise<T[]> {
    const t = tableOf(sql);
    if (missing.has(t)) throw Object.assign(new Error('missing'), { code: 'ER_NO_SUCH_TABLE' });
    const ids = selectRows[t] ?? [];
    selectRows[t] = [];
    return ids.map((id) => ({ id })) as unknown as T[];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    const t = tableOf(sql);
    if (missing.has(t)) throw Object.assign(new Error('missing'), { code: 'ER_NO_SUCH_TABLE' });
    executed.push({ sql, params });
    return { affectedRows: sql.includes(' IN (') ? params.length : 3, insertId: 0 };
  },
};
const settingsDb: Queryable = { query: async () => [], execute: async () => ({ affectedRows: 1, insertId: 0 }) };
const now = new Date(2026, 11, 18, 5, 0, 0);
const fresh = async () => new Date(2026, 11, 18, 4, 0, 0);

let C: typeof import('../src/server/core/content-retention');
let settings: typeof import('../src/server/core/server-settings');
beforeAll(async () => {
  settings = await import('../src/server/core/server-settings');
  C = await import('../src/server/core/content-retention');
});
beforeEach(() => {
  settings.resetSettingValues();
  executed.length = 0;
  selectRows = {};
  missing = new Set();
});

describe('Inhalts-Aufbewahrung', () => {
  it('ohne frische Sicherung wird nichts gelöscht', async () => {
    const r = await C.runContentRetention(fakeDb, { now, backupAt: async () => new Date(2026, 11, 16) });
    expect(r.skippedReason).toMatch(/zu alt/);
    expect(executed).toHaveLength(0);
    expect((await C.runContentRetention(fakeDb, { now, backupAt: async () => null })).skippedReason).toBe('keine Sicherung gefunden');
  });

  it('Standardfristen: Chats 180, IslaPic 30, Anzeigen 30, Tickets 365 Tage; nur abgelaufene/gelöschte/erledigte', async () => {
    const r = await C.runContentRetention(fakeDb, { now, backupAt: fresh });
    const days = Object.fromEntries(r.steps.map((s) => [s.name, s.days]));
    expect(days).toMatchObject({ character_chats_msg: 180, phone_group_msg: 180, 'social_posts (gelöscht)': 30, market_ads: 30, news_ads: 30, 'support_tickets (erledigt)': 365 });
    const sqlOf = (t: string) => executed.filter((e) => tableOf(e.sql) === t).map((e) => e.sql);
    expect(sqlOf('character_chats_msg')[0]).toMatch(/`time` < \(NOW\(\) - INTERVAL \? DAY\) LIMIT 2000$/);
    expect(sqlOf('character_chats')[0]).toMatch(/NOT EXISTS/);
    expect(sqlOf('market_ads')[0]).toMatch(/`status` <> 'active' OR `expires_at` < NOW\(\)/);
    expect(sqlOf('social_comments')[0]).toMatch(/`deleted_at` IS NOT NULL/);
  });

  it('IslaPic und Tickets: erst Kinder, dann Eltern – nur die ausgewählten IDs', async () => {
    selectRows = { social_posts: [5, 6], support_tickets: [9] };
    await C.runContentRetention(fakeDb, { now, backupAt: fresh });
    const order = executed.filter((e) => e.sql.includes(' IN (')).map((e) => `${tableOf(e.sql)}:${e.params.join(',')}`);
    expect(order).toEqual(['social_comments:5,6', 'social_likes:5,6', 'social_posts:5,6', 'support_ticket_messages:9', 'support_ticket_context:9', 'support_tickets:9']);
  });

  it('0 Tage = Schritt aus; fehlende Tabelle wird gemeldet, der Rest läuft weiter', async () => {
    await settings.setSetting(settingsDb, 'privacy.chatDays', 0, 1);
    missing = new Set(['news_ads']);
    const r = await C.runContentRetention(fakeDb, { now, backupAt: fresh });
    expect(r.steps.some((s) => s.name.startsWith('character_chats') || s.name === 'phone_group_msg')).toBe(false);
    expect(r.missing).toEqual(['news_ads']);
    expect(r.steps.map((s) => s.name)).toContain('support_tickets (erledigt)');
  });
});
