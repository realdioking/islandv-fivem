import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/**
 * Weazel News als Firma (13.12.2026, business/weazel-news.ts, Migration V051): Redaktion über die Business-Mitgliedschaft,
 * Artikel (Entwurf/Veröffentlichen/Bearbeiten/Löschen, Rechte, Ratenlimit, Paging), Werbeplätze (Bank/Firmenkasse,
 * Gutschrift an die Weazel-Kasse mit Log, Erstattung bei Fehlern, Platzgrenze) und Moderation im Support-Laptop
 * über die Lifeinvader-Events. Datenbank im Speicher nachgebildet.
 */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: () => [0, 0, 0],
  GetEntityHeading: () => 0,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  GetVehiclePedIsIn: () => 0,
  Player: () => ({ state: { set: () => undefined } }),
  source: 0,
});
vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined }));

/* ---------- Datenbank im Speicher ---------- */
interface Article {
  id: number;
  business_id: number;
  author_character_id: number;
  author_account_id: number;
  author_name: string;
  title: string;
  body: string;
  category: string;
  status: string;
  created_at: string;
  published_at: string | null;
  updated_at: string | null;
  moderation_reason: string | null;
  seq: number;
}
interface Ad {
  id: number;
  business_id: number;
  buyer_account_id: number;
  buyer_character_id: number;
  payer_business_id: number | null;
  advertiser: string;
  phone_number: number;
  text: string;
  category: string;
  days: number;
  price: number;
  status: string;
  expiresMs: number;
  moderation_reason: string | null;
}
let articles: Article[] = [];
let ads: Ad[] = [];
let business = new Map<number, { name: string; money: number }>();
let members: { b: number; ch: number; owner: boolean; coOwner: boolean; bankPermission: boolean }[] = [];
let bizLog: { characterID: number; total: number; amount: number; text: string; businessID: number }[] = [];
let failAdInsert = false;
let seq = 0;
const executed: { sql: string; params: readonly SqlParam[] }[] = [];

const liveAds = () => ads.filter((a) => a.status === 'active' && a.expiresMs > Date.now());

