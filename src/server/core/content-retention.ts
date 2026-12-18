import { lastBackupTime } from './backup';
import { db, type Queryable, type SqlParam } from './db';
import { createLogger } from './logger';
import { defineSetting } from './server-settings';

/**
 * PRIVACY 18.12.2026 (Betreiber: „Ja, mach das“ – Lücken aus der Daten-Inventur für die Datenschutzerklärung schließen):
 * Aufbewahrungsfristen für Inhalte, die bisher nie gelöscht wurden. Läuft im selben täglichen 05:00-Lauf wie die
 * Log-Aufbewahrung (core/log-retention.ts) und mit derselben Bedingung: nur mit einer Sicherung jünger als 24 h.
 *
 * - Handy-Chats: Nachrichten (`character_chats_msg`, `phone_group_msg`) älter als N Tage; danach leere, alte
 *   Zweier-Chats (`character_chats`). Gruppen und Kontakte bleiben (Spielstand, nicht Kommunikation).
 * - IslaPic: Beiträge/Kommentare, die der Nutzer oder das Team gelöscht hat, werden nach N Tagen endgültig entfernt
 *   (vorher nur als gelöscht markiert – Nachweis bei Meldungen). Likes/Kommentare der Beiträge gehen mit; das Foto
 *   räumt danach der Upload-Aufräumer ab (kein Beitrag verwendet es mehr).
 * - Anzeigen: Marktplatz- und Weazel-Anzeigen, die abgelaufen oder gelöscht sind, nach N Tagen.
 * - Support-Tickets: erledigte Tickets samt Nachrichten und Kontext nach N Tagen.
 * 0 Tage = nie löschen. Gelöscht wird in Stapeln, fehlende Tabellen werden übersprungen.
 */
const log = createLogger('content-retention');
const CATEGORY = 'Datenschutz';

export const PRIVACY = {
  chatDays: defineSetting({ key: 'privacy.chatDays', label: 'Handy-Nachrichten (Chats, Gruppen) aufbewahren (Tage, 0 = nie löschen)', category: CATEGORY, type: 'int', default: 180, min: 0, max: 3650 }),
  socialDeletedDays: defineSetting({ key: 'privacy.socialDeletedDays', label: 'Gelöschte IslaPic-Beiträge/-Kommentare endgültig entfernen nach (Tagen, 0 = nie)', category: CATEGORY, type: 'int', default: 30, min: 0, max: 3650 }),
  adsDays: defineSetting({ key: 'privacy.adsDays', label: 'Abgelaufene/gelöschte Anzeigen (Marktplatz, Weazel) entfernen nach (Tagen, 0 = nie)', category: CATEGORY, type: 'int', default: 30, min: 0, max: 3650 }),
  ticketDays: defineSetting({ key: 'privacy.ticketDays', label: 'Erledigte Support-Tickets aufbewahren (Tage, 0 = nie löschen)', category: CATEGORY, type: 'int', default: 365, min: 0, max: 3650 }),
};

export const CONTENT_BATCH = 2000;
const MAX_BATCHES = 500;
const DAY_MS = 86_400_000;

export interface ContentStep {
  name: string;
  days: number;
  rows: number;
}
export interface ContentReport {
  skippedReason?: string;
  steps: ContentStep[];
  missing: string[];
  failed: string[];
}

const isMissingTable = (e: unknown): boolean => String((e as { code?: unknown })?.code) === 'ER_NO_SUCH_TABLE';
const ph = (n: number) => Array.from({ length: n }, () => '?').join(', ');

/** DELETE … LIMIT in Stapeln, bis weniger als ein Stapel betroffen ist */
async function batched(q: Queryable, sql: string, params: SqlParam[]): Promise<number> {
  let total = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const r = await q.execute(`${sql} LIMIT ${CONTENT_BATCH}`, params);
    total += r.affectedRows;
    if (r.affectedRows < CONTENT_BATCH) break;
  }
  return total;
}

/** Eltern-Zeilen nach IDs: erst Kinder (je Tabelle/Spalte), dann die Eltern – stapelweise */
async function byIds(q: Queryable, selectSql: string, params: SqlParam[], children: readonly [table: string, column: string][], parent: [table: string, column: string]): Promise<number> {
  let total = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const rows = await q.query<{ id: number }>(`${selectSql} LIMIT ${CONTENT_BATCH}`, params);
    if (!rows.length) break;
    const ids = rows.map((r) => Number(r.id));
    for (const [table, column] of children) {
      try {
        await q.execute(`DELETE FROM \`${table}\` WHERE \`${column}\` IN (${ph(ids.length)})`, ids);
      } catch (e) {
        if (!isMissingTable(e)) throw e;
      }
    }
    const r = await q.execute(`DELETE FROM \`${parent[0]}\` WHERE \`${parent[1]}\` IN (${ph(ids.length)})`, ids);
    total += r.affectedRows;
    if (rows.length < CONTENT_BATCH) break;
  }
  return total;
}

