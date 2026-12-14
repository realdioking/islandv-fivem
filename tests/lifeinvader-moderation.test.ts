import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * Lifeinvader-Erweiterung (13.12.2026): Kategorien, Ablaufzeit, Laden beim Start, Meldungen mit Ratenlimit und
 * Moderation im Support-Laptop (Rechte, Admin-Log, Ausblenden/Löschen/Verwerfen/Einblenden). Datenbank nachgebildet.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  SetEntityCoords: (e: number, x: number, y: number, z: number) => coords.set(e, [x, y, z]),
  GetEntityHeading: () => 0,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  GetVehiclePedIsIn: () => 0,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});
vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined }));

/* ---------- Datenbank im Speicher ---------- */
interface Ad {
  id: number;
  accID: number;
  charID: number;
  text: string;
  category: string;
  phone_number: number;
  status: string;
  time: string;
  expires_at: string | null;
  live: boolean;
  moderation_reason?: string | null;
}
interface Rep {
  id: number;
  ad_id: number;
  reporter_account_id: number;
  reporter_character_id: number;
  reason: string;
  status: string;
  created_at: string;
}
let ads: Ad[] = [];
let reps: Rep[] = [];
let failInsert = false;
let nextAdId = 700;
const executed: { sql: string; params: readonly SqlParam[] }[] = [];
const queried: { sql: string; params: readonly SqlParam[] }[] = [];

const fakeDb: Queryable & { transaction: <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T> } = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    queried.push({ sql, params });
    if (sql.includes('FROM `log_lifeinvader` WHERE `status` = \'active\' AND `expires_at` > NOW()')) {
      return ads.filter((a) => a.status === 'active' && a.live).sort((x, y) => y.id - x.id) as unknown as T[];
    }
    if (sql.includes('FROM `log_lifeinvader` WHERE `id` = ? LIMIT 1')) {
      return ads.filter((a) => a.id === params[0]).map((a) => ({ ...a, live: a.live ? 1 : 0 })) as unknown as T[];
    }
    if (sql.includes('GROUP BY `ad_id`')) {
      const ids = [...new Set(reps.filter((r) => r.status === 'open').map((r) => r.ad_id))];
      return ids.map((ad_id) => ({ ad_id, n: reps.filter((r) => r.ad_id === ad_id && r.status === 'open').length })).sort((x, y) => y.n - x.n) as unknown as T[];
    }
    if (sql.includes("WHERE `status` = 'hidden'")) return ads.filter((a) => a.status === 'hidden').map((a) => ({ id: a.id })) as unknown as T[];
    if (sql.includes('FROM `log_lifeinvader` l')) {
      return ads.filter((a) => params.includes(a.id)).map((a) => ({ ...a, expired: a.live ? 0 : 1, firstname: 'Anna', lastname: 'Muster', username: 'AnnaAcc' })) as unknown as T[];
    }
    if (sql.includes('FROM `lifeinvader_reports` r')) {
      return reps.filter((r) => params.slice(0, -1).includes(r.ad_id)).map((r) => ({ ...r, firstname: 'Ben', lastname: 'Muster', username: 'BenAcc' })).reverse() as unknown as T[];
    }
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    if (sql.startsWith('INSERT INTO `log_lifeinvader`')) {
      if (failInsert) throw new Error('DB weg');
      const id = nextAdId++;
      ads.push({ id, accID: Number(params[0]), charID: Number(params[1]), text: String(params[3]), category: String(params[4]), phone_number: Number(params[5]), status: 'active', time: '2026-12-13 10:00:00', expires_at: '2026-12-14 10:00:00', live: true });
      return { affectedRows: 1, insertId: id };
    }
    if (sql.startsWith('INSERT IGNORE INTO `lifeinvader_reports`')) {
      const [ad_id, acc, ch, reason] = params as [number, number, number, string];
      if (reps.some((r) => r.ad_id === ad_id && r.reporter_account_id === acc)) return { affectedRows: 0, insertId: 0 };
      reps.push({ id: reps.length + 1, ad_id, reporter_account_id: acc, reporter_character_id: ch, reason, status: 'open', created_at: '2026-12-13 11:00:00' });
      return { affectedRows: 1, insertId: reps.length };
    }
    if (sql.startsWith('UPDATE `log_lifeinvader` SET `status` = ?')) {
      const [status, , reason, id] = params as [string, number, string, number];
      const allowed = sql.includes("IN ('active', 'hidden')") ? ['active', 'hidden'] : ['active'];
      const a = ads.find((x) => x.id === id && allowed.includes(x.status));
      if (a) Object.assign(a, { status, moderation_reason: reason });
      return { affectedRows: a ? 1 : 0, insertId: 0 };
    }
    if (sql.startsWith("UPDATE `log_lifeinvader` SET `status` = 'active'")) {
      const a = ads.find((x) => x.id === params[2] && x.status === 'hidden' && x.live);
      if (a) a.status = 'active';
      return { affectedRows: a ? 1 : 0, insertId: 0 };
    }
    if (sql.startsWith('UPDATE `lifeinvader_reports` SET `status` =')) {
      const status = sql.includes("'resolved'") ? 'resolved' : 'dismissed';
      const list = reps.filter((r) => r.ad_id === params[1] && r.status === 'open');
      for (const r of list) r.status = status;
      return { affectedRows: list.length, insertId: 0 };
    }
    return { affectedRows: 1, insertId: 0 };
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
};

