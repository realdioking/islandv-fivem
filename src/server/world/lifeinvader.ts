import { arg, cleanText } from '../../shared/validation';
import { characters, characterOf, type Character } from '../character/character';
import { command } from '../chat/registry';
import { logAdmin } from '../admin/log';
import { afterStartupBackup } from '../core/backup';
import { db, type Queryable, type Row } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { HOURS_S, tunedSetting } from '../core/tuning';
import { defineSetting } from '../core/server-settings';
import { onPressE } from '../keypress/press-e';
import { news, newsList, type NewsEntry } from '../phone/service';
import { can, defineRights } from '../core/rights';
import { distance3 as d3 } from '../../shared/math';
import { formatGermanDateTime, parseDbDate } from '../../shared/datetime';

const R = defineRights('Welt', {
  remnews: { label: '/remnews – Lifeinvader-Anzeige löschen', minRank: 3 },
  /** 13.12.2026: Moderationsliste im Support-Laptop (zusätzlich support.use für die App) */
  lifeinvaderModerate: { label: 'Support-App – gemeldete Lifeinvader-Anzeigen ausblenden/löschen/verwerfen (mit Grund)', minRank: 3 },
});
export const LIFEINVADER_RIGHTS = R;

/**
 * WRL-06 Lifeinvader (RemoteEvent/Lifeinvader/Lifeinvader.cs, Handler/Lifeinvader/LifeinvaderHandler.cs,
 * PressEEvent „Lifeinvader“, ChatEvent /remnews, Log.logLifeinvader, CheckEntry.deleteOldLifeinvader).
 *
 * - E am Lifeinvader-Gebäude (3 m) öffnet das Fenster. Eine Anzeige kostet 250 $ bar.
 * - Alle Spieler mit Handy (Item 4) ohne Flugmodus bekommen „Es gibt neue News!“ und einen SMS-Ton.
 * - Das Handy zeigt die letzten 8 Anzeigen (phone/service.newsList). Admins ab Stufe 3 löschen mit /remnews <id>.
 * - Log in log_lifeinvader; Einträge älter als 60 Tage werden beim Start gelöscht – im Port erst nach dem
 *   erfolgreichen Start-Backup (CORE-04), siehe registerLifeinvader.
 *
 * Abweichungen (Fehler im Bestand):
 * - BUG-99: Die Anzeigen-ID war die aktuelle Anzahl. Nach /remnews bekam die nächste Anzeige eine schon vergebene ID –
 *   Dictionary.Add warf, die Anzeige ging verloren (Log war schon geschrieben). Das Handy fragte gelöschte IDs ab und
 *   bekam gar keine Liste mehr. Port: eindeutige ID, Löschen entfernt nur den Eintrag.
 *
 * Erweiterung 13.12.2026 (Betreiber-freigegeben, Migration V047):
 * - Kategorien (LIFEINVADER_CATEGORIES) – im Fenster wählbar, im Handy als Filter. Ohne Angabe „Sonstiges“.
 * - Ablaufzeit: Einstellung „lifeinvader.expiryHours“ (Standard 24 h, Schnellmodus 5 min). Abgelaufene Anzeigen zeigt
 *   das Handy nicht mehr; sie fallen beim Aufräumen aus dem Speicher.
 * - Die Anzeige wird zuerst in log_lifeinvader gespeichert; ihre Zeilen-ID ist die Anzeigen-ID (eindeutig über
 *   Neustarts, Grundlage für Meldungen und Moderation). Aktive, nicht abgelaufene Anzeigen werden beim Start geladen
 *   (loadLifeinvaderAds) – vorher gingen sie mit jedem Neustart verloren, was zu einer Ablaufzeit nicht passt.
 *   Ist die Datenbank nicht erreichbar, wird nichts veröffentlicht und nichts berechnet (vorher: Anzeige ohne Log).
 * - Meldungen: Spieler melden Anzeigen im Handy mit Grund; je Account und Anzeige nur einmal (UNIQUE in
 *   lifeinvader_reports), eigene Anzeigen nicht, Ratenlimit je Account (LIFEINVADER_LIMITS).
 * - Moderation im Support-Laptop (laptop/support-lifeinvader.ts): gemeldete Anzeigen ausblenden/löschen/Meldungen
 *   verwerfen, ausgeblendete wieder einblenden – mit Grund und Admin-Log, Recht welt.lifeinvaderModerate.
 *   /remnews bleibt und setzt die Anzeige jetzt auch in der Datenbank auf „deleted“ (mit Admin-Log).
 * Nichts wird hart gelöscht außer durch die bestehende 60-Tage-Frist (deleteOldLifeinvaderLogs).
 *
 * Schnittstelle für spätere Nachrichten-Systeme (z. B. Weazel News): publishAd/visibleAd/LIFEINVADER_CATEGORIES und
 * der Typ LifeinvaderCategory; Bezahlung, Fenster und Ort bleiben in sendNews bzw. den Events.
 */
