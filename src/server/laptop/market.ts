import { characterOf, characters, type Character } from '../character/character';
import { logAdmin } from '../admin/log';
import { db, type Row, type SqlParam } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { scaledSetting, SECONDS_MS } from '../core/tuning';
import { hooks } from '../core/hooks';
import { roundMoney } from '../../shared/math';
import { arg, cleanText, escapeLike } from '../../shared/validation';
import { formatGermanDateTime, parseDbDate } from '../../shared/datetime';
import { LAPTOP_ITEM } from './core';

/**
 * Marktplatz / Kleinanzeigen im Tablet (Betreiberwunsch 12.12.2026, „eher aufs Tablet“).
 *
 * - Jeder Charakter mit Laptop/Tablet kann Anzeigen aufgeben: Kategorie, Titel, Text, Preis; Kontakt ist immer die
 *   Telefonnummer des Charakters (vom Server gesetzt, nicht vom Client).
 * - Kein Handel über die App: nur Inserat + Kontakt (RP-sauber, keine Geld-/Item-Übergabe über das Netz).
 * - Gebühr je Anzeige; Höhe ist die Einstellung „market.adFee“ (Standard 50 $, /settings).
 *   13.12.2026 (Betreiberwunsch): immer vom Bankkonto (keine Zahlungsauswahl/kein Bargeld mehr). Abgebucht wird erst
 *   nach allen Prüfungen direkt vor dem Speichern; schlägt das Speichern fehl, wird sofort erstattet. Zu wenig
 *   Guthaben → klare Meldung, nichts gebucht.
 * - 13.12.2026: Als Inserent sehen andere nur die Initialen („V. N.“, authorInitials) – der volle Name verlässt den
 *   Server nicht mehr; die Suche umfasst deshalb nur noch Titel und Text (sonst ließe sich der Name ausforschen).
 *   Die Telefonnummer ist in der App klickbar (Anruf über das Handy, Client phone_dial).
 * - Max. 5 aktive Anzeigen je Charakter, Ablauf nach 7 Tagen (über `expires_at`, kein Timer nötig), Abstand zwischen
 *   zwei Anzeigen (Spam-Schutz), Längen- und Wertgrenzen – alles serverseitig geprüft, auch nach der Zahlung erneut.
 * - Eigene Anzeigen löschen; Team mit Recht marktplatz.moderate löscht fremde Anzeigen (mit Grund, Admin-Log).
 * - 12.12.2026 (Prüfung): In-Flight-Sperre je Charakter und synchron reservierter Abstand – parallele Anfragen
 *   umgingen vorher Limit und Abstand; Abstands-Zeitstempel werden nach Ablauf bzw. beim Verlassen entfernt.
 * Gelöschte/abgelaufene Anzeigen bleiben als Datensatz (status/expires_at) erhalten – nichts wird hart gelöscht.
 */
const log = createLogger('laptop-market');

export const MARKET_RIGHTS = defineRights('Marktplatz', {
  moderate: { label: 'Marktplatz (Tablet) – fremde Anzeigen löschen (Moderation, mit Grund)', minRank: 3 },
});

export const MARKET_FEE = defineSetting({
  key: 'market.adFee',
  label: 'Gebühr je Anzeige ($)',
  category: 'Marktplatz',
  hint: 'Wird beim Aufgeben einer Anzeige vom Bankkonto abgebucht; 0 = kostenlos',
  type: 'int',
  default: 50,
  min: 0,
  max: 100_000,
});

export const MARKET_CATEGORIES = {
  vehicles: 'Fahrzeuge',
  realestate: 'Immobilien',
  items: 'Items',
  services: 'Dienstleistungen',
  wanted: 'Gesuche',
} as const;
export type MarketCategory = keyof typeof MARKET_CATEGORIES;
const isCategory = (v: string): v is MarketCategory => Object.prototype.hasOwnProperty.call(MARKET_CATEGORIES, v);