type Ch = import('../src/server/character/character').Character;
let author: Ch; // src 1, Handy
let reporter: Ch; // src 2, Handy
let mod: Ch; // src 3, Teamlevel 3
let noPhone: Ch; // src 4
let L: typeof import('../src/server/world/lifeinvader');
let S: typeof import('../src/server/phone/service');
let E: typeof import('../src/server/core/events');

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const texts = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const adminLogs = () => executed.filter((e) => e.sql.startsWith('INSERT INTO `log_admin`'));

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([{ itemID: 4, name: 'Handy', weight: 0.2, usable: true }]);
  L = await import('../src/server/world/lifeinvader');
  S = await import('../src/server/phone/service');
  E = await import('../src/server/core/events');
  L.registerLifeinvader();
  (await import('../src/server/laptop/support-lifeinvader')).registerSupportLifeinvader();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const { setAdminLevel } = await import('../src/server/core/permissions');
  const mk = (src: number, first: string, level: number, phone: boolean): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = `${first}Acc`;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Muster';
    c.loaded = true;
    c.online = true;
    c.phoneNumber = 5550000 + src;
    if (phone) c.inv.addItem(4, 1);
    chars.characters.set(p.accountId, c);
    setAdminLevel(p, level);
    return c;
  };
  author = mk(1, 'Anna', 0, true);
  reporter = mk(2, 'Ben', 0, true);
  mod = mk(3, 'Mona', 3, true);
  noPhone = mk(4, 'Nils', 0, false);
});

// Testdaten sind auf den 13.12.2026 datiert (Ablauf 24 h) – Uhr festhalten, sonst laufen die Anzeigen mit der echten Zeit ab (14.12.2026)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 13, 10, 30, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  emitted.length = 0;
  executed.length = 0;
  queried.length = 0;
  ads = [];
  reps = [];
  failInsert = false;
  S.news.length = 0;
  L.clearLifeinvaderState();
  for (const c of [author, reporter, mod, noPhone]) {
    E.clearPlayerEventState(c.player);
    c.moneyHand = 1000;
  }
});