const log = createLogger('lifeinvader');

export const LIFEINVADER_POS: Vec3 = { x: -1083.1791, y: -245.891, z: 37.763317 };
/** Standardpreis einer Anzeige; live über die Einstellung lifeinvader.adPrice (13.12.2026) */
export const NEWS_PRICE = 250;
const S_PRICE = defineSetting({ key: 'lifeinvader.adPrice', label: 'Lifeinvader: Preis je Anzeige ($)', category: 'Lifeinvader', type: 'int', default: NEWS_PRICE, min: 0, max: 1_000_000 });
const PHONE_ITEM = 4;
let nextNewsId = 0;
/** Im Speicher gehaltene Anzeigen (älteste fallen heraus; Log bleibt in log_lifeinvader) */
export const NEWS_KEEP = 100;

/** Kategorien der Anzeigen (Schlüssel = Spalte log_lifeinvader.category) */
export const LIFEINVADER_CATEGORIES = {
  sale: 'Verkauf',
  search: 'Suche',
  service: 'Dienstleistung',
  event: 'Event',
  other: 'Sonstiges',
} as const;
export type LifeinvaderCategory = keyof typeof LIFEINVADER_CATEGORIES;
export const DEFAULT_CATEGORY: LifeinvaderCategory = 'other';
export const isLifeinvaderCategory = (v: string): v is LifeinvaderCategory => Object.prototype.hasOwnProperty.call(LIFEINVADER_CATEGORIES, v);
export const categoryList = () => (Object.entries(LIFEINVADER_CATEGORIES) as [LifeinvaderCategory, string][]).map(([key, label]) => ({ key, label }));

export const LIFEINVADER_LIMITS = {
  reasonMin: 3,
  reasonMax: 200,
  moderationReasonMax: 255,
  /** Meldungen je Account im Zeitfenster */
  reportsPerWindow: 5,
  reportWindowMs: 10 * 60_000,
  /** Einträge der Moderationsliste */
  moderationListLimit: 50,
  moderationReportsLimit: 500,
} as const;

/** Laufzeit einer Anzeige in Sekunden (Einstellung in Stunden, 1–168; Schnellmodus 5 min) */
export const AD_EXPIRY_S = tunedSetting('lifeinvader.expiryHours', 'Lifeinvader Anzeigen-Laufzeit (s)', 'Lifeinvader', HOURS_S, 24 * 3600, 300, { min: 1, max: 168 });

