import { arg, cleanText } from '../../shared/validation';
import { formatGermanDateTime, parseDbDate } from '../../shared/datetime';
import { roundMoney } from '../../shared/math';
import { logAdmin } from '../admin/log';
import { characterOf, characters, type Character } from '../character/character';
import { db, type Row } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { tune } from '../core/tuning';
import { member } from '../laptop/company';
import { reachable } from '../phone/data';
import { isLifeinvaderCategory, LIFEINVADER_CATEGORIES, LIFEINVADER_LIMITS, type LifeinvaderCategory, type ModerationAction, type ModerationAd } from '../world/lifeinvader';
import { businessBankDebit, businessBankTransaction, businessInfo } from './bank';

/**
 * Weazel News als Firma (neu 13.12.2026, Betreiberfreigabe; Migration V051). Die Fraktion NEWS (ID 5) bleibt
 * unverändert und wird hiervon nicht berührt.
 *
 * Modell: Die Weazel News ist ein ganz normales Business (ECO-05, Tabellen `business`/`business_member`). Welches
 * Business die Redaktion ist, legt der Admin über die Einstellung „weazel.businessId“ (/settings, Kategorie
 * „Weazel News“) fest. Begründung gegen einen per Migration angelegten Business-Eintrag: Ein Business braucht einen
 * Besitzer in `business_member` (Gründung, Rangvergabe und Schließen hängen daran), der Name ist eindeutig (ein
 * Spieler könnte „Weazel News“ schon gegründet haben – INSERT IGNORE liefe dann ins Leere) und die ID wäre je
 * Datenbank verschieden. So gründet der künftige Chef die Firma regulär im Rathaus (oder eine bestehende wird
 * genutzt), der Admin trägt ihre ID ein – Mitglieder, Ränge, Einladungen und Firmenkasse laufen über das
 * vorhandene System. 0 = keine Redaktion (Lesen geht trotzdem, Schreiben und Werbung nicht).
 *
 * Rechte der Redaktion (vorhandenes Business-Rechtemodell, laptop/company.ts):
 * - Jedes Mitglied schreibt Artikel (Entwurf oder sofort veröffentlicht) und bearbeitet/löscht seine eigenen.
 * - Besitzer und Manager (coOwner) bearbeiten, veröffentlichen, zurückziehen und löschen alle Artikel der Redaktion.
 * - Vom Team ausgeblendete Artikel kann die Redaktion nicht bearbeiten oder wieder veröffentlichen (nur löschen).
 *
 * Handy-App „Weazel News“ (alle Spieler mit Handy, ohne Flugmodus): oben die laufende Werbung, darunter die Artikel,
 * neueste zuerst, mit Kategorie-Filter und Seiten (WEAZEL_LIMITS.pageSize). Nur Text – keine Bilder/URLs-Einbettung;
 * Titel und Text werden serverseitig mit cleanText bereinigt (Zeilenumbrüche im Artikeltext bleiben erhalten), die
 * Oberfläche gibt sie nur als Text aus.
 *
 * Werbeplätze: Jeder Spieler bucht in der App eine Anzeige (Text, Kategorie wie Lifeinvader, Laufzeit 1/3/7 Tage) –
 * bezahlt vom eigenen Bankkonto oder aus der Kasse der eigenen Firma (Besitzer/Manager/Finanzmanager). Preis je Tag
 * und Zahl gleichzeitiger Werbeplätze sind Einstellungen. Die Einnahme geht per businessBankTransaction (mit
 * log_business_money) in die Firmenkasse der Weazel News. Ablauf: Geld abbuchen → Anzeige speichern → Gutschrift; schlägt
 * ein Schritt fehl, wird zurückgebucht bzw. die Anzeige als „nicht bezahlt“ gelöscht. Buchungen laufen serverweit
 * nacheinander (keine Überbuchung der Werbeplätze). Schnellmodus: ein Werbetag = 5 Minuten.
 *
 * Moderation: im Support-Laptop im Reiter „Lifeinvader“ (Filter „Weazel News …“, laptop/support-lifeinvader.ts) mit
 * denselben Aktionen und derselben Darstellung (ModerationAd) wie Lifeinvader – Ausblenden, Löschen, Einblenden, je mit
 * Grund und Admin-Log; Recht welt.weazelModerate. Gelöscht wird nie hart (Status „deleted“). Für vom Team entfernte
 * Werbung gibt es keine Erstattung (wie bei Lifeinvader).
 */
const log = createLogger('weazel-news');
const HEADER = 'Weazel News';
const CATEGORY = 'Weazel News';

const R = defineRights('Welt', {
  weazelModerate: { label: 'Support-App – Weazel-News-Artikel und -Werbung ausblenden/löschen/einblenden (mit Grund)', minRank: 3 },
});
export const WEAZEL_RIGHTS = R;

const S_BUSINESS = defineSetting({
  key: 'weazel.businessId',
  label: 'Business-ID der Weazel News (0 = keine Redaktion)',
  category: CATEGORY,
  hint: 'ID aus der Tabelle business; Mitglieder dieses Unternehmens bilden die Redaktion, Werbeeinnahmen gehen in seine Kasse',
  type: 'int',
  default: 0,
  min: 0,
  max: 2_147_483_647,
});
const S_AD_PRICE = defineSetting({
  key: 'weazel.adPricePerDay',
  label: 'Werbeplatz: Preis je Tag ($)',
  category: CATEGORY,
  type: 'int',
  default: 1000,
  min: 1,
  max: 1_000_000,
});
const S_AD_SLOTS = defineSetting({
  key: 'weazel.adSlots',
  label: 'Werbeplätze gleichzeitig (max.)',
  category: CATEGORY,
  hint: 'So viele Anzeigen laufen höchstens zugleich; weitere Buchungen erst nach Ablauf',
  type: 'int',
  default: 3,
  min: 1,
  max: 20,
});
const S_NOTIFY = defineSetting({
  key: 'weazel.notifyOnPublish',
  label: 'Benachrichtigung bei neuem Artikel',
  category: CATEGORY,
  hint: 'Alle Spieler mit Handy (ohne Flugmodus) erhalten beim ersten Veröffentlichen eine Meldung mit dem Titel',
  type: 'bool',
  default: true,
});