const fakeDb: Queryable & { transaction: <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T> } = {
  async query<T extends Row = Row>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    const out = (rows: unknown[]) => rows as T[];
    if (sql.includes('FROM `business` WHERE `id` = ? LIMIT 1')) {
      const b = business.get(Number(params[0]));
      return out(b ? [{ id: params[0], name: b.name, money: b.money, ownHouse: 0 }] : []);
    }
    if (sql.startsWith('SELECT `money` FROM `business`')) return out([{ money: business.get(Number(params[0]))?.money ?? 0 }]);
    if (sql.includes('FROM `business_member` WHERE `businessID` = ? AND `memberCharacterID` = ?')) {
      return out(members.filter((m) => m.b === params[0] && m.ch === params[1]).map((m) => ({ owner: m.owner ? 1 : 0, coOwner: m.coOwner ? 1 : 0, bankPermission: m.bankPermission ? 1 : 0 })));
    }
    if (sql.includes("FROM `news_articles` WHERE `status` = 'published'")) {
      const withCat = sql.includes('AND `category` = ?');
      const list = articles
        .filter((a) => a.status === 'published' && (!withCat || a.category === params[1]))
        .sort((x, y) => y.seq - x.seq)
        .map((a) => ({ ...a, excerpt: a.body.slice(0, Number(params[0])) }));
      const [limit, offset] = params.slice(-2) as [number, number];
      return out(list.slice(offset, offset + limit));
    }
    if (sql.includes("WHERE `id` = ? AND `status` = 'published'")) return out(articles.filter((a) => a.id === params[0] && a.status === 'published'));
    if (sql.includes("WHERE `business_id` = ? AND `status` IN ('draft', 'published', 'hidden')")) {
      return out(articles.filter((a) => a.business_id === params[0] && a.status !== 'deleted').sort((x, y) => y.id - x.id));
    }
    if (sql.includes('FROM `news_articles` WHERE `id` = ? AND `business_id` = ? LIMIT 1')) return out(articles.filter((a) => a.id === params[0] && a.business_id === params[1]).map((a) => ({ ...a })));
    if (sql.includes('FROM `news_articles` WHERE `id` = ? LIMIT 1')) {
      return out(articles.filter((a) => a.id === params[0]).map((a) => ({ id: a.id, status: a.status, label: a.title, acc: a.author_account_id, ch: a.author_character_id, live: 1 })));
    }
    if (sql.includes('FROM `news_ads` WHERE `id` = ? LIMIT 1')) {
      return out(ads.filter((a) => a.id === params[0]).map((a) => ({ id: a.id, status: a.status, label: a.text, acc: a.buyer_account_id, ch: a.buyer_character_id, live: a.expiresMs > Date.now() ? 1 : 0 })));
    }
    if (sql.includes('COUNT(*) AS `n` FROM `news_ads`')) return out([{ n: liveAds().length }]);
    if (sql.includes("FROM `news_ads` WHERE `status` = 'active' AND `expires_at` > NOW() ORDER BY")) {
      return out(liveAds().sort((x, y) => y.id - x.id).slice(0, Number(params[0])));
    }
    if (sql.includes('FROM `news_articles` n')) {
      return out(articles.filter((a) => a.status === params[0]).map((a) => ({ ...a, username: 'Acc' + a.author_account_id, phoneNumber: 555 })));
    }
    if (sql.includes('FROM `news_ads` d')) {
      const hidden = sql.includes("d.`status` = 'hidden'");
      return out((hidden ? ads.filter((a) => a.status === 'hidden') : liveAds()).map((a) => ({ ...a, expired: a.expiresMs > Date.now() ? 0 : 1, username: 'Acc' + a.buyer_account_id })));
    }
    return [];
  },
  async execute(sql: string, params: readonly SqlParam[] = []) {
    executed.push({ sql, params });
    const ok = (affectedRows: number, insertId = 0) => ({ affectedRows, insertId });
    if (sql.startsWith('UPDATE `business` SET `money` = ROUND(`money` + ?)')) {
      const b = business.get(Number(params[1]));
      if (!b) return ok(0);
      b.money += Number(params[0]);
      return ok(1);
    }
    if (sql.startsWith('UPDATE `business` SET `money` = ROUND(`money` - ?)')) {
      const b = business.get(Number(params[1]));
      if (!b || b.money < Number(params[2])) return ok(0);
      b.money -= Number(params[0]);
      return ok(1);
    }
    if (sql.startsWith('INSERT INTO `log_business_money`')) {
      const [characterID, total, amount, text, businessID] = params as [number, number, number, string, number];
      bizLog.push({ characterID, total, amount, text, businessID });
      return ok(1);
    }
    if (sql.startsWith('INSERT INTO `news_articles`')) {
      const [business_id, ch, acc, name, title, body, category, status] = params as [number, number, number, string, string, string, string, string];
      const id = articles.length + 1;
      articles.push({ id, business_id, author_character_id: ch, author_account_id: acc, author_name: name, title, body, category, status, created_at: '2026-12-13 10:00:00', published_at: status === 'published' ? '2026-12-13 10:00:00' : null, updated_at: null, moderation_reason: null, seq: ++seq });
      return ok(1, id);
    }
    if (sql.startsWith('UPDATE `news_articles` SET `title` = ?')) {
      const [title, body, category, , id, biz, status] = params as [string, string, string, number, number, number, string];
      const a = articles.find((x) => x.id === id && x.business_id === biz && x.status === status);
      if (!a) return ok(0);
      Object.assign(a, { title, body, category, updated_at: '2026-12-13 11:00:00' });
      if (sql.includes("`status` = 'published'")) {
        a.status = 'published';
        if (!a.published_at) {
          a.published_at = '2026-12-13 11:00:00';
          a.seq = ++seq;
        }
      }
      return ok(1);
    }
    if (sql.startsWith('UPDATE `news_articles` SET `status` = ?, `updated_at`')) {
      const [to, , id, biz, from] = params as [string, number, number, number, string];
      const a = articles.find((x) => x.id === id && x.business_id === biz && x.status === from);
      if (!a) return ok(0);
      a.status = to;
      if (to === 'published' && !a.published_at) {
        a.published_at = '2026-12-13 12:00:00';
        a.seq = ++seq;
      }
      return ok(1);
    }
    for (const [table, list] of [['news_articles', articles], ['news_ads', ads]] as const) {
      if (sql.startsWith(`UPDATE \`${table}\` SET \`status\` = ?, \`moderated_by\``)) {
        const [to, , reason, id, ...from] = params as [string, number, string, number, ...string[]];
        const x = (list as (Article | Ad)[]).find((r) => r.id === id && from.includes(r.status) && (!sql.includes('`expires_at` > NOW()') || (r as Ad).expiresMs > Date.now()));
        if (!x) return ok(0);
        x.status = to;
        x.moderation_reason = reason;
        return ok(1);
      }
    }
    if (sql.startsWith('INSERT INTO `news_ads`')) {
      if (failAdInsert) throw new Error('DB weg');
      const [business_id, acc, ch, payer, advertiser, phone, text, category, days, price, seconds] = params as [number, number, number, number | null, string, number, string, string, number, number, number];
      const id = ads.length + 100;
      ads.push({ id, business_id, buyer_account_id: acc, buyer_character_id: ch, payer_business_id: payer, advertiser, phone_number: phone, text, category, days, price, status: 'active', expiresMs: Date.now() + seconds * 1000, moderation_reason: null });
      return ok(1, id);
    }
    if (sql.startsWith("UPDATE `news_ads` SET `status` = 'deleted'")) {
      const a = ads.find((x) => x.id === params[0]);
      if (a) Object.assign(a, { status: 'deleted', moderation_reason: 'nicht bezahlt' });
      return ok(a ? 1 : 0);
    }
    return ok(1);
  },
  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return fn(fakeDb);
  },
};