describe('Anzeige aufgeben', () => {
  it('Kategorie, Ablaufzeit (Standard 24 h) und Telefonnummer werden gespeichert; ID = Zeilen-ID', async () => {
    const now = new Date(2026, 11, 13, 10, 0, 0);
    const id = await L.sendNews(author.player, author, 'Verkaufe Sultan', 'sale', now);
    expect(id).toBe(ads[0]!.id);
    expect(author.moneyHand).toBe(750);
    const ins = executed.find((e) => e.sql.startsWith('INSERT INTO `log_lifeinvader`'))!;
    expect(ins.params).toEqual([10, 100, expect.any(Number), 'Verkaufe Sultan', 'sale', 5550001, 24 * 3600]);
    expect(S.news[0]).toMatchObject({ id, category: 'sale', categoryLabel: 'Verkauf', expiresAt: now.getTime() + 24 * 3600 * 1000, accountId: 10 });
    expect(S.newsList()[0]).toEqual({ id, text: '13-12-2026 10:00:00 - Verkaufe Sultan', number: 5550001, category: 'sale', categoryLabel: 'Verkauf' });
  });

  it('ohne Kategorie „Sonstiges“; unbekannte Kategorie wird abgelehnt', async () => {
    await L.sendNews(author.player, author, 'Hallo');
    expect(S.news[0]!.category).toBe('other');
    expect(await L.sendNews(author.player, author, 'Hallo', 'drogen')).toBeNull();
    expect(texts(1)).toContain('Unbekannte Kategorie.');
    expect(author.moneyHand).toBe(750);
  });

  it('Datenbank nicht erreichbar: nichts veröffentlicht, nichts berechnet', async () => {
    failInsert = true;
    expect(await L.sendNews(author.player, author, 'Hallo', 'sale')).toBeNull();
    expect(author.moneyHand).toBe(1000);
    expect(S.news).toHaveLength(0);
    expect(texts(1)).toContain('Lifeinvader ist gerade nicht erreichbar. Es wurde nichts berechnet.');
  });

  it('Event mit Kategorie nur am Schalter', async () => {
    await call('lifeinvader_sendText', 1, 'Suche Haus', 'search');
    expect(S.news).toHaveLength(0); // Position 0/0/0 – weit weg
  });

  it('Fenster bekommt Kategorien, Preis und Laufzeit', () => {
    coords.set(1, [L.LIFEINVADER_POS.x, L.LIFEINVADER_POS.y, L.LIFEINVADER_POS.z]);
    expect(L.pressELifeinvader(author.player)).toBe(true);
    const w = to(1, 'window_show').at(-1)!;
    expect(w.args[0]).toBe('Lifeinvader');
    const d = JSON.parse(String(w.args[1])) as { categories: { key: string }[]; price: number; expiryHours: number };
    expect(d.categories.map((c) => c.key)).toEqual(['sale', 'search', 'service', 'event', 'other']);
    expect(d).toMatchObject({ price: 250, expiryHours: 24 });
    coords.delete(1);
  });
});

describe('Liste, Ablauf und Laden', () => {
  it('abgelaufene Anzeigen nicht mehr anzeigen; Kategorie-Filter', () => {
    const now = Date.now();
    L.publishAd({ id: 1, text: 'a', number: 1, category: 'sale', categoryLabel: 'Verkauf', expiresAt: now - 1 });
    L.publishAd({ id: 3, text: 'c', number: 1, category: 'event', categoryLabel: 'Event', expiresAt: now + 60_000 });
    L.publishAd({ id: 2, text: 'b', number: 1, category: 'sale', categoryLabel: 'Verkauf', expiresAt: now + 60_000 });
    expect(S.news.map((n) => n.id)).toEqual([1, 2, 3]); // nach ID sortiert
    expect(S.newsList().map((n) => n.id)).toEqual([3, 2]);
    expect(S.newsList('sale').map((n) => n.id)).toEqual([2]);
    expect(L.pruneExpiredNews(now)).toBe(1);
    expect(S.news.map((n) => n.id)).toEqual([2, 3]);
  });

  it('lifeinvader_requestNews antwortet mit Kategorien und gefilterter Liste', async () => {
    L.publishAd({ id: 5, text: 'x', number: 7, category: 'service', categoryLabel: 'Dienstleistung', expiresAt: Date.now() + 60_000, accountId: 10, characterId: 100 });
    await call('lifeinvader_requestNews', 2, 'service');
    const d = JSON.parse(String(to(2, 'smartphone_setNewsData').at(-1)!.args[0])) as { categories: unknown[]; category: string; news: Row[] };
    expect(d.category).toBe('service');
    expect(d.categories).toHaveLength(5);
    expect(d.news).toEqual([{ id: 5, text: 'x', number: 7, category: 'service', categoryLabel: 'Dienstleistung' }]); // ohne Verfasser-IDs
    await call('lifeinvader_requestNews', 2, 'quatsch');
    expect((JSON.parse(String(to(2, 'smartphone_setNewsData').at(-1)!.args[0])) as { category: string }).category).toBe('');
  });

  it('beim Start nur aktive, nicht abgelaufene Anzeigen (älteste zuerst)', async () => {
    ads = [
      { id: 11, accID: 10, charID: 100, text: 'alt', category: 'sale', phone_number: 1, status: 'active', time: '2026-12-13 08:00:00', expires_at: '2026-12-14 08:00:00', live: true },
      { id: 12, accID: 10, charID: 100, text: 'weg', category: 'sale', phone_number: 1, status: 'hidden', time: '2026-12-13 08:00:00', expires_at: '2026-12-14 08:00:00', live: true },
      { id: 13, accID: 20, charID: 200, text: 'neu', category: 'quatsch', phone_number: 2, status: 'active', time: '2026-12-13 09:00:00', expires_at: '2026-12-14 09:00:00', live: true },
    ];
    expect(await L.loadLifeinvaderAds(fakeDb)).toBe(2);
    expect(S.news.map((n) => [n.id, n.category, n.text])).toEqual([
      [11, 'sale', '13-12-2026 08:00:00 - alt'],
      [13, 'other', '13-12-2026 09:00:00 - neu'],
    ]);
    expect(queried.at(-1)!.sql).toContain('LIMIT ?');
  });
});

