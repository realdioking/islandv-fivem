import { characterOf } from '../character/character';
import { command } from '../chat/registry';
import { loadConfig } from '../core/config';
import { db, type Queryable, type SqlParam } from '../core/db';
import { sendWebhookEmbeds, type DiscordEmbed } from '../core/discord';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { every, stop } from '../core/timers';
import { formatGermanDateTime, parseDbDate, toDbDateTime } from '../../shared/datetime';
import { arg } from '../../shared/validation';
import { ERROR_LIMITS, errorFingerprint, parseErrorReport, type ErrorEntry, type ErrorReport, type ErrorSource } from '../../shared/error-telemetry';

/**
 * OPS 1 – Fehlertelemetrie Client/Oberfläche (Betreiberwunsch 13.12.2026, docs/specs/OPS-betrieb.md).
 *
 * - Event `ops_clientErrors` (JSON, höchstens ERROR_LIMITS.payload Zeichen, auch vor dem Login – Fehler im
 *   Login-Fenster sind wichtig): je Spieler höchstens eine Meldung je `ops.errorReportMinSeconds`, Inhalt wird erneut
 *   bereinigt (Tokens/Passwörter/Webhooks), Account und Charakter kommen vom Server, nie vom Client.
 * - Gleiche Fehler (Fingerabdruck aus Quelle, vereinheitlichter Meldung, oberster Stack-Zeile) werden zusammengefasst:
 *   Zähler je Stunde im Speicher (72 h), betroffene Accounts, letzte Fehler je Account (für den Support-Kontext).
 * - Konsole über den eigenen Logger `client-errors` (Warnung bei neuer Fehlerart, sonst nur Debug – bewusst kein
 *   console.error, damit die Server-Fehlerzählung des Monitorings nicht durch Client-Fehler steigt).
 * - Tabelle `log_client_error` (V066): je Fehlerart und Stunde eine Zeile mit Zähler; gesammelt alle 60 s geschrieben
 *   (ein INSERT … ON DUPLICATE KEY UPDATE je Stapel), abschaltbar (`ops.errorDb`). Aufbewahrung über core/log-retention.
 * - Discord: je Fehlerart höchstens einmal je `ops.errorAlertHours`, insgesamt höchstens `ops.errorAlertsPerHour`;
 *   gesammelt (≤ 10 Embeds je Nachricht). URL nur aus Convars: islandv_webhook_errors, sonst islandv_webhook_monitoring,
 *   sonst islandv_webhook_admin.
 * - /fehler [Stunden] zeigt die häufigsten Fehler (Standard 24 h), /fehler info <Kennung> Details (Recht betrieb.clientErrors).
 */
const log = createLogger('client-errors');

export const HOUR_MS = 3_600_000;
/** so viele Stunden hält der Speicher die Stundenzähler */
export const MEMORY_HOURS = 72;
/** höchstens so viele Fehlerarten im Speicher (älteste zuletzt gesehene fliegt raus) */
export const MAX_FINGERPRINTS = 1_000;
/** betroffene Accounts je Fehlerart (nur Anzahl wird angezeigt) */
export const MAX_ACCOUNTS_PER_ERROR = 200;
/** letzte Fehler je Account (Support-Kontext) */
export const RECENT_PER_ACCOUNT = 5;
export const MAX_RECENT_ACCOUNTS = 2_000;
export const FLUSH_MS = 60_000;
export const ALERT_FLUSH_MS = 10_000;
/** Zeilen je INSERT-Stapel */
export const DB_BATCH = 50;