/** Ein Werbetag in Sekunden (Schnellmodus: 5 Minuten) */
/** 13.12.2026: Werbebuchungen je Account im Zeitfenster live über /settings (Standard = WEAZEL_LIMITS) */
const S_ADS_PER_WINDOW = defineSetting({ key: 'weazel.adsPerWindow', label: 'Werbebuchungen je Account im Zeitfenster (max.)', category: CATEGORY, type: 'int', default: 3, min: 1, max: 100 });
const S_AD_WINDOW_MIN = defineSetting({ key: 'weazel.adWindowMinutes', label: 'Zeitfenster für Werbebuchungen (Minuten)', category: CATEGORY, type: 'int', default: 60, min: 1, max: 1440 });
const adWindowMs = () => S_AD_WINDOW_MIN.get() * 60_000;
const AD_DAY_S = tune('Weazel News: Werbetag (s)', 86_400, 300);
export const AD_DURATIONS = [1, 3, 7] as const;

export const NEWS_CATEGORIES = {
  local: 'Lokales',
  politics: 'Politik',
  economy: 'Wirtschaft',
  crime: 'Polizei & Justiz',
  sport: 'Sport',
  culture: 'Kultur & Events',
  other: 'Sonstiges',
} as const;
export type NewsCategory = keyof typeof NEWS_CATEGORIES;
export const isNewsCategory = (v: string): v is NewsCategory => Object.prototype.hasOwnProperty.call(NEWS_CATEGORIES, v);
const newsCategoryList = () => (Object.entries(NEWS_CATEGORIES) as [NewsCategory, string][]).map(([key, label]) => ({ key, label }));
const adCategoryList = () => (Object.entries(LIFEINVADER_CATEGORIES) as [LifeinvaderCategory, string][]).map(([key, label]) => ({ key, label }));

export const WEAZEL_LIMITS = {
  titleMin: 5,
  titleMax: 80,
  bodyMin: 20,
  bodyMax: 4000,
  adTextMin: 10,
  adTextMax: 200,
  pageSize: 10,
  maxPage: 100,
  excerpt: 140,
  editorList: 30,
  /** Speichern/Statuswechsel je Charakter im Zeitfenster */
  writesPerWindow: 10,
  writeWindowMs: 10 * 60_000,
  /** Werbebuchungen je Account im Zeitfenster – Bestandswerte; live gelten weazel.adsPerWindow/adWindowMinutes */
  adsPerWindow: 3,
  adWindowMs: 60 * 60_000,
  moderationListLimit: LIFEINVADER_LIMITS.moderationListLimit,
} as const;

export type ArticleStatus = 'draft' | 'published' | 'hidden' | 'deleted';
export type AdStatus = 'active' | 'hidden' | 'deleted';
export type WeazelKind = 'article' | 'ad';
export type PaySource = 'bank' | 'business';

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const when = (v: unknown) => {
  const d = parseDbDate(v);
  return d ? formatGermanDateTime(d) : '';
};
const fullName = (c: Character) => `${c.firstname} ${c.lastname}`;
const dollars = (n: number): string => `${String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} $`;

/* ---------- Texte ---------- */

export const cleanTitle = (v: unknown): string => cleanText(v, WEAZEL_LIMITS.titleMax);

/**
 * Artikeltext: jede Zeile mit cleanText bereinigt (Steuer-/Unsichtbarzeichen raus, Leerraum zusammengefasst),
 * Zeilenumbrüche bleiben, höchstens eine Leerzeile am Stück, auf bodyMax gekürzt.
 */
export function cleanBody(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v
    .split(/\r\n|\r|\n/)
    .map((line) => cleanText(line, WEAZEL_LIMITS.bodyMax))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, WEAZEL_LIMITS.bodyMax)
    .trim();
}

/* ---------- Redaktion ---------- */

export const weazelBusinessId = (): number => S_BUSINESS.get();
export const adPricePerDay = (): number => S_AD_PRICE.get();
export const adSlots = (): number => S_AD_SLOTS.get();

export interface Editor {
  businessId: number;
  manager: boolean;
}

/** Mitglied der Redaktion (Mitgliedseintrag in der Datenbank ist maßgeblich); undefined = kein Redakteur */
export async function editorOf(c: Character): Promise<Editor | undefined> {
  const id = weazelBusinessId();
  if (id <= 0 || !c.inBusiness || c.businessId !== id) return undefined;
  const m = await member(id, c.characterId);
  return m ? { businessId: id, manager: m.owner || m.coOwner } : undefined;
}

/* ---------- Ratenlimits und Sperren ---------- */

const writeTimes = new Map<number, number[]>();
const adTimes = new Map<number, number[]>();
function recent(map: Map<number, number[]>, key: number, windowMs: number, now: number): number[] {
  const list = (map.get(key) ?? []).filter((t) => t + windowMs > now);
  if (list.length) map.set(key, list);
  else map.delete(key);
  return list;
}
function takeSlot(map: Map<number, number[]>, key: number, max: number, windowMs: number, now: number): boolean {
  const list = recent(map, key, windowMs, now);
  if (list.length >= max) return false;
  map.set(key, [...list, now]);
  return true;
}