describe('Meldungen', () => {
  it('mit Grund, je Account nur einmal, eigene Anzeige nicht; Team wird informiert', async () => {
    const id = (await L.sendNews(author.player, author, 'Verkaufe Waffen', 'sale'))!;
    emitted.length = 0;
    await call('lifeinvader_report', 2, id, 'x');
    expect(texts(2)).toContain('Bitte gib einen Grund an.');
    await call('lifeinvader_report', 2, id, 'Illegale Ware');
    expect(texts(2)).toContain('Danke! Deine Meldung wurde an das Team weitergegeben.');
    expect(reps).toHaveLength(1);
    expect(reps[0]).toMatchObject({ ad_id: id, reporter_account_id: 20, reporter_character_id: 200, reason: 'Illegale Ware' });
    expect(texts(3).some((t) => t.includes(`#${id}`))).toBe(true);
    expect(texts(1).some((t) => t.includes('Neue Meldung'))).toBe(false);
    await call('lifeinvader_report', 2, id, 'Nochmal');
    expect(texts(2)).toContain('Du hast diese Anzeige bereits gemeldet.');
    await call('lifeinvader_report', 1, id, 'Eigene');
    expect(texts(1)).toContain('Eigene Anzeigen kannst du nicht melden.');
    await call('lifeinvader_report', 4, id, 'Ohne Handy');
    expect(texts(4)).toContain('Dafür brauchst du ein Handy.');
    await call('lifeinvader_report', 2, 99999, 'Gibt es nicht');
    expect(texts(2)).toContain('Die Anzeige gibt es nicht mehr.');
  });

  it('Ratenlimit: höchstens 5 Meldungen in 10 Minuten je Account', async () => {
    const now = Date.now();
    for (let i = 1; i <= 6; i++) L.publishAd({ id: i, text: 't', number: 1, category: 'other', expiresAt: now + 3_600_000, accountId: 10, characterId: 100 });
    for (let i = 1; i <= 5; i++) expect(await L.reportNews(reporter, i, 'Spam Anzeige', now)).toBeNull();
    expect(await L.reportNews(reporter, 6, 'Spam Anzeige', now)).toContain('zu viele Meldungen');
    expect(await L.reportNews(reporter, 6, 'Spam Anzeige', now + 10 * 60_000 + 1)).toBeNull();
  });
});