export const MARKET_LIMITS = {
  maxActive: 5,
  durationDays: 7,
  cooldownMs: 60_000,
  titleMin: 3,
  titleMax: 60,
  textMin: 10,
  textMax: 500,
  priceMax: 100_000_000,
  reasonMax: 255,
  listLimit: 100,
} as const;
/**
 * 13.12.2026 (Betreiberwunsch „Caps/Cooldowns live änderbar“): aktive Anzeigen, Laufzeit und Abstand als Einstellungen,
 * Standard = MARKET_LIMITS. Text-/Preisgrenzen bleiben feste Schnittstellengrenzen.
 */
const S_MAX_ACTIVE = defineSetting({ key: 'market.maxActive', label: 'Aktive Anzeigen je Charakter (max.)', category: 'Marktplatz', type: 'int', default: MARKET_LIMITS.maxActive, min: 1, max: 100 });
const S_DURATION_DAYS = defineSetting({ key: 'market.durationDays', label: 'Laufzeit einer Anzeige (Tage)', category: 'Marktplatz', hint: 'gilt für neu aufgegebene Anzeigen', type: 'int', default: MARKET_LIMITS.durationDays, min: 1, max: 90 });
const marketCooldownMs = scaledSetting('market.cooldownSeconds', 'Abstand zwischen zwei neuen Anzeigen je Charakter', 'Marktplatz', SECONDS_MS, MARKET_LIMITS.cooldownMs, { min: 0, max: 86_400 }, '0 = ohne Abstand');