const CATEGORY = 'Betrieb';
const S_MIN_INTERVAL = defineSetting({ key: 'ops.errorReportMinSeconds', label: 'Fehlermeldungen: Mindestabstand je Spieler (Sekunden)', category: CATEGORY, hint: 'Der Client bündelt alle 10 s; schnellere Meldungen werden verworfen', type: 'int', default: 8, min: 2, max: 600 });
const S_ALERT_HOURS = defineSetting({ key: 'ops.errorAlertHours', label: 'Fehlermeldungen: Discord je Fehlerart höchstens alle (Stunden)', category: CATEGORY, type: 'int', default: 24, min: 1, max: 168 });
const S_ALERTS_PER_HOUR = defineSetting({ key: 'ops.errorAlertsPerHour', label: 'Fehlermeldungen: Discord höchstens (Meldungen je Stunde)', category: CATEGORY, type: 'int', default: 20, min: 1, max: 500 });
const S_ALERTS = defineSetting({ key: 'ops.errorAlerts', label: 'Fehlermeldungen: neue Fehlerarten an Discord senden', category: CATEGORY, type: 'bool', default: true });
const S_DB = defineSetting({ key: 'ops.errorDb', label: 'Fehlermeldungen: in Tabelle log_client_error speichern', category: CATEGORY, type: 'bool', default: true });

export const OPS_ERROR_RIGHTS = defineRights('Betrieb', {
  clientErrors: { label: '/fehler – häufigste Client-/Oberflächen-Fehler', minRank: 6 },
});

export interface Reporter {
  playerId: number;
  accountId: number | null;
  accountName: string;
  characterId: number | null;
  characterName: string;
}

export interface ErrorStoreSettings {
  minIntervalMs: number;
  alertCooldownMs: number;
  alertsPerHour: number;
  alerts: boolean;
}

export interface ErrorStoreDeps {
  now(): number;
  settings(): ErrorStoreSettings;
  alert(embed: DiscordEmbed): void;
  logWarn(msg: string): void;
  logDebug(msg: string): void;
}

export interface ErrorAggregate {
  fingerprint: string;
  source: ErrorSource;
  origin: string;
  message: string;
  stack: string;
  window: string;
  version: string;
  total: number;
  /** Stundenindex (floor(ms / HOUR_MS)) → Anzahl */
  hours: Map<number, number>;
  accounts: Set<number>;
  firstSeen: number;
  lastSeen: number;
  lastReporter: string;
  lastAlertAt: number | null;
}

/** Ausstehender Zähler für die Tabelle (je Fehlerart und Stunde) */
export interface PendingRow {
  fingerprint: string;
  hour: number;
  source: ErrorSource;
  origin: string;
  message: string;
  stack: string;
  window: string;
  version: string;
  count: number;
  lastSeen: number;
  accountId: number | null;
  characterId: number | null;
}

export interface RecentError {
  at: number;
  source: ErrorSource;
  origin: string;
  message: string;
  window: string;
  count: number;
}

export interface TopError {
  id: string;
  source: ErrorSource;
  origin: string;
  message: string;
  window: string;
  count: number;
  accounts: number | null;
  lastSeen: string;
}

export type AcceptResult = 'ok' | 'rateLimited' | 'empty';

const shortId = (fp: string) => fp.slice(0, 8);
const reporterLabel = (r: Reporter) =>
  r.accountId === null ? `nicht eingeloggt (Spieler ${r.playerId})` : `${r.characterName || '–'} (${r.accountName || '?'}, Account #${r.accountId}${r.characterId !== null ? `, Charakter #${r.characterId}` : ''})`;

export class ClientErrorStore {
  private readonly aggregates = new Map<string, ErrorAggregate>();
  private readonly pending = new Map<string, PendingRow>();
  private readonly lastReport = new Map<number, number>();
  private readonly recent = new Map<number, RecentError[]>();
  private alertWindow = { hour: -1, sent: 0 };
  /** verworfene Meldungen (Ratenlimit) seit dem letzten Abholen – nur für die Konsole */
  private rateLimited = 0;

  constructor(private readonly deps: ErrorStoreDeps) {}

  accept(r: Reporter, report: ErrorReport): AcceptResult {
    const now = this.deps.now();
    const s = this.deps.settings();
    const last = this.lastReport.get(r.playerId);
    if (last !== undefined && now - last < s.minIntervalMs) {
      this.rateLimited++;
      return 'rateLimited';
    }
    this.lastReport.set(r.playerId, now);
    if (report.entries.length === 0 && report.dropped === 0) return 'empty';
    const hour = Math.floor(now / HOUR_MS);
    for (const e of report.entries) this.add(r, report.version, e, now, hour, s);
    if (report.dropped > 0) this.deps.logDebug(`${report.dropped} weitere Fehler von ${reporterLabel(r)} wegen vollem Client-Puffer nicht einzeln gemeldet`);
    return 'ok';
  }