/** Werbebuchungen serverweit nacheinander (Platzprüfung und Speichern ohne Überbuchung) */
let bookingChain: Promise<unknown> = Promise.resolve();
function serialBooking<T>(fn: () => Promise<T>): Promise<T> {
  const run = bookingChain.then(fn, fn);
  bookingChain = run.catch(() => undefined);
  return run;
}

export function clearWeazelState(): void {
  writeTimes.clear();
  adTimes.clear();
  bookingChain = Promise.resolve();
}

/* ---------- Lesen (alle Spieler) ---------- */

export interface ArticleListItem {
  id: number;
  title: string;
  category: string;
  categoryLabel: string;
  author: string;
  publishedAt: string;
  excerpt: string;
}
export interface PublicAd {
  id: number;
  text: string;
  categoryLabel: string;
  advertiser: string;
  phone: number;
}

const categoryLabel = (v: unknown) => {
  const k = String(v ?? 'other');
  return isNewsCategory(k) ? NEWS_CATEGORIES[k] : NEWS_CATEGORIES.other;
};
const adCategoryLabel = (v: unknown) => {
  const k = String(v ?? 'other');
  return isLifeinvaderCategory(k) ? LIFEINVADER_CATEGORIES[k] : LIFEINVADER_CATEGORIES.other;
};
function excerptOf(body: string): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  return flat.length > WEAZEL_LIMITS.excerpt ? `${flat.slice(0, WEAZEL_LIMITS.excerpt).trimEnd()} …` : flat;
}

/** Laufende Werbung (neueste zuerst, höchstens so viele wie Werbeplätze) */
export async function activeAds(): Promise<PublicAd[]> {
  const rows = await db().query(
    "SELECT `id`, `text`, `category`, `advertiser`, `phone_number` FROM `news_ads` WHERE `status` = 'active' AND `expires_at` > NOW() ORDER BY `id` DESC LIMIT ?",
    [adSlots()],
  );
  return rows.map((r) => ({ id: num(r.id), text: String(r.text ?? ''), categoryLabel: adCategoryLabel(r.category), advertiser: String(r.advertiser ?? ''), phone: num(r.phone_number) }));
}

/** Veröffentlichte Artikel, neueste zuerst; eine Zeile mehr gelesen, um „weitere Seite“ zu erkennen */
export async function articlePage(page: number, category: string): Promise<{ articles: ArticleListItem[]; hasMore: boolean }> {
  const size = WEAZEL_LIMITS.pageSize;
  const p = Math.max(0, Math.min(WEAZEL_LIMITS.maxPage, Math.trunc(page)));
  const filter = isNewsCategory(category) ? category : '';
  const rows = await db().query(
    `SELECT \`id\`, \`title\`, \`category\`, \`author_name\`, \`published_at\`, LEFT(\`body\`, ?) AS \`excerpt\` FROM \`news_articles\` WHERE \`status\` = 'published'${filter ? ' AND `category` = ?' : ''} ORDER BY \`published_at\` DESC, \`id\` DESC LIMIT ? OFFSET ?`,
    filter ? [WEAZEL_LIMITS.excerpt + 40, filter, size + 1, p * size] : [WEAZEL_LIMITS.excerpt + 40, size + 1, p * size],
  );
  return {
    hasMore: rows.length > size,
    articles: rows.slice(0, size).map((r) => ({
      id: num(r.id),
      title: String(r.title ?? ''),
      category: String(r.category ?? 'other'),
      categoryLabel: categoryLabel(r.category),
      author: String(r.author_name ?? ''),
      publishedAt: when(r.published_at),
      excerpt: excerptOf(String(r.excerpt ?? '')),
    })),
  };
}

export async function publishedArticle(id: number) {
  const [r] = await db().query(
    "SELECT `id`, `title`, `body`, `category`, `author_name`, `published_at`, `updated_at` FROM `news_articles` WHERE `id` = ? AND `status` = 'published' LIMIT 1",
    [id],
  );
  if (!r) return null;
  return {
    id: num(r.id),
    title: String(r.title ?? ''),
    body: String(r.body ?? ''),
    categoryLabel: categoryLabel(r.category),
    author: String(r.author_name ?? ''),
    publishedAt: when(r.published_at),
    updatedAt: when(r.updated_at),
  };
}

/** Daten der App-Startseite: Werbung, Artikelseite, Redaktions- und Buchungsinfos */
export async function appData(c: Character, page: number, category: string) {
  const bizId = weazelBusinessId();
  const business = bizId > 0 ? await businessInfo(bizId) : undefined;
  const editor = business ? await editorOf(c) : undefined;
  const ownBiz = c.inBusiness && c.businessId > 0 && c.businessId !== bizId ? await member(c.businessId, c.characterId) : undefined;
  const [ads, list, used] = await Promise.all([activeAds(), articlePage(page, category), business ? usedSlots() : Promise.resolve(0)]);
  return {
    available: !!business,
    name: business?.name ?? HEADER,
    page: Math.max(0, Math.min(WEAZEL_LIMITS.maxPage, Math.trunc(page))),
    category: isNewsCategory(category) ? category : '',
    categories: newsCategoryList(),
    ads,
    articles: list.articles,
    hasMore: list.hasMore,
    editor: editor ? { manager: editor.manager } : null,
    booking: business
      ? {
          pricePerDay: adPricePerDay(),
          durations: [...AD_DURATIONS],
          categories: adCategoryList(),
          freeSlots: Math.max(0, adSlots() - used),
          canPayBusiness: !!ownBiz && (ownBiz.owner || ownBiz.coOwner || ownBiz.bankPermission),
          textMax: WEAZEL_LIMITS.adTextMax,
        }
      : null,
  };
}