type Step = { name: string; days: () => number; run: (q: Queryable, days: number) => Promise<number> };

export const CONTENT_STEPS: readonly Step[] = [
  {
    name: 'character_chats_msg',
    days: () => PRIVACY.chatDays.get(),
    run: (q, d) => batched(q, 'DELETE FROM `character_chats_msg` WHERE `time` < (NOW() - INTERVAL ? DAY)', [d]),
  },
  {
    name: 'character_chats (leer)',
    days: () => PRIVACY.chatDays.get(),
    run: (q, d) =>
      batched(q, 'DELETE FROM `character_chats` WHERE `lastChatMsg` < (NOW() - INTERVAL ? DAY) AND NOT EXISTS (SELECT 1 FROM `character_chats_msg` m WHERE m.`chatID` = `character_chats`.`chatID`)', [d]),
  },
  {
    name: 'phone_group_msg',
    days: () => PRIVACY.chatDays.get(),
    run: (q, d) => batched(q, 'DELETE FROM `phone_group_msg` WHERE `time` < (NOW() - INTERVAL ? DAY)', [d]),
  },
  {
    name: 'social_posts (gelöscht)',
    days: () => PRIVACY.socialDeletedDays.get(),
    run: (q, d) =>
      byIds(q, 'SELECT `id` FROM `social_posts` WHERE `deleted_at` IS NOT NULL AND `deleted_at` < (NOW() - INTERVAL ? DAY)', [d], [['social_comments', 'post_id'], ['social_likes', 'post_id']], ['social_posts', 'id']),
  },
  {
    name: 'social_comments (gelöscht)',
    days: () => PRIVACY.socialDeletedDays.get(),
    run: (q, d) => batched(q, 'DELETE FROM `social_comments` WHERE `deleted_at` IS NOT NULL AND `deleted_at` < (NOW() - INTERVAL ? DAY)', [d]),
  },
  {
    name: 'market_ads',
    days: () => PRIVACY.adsDays.get(),
    run: (q, d) =>
      batched(q, "DELETE FROM `market_ads` WHERE (`status` <> 'active' OR `expires_at` < NOW()) AND COALESCE(`deleted_at`, `expires_at`) < (NOW() - INTERVAL ? DAY)", [d]),
  },
  {
    name: 'news_ads',
    days: () => PRIVACY.adsDays.get(),
    run: (q, d) =>
      batched(q, "DELETE FROM `news_ads` WHERE (`status` <> 'active' OR `expires_at` < NOW()) AND COALESCE(`moderated_at`, `expires_at`) < (NOW() - INTERVAL ? DAY)", [d]),
  },
  {
    name: 'support_tickets (erledigt)',
    days: () => PRIVACY.ticketDays.get(),
    run: (q, d) =>
      byIds(
        q,
        "SELECT `id` FROM `support_tickets` WHERE `status` = 'done' AND COALESCE(`closed_at`, `updated_at`) < (NOW() - INTERVAL ? DAY)",
        [d],
        [['support_ticket_messages', 'ticket_id'], ['support_ticket_context', 'ticket_id']],
        ['support_tickets', 'id'],
      ),
  },
];

export interface ContentOptions {
  backupAt?: () => Promise<Date | null>;
  now?: Date;
}

/** Ein Lauf über alle Inhalts-Fristen (0 Tage = Schritt aus) */
export async function runContentRetention(q: Queryable = db(), opts: ContentOptions = {}): Promise<ContentReport> {
  const report: ContentReport = { steps: [], missing: [], failed: [] };
  const now = opts.now ?? new Date();
  const backupAt = await (opts.backupAt ?? lastBackupTime)().catch(() => null);
  if (!backupAt || now.getTime() - backupAt.getTime() > DAY_MS) {
    report.skippedReason = backupAt ? `letzte Sicherung zu alt (${backupAt.toLocaleString('de-DE')})` : 'keine Sicherung gefunden';
    log.warn(`Inhalte aufräumen übersprungen: ${report.skippedReason}`);
    return report;
  }
  for (const step of CONTENT_STEPS) {
    const days = step.days();
    if (days <= 0) continue;
    try {
      report.steps.push({ name: step.name, days, rows: await step.run(q, days) });
    } catch (e) {
      if (isMissingTable(e)) report.missing.push(step.name);
      else {
        log.error(`${step.name} konnte nicht aufgeräumt werden`, e);
        report.failed.push(step.name);
      }
    }
  }
  const done = report.steps.filter((s) => s.rows > 0).map((s) => `${s.name} ${s.rows} (>${s.days} T)`);
  log.info(`Inhalte aufräumen: ${done.length ? done.join(', ') : 'nichts zu löschen'}.`);
  return report;
}