export interface MarketAd {
  id: number;
  category: MarketCategory;
  categoryLabel: string;
  title: string;
  text: string;
  /** ganze Dollar; 0 = Preis auf Anfrage */
  price: number;
  phone: number;
  /** nur Initialen des Inserenten („V. N.“), nie der volle Name */
  author: string;
  createdAt: string;
  expiresAt: string;
  own: boolean;
  /** nur bei eigenen Anzeigen: active | expired | deleted | removed */
  status?: string;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const when = (v: unknown) => {
  const d = parseDbDate(v);
  return d ? formatGermanDateTime(d) : '';
};

/**
 * Kürzel des Inserenten (13.12.2026): Initial des Vornamens + Initial des Nachnamens, z. B. „Max Mustermann“ →
 * „M. M.“. Gespeichert ist „Vorname Nachname“ (insertAd); maßgeblich sind das erste und das letzte Wort, damit
 * Doppelnamen mit Leerzeichen („Anna Maria von Berg“ → „A. B.“) dasselbe Schema ergeben. Ein Wort → „M.“.
 */
export function authorInitials(name: string): string {
  const words = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  const initial = (w: string) => `${(Array.from(w)[0] ?? '').toLocaleUpperCase('de-DE')}.`;
  if (words.length === 0) return 'Unbekannt';
  if (words.length === 1) return initial(words[0]!);
  return `${initial(words[0]!)} ${initial(words[words.length - 1]!)}`;
}

function toAd(r: Row, characterId: number, withStatus = false): MarketAd {
  const category = String(r.category ?? '');
  const cat: MarketCategory = isCategory(category) ? category : 'items';
  const ad: MarketAd = {
    id: num(r.id),
    category: cat,
    categoryLabel: MARKET_CATEGORIES[cat],
    title: String(r.title ?? ''),
    text: String(r.text ?? ''),
    price: num(r.price),
    phone: num(r.phone_number),
    author: authorInitials(String(r.author_name ?? '')),
    createdAt: when(r.created_at),
    expiresAt: when(r.expires_at),
    own: num(r.character_id) === characterId,
  };
  if (withStatus) {
    const status = String(r.status ?? 'active');
    ad.status = status === 'active' && num(r.expired) === 1 ? 'expired' : status;
  }
  return ad;
}

const AD_COLUMNS = '`id`, `character_id`, `author_name`, `category`, `title`, `text`, `price`, `phone_number`, `created_at`, `expires_at`';

/* ---------- Validierung ---------- */

export interface AdInput {
  category: MarketCategory;
  title: string;
  text: string;
  price: number;
}

/** Prüft die Eingaben; liefert bereinigte Werte oder einen Fehlertext */
export function validateAd(category: string, title: string, text: string, price: number): AdInput | string {
  if (!isCategory(category)) return 'Bitte eine Kategorie wählen.';
  const t = cleanText(title, MARKET_LIMITS.titleMax);
  if (t.length < MARKET_LIMITS.titleMin) return `Titel: ${MARKET_LIMITS.titleMin}–${MARKET_LIMITS.titleMax} Zeichen.`;
  const body = cleanText(text, MARKET_LIMITS.textMax);
  if (body.length < MARKET_LIMITS.textMin) return `Text: ${MARKET_LIMITS.textMin}–${MARKET_LIMITS.textMax} Zeichen.`;
  if (!Number.isFinite(price) || price < 0 || price > MARKET_LIMITS.priceMax) return `Preis: 0–${MARKET_LIMITS.priceMax.toLocaleString('de-DE')} $ (0 = auf Anfrage).`;
  return { category, title: t, text: body, price: roundMoney(price) };
}

export const hasTablet = (c: Character) => c.inv.getItemAmount(LAPTOP_ITEM) > 0;

/* ---------- Abfragen ---------- */

export async function activeAdCount(characterId: number): Promise<number> {
  const [r] = await db().query("SELECT COUNT(*) AS `n` FROM `market_ads` WHERE `character_id` = ? AND `status` = 'active' AND `expires_at` > NOW()", [characterId]);
  return num(r?.n);
}

export async function listAds(characterId: number, category: string, search: string): Promise<MarketAd[]> {
  const where = ["`status` = 'active'", '`expires_at` > NOW()'];
  const params: SqlParam[] = [];
  if (isCategory(category)) {
    where.push('`category` = ?');
    params.push(category);
  }
  if (search) {
    const like = `%${escapeLike(search)}%`;
    // 13.12.2026: ohne `author_name` – der volle Name wird nicht mehr angezeigt und soll nicht ausforschbar sein
    where.push('(`title` LIKE ? OR `text` LIKE ?)');
    params.push(like, like);
  }
  params.push(MARKET_LIMITS.listLimit);
  const rows = await db().query(`SELECT ${AD_COLUMNS} FROM \`market_ads\` WHERE ${where.join(' AND ')} ORDER BY \`created_at\` DESC, \`id\` DESC LIMIT ?`, params);
  return rows.map((r) => toAd(r, characterId));
}

/** Eigene Anzeigen: aktive und abgelaufene/gelöschte der letzten 30 Tage */
export async function ownAds(characterId: number): Promise<MarketAd[]> {
  const rows = await db().query(
    `SELECT ${AD_COLUMNS}, \`status\`, (\`expires_at\` <= NOW()) AS \`expired\` FROM \`market_ads\` WHERE \`character_id\` = ? AND \`created_at\` > DATE_SUB(NOW(), INTERVAL 30 DAY) ORDER BY \`id\` DESC LIMIT 50`,
    [characterId],
  );
  return rows.map((r) => toAd(r, characterId, true));
}

/* ---------- Aktionen ---------- */

const lastCreate = new Map<number, number>();
/**
 * 12.12.2026: Charaktere, deren Anzeige gerade geprüft bzw. gespeichert wird (In-Flight-Sperre). Vorher liefen zwei
 * gleichzeitige Anfragen beide durch die Prüfung (Zählung per await), bevor eine gespeichert war – Limit und Abstand
 * ließen sich so umgehen. Gesetzt wird synchron vor dem ersten await, gelöst im finally.
 */
const creating = new Set<number>();
export function clearMarketCooldowns(): void {
  lastCreate.clear();
  creating.clear();
}
function cooldownLeft(characterId: number, now = Date.now()): number {
  const t = lastCreate.get(characterId);
  if (t === undefined) return 0;
  if (t + marketCooldownMs() <= now) {
    lastCreate.delete(characterId); // abgelaufen → aufräumen
    return 0;
  }
  return Math.ceil((t + marketCooldownMs() - now) / 1000);
}
/** abgelaufene Abstands-Zeitstempel entfernen (Charaktere, die nicht erneut inserieren) */
function pruneCooldowns(now = Date.now()): void {
  for (const [id, t] of lastCreate) if (t + marketCooldownMs() <= now) lastCreate.delete(id);
}
function tryLock(characterId: number): boolean {
  if (creating.has(characterId)) return false;
  creating.add(characterId);
  return true;
}
const BUSY = 'Deine Anzeige wird gerade bearbeitet – bitte einen Moment warten.';

/** Synchrone Vorbedingungen (Tablet, Telefonnummer, Abstand); Fehlertext oder null */
function quickBlocked(c: Character): string | null {
  if (!hasTablet(c)) return 'Dafür brauchst du ein Tablet.';
  if (!(c.phoneNumber > 0)) return 'Du brauchst eine Telefonnummer, damit man dich erreichen kann.';
  const wait = cooldownLeft(c.characterId);
  if (wait > 0) return `Bitte warte noch ${wait} Sekunden bis zur nächsten Anzeige.`;
  return null;
}

/** Limit aktiver Anzeigen (Datenbank); Fehlertext oder null */
async function limitBlocked(c: Character): Promise<string | null> {
  if ((await activeAdCount(c.characterId)) >= S_MAX_ACTIVE.get()) return `Du hast bereits ${S_MAX_ACTIVE.get()} aktive Anzeigen – lösche zuerst eine.`;
  return null;
}

async function insertAd(c: Character, ad: AdInput, fee: number): Promise<number> {
  const res = await db().execute(
    "INSERT INTO `market_ads` (`character_id`, `account_id`, `author_name`, `category`, `title`, `text`, `price`, `phone_number`, `fee`, `status`, `created_at`, `expires_at`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', NOW(), DATE_ADD(NOW(), INTERVAL ? DAY))",
    [c.characterId, c.accountId, `${c.firstname} ${c.lastname}`.slice(0, 128), ad.category, ad.title, ad.text, ad.price, c.phoneNumber, fee, S_DURATION_DAYS.get()],
  );
  return res.insertId;
}

/** Meldung bei zu wenig Guthaben (13.12.2026: Gebühr nur noch vom Bankkonto) */
export const feeText = (fee: number) => `Die Gebühr von ${fee} $ wird vom Bankkonto abgebucht – dein Kontoguthaben reicht nicht aus. Es wurde nichts gebucht.`;
const feeTitle = (ad: AdInput) => `Marktplatz: Anzeigengebühr „${ad.title}“`;

/**
 * Prüfen, Gebühr abbuchen und speichern – nur mit gehaltener Sperre aufrufen. Der Abstand wird synchron vor dem
 * ersten await reserviert und bei Ablehnung/Fehler auf den alten Stand zurückgesetzt. Liefert Fehlertext oder die ID.
 * 13.12.2026: Die Gebühr wird nach dem letzten await (Limit) synchron geprüft und vom Bankkonto abgebucht – so kann
 * zwischen Prüfung und Buchung nichts dazwischenkommen; scheitert das Speichern, wird sofort erstattet.
 */
async function commitAd(c: Character, ad: AdInput, fee: number): Promise<{ error: string } | { id: number }> {
  const cid = c.characterId;
  const quick = quickBlocked(c);
  if (quick) return { error: quick };
  const prev = lastCreate.get(cid);
  const restore = () => (prev === undefined ? lastCreate.delete(cid) : lastCreate.set(cid, prev));
  if (lastCreate.size > 256) pruneCooldowns();
  lastCreate.set(cid, Date.now());
  let charged = false;
  try {
    const limit = await limitBlocked(c);
    if (limit) {
      restore();
      return { error: limit };
    }
    if (fee > 0) {
      // während des awaits ausgeloggt → nicht mehr am gespeicherten Charakter buchen
      if (characters.get(c.accountId) !== c) {
        restore();
        return { error: 'Anzeige abgebrochen.' };
      }
      if (c.moneyBank < fee) {
        restore();
        return { error: feeText(fee) };
      }
      c.bankTransaction(feeTitle(ad), -fee);
      charged = true;
    }
    return { id: await insertAd(c, ad, fee) };
  } catch (e) {
    restore();
    if (charged) {
      c.bankTransaction(`Erstattung – ${feeTitle(ad)}`, fee);
      notify(c.player, 'orange', 'Marktplatz', `Die Anzeige konnte nicht gespeichert werden – die Gebühr von ${fee} $ wurde erstattet.`);
    }
    throw e;
  }
}

/**
 * Anzeige aufgeben. Liefert Fehlertext oder null.
 * 12.12.2026: Prüfung und Speichern laufen unter der In-Flight-Sperre.
 * 13.12.2026 (Betreiberwunsch): Die Gebühr wird immer vom Bankkonto abgebucht (keine Zahlungsauswahl mehr, das
 * Tablet bleibt offen); zu wenig Guthaben → Meldung, nichts gebucht.
 */
export async function createAd(p: IvPlayer, c: Character, input: AdInput): Promise<string | null> {
  const cid = c.characterId;
  const quick = quickBlocked(c);
  if (quick) return quick;
  const fee = roundMoney(MARKET_FEE.get());
  if (fee > 0 && c.moneyBank < fee) return feeText(fee);
  if (!tryLock(cid)) return BUSY;
  try {
    const res = await commitAd(c, input, Math.max(0, fee));
    if ('error' in res) return res.error;
    const paid = fee > 0 ? ` Gebühr: ${fee} $ vom Bankkonto.` : '';
    notify(p, 'green', 'Marktplatz', `Deine Anzeige „${input.title}“ ist online (#${res.id}) – sie läuft ${S_DURATION_DAYS.get()} Tage.${paid}`, 10);
    await sendMarket(p, c);
    return null;
  } finally {
    creating.delete(cid);
  }
}

/** Eigene Anzeige löschen (keine Erstattung der Gebühr) */
export async function deleteOwnAd(c: Character, id: number): Promise<string | null> {
  const res = await db().execute("UPDATE `market_ads` SET `status` = 'deleted', `deleted_at` = NOW(), `deleted_by` = ? WHERE `id` = ? AND `character_id` = ? AND `status` = 'active'", [
    c.accountId,
    id,
    c.characterId,
  ]);
  return res.affectedRows > 0 ? null : 'Anzeige nicht gefunden oder bereits gelöscht.';
}

/** Moderation: fremde Anzeige mit Grund entfernen (Recht marktplatz.moderate) */
export async function moderateAd(p: IvPlayer, c: Character, id: number, reasonIn: string): Promise<string | null> {
  if (!can(p, MARKET_RIGHTS.moderate)) return 'Keine Berechtigung';
  const reason = cleanText(reasonIn, MARKET_LIMITS.reasonMax);
  if (reason.length < 3) return 'Bitte einen Grund angeben.';
  const [ad] = await db().query("SELECT `id`, `character_id`, `account_id`, `title` FROM `market_ads` WHERE `id` = ? AND `status` = 'active' LIMIT 1", [id]);
  if (!ad) return 'Anzeige nicht gefunden oder bereits gelöscht.';
  const res = await db().execute(
    "UPDATE `market_ads` SET `status` = 'removed', `deleted_at` = NOW(), `deleted_by` = ?, `delete_reason` = ? WHERE `id` = ? AND `status` = 'active'",
    [c.accountId, reason, id],
  );
  if (res.affectedRows === 0) return 'Anzeige wurde inzwischen gelöscht.';
  const title = String(ad.title ?? '');
  logAdmin(p, 'Marktplatz', `${c.firstname} ${c.lastname}(${p.accountName ?? ''}) hat die Anzeige #${id} „${title}“ entfernt. Grund: ${reason}`, false, {
    targetAccount: num(ad.account_id),
  });
  const owner = characters.get(num(ad.account_id));
  if (owner && owner.characterId === num(ad.character_id)) notify(owner.player, 'orange', 'Marktplatz', `Deine Anzeige „${title}“ wurde vom Team entfernt. Grund: ${reason}`, 20);
  return null;
}

/* ---------- Senden ---------- */

interface ListState {
  category: string;
  search: string;
}
const LIST_STATE = 'marketList';

export function marketInfo(p: IvPlayer, c: Character) {
  return {
    fee: roundMoney(MARKET_FEE.get()),
    maxActive: S_MAX_ACTIVE.get(),
    durationDays: S_DURATION_DAYS.get(),
    limits: { titleMin: MARKET_LIMITS.titleMin, titleMax: MARKET_LIMITS.titleMax, textMin: MARKET_LIMITS.textMin, textMax: MARKET_LIMITS.textMax, priceMax: MARKET_LIMITS.priceMax },
    categories: Object.entries(MARKET_CATEGORIES).map(([key, label]) => ({ key, label })),
    phone: c.phoneNumber,
    canModerate: can(p, MARKET_RIGHTS.moderate),
  };
}

/** Liste (letzter Filter des Spielers), eigene Anzeigen und Info an die App */
export async function sendMarket(p: IvPlayer, c: Character, state?: ListState): Promise<void> {
  const s = state ?? (p.data.get(LIST_STATE) as ListState | undefined) ?? { category: '', search: '' };
  p.data.set(LIST_STATE, s);
  const [ads, own] = await Promise.all([listAds(c.characterId, s.category, s.search), ownAds(c.characterId)]);
  p.triggerEvent('laptop_market_setData', 'data', JSON.stringify({ info: marketInfo(p, c), category: s.category, search: s.search, ads, own }));
}

/* ---------- Registrierung ---------- */

export function registerLaptopMarket(): void {
  /** Charakter geladen und Tablet vorhanden (Moderation auch ohne Tablet, z. B. Admin ohne Item) */
  const withTablet =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => Promise<void>, allowModerator = false) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (!c) return;
      if (!hasTablet(c) && !(allowModerator && can(p, MARKET_RIGHTS.moderate))) return notify(p, 'red', 'Marktplatz', 'Dafür brauchst du ein Tablet.');
      try {
        await fn(p, c, ...a);
      } catch (e) {
        log.error('Marktplatz-Aktion fehlgeschlagen', e);
        notify(p, 'red', 'Marktplatz', 'Der Marktplatz ist gerade nicht erreichbar.');
      }
    };
  const answer = async (p: IvPlayer, c: Character, error: string | null, success?: string) => {
    if (error) notify(p, 'red', 'Marktplatz', error);
    else if (success) notify(p, 'green', 'Marktplatz', success);
    await sendMarket(p, c);
  };

  onClient(
    'laptop_market_list',
    [arg.optional(arg.str(16), ''), arg.optional(arg.str(60), '')] as const,
    withTablet(async (p, c, category, search) => sendMarket(p, c, { category: isCategory(category) ? category : '', search: cleanText(search, 60) }), true),
  );
  onClient(
    'laptop_market_create',
    [arg.str(16, 1), arg.str(MARKET_LIMITS.titleMax * 2), arg.str(MARKET_LIMITS.textMax * 2), arg.num(0, MARKET_LIMITS.priceMax)] as const,
    withTablet(async (p, c, category, title, text, price) => {
      const input = validateAd(category, title, text, price);
      if (typeof input === 'string') return answer(p, c, input);
      const error = await createAd(p, c, input);
      if (error) await answer(p, c, error);
    }),
    { cost: 3 },
  );
  // 12.12.2026: Abstands-Zeitstempel beim Verlassen entfernen (die Map wuchs sonst mit jedem Charakter)
  hooks.playerLeaving.add('laptop-market', (p) => {
    const c = characterOf(p);
    if (c) lastCreate.delete(c.characterId);
  });
  onClient(
    'laptop_market_delete',
    [arg.int(1, 2_147_483_647)] as const,
    withTablet(async (p, c, id) => answer(p, c, await deleteOwnAd(c, id), 'Anzeige gelöscht.')),
  );
  onClient(
    'laptop_market_moderate',
    [arg.int(1, 2_147_483_647), arg.str(MARKET_LIMITS.reasonMax * 2)] as const,
    withTablet(async (p, c, id, reason) => answer(p, c, await moderateAd(p, c, id, reason), 'Anzeige entfernt.'), true),
  );
}