  private add(r: Reporter, version: string, e: ErrorEntry, now: number, hour: number, s: ErrorStoreSettings): void {
    const fp = errorFingerprint(e.source, e.message, e.stack);
    let agg = this.aggregates.get(fp);
    const isNew = !agg;
    if (!agg) {
      this.evictIfFull();
      agg = { fingerprint: fp, source: e.source, origin: e.origin, message: e.message, stack: e.stack, window: e.window, version, total: 0, hours: new Map(), accounts: new Set(), firstSeen: now, lastSeen: now, lastReporter: '', lastAlertAt: null };
      this.aggregates.set(fp, agg);
    }
    agg.total += e.count;
    agg.hours.set(hour, (agg.hours.get(hour) ?? 0) + e.count);
    for (const h of agg.hours.keys()) if (h <= hour - MEMORY_HOURS) agg.hours.delete(h);
    agg.lastSeen = now;
    agg.window = e.window || agg.window;
    agg.origin = e.origin || agg.origin;
    agg.version = version || agg.version;
    agg.lastReporter = reporterLabel(r);
    if (r.accountId !== null && agg.accounts.size < MAX_ACCOUNTS_PER_ERROR) agg.accounts.add(r.accountId);

    const key = `${fp}|${hour}`;
    const row = this.pending.get(key);
    if (row) {
      row.count += e.count;
      row.lastSeen = now;
      row.accountId = r.accountId;
      row.characterId = r.characterId;
      row.window = e.window || row.window;
      row.version = version || row.version;
    } else {
      this.pending.set(key, { fingerprint: fp, hour, source: e.source, origin: e.origin, message: e.message, stack: e.stack, window: e.window, version, count: e.count, lastSeen: now, accountId: r.accountId, characterId: r.characterId });
    }

    if (r.accountId !== null) {
      const list = this.recent.get(r.accountId) ?? [];
      this.recent.delete(r.accountId);
      const same = list.find((x) => x.message === e.message && x.source === e.source);
      if (same) {
        same.count += e.count;
        same.at = now;
        same.window = e.window || same.window;
      } else list.unshift({ at: now, source: e.source, origin: e.origin, message: e.message, window: e.window, count: e.count });
      list.sort((a, b) => b.at - a.at);
      this.recent.set(r.accountId, list.slice(0, RECENT_PER_ACCOUNT));
      if (this.recent.size > MAX_RECENT_ACCOUNTS) this.recent.delete(this.recent.keys().next().value as number);
    }

    if (isNew) this.deps.logWarn(`Neue Fehlerart ${shortId(fp)} (${e.source}${e.window ? `, Fenster ${e.window}` : ''}): ${e.message} – ${agg.lastReporter}`);
    else this.deps.logDebug(`Fehler ${shortId(fp)} +${e.count} (gesamt ${agg.total})`);
    this.maybeAlert(agg, now, s);
  }

  private evictIfFull(): void {
    if (this.aggregates.size < MAX_FINGERPRINTS) return;
    let oldest: ErrorAggregate | null = null;
    for (const a of this.aggregates.values()) if (!oldest || a.lastSeen < oldest.lastSeen) oldest = a;
    if (oldest) this.aggregates.delete(oldest.fingerprint);
  }