type Ch = import('../src/server/character/character').Character;
let reporter: Ch; // 1: Redakteurin (Mitarbeiterin)
let boss: Ch; // 2: Besitzer der Weazel News
let reader: Ch; // 3: Leser, kein Business
let firm: Ch; // 4: Besitzer Burger Shot (Business 9)
let mod: Ch; // 5: Support, Teamlevel 3
let noPhone: Ch; // 6: ohne Handy
let W: typeof import('../src/server/business/weazel-news');
let E: typeof import('../src/server/core/events');
let Settings: typeof import('../src/server/core/server-settings');

const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const texts = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const call = async (name: string, src: number, ...args: unknown[]) => {
  (g as { source: number }).source = src;
  const hs = handlers.get(name);
  if (!hs) throw new Error(`Kein Handler für ${name}`);
  for (const f of hs) await f(...args);
};
const setSettings = async (values: Record<string, unknown>) => {
  const rows = Object.entries(values).map(([key, value]) => ({ key, value: JSON.stringify(value) }));
  await Settings.loadSettings({ query: async () => rows, execute: async () => ({ affectedRows: 0, insertId: 0 }) } as unknown as Queryable);
};
const BODY = 'Heute wurde in Los Santos ein neues Krankenhaus eröffnet.';

beforeAll(async () => {
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  const cat = await import('../src/server/inventory/catalog');
  cat.setItemCatalog([{ itemID: 4, name: 'Handy', weight: 0.2, usable: true }]);
  Settings = await import('../src/server/core/server-settings');
  W = await import('../src/server/business/weazel-news');
  E = await import('../src/server/core/events');
  W.registerWeazelNews();
  (await import('../src/server/laptop/support-lifeinvader')).registerSupportLifeinvader();
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const { setAdminLevel } = await import('../src/server/core/permissions');
  const mk = (src: number, first: string, level: number, phone: boolean, businessId = 0): Ch => {
    const p = players.get(src);
    p.accountId = src * 10;
    p.accountName = `${first}Acc`;
    const c = new chars.Character(p, p.accountId, src * 100);
    c.firstname = first;
    c.lastname = 'Muster';
    c.loaded = true;
    c.online = true;
    c.phoneNumber = 5550000 + src;
    c.inBusiness = businessId > 0;
    c.businessId = businessId;
    if (phone) c.inv.addItem(4, 1);
    chars.characters.set(p.accountId, c);
    setAdminLevel(p, level);
    return c;
  };
  reporter = mk(1, 'Rita', 0, true, 7);
  boss = mk(2, 'Bob', 0, true, 7);
  reader = mk(3, 'Lena', 0, true);
  firm = mk(4, 'Fritz', 0, true, 9);
  mod = mk(5, 'Mona', 3, true);
  noPhone = mk(6, 'Nils', 0, false);
});

beforeEach(async () => {
  emitted.length = 0;
  executed.length = 0;
  articles = [];
  ads = [];
  bizLog = [];
  seq = 0;
  failAdInsert = false;
  business = new Map([
    [7, { name: 'Weazel News', money: 0 }],
    [9, { name: 'Burger Shot', money: 5000 }],
  ]);
  members = [
    { b: 7, ch: reporter.characterId, owner: false, coOwner: false, bankPermission: false },
    { b: 7, ch: boss.characterId, owner: true, coOwner: false, bankPermission: false },
    { b: 9, ch: firm.characterId, owner: true, coOwner: false, bankPermission: false },
  ];
  W.clearWeazelState();
  await setSettings({ 'weazel.businessId': 7 });
  for (const c of [reporter, boss, reader, firm, mod, noPhone]) {
    E.clearPlayerEventState(c.player);
    c.moneyBank = 10_000;
    c.flightMode = false;
  }
});