/* ---------- Redaktion: Artikel ---------- */

export interface EditorArticle {
  id: number;
  title: string;
  body: string;
  category: string;
  status: ArticleStatus;
  author: string;
  createdAt: string;
  publishedAt: string;
  moderationReason: string;
  canEdit: boolean;
  /** Löschen geht auch bei vom Team ausgeblendeten Artikeln (eigene bzw. als Besitzer/Manager) */
  canDelete: boolean;
}

export async function editorArticles(c: Character, ed: Editor): Promise<EditorArticle[]> {
  const rows = await db().query(
    "SELECT `id`, `author_character_id`, `author_name`, `title`, `body`, `category`, `status`, `created_at`, `published_at`, `moderation_reason` FROM `news_articles` WHERE `business_id` = ? AND `status` IN ('draft', 'published', 'hidden') ORDER BY `id` DESC LIMIT ?",
    [ed.businessId, WEAZEL_LIMITS.editorList],
  );
  return rows.map((r) => {
    const status = String(r.status ?? 'draft') as ArticleStatus;
    return {
      id: num(r.id),
      title: String(r.title ?? ''),
      body: String(r.body ?? ''),
      category: String(r.category ?? 'other'),
      status,
      author: String(r.author_name ?? ''),
      createdAt: when(r.created_at),
      publishedAt: when(r.published_at),
      moderationReason: status === 'hidden' ? String(r.moderation_reason ?? '') : '',
      canEdit: status !== 'hidden' && (ed.manager || num(r.author_character_id) === c.characterId),
      canDelete: ed.manager || num(r.author_character_id) === c.characterId,
    };
  });
}

type Result = { error: string } | { ok: string; id?: number };

async function ownArticle(c: Character, ed: Editor, id: number): Promise<Row | { error: string }> {
  const [r] = await db().query(
    'SELECT `id`, `author_character_id`, `author_account_id`, `title`, `status`, `published_at` FROM `news_articles` WHERE `id` = ? AND `business_id` = ? LIMIT 1',
    [id, ed.businessId],
  );
  if (!r || String(r.status) === 'deleted') return { error: 'Den Artikel gibt es nicht (mehr).' };
  if (!ed.manager && num(r.author_character_id) !== c.characterId) return { error: 'Nur eigene Artikel – fremde bearbeiten Besitzer und Manager.' };
  return r;
}

/** Alle Handys (ohne Flugmodus) über einen neuen Artikel informieren */
function announceArticle(title: string, except: Character): void {
  if (!S_NOTIFY.get()) return;
  for (const o of characters.values()) {
    if (o === except || !reachable(o)) continue;
    notify(o.player, 'yellow', HEADER, `Neuer Artikel: ${title}`);
    o.player.triggerEvent('sound_play', 'sms', 30, false);
  }
}

/** Neuer Artikel (id 0) oder Änderung; publish = sofort bzw. jetzt veröffentlichen (Entwürfe) */
export async function saveArticle(c: Character, id: number, titleIn: string, bodyIn: string, categoryIn: string, publish: boolean, now = Date.now()): Promise<Result> {
  const ed = await editorOf(c);
  if (!ed) return { error: 'Nur die Redaktion der Weazel News kann Artikel schreiben.' };
  const title = cleanTitle(titleIn);
  const body = cleanBody(bodyIn);
  if (title.length < WEAZEL_LIMITS.titleMin) return { error: `Der Titel braucht mindestens ${WEAZEL_LIMITS.titleMin} Zeichen.` };
  if (body.length < WEAZEL_LIMITS.bodyMin) return { error: `Der Text braucht mindestens ${WEAZEL_LIMITS.bodyMin} Zeichen.` };
  if (!isNewsCategory(categoryIn)) return { error: 'Unbekannte Kategorie.' };
  if (!takeSlot(writeTimes, c.characterId, WEAZEL_LIMITS.writesPerWindow, WEAZEL_LIMITS.writeWindowMs, now)) return { error: 'Zu viele Änderungen in kurzer Zeit – bitte warte etwas.' };

  if (id === 0) {
    const res = await db().execute(
      'INSERT INTO `news_articles` (`business_id`, `author_character_id`, `author_account_id`, `author_name`, `title`, `body`, `category`, `status`, `published_at`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ' +
        (publish ? 'NOW()' : 'NULL') +
        ')',
      [ed.businessId, c.characterId, c.accountId, fullName(c), title, body, categoryIn, publish ? 'published' : 'draft'],
    );
    log.info(`Artikel #${res.insertId} von ${fullName(c)} (#${c.characterId}) ${publish ? 'veröffentlicht' : 'als Entwurf gespeichert'}`);
    if (publish) announceArticle(title, c);
    return { ok: publish ? 'Artikel veröffentlicht.' : 'Entwurf gespeichert.', id: res.insertId };
  }

  const row = await ownArticle(c, ed, id);
  if ('error' in row) return row as { error: string };
  const status = String(row.status) as ArticleStatus;
  if (status === 'hidden') return { error: 'Der Artikel wurde vom Team ausgeblendet und kann nicht bearbeitet werden.' };
  const goLive = publish && status === 'draft';
  const firstPublish = goLive && row.published_at == null;
  const res = await db().execute(
    `UPDATE \`news_articles\` SET \`title\` = ?, \`body\` = ?, \`category\` = ?, \`updated_at\` = NOW(), \`edited_by_character_id\` = ?${goLive ? ", `status` = 'published', `published_at` = COALESCE(`published_at`, NOW())" : ''} WHERE \`id\` = ? AND \`business_id\` = ? AND \`status\` = ?`,
    [title, body, categoryIn, c.characterId, id, ed.businessId, status],
  );
  if (res.affectedRows === 0) return { error: 'Der Artikel wurde inzwischen geändert – bitte neu laden.' };
  if (firstPublish) announceArticle(title, c);
  return { ok: goLive ? 'Artikel veröffentlicht.' : 'Artikel gespeichert.', id };
}