  private maybeAlert(agg: ErrorAggregate, now: number, s: ErrorStoreSettings): void {
    if (!s.alerts) return;
    if (agg.lastAlertAt !== null && now - agg.lastAlertAt < s.alertCooldownMs) return;
    const hour = Math.floor(now / HOUR_MS);
    if (this.alertWindow.hour !== hour) this.alertWindow = { hour, sent: 0 };
    if (this.alertWindow.sent >= s.alertsPerHour) return;
    this.alertWindow.sent++;
    agg.lastAlertAt = now;
    const stack = agg.stack ? `\n\`\`\`\n${agg.stack.slice(0, 900).replace(/```/g, "'''")}\n\`\`\`` : '';
    this.deps.alert({
      title: `${agg.source === 'nui' ? 'Oberflächen' : 'Client'}-Fehler ${shortId(agg.fingerprint)}`,
      description:
        `**${agg.message}**\nHerkunft: ${agg.origin || '–'} · Fenster: ${agg.window || '–'} · Version: ${agg.version || '–'}\n` +
        `Bisher ${agg.total}× (${agg.accounts.size} Account(s)) · zuletzt: ${agg.lastReporter}${stack}`,
      color: agg.source === 'nui' ? '15105570' : '15158332',
    });
  }

  /** Ausstehende Tabellenzeilen entnehmen */
  takePending(): PendingRow[] {
    const rows = [...this.pending.values()];
    this.pending.clear();
    return rows;
  }

  /** Bei Schreibfehler zurücklegen (Zähler bleiben erhalten), höchstens so viele wie Fehlerarten erlaubt */
  restorePending(rows: readonly PendingRow[]): void {
    for (const r of rows) {
      const key = `${r.fingerprint}|${r.hour}`;
      const cur = this.pending.get(key);
      if (cur) cur.count += r.count;
      else if (this.pending.size < MAX_FINGERPRINTS * 2) this.pending.set(key, { ...r });
    }
  }

  takeRateLimited(): number {
    const n = this.rateLimited;
    this.rateLimited = 0;
    return n;
  }

  forgetPlayer(playerId: number): void {
    this.lastReport.delete(playerId);
  }

  recentOf(accountId: number): readonly RecentError[] {
    return this.recent.get(accountId) ?? [];
  }

  /** Häufigste Fehler der letzten `hours` Stunden aus dem Speicher (seit Serverstart) */
  top(hours: number, limit: number): TopError[] {
    const from = Math.floor(this.deps.now() / HOUR_MS) - hours + 1;
    const list: TopError[] = [];
    for (const a of this.aggregates.values()) {
      let count = 0;
      for (const [h, n] of a.hours) if (h >= from) count += n;
      if (count > 0)
        list.push({ id: shortId(a.fingerprint), source: a.source, origin: a.origin, message: a.message, window: a.window, count, accounts: a.accounts.size, lastSeen: formatGermanDateTime(new Date(a.lastSeen)) });
    }
    return list.sort((x, y) => y.count - x.count).slice(0, limit);
  }

  /** Fehlerart über die angezeigte Kennung (Anfang des Fingerabdrucks) */
  find(id: string): ErrorAggregate | undefined {
    const needle = id.toLowerCase();
    if (needle.length < 4) return undefined;
    for (const a of this.aggregates.values()) if (a.fingerprint.startsWith(needle)) return a;
    return undefined;
  }
}

/* ---------- Datenbank (log_client_error, V066) ---------- */

const COLUMNS = '`fingerprint`, `hour`, `source`, `origin`, `message`, `stack`, `window_name`, `version`, `count`, `last_seen`, `last_account_id`, `last_character_id`';

/** Stapelweise schreiben; Zähler werden addiert */
export async function writePending(q: Queryable, rows: readonly PendingRow[]): Promise<void> {
  for (let i = 0; i < rows.length; i += DB_BATCH) {
    const batch = rows.slice(i, i + DB_BATCH);
    const params: SqlParam[] = [];
    for (const r of batch) {
      params.push(r.fingerprint, toDbDateTime(new Date(r.hour * HOUR_MS)), r.source, r.origin, r.message, r.stack, r.window, r.version, r.count, toDbDateTime(new Date(r.lastSeen)), r.accountId, r.characterId);
    }
    await q.execute(
      `INSERT INTO \`log_client_error\` (${COLUMNS}) VALUES ${batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}
       ON DUPLICATE KEY UPDATE \`count\` = \`count\` + VALUES(\`count\`), \`last_seen\` = GREATEST(\`last_seen\`, VALUES(\`last_seen\`)),
       \`last_account_id\` = VALUES(\`last_account_id\`), \`last_character_id\` = VALUES(\`last_character_id\`), \`window_name\` = VALUES(\`window_name\`), \`version\` = VALUES(\`version\`)`,
      params,
    );
  }
}

