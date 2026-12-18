import { lastBackupTime } from './backup';
import { db, type Queryable } from './db';
import { createLogger } from './logger';
import { defineSetting } from './server-settings';
import { runContentRetention } from './content-retention';
import { after } from './timers';

/**
 * Log-Aufbewahrung (Betreiber 12.12.2026): „Admin-Logs oder AC-Logs sollen länger gespeichert bleiben, mindestens
 * 1 bis 3 Monate; alle anderen Logs können einmal am Tag gecleart werden, falls man sie nicht braucht.“
 *
 * Jede `log_*`-Tabelle ist genau einer Kategorie zugeordnet; die Fristen sind im Einstellungs-Panel (/settings,
 * Kategorie „Logs“) änderbar:
 * - admin   (A, 90 Tage): Admin-, Anti-Cheat-, Sanktions- und Akten-Nachweise – Grundlage für Bann-Einsprüche und
 *                         Beschwerden über Teammitglieder/Beamte, die oft erst Wochen später kommen.
 * - support (B, 30 Tage): Geld, Handel, Item-Weitergabe/-Verlust, Tod, Login, Fraktionsbeitritte – der Support braucht
 *                         sie für Rückerstattungen und Betrugs-/Dupe-Prüfung; Tickets kommen meist binnen Tagen,
 *                         Betrugsketten zeigen sich aber oft erst nach Wochen.
 * - feature (C, ≥ 7 Tage): eine Spielfunktion liest die Tabelle (Tageszähler) – Frist mindestens so lang wie nötig.
 * - other   (D, 1 Tag):   reine Rohdaten ohne Leser (Tastendrücke, Funk, Fahrzeug ein/aus …).
 *
 * Ablauf: täglich um 05:00 (Serverzeit), nur wenn die letzte Sicherung jünger als 24 h ist (core/backup.ts) – sonst
 * wird nichts gelöscht. Gelöscht wird in Stapeln (`DELETE … LIMIT 5000` mit kurzer Pause), damit die Datenbank nicht
 * lange sperrt. Die Datumsspalte wird je Tabelle live aus information_schema ermittelt; Tabellen ohne Datumsspalte und
 * nicht eingeordnete (neue) Tabellen werden ausgelassen und im Konsolen-Log gemeldet – eine neue Log-Tabelle wird
 * also nie ungefragt geleert, sondern muss hier eingetragen werden.
 */
const log = createLogger('log-retention');

export type LogCategory = 'admin' | 'support' | 'feature' | 'other';