export type ArticleAction = 'publish' | 'unpublish' | 'delete';
export const ARTICLE_ACTIONS: readonly ArticleAction[] = ['publish', 'unpublish', 'delete'];
const ARTICLE_FROM: Record<ArticleAction, ArticleStatus[]> = { publish: ['draft'], unpublish: ['published'], delete: ['draft', 'published', 'hidden'] };
const ARTICLE_TO: Record<ArticleAction, ArticleStatus> = { publish: 'published', unpublish: 'draft', delete: 'deleted' };

export async function articleAction(c: Character, id: number, action: ArticleAction, now = Date.now()): Promise<Result> {
  const ed = await editorOf(c);
  if (!ed) return { error: 'Nur die Redaktion der Weazel News kann Artikel verwalten.' };
  const row = await ownArticle(c, ed, id);
  if ('error' in row) return row as { error: string };
  const status = String(row.status) as ArticleStatus;
  if (!ARTICLE_FROM[action].includes(status)) {
    return { error: status === 'hidden' ? 'Der Artikel wurde vom Team ausgeblendet.' : 'Das geht in diesem Zustand nicht.' };
  }
  if (!takeSlot(writeTimes, c.characterId, WEAZEL_LIMITS.writesPerWindow, WEAZEL_LIMITS.writeWindowMs, now)) return { error: 'Zu viele Änderungen in kurzer Zeit – bitte warte etwas.' };
  const res = await db().execute(
    `UPDATE \`news_articles\` SET \`status\` = ?, \`updated_at\` = NOW(), \`edited_by_character_id\` = ?${action === 'publish' ? ', `published_at` = COALESCE(`published_at`, NOW())' : ''} WHERE \`id\` = ? AND \`business_id\` = ? AND \`status\` = ?`,
    [ARTICLE_TO[action], c.characterId, id, ed.businessId, status],
  );
  if (res.affectedRows === 0) return { error: 'Der Artikel wurde inzwischen geändert – bitte neu laden.' };
  log.info(`Artikel #${id}: ${status} → ${ARTICLE_TO[action]} durch ${fullName(c)} (#${c.characterId})`);
  if (action === 'publish' && row.published_at == null) announceArticle(String(row.title ?? ''), c);
  const ok: Record<ArticleAction, string> = { publish: 'Artikel veröffentlicht.', unpublish: 'Artikel zurückgezogen (wieder Entwurf).', delete: 'Artikel gelöscht.' };
  return { ok: ok[action], id };
}

/* ---------- Werbeplätze ---------- */

async function usedSlots(): Promise<number> {
  const [r] = await db().query("SELECT COUNT(*) AS `n` FROM `news_ads` WHERE `status` = 'active' AND `expires_at` > NOW()");
  return num(r?.n);
}

/** Geld zurück an den Zahler (Bank bzw. Firmenkasse) – Fehler nur protokollieren, nie verschlucken */
async function refund(c: Character, source: PaySource, payerBusinessId: number, price: number, text: string): Promise<void> {
  try {
    if (source === 'bank') c.bankTransaction(`Erstattung: ${text}`, price);
    else if (!(await businessBankTransaction(payerBusinessId, `Erstattung: ${text}`, price, c.characterId))) {
      log.error(`Erstattung ${price} $ an Business ${payerBusinessId} nicht möglich (Business fehlt) – ${text}`);
    }
  } catch (e) {
    log.error(`Erstattung ${price} $ (${source}) für #${c.characterId} fehlgeschlagen – ${text}`, e);
  }
}

/**
 * Werbeplatz buchen. Liefert Fehlertext oder Erfolgsmeldung mit Anzeigen-ID. Alle Prüfungen serverseitig;
 * Buchungen laufen serverweit nacheinander.
 */
export function bookAd(c: Character, textIn: string, categoryIn: string, days: number, source: PaySource, now = Date.now()): Promise<Result> {
  return serialBooking(() => bookAdLocked(c, textIn, categoryIn, days, source, now));
}