/** Häufigste Fehler aus der Tabelle (stundengenau, über Neustarts hinweg) */
export async function topFromDb(q: Queryable, hours: number, limit: number, now = Date.now()): Promise<TopError[]> {
  const from = toDbDateTime(new Date((Math.floor(now / HOUR_MS) - hours + 1) * HOUR_MS));
  const rows = await q.query(
    'SELECT `fingerprint`, MAX(`source`) AS `source`, MAX(`origin`) AS `origin`, MAX(`message`) AS `message`, MAX(`window_name`) AS `window_name`, SUM(`count`) AS `total`, MAX(`last_seen`) AS `last` ' +
      'FROM `log_client_error` WHERE `hour` >= ? GROUP BY `fingerprint` ORDER BY `total` DESC LIMIT ?',
    [from, limit],
  );
  return rows.map((r) => {
    const d = parseDbDate(r.last);
    return {
      id: shortId(String(r.fingerprint ?? '')),
      source: String(r.source) === 'nui' ? 'nui' : 'client',
      origin: String(r.origin ?? ''),
      message: String(r.message ?? ''),
      window: String(r.window_name ?? ''),
      count: Number(r.total) || 0,
      accounts: null,
      lastSeen: d ? formatGermanDateTime(d) : '',
    };
  });
}

/* ---------- Verdrahtung ---------- */

let store: ClientErrorStore | null = null;
const alertQueue: DiscordEmbed[] = [];
let alertTimer: ReturnType<typeof setTimeout> | null = null;

function webhookUrl(): string {
  // nur aus Convars (secrets.cfg) – nie im Code oder Log
  return GetConvar('islandv_webhook_errors', '') || GetConvar('islandv_webhook_monitoring', '') || loadConfig().webhooks.admin;
}

function queueAlert(embed: DiscordEmbed): void {
  alertQueue.push(embed);
  if (alertQueue.length > 50) alertQueue.splice(0, alertQueue.length - 50);
  alertTimer ??= setTimeout(() => {
    alertTimer = null;
    const url = webhookUrl();
    while (alertQueue.length) sendWebhookEmbeds(url, 'Fehlermeldungen', alertQueue.splice(0, 10));
  }, ALERT_FLUSH_MS);
}

export function realStoreDeps(): ErrorStoreDeps {
  return {
    now: () => Date.now(),
    settings: () => ({ minIntervalMs: S_MIN_INTERVAL.get() * 1000, alertCooldownMs: S_ALERT_HOURS.get() * HOUR_MS, alertsPerHour: S_ALERTS_PER_HOUR.get(), alerts: S_ALERTS.get() }),
    alert: queueAlert,
    logWarn: (m) => log.warn(m),
    logDebug: (m) => log.debug(m),
  };
}

/** Aktueller Speicher (für den Support-Kontext); null vor dem Start */
export const clientErrorStore = (): ClientErrorStore | null => store;

export function reporterOf(p: IvPlayer): Reporter {
  const c = characterOf(p);
  return {
    playerId: p.id,
    accountId: p.accountId,
    accountName: p.accountName ?? '',
    characterId: c ? c.characterId : null,
    characterName: c ? `${c.firstname} ${c.lastname}` : '',
  };
}

export async function flushClientErrors(q: Queryable | null = null): Promise<void> {
  const s = store;
  if (!s) return;
  const limited = s.takeRateLimited();
  if (limited > 0) log.debug(`${limited} Fehlermeldung(en) wegen Ratenlimit verworfen`);
  const rows = s.takePending();
  if (!rows.length || !S_DB.get()) return;
  try {
    await writePending(q ?? db(), rows);
  } catch (e) {
    s.restorePending(rows);
    log.warn(`Fehlerzähler konnten nicht gespeichert werden (${rows.length} Zeilen, nächster Versuch in ${FLUSH_MS / 1000} s): ${e instanceof Error ? e.message : String(e)}`);
  }
}

const sourceLabel = (s: ErrorSource) => (s === 'nui' ? 'UI' : 'Client');