/** Einordnung je Tabelle (Schlüssel klein geschrieben – MariaDB unter Windows liefert Tabellennamen klein) */
export const LOG_TABLES: Readonly<Record<string, { category: LogCategory; reason: string }>> = {
  // A – Admin / Anti-Cheat / Sanktionen
  log_admin: { category: 'admin', reason: 'Admin-Aktionen; Support-Laptop zeigt die letzten 10 je Spieler' },
  log_anticheat: { category: 'admin', reason: 'Anti-Cheat-Verdacht/-Bestätigung, Grundlage für Einsprüche und /acstats' },
  log_support: { category: 'admin', reason: 'Support-Aktionen des Teams' },
  log_acp: { category: 'admin', reason: 'Sanktionen aus dem Admin-Panel (Bestand)' },
  log_acp_access: { category: 'admin', reason: 'Admin-Panel-Zugriffe (Bestand)' },
  log_acp_failedlogin: { category: 'admin', reason: 'fehlgeschlagene Admin-Panel-Logins (Sicherheit)' },
  log_acp_gamedesign: { category: 'admin', reason: 'Admin-Panel-Änderungen (Bestand)' },
  log_acp_general: { category: 'admin', reason: 'Admin-Panel-Änderungen (Bestand)' },
  log_acp_whitelist: { category: 'admin', reason: 'Whitelist-Änderungen (Bestand)' },
  log_namechange: { category: 'admin', reason: 'Namensänderungen durch das Team' },
  log_socialclubchange: { category: 'admin', reason: 'Social-Club-Änderungen durch das Team' },
  log_businessname: { category: 'admin', reason: 'Business-Umbenennungen durch das Team' },
  log_lspd_akten: { category: 'admin', reason: 'Akten-Einträge durch Beamte (Beschwerden/Nachweis)' },
  log_license_ban: { category: 'admin', reason: 'Lizenzsperren durch Behörden (Sanktion)' },
  log_license_issue: { category: 'admin', reason: 'Lizenzausgaben durch Behörden (Nachweis)' },
  log_suspension: { category: 'admin', reason: 'Suspendierungen von Beamten durch das FIB/Team (V060, Sanktion – Beschwerden)' },
  // B – Geld / Handel / Item-Weitergabe (Support: Rückerstattung, Betrug, Dupes)
  log_money: { category: 'support', reason: 'Bargeld-/Bankbuchungen – Rückerstattung, Betrug' },
  log_fraction_money: { category: 'support', reason: 'Fraktionskasse; liest außerdem das Tageslimit für Abhebungen (heute)' },
  log_business_money: { category: 'support', reason: 'Business-Kasse – Rückerstattung, Betrug' },
  log_company_money: { category: 'support', reason: 'Firmenkasse (Bestand)' },
  log_itemgive: { category: 'support', reason: 'Item-Weitergabe – Betrug, Dupes' },
  log_itemsgiven: { category: 'support', reason: 'Item-Weitergabe (Namen) – Betrug, Dupes' },
  log_itemmove: { category: 'support', reason: 'Items zwischen Inventaren (Kofferraum, Lager) – Diebstahl, Dupes' },
  log_itemdelete: { category: 'support', reason: 'Items weggeworfen/gelöscht – Rückerstattung' },
  log_itemuse: { category: 'support', reason: 'Item benutzt – Nachweis bei „Item verschwunden“' },
  log_guncreate: { category: 'support', reason: 'Waffenherstellung – Dupe-/Missbrauchsprüfung' },
  log_packgun: { category: 'support', reason: 'Waffen verpackt – Dupe-/Missbrauchsprüfung' },
  log_breaklock: { category: 'support', reason: 'Fahrzeug aufgebrochen – Diebstahl-Nachweis' },
  log_tow: { category: 'support', reason: 'Fahrzeug abgeschleppt – Rückerstattung' },
  log_death: { category: 'support', reason: 'Tode – Rückerstattung nach Tod, Beschwerden' },
  log_login: { category: 'support', reason: 'Logins – Account-Übernahme, Zugriffsnachweis' },
  log_fractionactivity: { category: 'support', reason: 'Fraktionsbeitritte/-austritte – Mitgliedschaftsstreit' },
  log_door_access: { category: 'support', reason: 'Fraktionstüren/-Jumppoints auf-/abgeschlossen (V054) – /tuerlog der Fraktionsleitung' },
  log_special_unit: { category: 'support', reason: 'Special Units: Codename/Chief/Commander/Mitgliedschaft (V062) – Nachweis bei Streit' },
  log_dirty_money: { category: 'support', reason: 'Schwarzgeld ausgegeben/gewaschen (V071, CRIME2) – Betrug, Dupes' },
  log_smuggling: { category: 'support', reason: 'Schmuggelaufträge (V071, CRIME2) – Nachweis Auszahlung/Abfangen' },
  log_vehicle_maintenance: { category: 'support', reason: 'Fahrzeugwartung mit Zahlung (V075, MAINT) – Rückerstattung bei Streit' },
  log_service_number: { category: 'support', reason: 'Dienstnummer-Änderungen (V058) – Verwaltungs-Tab der Leitung, Nachweis bei Streit (Betreiber: 1 Monat)' },
  // C – von Spielfunktionen gelesen
  log_activity: { category: 'feature', reason: 'Tagesaktivität; Waffenherstellung liest den heutigen Wert' },
  log_weaponcreated: { category: 'feature', reason: 'Tageszähler Waffenherstellung (liest heute)' },
  log_weaponammunationcreated: { category: 'feature', reason: 'Tageszähler Munitionsherstellung (liest heute)' },
  log_client_error: { category: 'feature', reason: 'Client-/UI-Fehler je Fehlerart und Stunde (V066, OPS) – /fehler liest bis 72 h zurück' },
  // D – Rohdaten ohne Leser
  log_keypresss: { category: 'other', reason: 'Tastendrücke, sehr viele Zeilen, kein Leser' },
  log_vehicleenterexit: { category: 'other', reason: 'Fahrzeug ein/aus, kein Leser' },
  log_funk: { category: 'other', reason: 'Funkfrequenzen, kein Leser' },
  log_bullets: { category: 'other', reason: 'Schuss-Statistik je Stunde, kein Leser' },
  log_service: { category: 'other', reason: 'Dienst-Anrufe (Handy), kein Leser' },
  log_damageevent: { category: 'other', reason: 'Schadensereignisse (Bestand), im Port nicht geschrieben' },
  log_voice: { category: 'other', reason: 'Voice (Bestand), im Port nicht geschrieben' },
  log_test: { category: 'other', reason: 'Test-Tabelle (Bestand), im Port nicht genutzt' },
};