async function bookAdLocked(c: Character, textIn: string, categoryIn: string, days: number, source: PaySource, now: number): Promise<Result> {
  if (!reachable(c)) return { error: 'Dafür brauchst du ein Handy mit Netz.' };
  const bizId = weazelBusinessId();
  const weazel = bizId > 0 ? await businessInfo(bizId) : undefined;
  if (!weazel) return { error: 'Die Weazel News nimmt derzeit keine Werbung an.' };
  const text = cleanText(textIn, WEAZEL_LIMITS.adTextMax);
  if (text.length < WEAZEL_LIMITS.adTextMin) return { error: `Der Werbetext braucht mindestens ${WEAZEL_LIMITS.adTextMin} Zeichen.` };
  if (!isLifeinvaderCategory(categoryIn)) return { error: 'Unbekannte Kategorie.' };
  if (!(AD_DURATIONS as readonly number[]).includes(days)) return { error: 'Ungültige Laufzeit.' };
  if ((await usedSlots()) >= adSlots()) return { error: 'Alle Werbeplätze sind belegt. Bitte versuche es später erneut.' };
  if (recent(adTimes, c.accountId, adWindowMs(), now).length >= S_ADS_PER_WINDOW.get()) return { error: 'Du hast in kurzer Zeit zu viele Anzeigen gebucht. Bitte warte etwas.' };

  const price = roundMoney(adPricePerDay() * days);
  const label = `Weazel News Werbung (${days} ${days === 1 ? 'Tag' : 'Tage'})`;
  let payerBusinessId = 0;
  let advertiser = fullName(c);

  // 1. Bezahlen
  if (source === 'business') {
    if (!c.inBusiness || c.businessId <= 0) return { error: 'Du bist in keiner Firma.' };
    if (c.businessId === bizId) return { error: 'Die Weazel News bucht keine Werbung aus der eigenen Kasse.' };
    const m = await member(c.businessId, c.characterId);
    if (!m || !(m.owner || m.coOwner || m.bankPermission)) return { error: 'Du darfst nicht aus der Firmenkasse bezahlen.' };
    const own = await businessInfo(c.businessId);
    if (!own) return { error: 'Deine Firma gibt es nicht mehr.' };
    if (!(await businessBankDebit(c.businessId, `${label} durch ${fullName(c)}`, price, c.characterId))) return { error: 'In der Firmenkasse ist nicht genug Geld.' };
    payerBusinessId = c.businessId;
    advertiser = own.name;
  } else {
    if (characterOf(c.player) !== c) return { error: 'Nicht eingeloggt.' };
    if (c.moneyBank < price) return { error: `Du hast nicht genug Geld auf der Bank (${dollars(price)}).` };
    c.bankTransaction(label, -price);
  }

  // 2. Anzeige speichern
  let id: number;
  try {
    const res = await db().execute(
      "INSERT INTO `news_ads` (`business_id`, `buyer_account_id`, `buyer_character_id`, `payer_business_id`, `advertiser`, `phone_number`, `text`, `category`, `days`, `price`, `status`, `expires_at`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', DATE_ADD(NOW(), INTERVAL ? SECOND))",
      [bizId, c.accountId, c.characterId, payerBusinessId || null, advertiser.slice(0, 64), c.phoneNumber, text, categoryIn, days, price, days * AD_DAY_S],
    );
    id = res.insertId;
  } catch (e) {
    log.error(`Werbung von #${c.characterId} konnte nicht gespeichert werden – erstattet`, e);
    await refund(c, source, payerBusinessId, price, label);
    return { error: 'Die Buchung konnte nicht gespeichert werden – das Geld wurde zurückgebucht.' };
  }

  // 3. Einnahme in die Firmenkasse der Weazel News
  let credited = false;
  try {
    credited = await businessBankTransaction(bizId, `Werbung #${id}: ${advertiser} (${days} ${days === 1 ? 'Tag' : 'Tage'})`, price, c.characterId);
  } catch (e) {
    log.error(`Gutschrift Werbung #${id} an Business ${bizId} fehlgeschlagen`, e);
  }
  if (!credited) {
    await db()
      .execute("UPDATE `news_ads` SET `status` = 'deleted', `moderation_reason` = 'nicht bezahlt' WHERE `id` = ?", [id])
      .catch((e) => log.error(`Werbung #${id} konnte nicht zurückgezogen werden`, e));
    await refund(c, source, payerBusinessId, price, label);
    return { error: 'Die Buchung ist fehlgeschlagen – das Geld wurde zurückgebucht.' };
  }
  adTimes.set(c.accountId, [...recent(adTimes, c.accountId, adWindowMs(), now), now]);
  log.info(`Werbung #${id} gebucht: ${advertiser}, ${days} Tage, ${price} $ (${source === 'bank' ? 'Bank' : `Business ${payerBusinessId}`})`);
  return { ok: `Deine Werbung läuft jetzt ${days} ${days === 1 ? 'Tag' : 'Tage'} (${dollars(price)}).`, id };
}

/* ---------- Moderation (Support-Laptop, Reiter Lifeinvader) ---------- */

export type WeazelModerationFilter = 'weazel' | 'weazelHidden';
export const WEAZEL_FILTERS: readonly WeazelModerationFilter[] = ['weazel', 'weazelHidden'];
export const isWeazelFilter = (v: string): v is WeazelModerationFilter => (WEAZEL_FILTERS as readonly string[]).includes(v);
export const isWeazelKind = (v: string): v is WeazelKind => v === 'article' || v === 'ad';

/** Moderationseintrag in der Form der Lifeinvader-Moderation (SUPPORT.vue zeigt beide gleich) */
export interface WeazelModerationItem extends ModerationAd {
  kind: WeazelKind;
  title: string;
}

/** Artikelstatus auf die Moderationsdarstellung abbilden (published ↔ active) */
const viewStatus = (s: string) => (s === 'published' ? 'active' : s);

/**
 * 'weazel': veröffentlichte Artikel und laufende Werbung (neueste zuerst); 'weazelHidden': vom Team ausgeblendete.
 * Je Art höchstens moderationListLimit Einträge.
 */