async function showTop(p: IvPlayer, hours: number): Promise<void> {
  const s = store;
  if (!s) return notify(p, 'red', 'Fehler', 'Die Fehlertelemetrie ist nicht gestartet.');
  await flushClientErrors();
  let list: TopError[];
  let origin: string;
  try {
    if (!S_DB.get()) throw new Error('aus');
    list = await topFromDb(db(), hours, 8);
    origin = 'Datenbank';
  } catch {
    list = s.top(hours, 8);
    origin = 'Speicher seit Serverstart';
  }
  if (!list.length) return notify(p, 'green', 'Fehler', `Keine Client-/UI-Fehler in den letzten ${hours} h (${origin}).`, 15);
  notify(p, 'yellow', 'Fehler', `Häufigste Fehler der letzten ${hours} h (${origin}) – Details: /fehler info [Kennung]`, 40);
  for (const e of list) {
    const acc = e.accounts !== null ? `, ${e.accounts} Acc.` : '';
    notify(p, 'grey', `${e.id} · ${e.count}×${acc}`, `[${sourceLabel(e.source)}${e.window ? ` ${e.window}` : ''}] ${e.message.slice(0, 160)} (zuletzt ${e.lastSeen})`, 40);
  }
}

function showInfo(p: IvPlayer, id: string): void {
  const a = store?.find(id);
  if (!a) return notify(p, 'red', 'Fehler', `Keine Fehlerart „${id}“ im Speicher (seit Serverstart). Kennung aus /fehler verwenden.`, 10);
  notify(p, 'yellow', `Fehler ${shortId(a.fingerprint)}`, `${a.message} · ${a.total}× seit ${formatGermanDateTime(new Date(a.firstSeen))}, ${a.accounts.size} Account(s)`, 40);
  notify(p, 'grey', `Fehler ${shortId(a.fingerprint)}`, `Herkunft: ${a.origin || '–'} · Fenster: ${a.window || '–'} · Version: ${a.version || '–'} · zuletzt: ${a.lastReporter}`, 40);
  if (a.stack) notify(p, 'grey', `Fehler ${shortId(a.fingerprint)}`, a.stack.slice(0, 400), 40);
}

export function registerClientErrors(): void {
  onClient(
    'ops_clientErrors',
    [arg.str(ERROR_LIMITS.payload, 2)] as const,
    (p, json) => {
      const s = store;
      if (!s) return;
      const report = parseErrorReport(json);
      if (!report) {
        log.debug(`Unbrauchbare Fehlermeldung von Spieler ${p.id} verworfen`);
        return;
      }
      s.accept(reporterOf(p), report);
    },
    // auch vor dem Login (Login-Fenster); rein synchron, eigenes Ratenlimit im Store
    { requireLogin: false, serial: false, cost: 2 },
  );
  hooks.playerLeaving.add('ops-client-errors', (p) => store?.forgetPlayer(p.id));
  // geplanter Neustart: ausstehende Zähler noch schreiben
  hooks.serverShutdown.add('ops-client-errors', () => flushClientErrors());
  command('/fehler', async ({ p, words }) => {
    if (!can(p, OPS_ERROR_RIGHTS.clientErrors)) return;
    if ((words[1] ?? '').toLowerCase() === 'info') return showInfo(p, String(words[2] ?? '').trim());
    const h = words[1] ? Number(words[1]) : 24;
    if (!Number.isInteger(h) || h < 1 || h > MEMORY_HOURS) return notify(p, 'red', 'Fehler', `Verwendung: /fehler [Stunden 1–${MEMORY_HOURS}] oder /fehler info [Kennung]`, 10);
    try {
      await showTop(p, h);
    } catch (e) {
      log.warn(`/fehler fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
      notify(p, 'red', 'Fehler', 'Auswertung fehlgeschlagen.');
    }
  });
}

export function startClientErrors(deps: ErrorStoreDeps = realStoreDeps()): ClientErrorStore {
  stopClientErrors();
  store = new ClientErrorStore(deps);
  every('ops-client-errors', FLUSH_MS, () => flushClientErrors());
  return store;
}

export function stopClientErrors(): void {
  stop('ops-client-errors');
  if (alertTimer) clearTimeout(alertTimer);
  alertTimer = null;
  alertQueue.length = 0;
  store = null;
}