/** Bestand: Regex.Replace(text, @"[^0-9a-zA-Z:,.: üöäÜÄÖß?!]+ -", "") und Anführungszeichen durch Leerzeichen */
export function cleanNewsText(text: string): string {
  return text.replace(/[^0-9a-zA-Z:,.: üöäÜÄÖß?!]+ -/g, '').replace(/'/g, ' ').replace(/"/g, ' ');
}

/** DateTime.Now.ToString("dd-MM-yyyy HH:mm:ss") */
export function newsStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const when = (v: unknown) => {
  const d = parseDbDate(v);
  return d ? formatGermanDateTime(d) : '';
};
const fullName = (c: Character) => `${c.firstname} ${c.lastname}`;

/* ---------- Anzeigen im Speicher ---------- */

/** Anzeige in die Handy-Liste aufnehmen (nach ID sortiert, Liste begrenzt) */
export function publishAd(entry: NewsEntry): void {
  if (news.some((n) => n.id === entry.id)) return;
  let i = news.length;
  while (i > 0 && news[i - 1]!.id > entry.id) i--;
  news.splice(i, 0, entry);
  // Audit 12.12.2026: Liste begrenzen (wuchs bis zum Neustart unbegrenzt; das Handy zeigt ohnehin nur die letzten 8)
  if (news.length > NEWS_KEEP) news.splice(0, news.length - NEWS_KEEP);
}

/** Sichtbare (nicht abgelaufene) Anzeige */
export function visibleAd(id: number, now = Date.now()): NewsEntry | undefined {
  return news.find((n) => n.id === id && (n.expiresAt === undefined || n.expiresAt > now));
}

/** Abgelaufene Anzeigen aus dem Speicher entfernen; liefert die Anzahl */
export function pruneExpiredNews(now = Date.now()): number {
  let removed = 0;
  for (let i = news.length - 1; i >= 0; i--) {
    const e = news[i]!.expiresAt;
    if (e !== undefined && e <= now) {
      news.splice(i, 1);
      removed++;
    }
  }
  return removed;
}

function entryFromRow(r: Row): NewsEntry {
  const category = String(r.category ?? DEFAULT_CATEGORY);
  const cat: LifeinvaderCategory = isLifeinvaderCategory(category) ? category : DEFAULT_CATEGORY;
  const created = parseDbDate(r.time) ?? new Date();
  const expires = parseDbDate(r.expires_at);
  const entry: NewsEntry = {
    id: num(r.id),
    text: `${newsStamp(created)} - ${String(r.text ?? '')}`,
    number: num(r.phone_number),
    category: cat,
    categoryLabel: LIFEINVADER_CATEGORIES[cat],
    accountId: num(r.accID),
    characterId: num(r.charID),
  };
  if (expires) entry.expiresAt = expires.getTime();
  return entry;
}

/** Beim Start: aktive, nicht abgelaufene Anzeigen laden (neueste NEWS_KEEP); liefert die Anzahl */
export async function loadLifeinvaderAds(q: Queryable): Promise<number> {
  const rows = await q.query(
    "SELECT `id`, `accID`, `charID`, `text`, `time`, `category`, `phone_number`, `expires_at` FROM `log_lifeinvader` WHERE `status` = 'active' AND `expires_at` > NOW() ORDER BY `id` DESC LIMIT ?",
    [NEWS_KEEP],
  );
  news.length = 0;
  for (const r of [...rows].reverse()) publishAd(entryFromRow(r));
  return news.length;
}

/* ---------- Anzeige aufgeben ---------- */

/** Charaktere, deren Anzeige gerade gespeichert wird (doppelter Klick/parallele Anfragen) */
const sending = new Set<number>();

/**
 * Anzeige aufgeben: speichern (ID = Zeilen-ID), danach bezahlen und veröffentlichen. Liefert die Anzeigen-ID oder null.
 * Das Geld wird nach dem Speichern erneut geprüft; reicht es dann nicht mehr (oder ist der Spieler weg), wird die
 * gespeicherte Zeile als „deleted“ markiert und nichts veröffentlicht.
 */
export async function sendNews(p: IvPlayer, c: Character, text: string, category: string = DEFAULT_CATEGORY, now = new Date()): Promise<number | null> {
  const price = S_PRICE.get();
  if (c.moneyHand - price < 0) {
    notify(p, 'red', 'Lifeinvader', 'Du hast nicht genug Geld!');
    return null;
  }
  if (!isLifeinvaderCategory(category)) {
    notify(p, 'red', 'Lifeinvader', 'Unbekannte Kategorie.');
    return null;
  }
  if (sending.has(c.characterId)) {
    notify(p, 'red', 'Lifeinvader', 'Deine Anzeige wird gerade bearbeitet – bitte einen Moment warten.');
    return null;
  }
  sending.add(c.characterId);
  try {
    const clean = cleanNewsText(text);
    const expirySeconds = AD_EXPIRY_S();
    let id: number;
    try {
      const res = await db().execute(
        "INSERT INTO `log_lifeinvader`(`accID`, `charID`, `msgID`, `text`, `category`, `phone_number`, `status`, `expires_at`) VALUES (?, ?, ?, ?, ?, ?, 'active', DATE_ADD(NOW(), INTERVAL ? SECOND))",
        [c.accountId, c.characterId, nextNewsId++, clean, category, c.phoneNumber, expirySeconds],
      );
      id = res.insertId;
    } catch (e) {
      log.error('Lifeinvader-Anzeige konnte nicht gespeichert werden', e);
      notify(p, 'red', 'Lifeinvader', 'Lifeinvader ist gerade nicht erreichbar. Es wurde nichts berechnet.');
      return null;
    }
    if (characterOf(p) !== c || c.moneyHand - price < 0) {
      db()
        .execute("UPDATE `log_lifeinvader` SET `status` = 'deleted', `moderation_reason` = 'nicht bezahlt' WHERE `id` = ?", [id])
        .catch((e) => log.error(`Lifeinvader-Anzeige #${id} konnte nicht zurückgezogen werden`, e));
      if (characterOf(p) === c) notify(p, 'red', 'Lifeinvader', 'Du hast nicht genug Geld!');
      return null;
    }
    publishAd({
      id,
      text: `${newsStamp(now)} - ${clean}`,
      number: c.phoneNumber,
      category,
      categoryLabel: LIFEINVADER_CATEGORIES[category],
      expiresAt: now.getTime() + expirySeconds * 1000,
      accountId: c.accountId,
      characterId: c.characterId,
    });
    notify(p, 'green', 'Lifeinvader', 'Du hast die Nachricht versendet!');
    if (price > 0) c.handTransaction('Versenden von News', -price);
    for (const o of characters.values()) {
      if (!o.inv.hasItem(PHONE_ITEM) || o.flightMode) continue;
      notify(o.player, 'yellow', 'Lifeinvader', 'Es gibt neue News!');
      o.player.triggerEvent('sound_play', 'sms', 30, false);
    }
    return id;
  } finally {
    sending.delete(c.characterId);
  }
}

/** /remnews <id> – entfernt die Anzeige aus der Handy-Liste */
export function removeNews(id: number): boolean {
  const i = news.findIndex((n) => n.id === id);
  if (i < 0) return false;
  news.splice(i, 1);
  return true;
}

export function pressELifeinvader(p: IvPlayer): boolean {
  if (d3(p.position, LIFEINVADER_POS) > 3) return false;
  p.triggerEvent('window_show', 'Lifeinvader', JSON.stringify({ categories: categoryList(), price: S_PRICE.get(), expiryHours: Math.round((AD_EXPIRY_S() / 3600) * 100) / 100 }));
  p.triggerEvent('mouse_set', true);
  return true;
}

/* ---------- Meldungen ---------- */

/** Zeitpunkte der letzten Meldungen je Account (Ratenlimit) */
const reportTimes = new Map<number, number[]>();
const reporting = new Set<number>();
export function clearLifeinvaderState(): void {
  reportTimes.clear();
  reporting.clear();
  sending.clear();
}
function recentReports(accountId: number, now: number): number[] {
  const list = (reportTimes.get(accountId) ?? []).filter((t) => t + LIFEINVADER_LIMITS.reportWindowMs > now);
  if (list.length) reportTimes.set(accountId, list);
  else reportTimes.delete(accountId);
  return list;
}

/** Spieler meldet eine Anzeige; Fehlertext oder null */
export async function reportNews(c: Character, adId: number, reasonIn: string, now = Date.now()): Promise<string | null> {
  if (!c.inv.hasItem(PHONE_ITEM)) return 'Dafür brauchst du ein Handy.';
  const reason = cleanText(reasonIn, LIFEINVADER_LIMITS.reasonMax);
  if (reason.length < LIFEINVADER_LIMITS.reasonMin) return 'Bitte gib einen Grund an.';
  const ad = visibleAd(adId, now);
  if (!ad) return 'Die Anzeige gibt es nicht mehr.';
  if (ad.accountId === c.accountId) return 'Eigene Anzeigen kannst du nicht melden.';
  if (recentReports(c.accountId, now).length >= LIFEINVADER_LIMITS.reportsPerWindow) return 'Du hast in kurzer Zeit zu viele Meldungen abgegeben. Bitte warte etwas.';
  if (reporting.has(c.accountId)) return 'Deine Meldung wird gerade bearbeitet.';
  reporting.add(c.accountId);
  try {
    const res = await db().execute('INSERT IGNORE INTO `lifeinvader_reports` (`ad_id`, `reporter_account_id`, `reporter_character_id`, `reason`) VALUES (?, ?, ?, ?)', [
      adId,
      c.accountId,
      c.characterId,
      reason,
    ]);
    if (res.affectedRows === 0) return 'Du hast diese Anzeige bereits gemeldet.';
    reportTimes.set(c.accountId, [...recentReports(c.accountId, now), now]);
  } finally {
    reporting.delete(c.accountId);
  }
  for (const o of characters.values()) {
    if (o !== c && can(o.player, R.lifeinvaderModerate)) notify(o.player, 'orange', 'Lifeinvader', `Neue Meldung zur Lifeinvader-Anzeige #${adId} (Support-Laptop).`, 10);
  }
  return null;
}

/* ---------- Moderation (Support-Laptop) ---------- */

export type ModerationFilter = 'reported' | 'hidden';
export type ModerationAction = 'hide' | 'delete' | 'dismiss' | 'restore';
export const MODERATION_ACTIONS: readonly ModerationAction[] = ['hide', 'delete', 'dismiss', 'restore'];

export interface ModerationReport {
  id: number;
  reason: string;
  reporter: string;
  status: string;
  createdAt: string;
}
export interface ModerationAd {
  id: number;
  text: string;
  category: string;
  categoryLabel: string;
  status: string;
  author: string;
  account: string;
  phone: number;
  createdAt: string;
  expiresAt: string;
  expired: boolean;
  moderationReason: string;
  openReports: number;
  reports: ModerationReport[];
}

const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(', ');

/** Moderationsliste: Anzeigen mit offenen Meldungen (meiste zuerst) oder ausgeblendete Anzeigen (neueste zuerst) */
export async function moderationList(filter: ModerationFilter): Promise<ModerationAd[]> {
  const q = db();
  let ids: number[];
  if (filter === 'reported') {
    const groups = await q.query(
      "SELECT `ad_id`, COUNT(*) AS `n`, MAX(`created_at`) AS `last` FROM `lifeinvader_reports` WHERE `status` = 'open' GROUP BY `ad_id` ORDER BY `n` DESC, `last` DESC LIMIT ?",
      [LIFEINVADER_LIMITS.moderationListLimit],
    );
    ids = groups.map((g) => num(g.ad_id));
  } else {
    const rows = await q.query("SELECT `id` FROM `log_lifeinvader` WHERE `status` = 'hidden' ORDER BY `moderated_at` DESC, `id` DESC LIMIT ?", [LIFEINVADER_LIMITS.moderationListLimit]);
    ids = rows.map((r) => num(r.id));
  }
  if (ids.length === 0) return [];
  const ads = await q.query(
    `SELECT l.\`id\`, l.\`text\`, l.\`category\`, l.\`status\`, l.\`time\`, l.\`expires_at\`, (l.\`expires_at\` IS NULL OR l.\`expires_at\` <= NOW()) AS \`expired\`, l.\`phone_number\`, l.\`moderation_reason\`, c.\`firstname\`, c.\`lastname\`, a.\`username\` FROM \`log_lifeinvader\` l LEFT JOIN \`characters\` c ON c.\`id\` = l.\`charID\` LEFT JOIN \`account\` a ON a.\`id\` = l.\`accID\` WHERE l.\`id\` IN (${placeholders(ids.length)})`,
    ids,
  );
  const reports = await q.query(
    `SELECT r.\`id\`, r.\`ad_id\`, r.\`reason\`, r.\`status\`, r.\`created_at\`, c.\`firstname\`, c.\`lastname\`, a.\`username\` FROM \`lifeinvader_reports\` r LEFT JOIN \`characters\` c ON c.\`id\` = r.\`reporter_character_id\` LEFT JOIN \`account\` a ON a.\`id\` = r.\`reporter_account_id\` WHERE r.\`ad_id\` IN (${placeholders(ids.length)}) ORDER BY r.\`id\` DESC LIMIT ?`,
    [...ids, LIFEINVADER_LIMITS.moderationReportsLimit],
  );
  const byAd = new Map<number, ModerationReport[]>();
  for (const r of reports) {
    const list = byAd.get(num(r.ad_id)) ?? [];
    const name = `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim();
    list.push({ id: num(r.id), reason: String(r.reason ?? ''), reporter: `${name || '?'} (${String(r.username ?? '?')})`, status: String(r.status ?? 'open'), createdAt: when(r.created_at) });
    byAd.set(num(r.ad_id), list);
  }
  const adById = new Map(ads.map((r) => [num(r.id), r]));
  const out: ModerationAd[] = [];
  for (const id of ids) {
    const r = adById.get(id);
    if (!r) continue; // Anzeige bereits durch die 60-Tage-Frist gelöscht
    const category = String(r.category ?? DEFAULT_CATEGORY);
    const cat: LifeinvaderCategory = isLifeinvaderCategory(category) ? category : DEFAULT_CATEGORY;
    const list = byAd.get(id) ?? [];
    out.push({
      id,
      text: String(r.text ?? ''),
      category: cat,
      categoryLabel: LIFEINVADER_CATEGORIES[cat],
      status: String(r.status ?? 'active'),
      author: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim() || '?',
      account: String(r.username ?? '?'),
      phone: num(r.phone_number),
      createdAt: when(r.time),
      expiresAt: when(r.expires_at),
      expired: num(r.expired) === 1,
      moderationReason: String(r.moderation_reason ?? ''),
      openReports: list.filter((x) => x.status === 'open').length,
      reports: list,
    });
  }
  return out;
}

/** Text fürs Admin-Log: „… hat <Text> (Grund)“ */
const ACTION_LOG: Record<ModerationAction, (ad: string) => string> = {
  hide: (ad) => `die ${ad} ausgeblendet`,
  delete: (ad) => `die ${ad} gelöscht`,
  dismiss: (ad) => `die Meldungen zur ${ad} verworfen`,
  restore: (ad) => `die ${ad} wieder eingeblendet`,
};
const NEW_STATUS: Record<ModerationAction, string | null> = { hide: 'hidden', delete: 'deleted', dismiss: null, restore: 'active' };

/** Moderationsaktion mit Grund (Recht welt.lifeinvaderModerate); Fehlertext oder Erfolgsmeldung */
export async function moderateNews(p: IvPlayer, c: Character, adId: number, action: ModerationAction, reasonIn: string): Promise<{ error: string } | { ok: string }> {
  if (!can(p, R.lifeinvaderModerate)) return { error: 'Keine Berechtigung' };
  const reason = cleanText(reasonIn, LIFEINVADER_LIMITS.moderationReasonMax);
  if (reason.length < 3) return { error: 'Bitte einen Grund angeben.' };
  const [ad] = await db().query(
    'SELECT `id`, `accID`, `charID`, `text`, `time`, `category`, `phone_number`, `expires_at`, `status`, (`expires_at` IS NOT NULL AND `expires_at` > NOW()) AS `live` FROM `log_lifeinvader` WHERE `id` = ? LIMIT 1',
    [adId],
  );
  if (!ad) return { error: 'Anzeige nicht gefunden.' };
  const status = String(ad.status ?? 'active');
  const changed = await db().transaction(async (tx) => {
    switch (action) {
      case 'hide':
      case 'delete': {
        const from = action === 'hide' ? "`status` = 'active'" : "`status` IN ('active', 'hidden')";
        const res = await tx.execute(
          `UPDATE \`log_lifeinvader\` SET \`status\` = ?, \`moderated_by\` = ?, \`moderated_at\` = NOW(), \`moderation_reason\` = ? WHERE \`id\` = ? AND ${from}`,
          [action === 'hide' ? 'hidden' : 'deleted', c.accountId, reason, adId],
        );
        if (res.affectedRows === 0) return false;
        await tx.execute("UPDATE `lifeinvader_reports` SET `status` = 'resolved', `resolved_by` = ?, `resolved_at` = NOW() WHERE `ad_id` = ? AND `status` = 'open'", [c.accountId, adId]);
        return true;
      }
      case 'dismiss': {
        const res = await tx.execute("UPDATE `lifeinvader_reports` SET `status` = 'dismissed', `resolved_by` = ?, `resolved_at` = NOW() WHERE `ad_id` = ? AND `status` = 'open'", [c.accountId, adId]);
        return res.affectedRows > 0;
      }
      case 'restore': {
        const res = await tx.execute(
          "UPDATE `log_lifeinvader` SET `status` = 'active', `moderated_by` = ?, `moderated_at` = NOW(), `moderation_reason` = ? WHERE `id` = ? AND `status` = 'hidden' AND `expires_at` > NOW()",
          [c.accountId, reason, adId],
        );
        return res.affectedRows > 0;
      }
    }
  });
  if (!changed) {
    if (action === 'dismiss') return { error: 'Keine offenen Meldungen zu dieser Anzeige.' };
    if (action === 'restore') return { error: num(ad.live) === 1 ? 'Die Anzeige ist nicht ausgeblendet.' : 'Die Anzeige ist bereits abgelaufen.' };
    return { error: status === 'deleted' ? 'Die Anzeige ist bereits gelöscht.' : 'Die Anzeige wurde inzwischen bearbeitet.' };
  }
  if (action === 'hide' || action === 'delete') removeNews(adId);
  if (action === 'restore') publishAd(entryFromRow(ad));
  const text = String(ad.text ?? '').slice(0, 120);
  logAdmin(p, 'Lifeinvader', `${fullName(c)}(${p.accountName ?? ''}) hat ${ACTION_LOG[action](`Lifeinvader-Anzeige #${adId} „${text}“`)}. Grund: ${reason}`, false, {
    targetAccount: num(ad.accID) || null,
    before: { status },
    after: { status: NEW_STATUS[action] ?? status },
  });
  if (action === 'hide' || action === 'delete') {
    const owner = characters.get(num(ad.accID));
    if (owner && owner.characterId === num(ad.charID)) notify(owner.player, 'orange', 'Lifeinvader', `Deine Anzeige #${adId} wurde vom Team entfernt. Grund: ${reason}`, 20);
  }
  const okText: Record<ModerationAction, string> = {
    hide: `Anzeige #${adId} ausgeblendet.`,
    delete: `Anzeige #${adId} gelöscht.`,
    dismiss: `Meldungen zu Anzeige #${adId} verworfen.`,
    restore: `Anzeige #${adId} wieder eingeblendet.`,
  };
  return { ok: okText[action] };
}