describe('Moderation im Support-Laptop', () => {
  const lastList = (src: number) => {
    const e = to(src, 'laptop_support_setData').filter((x) => x.args[0] === 'lifeinvader').at(-1);
    return e ? (JSON.parse(String(e.args[1])) as { filter: string; ads: Row[] }) : undefined;
  };

  it('ohne Recht keine Liste und keine Aktion', async () => {
    await call('laptop_support_li_list', 2, 'reported');
    expect(lastList(2)).toBeUndefined();
    const id = (await L.sendNews(author.player, author, 'Text', 'sale'))!;
    expect(await L.moderateNews(reporter.player, reporter, id, 'hide', 'Grund genug')).toEqual({ error: 'Keine Berechtigung' });
  });

  it('gemeldete Anzeigen mit Meldungen; Ausblenden mit Grund, Admin-Log, Meldungen erledigt, Verfasser informiert', async () => {
    const id = (await L.sendNews(author.player, author, 'Verkaufe Waffen', 'sale'))!;
    await L.reportNews(reporter, id, 'Illegale Ware');
    await call('laptop_support_li_list', 3, 'reported');
    const list = lastList(3)!;
    expect(list.ads).toHaveLength(1);
    expect(list.ads[0]).toMatchObject({ id, categoryLabel: 'Verkauf', author: 'Anna Muster', account: 'AnnaAcc', openReports: 1, status: 'active' });
    expect((list.ads[0]!.reports as Row[])[0]).toMatchObject({ reason: 'Illegale Ware', reporter: 'Ben Muster (BenAcc)' });

    emitted.length = 0;
    await call('laptop_support_li_action', 3, id, 'hide', 'x', 'reported');
    expect(texts(3)).toContain('Bitte einen Grund angeben.');
    await call('laptop_support_li_action', 3, id, 'hide', 'Waffenhandel verboten', 'reported');
    expect(texts(3)).toContain(`Anzeige #${id} ausgeblendet.`);
    expect(ads[0]!.status).toBe('hidden');
    expect(reps[0]!.status).toBe('resolved');
    expect(S.newsList().some((n) => n.id === id)).toBe(false);
    expect(texts(1).some((t) => t.includes('wurde vom Team entfernt. Grund: Waffenhandel verboten'))).toBe(true);
    const logEntry = adminLogs().at(-1)!;
    expect(String(logEntry.params[2])).toContain(`Lifeinvader-Anzeige #${id}`);
    expect(String(logEntry.params[2])).toContain('ausgeblendet. Grund: Waffenhandel verboten');
    expect(logEntry.params[4]).toBe(10); // Ziel-Account = Verfasser
    expect(lastList(3)!.ads).toHaveLength(0); // keine offenen Meldungen mehr

    // ausgeblendete Liste und wieder einblenden
    await call('laptop_support_li_list', 3, 'hidden');
    expect(lastList(3)!.ads.map((a) => a.id)).toEqual([id]);
    await call('laptop_support_li_action', 3, id, 'restore', 'Irrtum', 'hidden');
    expect(ads[0]!.status).toBe('active');
    expect(S.newsList().some((n) => n.id === id)).toBe(true);
  });

  it('Meldungen verwerfen lässt die Anzeige stehen; Löschen; erneute Aktion meldet Fehler', async () => {
    const id = (await L.sendNews(author.player, author, 'Suche Job', 'search'))!;
    await L.reportNews(reporter, id, 'Unsinn gemeldet');
    expect(await L.moderateNews(mod.player, mod, id, 'dismiss', 'Kein Verstoß')).toEqual({ ok: `Meldungen zu Anzeige #${id} verworfen.` });
    expect(reps[0]!.status).toBe('dismissed');
    expect(ads[0]!.status).toBe('active');
    expect(await L.moderateNews(mod.player, mod, id, 'dismiss', 'Kein Verstoß')).toEqual({ error: 'Keine offenen Meldungen zu dieser Anzeige.' });
    expect(await L.moderateNews(mod.player, mod, id, 'delete', 'Doch Verstoß')).toEqual({ ok: `Anzeige #${id} gelöscht.` });
    expect(ads[0]!.status).toBe('deleted');
    expect(await L.moderateNews(mod.player, mod, id, 'delete', 'Doch Verstoß')).toEqual({ error: 'Die Anzeige ist bereits gelöscht.' });
    expect(await L.moderateNews(mod.player, mod, id, 'restore', 'Zurück')).toMatchObject({ error: expect.any(String) });
  });

  it('/remnews zieht die Anzeige auch in der Datenbank zurück und protokolliert', async () => {
    const id = (await L.sendNews(author.player, author, 'Text', 'other'))!;
    const { commandHandler } = await import('../src/server/chat/registry');
    const run = (c: Ch) => commandHandler('/remnews')!({ p: c.player, c, message: `/remnews ${id}`, words: ['/remnews', String(id)], check: [] } as never);
    await run(reporter); // ohne Recht
    expect(L.visibleAd(id)).toBeDefined();
    await run(mod);
    expect(L.visibleAd(id)).toBeUndefined();
    expect(texts(3)).toContain('Nachricht gelöscht!');
    const upd = executed.find((e) => e.sql.startsWith("UPDATE `log_lifeinvader` SET `status` = 'deleted'"))!;
    expect(upd.params).toEqual([30, id]);
    expect(String(adminLogs().at(-1)!.params[2])).toContain(`#${id} mit /remnews gelöscht`);
  });
});

describe('Aufräumen', () => {
  it('löscht alte Logs, verwaiste Meldungen und abgelaufene Anzeigen im Speicher', async () => {
    L.publishAd({ id: 1, text: 'a', number: 1, expiresAt: Date.now() - 1 });
    await L.deleteOldLifeinvaderLogs();
    expect(executed.some((e) => e.sql.startsWith('DELETE FROM log_lifeinvader'))).toBe(true);
    expect(executed.some((e) => e.sql.startsWith('DELETE r FROM `lifeinvader_reports` r LEFT JOIN `log_lifeinvader`'))).toBe(true);
    expect(S.news).toHaveLength(0);
  });
});