describe('Texte', () => {
  it('Artikeltext: Zeilenumbrüche bleiben, Steuerzeichen und Leerraum werden bereinigt', () => {
    expect(W.cleanBody('Zeile 1\u0007  mit   Abstand\r\n\r\n\r\n\r\nZeile​ 2\n')).toBe('Zeile 1 mit Abstand\n\nZeile 2');
    expect(W.cleanBody(42)).toBe('');
    expect(W.cleanTitle('  <b>Titel</b>\n ')).toBe('<b>Titel</b>'); // HTML bleibt Text – die App gibt nur Text aus
    expect(W.cleanBody('x'.repeat(5000))).toHaveLength(W.WEAZEL_LIMITS.bodyMax);
  });
});

describe('Redaktion', () => {
  it('ohne eingestellte Firma: kein Schreiben, keine Werbung, Lesen geht', async () => {
    await setSettings({});
    expect(await W.saveArticle(reporter, 0, 'Großer Titel', BODY, 'local', true)).toEqual({ error: 'Nur die Redaktion der Weazel News kann Artikel schreiben.' });
    expect(await W.bookAd(reader, 'Verkaufe Sultan RS günstig', 'sale', 1, 'bank')).toEqual({ error: 'Die Weazel News nimmt derzeit keine Werbung an.' });
    const d = await W.appData(reader, 0, '');
    expect(d).toMatchObject({ available: false, editor: null, booking: null, articles: [] });
  });

  it('nur Mitglieder der eingestellten Firma schreiben; Prüfung der Felder', async () => {
    expect(await W.saveArticle(reader, 0, 'Großer Titel', BODY, 'local', true)).toHaveProperty('error');
    expect(await W.saveArticle(firm, 0, 'Großer Titel', BODY, 'local', true)).toHaveProperty('error');
    expect(await W.saveArticle(reporter, 0, 'Kurz', BODY, 'local', true)).toEqual({ error: 'Der Titel braucht mindestens 5 Zeichen.' });
    expect(await W.saveArticle(reporter, 0, 'Großer Titel', 'zu kurz', 'local', true)).toEqual({ error: 'Der Text braucht mindestens 20 Zeichen.' });
    expect(await W.saveArticle(reporter, 0, 'Großer Titel', BODY, 'drogen', true)).toEqual({ error: 'Unbekannte Kategorie.' });
    // Mitgliedseintrag fehlt (z. B. gekündigt, Charakter noch nicht aktualisiert) → kein Redakteur
    members = members.filter((m) => m.ch !== reporter.characterId);
    expect(await W.saveArticle(reporter, 0, 'Großer Titel', BODY, 'local', true)).toHaveProperty('error');
    expect(articles).toHaveLength(0);
  });

  it('Entwurf → Veröffentlichen: erst dann öffentlich, Benachrichtigung nur einmal an Handys', async () => {
    const r = await W.saveArticle(reporter, 0, 'Neues Krankenhaus', BODY, 'local', false);
    expect(r).toEqual({ ok: 'Entwurf gespeichert.', id: 1 });
    expect(articles[0]).toMatchObject({ business_id: 7, author_character_id: 100, author_account_id: 10, author_name: 'Rita Muster', status: 'draft' });
    expect((await W.articlePage(0, '')).articles).toHaveLength(0);
    expect(texts(3)).toHaveLength(0);

    expect(await W.articleAction(reporter, 1, 'publish')).toEqual({ ok: 'Artikel veröffentlicht.', id: 1 });
    const page = await W.articlePage(0, '');
    expect(page.articles[0]).toMatchObject({ id: 1, title: 'Neues Krankenhaus', categoryLabel: 'Lokales', author: 'Rita Muster' });
    expect(texts(3)).toEqual(['Neuer Artikel: Neues Krankenhaus']);
    expect(texts(6)).toHaveLength(0); // ohne Handy
    expect(texts(1)).toHaveLength(0); // nicht an sich selbst

    // Zurückziehen und erneut veröffentlichen: keine zweite Benachrichtigung
    expect(await W.articleAction(reporter, 1, 'unpublish')).toHaveProperty('ok');
    expect(await W.articleAction(reporter, 1, 'publish')).toHaveProperty('ok');
    expect(texts(3)).toHaveLength(1);
    expect(await W.publishedArticle(1)).toMatchObject({ title: 'Neues Krankenhaus', body: BODY });
  });

  it('Mitarbeiter bearbeiten nur eigene Artikel, Besitzer/Manager alle; ausgeblendete nicht', async () => {
    await W.saveArticle(boss, 0, 'Artikel vom Chef', BODY, 'politics', true);
    await W.saveArticle(reporter, 0, 'Artikel von Rita', BODY, 'sport', true);
    expect(await W.saveArticle(reporter, 1, 'Geändert von Rita', BODY, 'politics', false)).toEqual({ error: 'Nur eigene Artikel – fremde bearbeiten Besitzer und Manager.' });
    expect(await W.articleAction(reporter, 1, 'delete')).toHaveProperty('error');
    expect(await W.saveArticle(boss, 2, 'Vom Chef korrigiert', BODY + ' Ergänzung', 'sport', false)).toEqual({ ok: 'Artikel gespeichert.', id: 2 });
    expect(articles[1]).toMatchObject({ title: 'Vom Chef korrigiert', status: 'published' });

    const list = await W.editorArticles(reporter, { businessId: 7, manager: false });
    expect(list.map((a) => [a.id, a.canEdit, a.canDelete])).toEqual([
      [2, true, true],
      [1, false, false],
    ]);
    articles[1]!.status = 'hidden';
    articles[1]!.moderation_reason = 'Falschmeldung';
    expect(await W.saveArticle(reporter, 2, 'Nochmal', BODY, 'sport', true)).toEqual({ error: 'Der Artikel wurde vom Team ausgeblendet und kann nicht bearbeitet werden.' });
    expect(await W.articleAction(reporter, 2, 'publish')).toEqual({ error: 'Der Artikel wurde vom Team ausgeblendet.' });
    const hidden = (await W.editorArticles(reporter, { businessId: 7, manager: false })).find((a) => a.id === 2)!;
    expect(hidden).toMatchObject({ canEdit: false, canDelete: true, moderationReason: 'Falschmeldung' });
    expect(await W.articleAction(reporter, 2, 'delete')).toEqual({ ok: 'Artikel gelöscht.', id: 2 });
    expect(articles[1]!.status).toBe('deleted'); // weich gelöscht
  });

  it('Artikel einer früheren Redaktion (andere Business-ID) sind nicht bearbeitbar', async () => {
    await W.saveArticle(reporter, 0, 'Alter Artikel', BODY, 'local', true);
    articles[0]!.business_id = 3;
    expect(await W.saveArticle(boss, 1, 'Übernahme', BODY, 'local', false)).toEqual({ error: 'Den Artikel gibt es nicht (mehr).' });
  });

  it('Ratenlimit: höchstens 10 Änderungen je 10 Minuten', async () => {
    const t = Date.now();
    for (let i = 0; i < 10; i++) expect(await W.saveArticle(reporter, 0, `Titel Nummer ${i}`, BODY, 'local', false, t)).toHaveProperty('ok');
    expect(await W.saveArticle(reporter, 0, 'Titel Nummer 11', BODY, 'local', false, t)).toEqual({ error: 'Zu viele Änderungen in kurzer Zeit – bitte warte etwas.' });
    expect(await W.saveArticle(reporter, 0, 'Titel später', BODY, 'local', false, t + 10 * 60_000 + 1)).toHaveProperty('ok');
  });
});