/* ---------- Aufräumen ---------- */

/**
 * CheckEntry.deleteOldLifeinvader – nur nach erfolgreichem Backup aufrufen. 13.12.2026: zusätzlich Meldungen zu nicht
 * mehr vorhandenen Anzeigen und abgelaufene Anzeigen im Speicher.
 */
export async function deleteOldLifeinvaderLogs(): Promise<void> {
  const r = await db().execute('DELETE FROM log_lifeinvader WHERE time < (NOW() - INTERVAL 86400 MINUTE)');
  log.info(`Alte Lifeinvader Logs gelöscht! (${r.affectedRows})`);
  const reports = await db().execute(
    'DELETE r FROM `lifeinvader_reports` r LEFT JOIN `log_lifeinvader` l ON l.`id` = r.`ad_id` WHERE l.`id` IS NULL AND r.`created_at` < (NOW() - INTERVAL 1 DAY)',
  );
  if (reports.affectedRows > 0) log.info(`Lifeinvader-Meldungen ohne Anzeige gelöscht (${reports.affectedRows})`);
  pruneExpiredNews();
}

export function registerLifeinvader(): void {
  onPressE('lifeinvader', (p) => pressELifeinvader(p));
  afterStartupBackup('Lifeinvader-Logs', deleteOldLifeinvaderLogs);
  onClient('lifeinvader_sendText', [arg.str(1000), arg.optional(arg.str(16), DEFAULT_CATEGORY)] as const, async (p, text, category) => {
    const c = characterOf(p);
    // Audit 12.12.2026: nur am Lifeinvader-Schalter (das Fenster öffnet nur dort – serverseitig vorher ungeprüft)
    if (!c || d3(p.position, LIFEINVADER_POS) > 5 || text.trim() === '') return;
    await sendNews(p, c, text, category);
  });
  // Handy: Liste mit Kategorie-Filter ('' = alle) und Kategorien; Antwort wie smartphone_requestNews
  onClient('lifeinvader_requestNews', [arg.optional(arg.str(16), '')] as const, async (p, category) => {
    const c = characterOf(p);
    if (!c) return;
    const cat = category === '' || isLifeinvaderCategory(category) ? category : '';
    p.triggerEvent('smartphone_setNewsData', JSON.stringify({ categories: categoryList(), category: cat, news: newsList(cat) }));
  });
  onClient('lifeinvader_report', [arg.int(0, 4_294_967_295), arg.str(500)] as const, async (p, adId, reason) => {
    const c = characterOf(p);
    if (!c) return;
    let error: string | null;
    try {
      error = await reportNews(c, adId, reason);
    } catch (e) {
      log.error(`Meldung zu Anzeige #${adId} fehlgeschlagen`, e);
      error = 'Die Meldung konnte nicht gespeichert werden.';
    }
    if (error) notify(p, 'red', 'Lifeinvader', error);
    else notify(p, 'green', 'Lifeinvader', 'Danke! Deine Meldung wurde an das Team weitergegeben.');
  });
  hooks.playerLeaving.add('lifeinvader-reports', (p) => {
    if (p.accountId !== null) reportTimes.delete(p.accountId);
  });
  command('/remnews', ({ p, words }) => {
    const id = Number(words[1]);
    if (!Number.isInteger(id)) return;
    if (!can(p, R.remnews)) return;
    if (!removeNews(id)) return;
    notify(p, 'green', 'Lifeinvader', 'Nachricht gelöscht!', 15);
    // 13.12.2026: auch in der Datenbank zurückziehen (sonst nach dem Neustart wieder sichtbar) und protokollieren
    db()
      .execute("UPDATE `log_lifeinvader` SET `status` = 'deleted', `moderated_by` = ?, `moderated_at` = NOW(), `moderation_reason` = '/remnews' WHERE `id` = ? AND `status` IN ('active', 'hidden')", [
        p.accountId ?? null,
        id,
      ])
      .catch((e) => log.error(`/remnews #${id}: Datenbank nicht aktualisiert`, e));
    logAdmin(p, 'Lifeinvader', `${p.accountName ?? '?'} hat die Lifeinvader-Anzeige #${id} mit /remnews gelöscht.`, false);
  });
}