/** Tabellen mit eigener, älterer Regel – hier nicht anfassen */
export const OWN_RULE: Readonly<Record<string, string>> = {
  log_lifeinvader: 'eigene Bestandsregel 60 Tage (world/lifeinvader.ts, nach dem Start-Backup)',
};

const CATEGORY = 'Logs';
export const RETENTION = {
  enabled: defineSetting({ key: 'logs.retentionEnabled', label: 'Alte Logs täglich löschen', category: CATEGORY, type: 'bool', default: true, hint: 'täglich 05:00, nur mit Sicherung < 24 h' }),
  admin: defineSetting({ key: 'logs.adminDays', label: 'Admin-/Anti-Cheat-/Sanktions-Logs aufbewahren (Tage)', category: CATEGORY, type: 'int', default: 90, min: 30, max: 730 }),
  support: defineSetting({ key: 'logs.supportDays', label: 'Geld-/Handel-/Item-Logs aufbewahren (Tage)', category: CATEGORY, type: 'int', default: 30, min: 7, max: 365 }),
  feature: defineSetting({ key: 'logs.featureDays', label: 'Von Spielfunktionen gelesene Logs aufbewahren (Tage)', category: CATEGORY, type: 'int', default: 7, min: 7, max: 365 }),
  other: defineSetting({ key: 'logs.otherDays', label: 'Übrige Logs aufbewahren (Tage)', category: CATEGORY, type: 'int', default: 1, min: 1, max: 365 }),
};
export const daysFor = (c: LogCategory): number => RETENTION[c].get();

export const BATCH_SIZE = 5000;
/** Höchstens so viele Stapel je Tabelle und Lauf (2,5 Mio. Zeilen) – der Rest folgt am nächsten Tag */
const MAX_BATCHES = 500;
const DAY_MS = 86_400_000;
const RUN_HOUR = 5;
const SAFE_NAME = /^[A-Za-z0-9_]+$/;

export interface ColumnInfo {
  table: string;
  column: string;
  type: string;
  default: string | null;
}
/** Datumsspalte (datetime/timestamp/date) oder Tag/Monat/Jahr als Zahlen (log_activity, log_bullets …) */
export type DateKey = { kind: 'column'; column: string } | { kind: 'ymd' };

const DATE_TYPES = new Set(['datetime', 'timestamp', 'date']);
const PREFERRED = ['time', 'date', 'datetime', 'created_at'];

/** Datumsspalte einer Tabelle: bevorzugt die mit Standard „jetzt“ (Einfügezeitpunkt), sonst nach Name */
export function dateKeyOf(cols: readonly ColumnInfo[]): DateKey | null {
  const dates = cols.filter((c) => DATE_TYPES.has(c.type.toLowerCase()) && SAFE_NAME.test(c.column));
  const insert = dates.find((c) => /current_timestamp|now\(\)/i.test(c.default ?? ''));
  if (insert) return { kind: 'column', column: insert.column };
  for (const name of PREFERRED) {
    const hit = dates.find((c) => c.column.toLowerCase() === name);
    if (hit) return { kind: 'column', column: hit.column };
  }
  const names = new Set(cols.map((c) => c.column.toLowerCase()));
  if (names.has('day') && names.has('month') && names.has('year')) return { kind: 'ymd' };
  return null;
}

/** DELETE eines Stapels; ein Parameter: Tage */
export function deleteSql(table: string, key: DateKey): string {
  if (!SAFE_NAME.test(table)) throw new Error(`Ungültiger Tabellenname ${table}`);
  const where =
    key.kind === 'column'
      ? `\`${key.column}\` < (NOW() - INTERVAL ? DAY)`
      : "(`year` * 10000 + `month` * 100 + `day`) < CAST(DATE_FORMAT(CURDATE() - INTERVAL ? DAY, '%Y%m%d') AS UNSIGNED)";
  return `DELETE FROM \`${table}\` WHERE ${where} LIMIT ${BATCH_SIZE}`;
}

export interface RetentionReport {
  skippedReason?: string;
  deleted: { table: string; category: LogCategory; days: number; rows: number }[];
  noDateColumn: string[];
  unclassified: string[];
  ownRule: string[];
  failed: string[];
}