export async function weazelModerationList(filter: WeazelModerationFilter): Promise<WeazelModerationItem[]> {
  const limit = WEAZEL_LIMITS.moderationListLimit;
  const hidden = filter === 'weazelHidden';
  const articles = await db().query(
    `SELECT n.\`id\`, n.\`title\`, n.\`body\`, n.\`category\`, n.\`status\`, n.\`created_at\`, n.\`published_at\`, n.\`moderation_reason\`, n.\`author_name\`, a.\`username\`, c.\`phoneNumber\` FROM \`news_articles\` n LEFT JOIN \`account\` a ON a.\`id\` = n.\`author_account_id\` LEFT JOIN \`characters\` c ON c.\`id\` = n.\`author_character_id\` WHERE n.\`status\` = ? ORDER BY ${hidden ? 'n.`moderated_at` DESC, ' : 'n.`published_at` DESC, '}n.\`id\` DESC LIMIT ?`,
    [hidden ? 'hidden' : 'published', limit],
  );
  const ads = await db().query(
    `SELECT d.\`id\`, d.\`text\`, d.\`category\`, d.\`status\`, d.\`created_at\`, d.\`expires_at\`, (d.\`expires_at\` <= NOW()) AS \`expired\`, d.\`moderation_reason\`, d.\`advertiser\`, d.\`phone_number\`, a.\`username\` FROM \`news_ads\` d LEFT JOIN \`account\` a ON a.\`id\` = d.\`buyer_account_id\` WHERE ${hidden ? "d.`status` = 'hidden'" : "d.`status` = 'active' AND d.`expires_at` > NOW()"} ORDER BY ${hidden ? 'd.`moderated_at` DESC, ' : ''}d.\`id\` DESC LIMIT ?`,
    [limit],
  );
  const out: WeazelModerationItem[] = [];
  for (const r of articles) {
    out.push({
      kind: 'article',
      id: num(r.id),
      title: String(r.title ?? ''),
      text: String(r.body ?? ''),
      category: String(r.category ?? 'other'),
      categoryLabel: `Artikel · ${categoryLabel(r.category)}`,
      status: viewStatus(String(r.status ?? 'published')),
      author: String(r.author_name ?? '') || '?',
      account: String(r.username ?? '?'),
      phone: num(r.phoneNumber),
      createdAt: when(r.published_at) || when(r.created_at),
      expiresAt: '',
      expired: false,
      moderationReason: String(r.moderation_reason ?? ''),
      openReports: 0,
      reports: [],
    });
  }
  for (const r of ads) {
    out.push({
      kind: 'ad',
      id: num(r.id),
      title: '',
      text: String(r.text ?? ''),
      category: String(r.category ?? 'other'),
      categoryLabel: `Werbung · ${adCategoryLabel(r.category)}`,
      status: String(r.status ?? 'active'),
      author: String(r.advertiser ?? '') || '?',
      account: String(r.username ?? '?'),
      phone: num(r.phone_number),
      createdAt: when(r.created_at),
      expiresAt: when(r.expires_at),
      expired: num(r.expired) === 1,
      moderationReason: String(r.moderation_reason ?? ''),
      openReports: 0,
      reports: [],
    });
  }
  return out;
}

/** Übergänge je Art und Aktion (dismiss gibt es hier nicht – keine Meldungen) */
const MOD_SQL: Record<WeazelKind, Partial<Record<ModerationAction, { from: string[]; to: string; liveOnly?: boolean }>>> = {
  article: {
    hide: { from: ['published'], to: 'hidden' },
    delete: { from: ['draft', 'published', 'hidden'], to: 'deleted' },
    restore: { from: ['hidden'], to: 'published' },
  },
  ad: {
    hide: { from: ['active'], to: 'hidden' },
    delete: { from: ['active', 'hidden'], to: 'deleted' },
    restore: { from: ['hidden'], to: 'active', liveOnly: true },
  },
};

/** Moderationsaktion mit Grund (Recht welt.weazelModerate); Fehlertext oder Erfolgsmeldung */
export async function moderateWeazel(p: IvPlayer, c: Character, kind: WeazelKind, id: number, action: ModerationAction, reasonIn: string): Promise<{ error: string } | { ok: string }> {
  if (!can(p, R.weazelModerate)) return { error: 'Keine Berechtigung' };
  const rule = MOD_SQL[kind][action];
  if (!rule) return { error: 'Für Weazel News gibt es keine Meldungen zum Verwerfen.' };
  const reason = cleanText(reasonIn, LIFEINVADER_LIMITS.moderationReasonMax);
  if (reason.length < 3) return { error: 'Bitte einen Grund angeben.' };
  const table = kind === 'article' ? 'news_articles' : 'news_ads';
  const [row] =
    kind === 'article'
      ? await db().query('SELECT `id`, `status`, `title` AS `label`, `author_account_id` AS `acc`, `author_character_id` AS `ch`, 1 AS `live` FROM `news_articles` WHERE `id` = ? LIMIT 1', [id])
      : await db().query('SELECT `id`, `status`, `text` AS `label`, `buyer_account_id` AS `acc`, `buyer_character_id` AS `ch`, (`expires_at` > NOW()) AS `live` FROM `news_ads` WHERE `id` = ? LIMIT 1', [id]);
  const what = kind === 'article' ? `Weazel-News-Artikel #${id}` : `Weazel-News-Werbung #${id}`;
  if (!row) return { error: `${what} nicht gefunden.` };
  const before = String(row.status ?? '');
  const res = await db().execute(
    `UPDATE \`${table}\` SET \`status\` = ?, \`moderated_by\` = ?, \`moderated_at\` = NOW(), \`moderation_reason\` = ? WHERE \`id\` = ? AND \`status\` IN (${rule.from.map(() => '?').join(', ')})${rule.liveOnly ? ' AND `expires_at` > NOW()' : ''}`,
    [rule.to, c.accountId, reason, id, ...rule.from],
  );
  if (res.affectedRows === 0) {
    if (before === 'deleted') return { error: `${what} ist bereits gelöscht.` };
    if (action === 'restore' && before === 'hidden' && num(row.live) !== 1) return { error: `${what} ist bereits abgelaufen.` };
    return { error: `${what} ist in diesem Zustand nicht änderbar.` };
  }
  const verb: Partial<Record<ModerationAction, string>> = { hide: 'ausgeblendet', delete: 'gelöscht', restore: 'wieder eingeblendet' };
  const label = String(row.label ?? '').slice(0, 120);
  logAdmin(p, 'Weazel News', `${fullName(c)}(${p.accountName ?? ''}) hat ${what} „${label}“ ${verb[action]}. Grund: ${reason}`, false, {
    targetAccount: num(row.acc) || null,
    before: { status: before },
    after: { status: rule.to },
  });
  if (action === 'hide' || action === 'delete') {
    const owner = characters.get(num(row.acc));
    if (owner && owner.characterId === num(row.ch)) {
      notify(owner.player, 'orange', HEADER, `${kind === 'article' ? 'Dein Artikel' : 'Deine Werbung'} #${id} wurde vom Team entfernt. Grund: ${reason}`, 20);
    }
  }
  return { ok: `${what} ${verb[action]}.` };
}