describe('Lesen', () => {
  it('neueste zuerst, Seiten zu 10, Kategorie-Filter', async () => {
    const t = Date.now();
    for (let i = 1; i <= 12; i++) await W.saveArticle(i % 2 ? reporter : boss, 0, `Meldung Nummer ${i}`, BODY, i <= 3 ? 'sport' : 'local', true, t + i * 60 * 60_000);
    const p0 = await W.articlePage(0, '');
    expect(p0.hasMore).toBe(true);
    expect(p0.articles.map((a) => a.id)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
    const p1 = await W.articlePage(1, '');
    expect(p1).toMatchObject({ hasMore: false });
    expect(p1.articles.map((a) => a.id)).toEqual([2, 1]);
    expect((await W.articlePage(0, 'sport')).articles.map((a) => a.id)).toEqual([3, 2, 1]);
    // unbekannte Kategorie = alle
    expect((await W.articlePage(0, 'quatsch')).articles).toHaveLength(10);
  });

  it('App-Event: Antwort nur mit Handy; Redaktion und Buchungsinfos', async () => {
    await call('weazel_requestList', 6, 0, '');
    expect(to(6, 'smartphone_setWeazelData')).toHaveLength(0);
    await call('weazel_requestList', 1, 0, '');
    const d = JSON.parse(String(to(1, 'smartphone_setWeazelData').at(-1)!.args[0])) as Record<string, unknown>;
    expect(d).toMatchObject({ available: true, name: 'Weazel News', editor: { manager: false }, booking: { pricePerDay: 1000, durations: [1, 3, 7], freeSlots: 3, canPayBusiness: false } });
    await call('weazel_requestList', 4, 0, '');
    const f = JSON.parse(String(to(4, 'smartphone_setWeazelData').at(-1)!.args[0])) as { editor: unknown; booking: { canPayBusiness: boolean } };
    expect(f.editor).toBeNull();
    expect(f.booking.canPayBusiness).toBe(true);
    reader.flightMode = true;
    await call('weazel_requestList', 3, 0, '');
    expect(to(3, 'smartphone_setWeazelData')).toHaveLength(0);
  });

  it('Detail nur für veröffentlichte Artikel', async () => {
    await W.saveArticle(reporter, 0, 'Nur Entwurf', BODY, 'local', false);
    await call('weazel_requestArticle', 3, 1);
    expect(to(3, 'smartphone_setWeazelArticle')).toHaveLength(0);
    expect(texts(3)).toContain('Den Artikel gibt es nicht mehr.');
  });
});

describe('Werbeplätze', () => {
  it('Buchung vom Bankkonto: Abbuchung, Gutschrift an die Weazel-Kasse mit Log, Anzeige oben in der App', async () => {
    const r = await W.bookAd(reader, '  Verkaufe Sultan RS – Tel. anrufen ', 'sale', 3, 'bank');
    expect(r).toEqual({ ok: 'Deine Werbung läuft jetzt 3 Tage (3.000 $).', id: 100 });
    expect(reader.moneyBank).toBe(7000);
    expect(business.get(7)!.money).toBe(3000);
    expect(bizLog).toEqual([{ characterID: 300, total: 3000, amount: 3000, text: 'Werbung #100: Lena Muster (3 Tage)', businessID: 7 }]);
    expect(ads[0]).toMatchObject({ business_id: 7, buyer_account_id: 30, payer_business_id: null, advertiser: 'Lena Muster', text: 'Verkaufe Sultan RS – Tel. anrufen', days: 3, price: 3000 });
    const ins = executed.find((e) => e.sql.startsWith('INSERT INTO `news_ads`'))!;
    expect(ins.params.at(-1)).toBe(3 * 86_400);
    expect(await W.activeAds()).toEqual([{ id: 100, text: 'Verkaufe Sultan RS – Tel. anrufen', categoryLabel: 'Verkauf', advertiser: 'Lena Muster', phone: 5550003 }]);
  });

  it('Prüfungen: Laufzeit, Text, Kategorie, Geld, Handy', async () => {
    expect(await W.bookAd(reader, 'Verkaufe Sultan RS', 'sale', 2, 'bank')).toEqual({ error: 'Ungültige Laufzeit.' });
    expect(await W.bookAd(reader, 'kurz', 'sale', 1, 'bank')).toEqual({ error: 'Der Werbetext braucht mindestens 10 Zeichen.' });
    expect(await W.bookAd(reader, 'Verkaufe Sultan RS', 'waffen', 1, 'bank')).toEqual({ error: 'Unbekannte Kategorie.' });
    reader.moneyBank = 999;
    expect(await W.bookAd(reader, 'Verkaufe Sultan RS', 'sale', 1, 'bank')).toEqual({ error: 'Du hast nicht genug Geld auf der Bank (1.000 $).' });
    expect(await W.bookAd(noPhone, 'Verkaufe Sultan RS', 'sale', 1, 'bank')).toEqual({ error: 'Dafür brauchst du ein Handy mit Netz.' });
    expect(ads).toHaveLength(0);
    expect(reader.moneyBank).toBe(999);
  });

  it('Werbeplätze begrenzt (Einstellung), auch bei gleichzeitigen Buchungen', async () => {
    await setSettings({ 'weazel.businessId': 7, 'weazel.adSlots': 2, 'weazel.adPricePerDay': 500 });
    const res = await Promise.all([
      W.bookAd(reader, 'Erste Anzeige hier', 'other', 1, 'bank'),
      W.bookAd(boss, 'Zweite Anzeige hier', 'other', 1, 'bank'),
      W.bookAd(mod, 'Dritte Anzeige hier', 'other', 1, 'bank'),
    ]);
    expect(res.filter((r) => 'ok' in r)).toHaveLength(2);
    expect(res[2]).toEqual({ error: 'Alle Werbeplätze sind belegt. Bitte versuche es später erneut.' });
    expect(mod.moneyBank).toBe(10_000);
    expect(business.get(7)!.money).toBe(1000);
    // abgelaufen → Platz wieder frei
    ads[0]!.expiresMs = Date.now() - 1;
    expect(await W.bookAd(mod, 'Dritte Anzeige hier', 'other', 1, 'bank')).toHaveProperty('ok');
  });

  it('Ratenlimit: höchstens 3 Buchungen je Account und Stunde', async () => {
    await setSettings({ 'weazel.businessId': 7, 'weazel.adSlots': 10 });
    const t = Date.now();
    for (let i = 0; i < 3; i++) expect(await W.bookAd(reader, `Anzeige Nummer ${i}`, 'other', 1, 'bank', t)).toHaveProperty('ok');
    expect(await W.bookAd(reader, 'Anzeige Nummer 4', 'other', 1, 'bank', t)).toEqual({ error: 'Du hast in kurzer Zeit zu viele Anzeigen gebucht. Bitte warte etwas.' });
  });

  it('Bezahlung aus der Firmenkasse: nur mit Recht, nicht aus der Weazel-Kasse selbst', async () => {
    const r = await W.bookAd(firm, 'Burger Shot – jetzt neues Menü', 'service', 1, 'business');
    expect(r).toHaveProperty('ok');
    expect(business.get(9)!.money).toBe(4000);
    expect(business.get(7)!.money).toBe(1000);
    expect(firm.moneyBank).toBe(10_000);
    expect(ads[0]).toMatchObject({ payer_business_id: 9, advertiser: 'Burger Shot' });
    expect(bizLog.map((l) => [l.businessID, l.amount])).toEqual([
      [9, -1000],
      [7, 1000],
    ]);

    expect(await W.bookAd(boss, 'Eigenwerbung der Weazel', 'other', 1, 'business')).toEqual({ error: 'Die Weazel News bucht keine Werbung aus der eigenen Kasse.' });
    expect(await W.bookAd(reader, 'Ohne Firma bezahlen', 'other', 1, 'business')).toEqual({ error: 'Du bist in keiner Firma.' });
    members[2]!.owner = false; // nur noch Mitarbeiter
    expect(await W.bookAd(firm, 'Burger Shot – noch ein Menü', 'service', 1, 'business')).toEqual({ error: 'Du darfst nicht aus der Firmenkasse bezahlen.' });
    members[2]!.bankPermission = true; // Finanzmanager
    business.get(9)!.money = 10;
    expect(await W.bookAd(firm, 'Burger Shot – noch ein Menü', 'service', 1, 'business')).toEqual({ error: 'In der Firmenkasse ist nicht genug Geld.' });
  });

  it('Speichern schlägt fehl: Geld zurück, nichts gutgeschrieben', async () => {
    failAdInsert = true;
    expect(await W.bookAd(reader, 'Verkaufe Sultan RS', 'sale', 1, 'bank')).toEqual({ error: 'Die Buchung konnte nicht gespeichert werden – das Geld wurde zurückgebucht.' });
    expect(reader.moneyBank).toBe(10_000);
    expect(business.get(7)!.money).toBe(0);
  });

  it('Weazel-Business verschwindet während der Buchung: Anzeige „nicht bezahlt“, Firmenkasse erstattet', async () => {
    const orig = fakeDb.execute.bind(fakeDb);
    const spy = vi.spyOn(fakeDb, 'execute').mockImplementation(async (sql: string, params?: readonly SqlParam[]) => {
      if (sql.startsWith('INSERT INTO `news_ads`')) {
        const r = await orig(sql, params);
        business.delete(7);
        return r;
      }
      return orig(sql, params);
    });
    try {
      expect(await W.bookAd(firm, 'Burger Shot – jetzt neues Menü', 'service', 1, 'business')).toEqual({ error: 'Die Buchung ist fehlgeschlagen – das Geld wurde zurückgebucht.' });
    } finally {
      spy.mockRestore();
    }
    expect(ads[0]).toMatchObject({ status: 'deleted', moderation_reason: 'nicht bezahlt' });
    expect(business.get(9)!.money).toBe(5000);
    expect(bizLog.at(-1)).toMatchObject({ businessID: 9, amount: 1000, text: 'Erstattung: Weazel News Werbung (1 Tag)' });
  });

  it('App-Event bucht und schickt die Liste neu', async () => {
    await call('weazel_bookAd', 3, 'Verkaufe Sultan RS sofort', 'sale', 7, 'bank');
    expect(texts(3)).toContain('Deine Werbung läuft jetzt 7 Tage (7.000 $).');
    expect(to(3, 'smartphone_weazelDone').at(-1)!.args).toEqual(['ad', true]);
    const d = JSON.parse(String(to(3, 'smartphone_setWeazelData').at(-1)!.args[0])) as { ads: unknown[]; booking: { freeSlots: number } };
    expect(d.ads).toHaveLength(1);
    expect(d.booking.freeSlots).toBe(2);
    await call('weazel_bookAd', 3, 'Verkaufe Sultan RS sofort', 'sale', 7, 'bar'); // unbekannte Zahlungsart
    expect(ads).toHaveLength(1);
  });
});

describe('Moderation im Support-Laptop', () => {
  const list = (src: number) => {
    const e = to(src, 'laptop_support_setData').filter((x) => x.args[0] === 'lifeinvader').at(-1);
    return e ? (JSON.parse(String(e.args[1])) as { filter: string; ads: { kind: string; id: number; status: string; title: string; openReports: number }[] }) : undefined;
  };

  it('nur mit Recht; Liste enthält Artikel und Werbung in Lifeinvader-Form', async () => {
    await W.saveArticle(reporter, 0, 'Falsche Meldung hier', BODY, 'crime', true);
    await W.bookAd(reader, 'Verkaufe Sultan RS', 'sale', 1, 'bank');
    await call('laptop_support_li_list', 3, 'weazel');
    expect(list(3)).toBeUndefined();
    await call('laptop_support_li_list', 5, 'weazel');
    const d = list(5)!;
    expect(d.filter).toBe('weazel');
    expect(d.ads.map((a) => [a.kind, a.id, a.status])).toEqual([
      ['article', 1, 'active'],
      ['ad', 100, 'active'],
    ]);
    expect(d.ads[0]).toMatchObject({ title: 'Falsche Meldung hier', categoryLabel: 'Artikel · Polizei & Justiz', author: 'Rita Muster', openReports: 0 });
  });

  it('Artikel ausblenden (Grund, Admin-Log, Hinweis an Verfasser), wieder einblenden; Verwerfen gibt es nicht', async () => {
    await W.saveArticle(reporter, 0, 'Falsche Meldung hier', BODY, 'crime', true);
    await call('laptop_support_li_action', 5, 1, 'hide', 'x', 'weazel', 'article');
    expect(texts(5)).toContain('Bitte einen Grund angeben.');
    await call('laptop_support_li_action', 5, 1, 'hide', 'Falschmeldung', 'weazel', 'article');
    expect(articles[0]).toMatchObject({ status: 'hidden', moderation_reason: 'Falschmeldung' });
    expect(texts(5)).toContain('Weazel-News-Artikel #1 ausgeblendet.');
    expect(texts(1)).toContain('Dein Artikel #1 wurde vom Team entfernt. Grund: Falschmeldung');
    const logs = executed.filter((e) => e.sql.startsWith('INSERT INTO `log_admin`'));
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs[0]!.params)).toContain('Falschmeldung');
    expect((await W.articlePage(0, '')).articles).toHaveLength(0);
    // Liste wird mit dem Filter neu geschickt
    expect(list(5)!.filter).toBe('weazel');

    await call('laptop_support_li_action', 5, 1, 'dismiss', 'Unsinn', 'weazelHidden', 'article');
    expect(texts(5)).toContain('Für Weazel News gibt es keine Meldungen zum Verwerfen.');
    await call('laptop_support_li_action', 5, 1, 'restore', 'Irrtum', 'weazelHidden', 'article');
    expect(articles[0]!.status).toBe('published');
    // ohne Recht keine Wirkung
    await call('laptop_support_li_action', 3, 1, 'delete', 'Ich will das', 'weazel', 'article');
    expect(articles[0]!.status).toBe('published');
  });

  it('Werbung löschen; abgelaufene ausgeblendete Werbung nicht wieder einblenden', async () => {
    await W.bookAd(reader, 'Verkaufe Sultan RS', 'sale', 1, 'bank');
    expect(await W.moderateWeazel(mod.player, mod, 'ad', 100, 'hide', 'Spam')).toEqual({ ok: 'Weazel-News-Werbung #100 ausgeblendet.' });
    ads[0]!.expiresMs = Date.now() - 1;
    expect(await W.moderateWeazel(mod.player, mod, 'ad', 100, 'restore', 'Irrtum')).toEqual({ error: 'Weazel-News-Werbung #100 ist bereits abgelaufen.' });
    expect(await W.moderateWeazel(mod.player, mod, 'ad', 100, 'delete', 'Spam')).toHaveProperty('ok');
    expect(await W.moderateWeazel(mod.player, mod, 'ad', 100, 'delete', 'Spam')).toEqual({ error: 'Weazel-News-Werbung #100 ist bereits gelöscht.' });
    expect(texts(3)).toContain('Deine Werbung #100 wurde vom Team entfernt. Grund: Spam');
    expect(await W.moderateWeazel(reader.player, reader, 'ad', 100, 'hide', 'Spam')).toEqual({ error: 'Keine Berechtigung' });
  });

  it('Lifeinvader-Aktionen ohne Art laufen unverändert (keine Weazel-Wirkung)', async () => {
    await W.saveArticle(reporter, 0, 'Falsche Meldung hier', BODY, 'crime', true);
    await call('laptop_support_li_action', 5, 1, 'hide', 'Falschmeldung', 'reported');
    expect(articles[0]!.status).toBe('published');
    await call('laptop_support_li_action', 5, 1, 'hide', 'Falschmeldung', 'reported', 'quatsch');
    expect(articles[0]!.status).toBe('published');
  });
});