export interface RetentionOptions {
  /** Pause zwischen zwei Stapeln (ms) */
  pauseMs?: number;
  /** Sicherung jünger als 24 h? (Standard: core/backup.ts) */
  backupAt?: () => Promise<Date | null>;
  now?: Date;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Ein Lauf: alle eingeordneten log_*-Tabellen auf ihre Frist kürzen */
export async function runLogRetention(q: Queryable = db(), opts: RetentionOptions = {}): Promise<RetentionReport> {
  const report: RetentionReport = { deleted: [], noDateColumn: [], unclassified: [], ownRule: [], failed: [] };
  const now = opts.now ?? new Date();
  if (!RETENTION.enabled.get()) {
    report.skippedReason = 'abgeschaltet (Einstellung logs.retentionEnabled)';
    log.info(`Log-Aufräumen übersprungen: ${report.skippedReason}`);
    return report;
  }
  const backupAt = await (opts.backupAt ?? lastBackupTime)().catch(() => null);
  if (!backupAt || now.getTime() - backupAt.getTime() > DAY_MS) {
    report.skippedReason = backupAt ? `letzte Sicherung zu alt (${backupAt.toLocaleString('de-DE')})` : 'keine Sicherung gefunden';
    log.warn(`Log-Aufräumen übersprungen: ${report.skippedReason} – ohne Sicherung < 24 h wird nichts gelöscht.`);
    return report;
  }

  const rows = await q.query<{ table_name: string; column_name: string; data_type: string; column_default: string | null }>(
    'SELECT `TABLE_NAME` AS `table_name`, `COLUMN_NAME` AS `column_name`, `DATA_TYPE` AS `data_type`, `COLUMN_DEFAULT` AS `column_default` FROM `information_schema`.`COLUMNS` WHERE `TABLE_SCHEMA` = DATABASE() AND `TABLE_NAME` LIKE ? ORDER BY `TABLE_NAME`, `ORDINAL_POSITION`',
    ['log\\_%'],
  );
  const byTable = new Map<string, ColumnInfo[]>();
  for (const r of rows) {
    const table = String(r.table_name);
    byTable.set(table, [...(byTable.get(table) ?? []), { table, column: String(r.column_name), type: String(r.data_type), default: r.column_default === null ? null : String(r.column_default) }]);
  }

  for (const [table, cols] of byTable) {
    const lower = table.toLowerCase();
    if (OWN_RULE[lower]) {
      report.ownRule.push(table);
      continue;
    }
    const entry = LOG_TABLES[lower];
    if (!entry || !SAFE_NAME.test(table)) {
      report.unclassified.push(table);
      continue;
    }
    const key = dateKeyOf(cols);
    if (!key) {
      report.noDateColumn.push(table);
      continue;
    }
    const days = daysFor(entry.category);
    const sql = deleteSql(table, key);
    let total = 0;
    try {
      for (let i = 0; i < MAX_BATCHES; i++) {
        const r = await q.execute(sql, [days]);
        total += r.affectedRows;
        if (r.affectedRows < BATCH_SIZE) break;
        if (i === MAX_BATCHES - 1) log.warn(`${table}: Stapel-Grenze erreicht, Rest folgt beim nächsten Lauf`);
        else if (opts.pauseMs !== 0) await sleep(opts.pauseMs ?? 200);
      }
    } catch (e) {
      log.error(`${table} konnte nicht aufgeräumt werden`, e);
      report.failed.push(table);
    }
    report.deleted.push({ table, category: entry.category, days, rows: total });
  }

  const sum = report.deleted.reduce((s, d) => s + d.rows, 0);
  const details = report.deleted.filter((d) => d.rows > 0).map((d) => `${d.table} ${d.rows} (>${d.days} T)`);
  log.info(`Log-Aufräumen: ${report.deleted.length} Tabellen geprüft, ${sum} Zeilen gelöscht${details.length ? `: ${details.join(', ')}` : ''}.`);
  if (report.noDateColumn.length) log.warn(`Ohne Datumsspalte ausgelassen: ${report.noDateColumn.join(', ')}`);
  if (report.unclassified.length) log.warn(`Nicht eingeordnet (bitte in core/log-retention.ts eintragen, bis dahin unangetastet): ${report.unclassified.join(', ')}`);
  return report;
}

/** Millisekunden bis zum nächsten 05:00 */
export function msUntilNextRun(now: Date, hour = RUN_HOUR): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, 0, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime() - now.getTime();
}

/** Täglich um 05:00 – jeder Lauf plant den nächsten neu (kein Wandern der Uhrzeit durch die Laufdauer) */
export function registerLogRetention(): void {
  const schedule = (): void =>
    after(msUntilNextRun(new Date()), async () => {
      try {
        await runLogRetention();
      } catch (e) {
        log.error('Log-Aufräumen fehlgeschlagen', e);
      }
      // PRIVACY 18.12.2026: Inhalts-Fristen (Chats, IslaPic, Anzeigen, Tickets) im selben Lauf
      try {
        await runContentRetention();
      } catch (e) {
        log.error('Inhalte aufräumen fehlgeschlagen', e);
      } finally {
        schedule();
      }
    });
  schedule();
}