/* ---------- Registrierung ---------- */

export function registerWeazelNews(): void {
  const withPhone =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c && reachable(c)) await fn(p, c, ...a);
    };
  const sendList = async (p: IvPlayer, c: Character, page: number, category: string) => {
    p.triggerEvent('smartphone_setWeazelData', JSON.stringify(await appData(c, page, category)));
  };
  const sendEditor = async (p: IvPlayer, c: Character) => {
    const ed = await editorOf(c);
    p.triggerEvent('smartphone_setWeazelEditor', JSON.stringify(ed ? { manager: ed.manager, categories: newsCategoryList(), articles: await editorArticles(c, ed), limits: WEAZEL_LIMITS } : null));
  };
  const answer = (p: IvPlayer, r: Result, what: string) => {
    if ('error' in r) notify(p, 'red', HEADER, r.error);
    else notify(p, 'green', HEADER, r.ok);
    p.triggerEvent('smartphone_weazelDone', what, !('error' in r));
  };
  const guard = async (what: string, fn: () => Promise<Result>): Promise<Result> => {
    try {
      return await fn();
    } catch (e) {
      log.error(`${what} fehlgeschlagen`, e);
      return { error: 'Die Weazel News ist gerade nicht erreichbar.' };
    }
  };

  onClient('weazel_requestList', [arg.int(0, WEAZEL_LIMITS.maxPage), arg.optional(arg.str(16), '')] as const, withPhone(async (p, c, page, category) => {
    try {
      await sendList(p, c, page, category);
    } catch (e) {
      log.error('Weazel-News-Liste fehlgeschlagen', e);
      notify(p, 'red', HEADER, 'Die Weazel News ist gerade nicht erreichbar.');
    }
  }));
  onClient('weazel_requestArticle', [arg.int(1, 4_294_967_295)] as const, withPhone(async (p, _c, id) => {
    try {
      const a = await publishedArticle(id);
      if (a) p.triggerEvent('smartphone_setWeazelArticle', JSON.stringify(a));
      else notify(p, 'red', HEADER, 'Den Artikel gibt es nicht mehr.');
    } catch (e) {
      log.error(`Weazel-News-Artikel #${id} fehlgeschlagen`, e);
    }
  }));
  onClient('weazel_requestEditor', [], withPhone(async (p, c) => {
    try {
      await sendEditor(p, c);
    } catch (e) {
      log.error('Weazel-News-Redaktion fehlgeschlagen', e);
    }
  }));
  onClient(
    'weazel_saveArticle',
    [arg.int(0, 4_294_967_295), arg.str(WEAZEL_LIMITS.titleMax * 2, 1), arg.str(WEAZEL_LIMITS.bodyMax + 1000, 1), arg.str(16, 1), arg.bool()] as const,
    withPhone(async (p, c, id, title, body, category, publish) => {
      answer(p, await guard('Artikel speichern', () => saveArticle(c, id, title, body, category, publish)), 'article');
      await sendEditor(p, c).catch((e) => log.error('Weazel-News-Redaktion fehlgeschlagen', e));
    }),
    { cost: 3 },
  );
  onClient(
    'weazel_articleAction',
    [arg.int(1, 4_294_967_295), arg.str(16, 1)] as const,
    withPhone(async (p, c, id, action) => {
      if (!(ARTICLE_ACTIONS as readonly string[]).includes(action)) return;
      answer(p, await guard(`Artikel ${action}`, () => articleAction(c, id, action as ArticleAction)), 'action');
      await sendEditor(p, c).catch((e) => log.error('Weazel-News-Redaktion fehlgeschlagen', e));
    }),
    { cost: 2 },
  );
  onClient(
    'weazel_bookAd',
    [arg.str(WEAZEL_LIMITS.adTextMax * 2, 1), arg.str(16, 1), arg.int(1, 7), arg.str(16, 1)] as const,
    withPhone(async (p, c, text, category, days, source) => {
      if (source !== 'bank' && source !== 'business') return;
      answer(p, await guard('Werbebuchung', () => bookAd(c, text, category, days, source)), 'ad');
      await sendList(p, c, 0, '').catch((e) => log.error('Weazel-News-Liste fehlgeschlagen', e));
    }),
    { cost: 3 },
  );
  // Nur abgelaufene Zeitstempel verwerfen (ein Relog darf das Ratenlimit nicht zurücksetzen), damit nichts anwächst
  hooks.playerLeaving.add('weazel-news', (p) => {
    const c = characterOf(p);
    const now = Date.now();
    if (c) recent(writeTimes, c.characterId, WEAZEL_LIMITS.writeWindowMs, now);
    if (p.accountId !== null) recent(adTimes, p.accountId, adWindowMs(), now);
  });
}
