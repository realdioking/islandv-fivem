import { logAdmin } from '../admin/log';
import { characterOf } from '../character/character';
import { command } from '../chat/registry';
import { loadConfig } from '../core/config';
import { db, type Queryable, type Row } from '../core/db';
import { sendWebhookEmbeds, type DiscordEmbed } from '../core/discord';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { players, type IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { every, stop } from '../core/timers';
import { formatGermanDateTime } from '../../shared/datetime';
import { roundMoney } from '../../shared/math';
import { latestConsistency, summaryLines, type ConsistencySummary } from './consistency';
import { ITEM_ANOMALY_SETTINGS, itemAnomalies, itemAnomalyLines, type ItemAnomalyReport } from './item-anomalies';
import { dayKey, isDue as isDueDaily } from './schedule';

export { dayKey, isDue } from './schedule';

/**
 * OPS 2 – Tagesbericht Wirtschaft (Betreiberwunsch 13.12.2026, docs/specs/OPS-betrieb.md).
 *
 * Täglich zur eingestellten Uhrzeit (Serverzeit; verpasste Uhrzeit wird nach einem Neustart am selben Tag nachgeholt)
 * und per /wirtschaft neu (Projektleitung):
 * - Geldmenge: Bargeld + Bank aller Charaktere, Fraktionskassen (`fraction.money`), Firmenkassen (`business.money`),
 *   Veränderung zum letzten Tagesbericht eines früheren Tages (`economy_snapshot`, V066).
 * - Geldbewegungen der letzten 24 h aus `log_money`: Summe Zu-/Abgänge, größte Ein-/Ausgänge nach Buchungstext (Quelle;
 *   bei Bankbuchungen ohne den vorangestellten Namen, Zahlen zusammengefasst), Fraktions- und Firmenkassen aus
 *   `log_fraction_money`/`log_business_money` (Summen). Hinweis: Umbuchungen Bar ↔ Bank erscheinen auf beiden Seiten.
 * - Größte Netto-Veränderungen je Charakter (Zuwachs und Abfluss), Auffälligkeiten ab `ops.economyAnomaly` $.
 * - Spieler: online jetzt, Höchststand seit dem letzten Tagesbericht (Messung im 60-s-Takt des Planers, nur Zählung),
 *   verschiedene Accounts mit Login in 24 h (`log_login`), Anzahl Charaktere.
 *
 * Nur lesende Abfragen auf Bestandstabellen, je Bericht einmal. Zeitfenster laufen über Datumsindizes: log_money
 * (date) aus V047, log_fraction_money (date), log_business_money (dateTime) und log_login (time) aus V066. Die Summen
 * über characters/fraction/business lesen die ganze Tabelle – einmal am Tag bzw. auf Befehl, nie im Minutentakt.
 * Ausgabe: Discord (Convar islandv_webhook_economy, sonst islandv_webhook_admin) und ingame (/wirtschaft).
 *
 * OPS2 (14.12.2026, docs/specs/OPS2-betrieb2.md) – zwei zusätzliche Abschnitte am Ende:
 * - Dupe-Frühwarnung: ungewöhnliche Item-Zuwächse je Charakter aus den Item-Logs (ops/item-anomalies.ts, Schwellen
 *   ops.itemAnomalyAmount/ops.itemAnomalyMoves),
 * - Datenkonsistenz: Zusammenfassung des letzten Konsistenz-Checks (ops/consistency.ts; liest nur consistency_run).
 * Schlägt einer dieser Teile fehl (z. B. Tabelle fehlt), fehlt nur der Abschnitt – der Geldbericht bleibt erhalten.
 */
const log = createLogger('economy-report');

export const WINDOW_HOURS = 24;
export const TICK_MS = 60_000;
export const REASON_LENGTH = 80;

const CATEGORY = 'Betrieb';
const S_ENABLED = defineSetting({ key: 'ops.economyReport', label: 'Wirtschaftsbericht: täglich erstellen', category: CATEGORY, type: 'bool', default: true });
const S_HOUR = defineSetting({ key: 'ops.economyReportHour', label: 'Wirtschaftsbericht: Uhrzeit (Stunde)', category: CATEGORY, hint: 'Serverzeit; verpasst (Neustart) = wird am selben Tag nachgeholt', type: 'int', default: 6, min: 0, max: 23 });
const S_MINUTE = defineSetting({ key: 'ops.economyReportMinute', label: 'Wirtschaftsbericht: Uhrzeit (Minute)', category: CATEGORY, type: 'int', default: 0, min: 0, max: 59 });
const S_ANOMALY = defineSetting({ key: 'ops.economyAnomaly', label: 'Wirtschaftsbericht: auffällig ab Netto-Zuwachs je Charakter in 24 h ($)', category: CATEGORY, type: 'int', default: 250_000, min: 1_000, max: 1_000_000_000 });
const S_TOP = defineSetting({ key: 'ops.economyTop', label: 'Wirtschaftsbericht: Anzahl Einträge je Liste', category: CATEGORY, type: 'int', default: 5, min: 1, max: 15 });
const S_WEBHOOK = defineSetting({ key: 'ops.economyWebhook', label: 'Wirtschaftsbericht: täglich an Discord senden', category: CATEGORY, type: 'bool', default: true });

export const OPS_ECONOMY_RIGHTS = defineRights('Betrieb', {
  economyReport: { label: '/wirtschaft – Tagesbericht Wirtschaft ansehen und neu erstellen', minRank: 8 },
});

export interface MoneyTotals {
  hand: number;
  bank: number;
  fraction: number;
  business: number;
  total: number;
}
export interface FlowGroup {
  reason: string;
  total: number;
  count: number;
}
export interface Mover {
  characterId: number;
  name: string;
  account: string;
  net: number;
  count: number;
  flagged: boolean;
}
export interface FlowSum {
  in: number;
  out: number;
  count: number;
}
export type ReportKind = 'daily' | 'manual';

export interface EconomyReport {
  kind: ReportKind;
  /** Kalendertag des Berichts (Serverzeit) YYYY-MM-DD */
  day: string;
  createdAt: string;
  windowHours: number;
  totals: MoneyTotals;
  characters: number;
  previous: { day: string; totals: MoneyTotals } | null;
  delta: MoneyTotals | null;
  money: FlowSum;
  topIn: FlowGroup[];
  topOut: FlowGroup[];
  fraction: FlowSum;
  business: FlowSum;
  gainers: Mover[];
  losers: Mover[];
  anomalyThreshold: number;
  anomalies: number;
  players: { online: number; peak: number; uniqueLogins: number };
  /** OPS2: Dupe-Frühwarnung (fehlt in Berichten vor dem 14.12.2026; null = Abfrage fehlgeschlagen) */
  items?: ItemAnomalyReport | null;
  /** OPS2: letzter Konsistenz-Check (fehlt in Berichten vor dem 14.12.2026; null = noch keiner/Abfrage fehlgeschlagen) */
  consistency?: ConsistencySummary | null;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const germanDay = (key: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(key);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : key;
};
const nameOf = (r: Row) => `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim() || '?';

/** Ganze Dollar mit deutschem Tausenderpunkt (ohne Intl, FXServer-Node unabhängig) */
export function fmtMoney(v: number): string {
  const r = roundMoney(v);
  const s = String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${r < 0 ? '-' : ''}${s} $`;
}
const signed = (v: number) => (roundMoney(v) > 0 ? `+${fmtMoney(v)}` : fmtMoney(v));
const percent = (delta: number, base: number) => (base !== 0 ? ` (${delta >= 0 ? '+' : ''}${((delta / Math.abs(base)) * 100).toFixed(1).replace('.', ',')} %)` : '');

/** Buchungstext ohne Namen (Bank: „Name(Account)Titel“) und mit zusammengefassten Zahlen */
const REASON_SQL =
  "LEFT(TRIM(REGEXP_REPLACE(CASE WHEN `isBankTransaction` = 1 AND LOCATE(')', `text`) > 0 THEN SUBSTRING(`text`, LOCATE(')', `text`) + 1) ELSE `text` END, '[0-9]+', '#')), " +
  REASON_LENGTH +
  ')';

export function totalsOf(hand: number, bank: number, fraction: number, business: number): MoneyTotals {
  const t = { hand: roundMoney(hand), bank: roundMoney(bank), fraction: roundMoney(fraction), business: roundMoney(business) };
  return { ...t, total: roundMoney(t.hand + t.bank + t.fraction + t.business) };
}
export function deltaOf(now: MoneyTotals, prev: MoneyTotals): MoneyTotals {
  return totalsOf(now.hand - prev.hand, now.bank - prev.bank, now.fraction - prev.fraction, now.business - prev.business);
}

export interface ReportInput {
  kind: ReportKind;
  now: Date;
  online: number;
  peak: number;
  anomalyThreshold: number;
  top: number;
  /** OPS2: Schwellen der Dupe-Frühwarnung (Standard: Einstellungen) */
  itemAmountThreshold?: number;
  itemMovesThreshold?: number;
}

async function movers(q: Queryable, order: 'DESC' | 'ASC', limit: number, threshold: number): Promise<Mover[]> {
  const rows = await q.query(
    'SELECT t.`characterID`, t.`net`, t.`n`, c.`firstname`, c.`lastname`, a.`username` FROM (' +
      `SELECT \`characterID\`, SUM(\`amount\`) AS \`net\`, COUNT(*) AS \`n\` FROM \`log_money\` WHERE \`date\` >= NOW() - INTERVAL ? HOUR GROUP BY \`characterID\` ORDER BY \`net\` ${order} LIMIT ?` +
      `) t LEFT JOIN \`characters\` c ON c.\`id\` = t.\`characterID\` LEFT JOIN \`account\` a ON a.\`id\` = c.\`account_id\` ORDER BY t.\`net\` ${order}`,
    [WINDOW_HOURS, limit],
  );
  return rows
    .map((r) => ({ characterId: num(r.characterID), name: nameOf(r), account: String(r.username ?? '?'), net: roundMoney(num(r.net)), count: num(r.n), flagged: num(r.net) >= threshold }))
    .filter((m) => (order === 'DESC' ? m.net > 0 : m.net < 0));
}

const flowSum = (r: Row | undefined): FlowSum => ({ in: roundMoney(num(r?.inSum)), out: roundMoney(num(r?.outSum)), count: num(r?.n) });
const SUMS = 'COALESCE(SUM(CASE WHEN `amount` > 0 THEN `amount` ELSE 0 END), 0) AS `inSum`, COALESCE(SUM(CASE WHEN `amount` < 0 THEN -`amount` ELSE 0 END), 0) AS `outSum`, COUNT(*) AS `n`';

/** Bericht aus der Datenbank erstellen (nur lesend) */
export async function buildEconomyReport(q: Queryable, input: ReportInput): Promise<EconomyReport> {
  const day = dayKey(input.now);
  const [ch] = await q.query('SELECT COALESCE(SUM(`moneyHand`), 0) AS `hand`, COALESCE(SUM(`moneyBank`), 0) AS `bank`, COUNT(*) AS `n` FROM `characters`');
  const [fr] = await q.query('SELECT COALESCE(SUM(`money`), 0) AS `money` FROM `fraction`');
  const [bu] = await q.query('SELECT COALESCE(SUM(`money`), 0) AS `money` FROM `business`');
  const totals = totalsOf(num(ch?.hand), num(ch?.bank), num(fr?.money), num(bu?.money));

  const [prevRow] = await q.query(
    "SELECT `day`, `money_hand`, `money_bank`, `money_fraction`, `money_business` FROM `economy_snapshot` WHERE `kind` = 'daily' AND `day` < ? ORDER BY `day` DESC LIMIT 1",
    [day],
  );
  const previous = prevRow ? { day: String(prevRow.day).slice(0, 10), totals: totalsOf(num(prevRow.money_hand), num(prevRow.money_bank), num(prevRow.money_fraction), num(prevRow.money_business)) } : null;

  const window = '`date` >= NOW() - INTERVAL ? HOUR';
  const [money] = await q.query(`SELECT ${SUMS} FROM \`log_money\` WHERE ${window}`, [WINDOW_HOURS]);
  const groups = (sign: '>' | '<', order: 'DESC' | 'ASC') =>
    q.query(`SELECT ${REASON_SQL} AS \`reason\`, SUM(\`amount\`) AS \`total\`, COUNT(*) AS \`n\` FROM \`log_money\` WHERE ${window} AND \`amount\` ${sign} 0 GROUP BY \`reason\` ORDER BY \`total\` ${order} LIMIT ?`, [
      WINDOW_HOURS,
      input.top,
    ]);
  const toGroups = (rows: Row[]): FlowGroup[] => rows.map((r) => ({ reason: String(r.reason ?? '') || '(ohne Text)', total: roundMoney(num(r.total)), count: num(r.n) }));
  const topIn = toGroups(await groups('>', 'DESC'));
  const topOut = toGroups(await groups('<', 'ASC'));
  const [fraction] = await q.query(`SELECT ${SUMS} FROM \`log_fraction_money\` WHERE ${window}`, [WINDOW_HOURS]);
  const [business] = await q.query(`SELECT ${SUMS} FROM \`log_business_money\` WHERE \`dateTime\` >= NOW() - INTERVAL ? HOUR`, [WINDOW_HOURS]);

  const gainers = await movers(q, 'DESC', input.top, input.anomalyThreshold);
  const losers = await movers(q, 'ASC', input.top, input.anomalyThreshold);
  const [anom] = await q.query(
    `SELECT COUNT(*) AS \`n\` FROM (SELECT \`characterID\` FROM \`log_money\` WHERE ${window} GROUP BY \`characterID\` HAVING SUM(\`amount\`) >= ?) t`,
    [WINDOW_HOURS, input.anomalyThreshold],
  );
  const [logins] = await q.query('SELECT COUNT(DISTINCT `name`) AS `n` FROM `log_login` WHERE `loggedIn` = 1 AND `time` >= NOW() - INTERVAL ? HOUR', [WINDOW_HOURS]);
  // OPS2: Zusatzabschnitte dürfen den Geldbericht nie verhindern
  let items: ItemAnomalyReport | null = null;
  try {
    items = await itemAnomalies(q, WINDOW_HOURS, input.itemAmountThreshold ?? ITEM_ANOMALY_SETTINGS.amount.get(), input.itemMovesThreshold ?? ITEM_ANOMALY_SETTINGS.moves.get(), input.top);
  } catch (e) {
    log.warn(`Dupe-Frühwarnung im Wirtschaftsbericht fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
  }
  let consistency: ConsistencySummary | null = null;
  try {
    consistency = await latestConsistency(q);
  } catch (e) {
    log.warn(`Konsistenz-Zusammenfassung im Wirtschaftsbericht fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
  }

  return {
    kind: input.kind,
    day,
    createdAt: formatGermanDateTime(input.now),
    windowHours: WINDOW_HOURS,
    totals,
    characters: num(ch?.n),
    previous,
    delta: previous ? deltaOf(totals, previous.totals) : null,
    money: flowSum(money),
    topIn,
    topOut,
    fraction: flowSum(fraction),
    business: flowSum(business),
    gainers,
    losers,
    anomalyThreshold: input.anomalyThreshold,
    anomalies: num(anom?.n),
    players: { online: input.online, peak: Math.max(input.peak, input.online), uniqueLogins: num(logins?.n) },
    items,
    consistency,
  };
}

/** Schnappschuss speichern; je Tag und Art eine Zeile (manuelle Berichte desselben Tages überschreiben sich) */
export async function saveSnapshot(q: Queryable, r: EconomyReport): Promise<void> {
  await q.execute(
    'INSERT INTO `economy_snapshot` (`day`, `kind`, `money_hand`, `money_bank`, `money_fraction`, `money_business`, `money_total`, `characters`, `players_online`, `players_peak`, `unique_logins`, `log_in`, `log_out`, `anomalies`, `report`, `created_at`) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW()) ON DUPLICATE KEY UPDATE `money_hand` = VALUES(`money_hand`), `money_bank` = VALUES(`money_bank`), `money_fraction` = VALUES(`money_fraction`), ' +
      '`money_business` = VALUES(`money_business`), `money_total` = VALUES(`money_total`), `characters` = VALUES(`characters`), `players_online` = VALUES(`players_online`), `players_peak` = VALUES(`players_peak`), ' +
      '`unique_logins` = VALUES(`unique_logins`), `log_in` = VALUES(`log_in`), `log_out` = VALUES(`log_out`), `anomalies` = VALUES(`anomalies`), `report` = VALUES(`report`), `created_at` = NOW()',
    [
      r.day,
      r.kind,
      r.totals.hand,
      r.totals.bank,
      r.totals.fraction,
      r.totals.business,
      r.totals.total,
      r.characters,
      r.players.online,
      r.players.peak,
      r.players.uniqueLogins,
      r.money.in,
      r.money.out,
      r.anomalies,
      JSON.stringify(r),
    ],
  );
}

/** Letzter gespeicherter Bericht (beliebige Art) */
export async function latestReport(q: Queryable): Promise<EconomyReport | null> {
  const [r] = await q.query('SELECT `report` FROM `economy_snapshot` ORDER BY `created_at` DESC, `id` DESC LIMIT 1');
  if (!r) return null;
  try {
    return JSON.parse(String(r.report)) as EconomyReport;
  } catch {
    return null;
  }
}

/* ---------- Ausgabe ---------- */

const moverLine = (m: Mover) => `${m.name} (${m.account}, #${m.characterId}): ${signed(m.net)} in ${m.count} Buchungen${m.flagged ? ' [auffällig]' : ''}`;
const groupLine = (g: FlowGroup) => `${g.reason}: ${signed(g.total)} (${g.count}×)`;

/** Abschnitte (Titel, Zeilen) – gemeinsam für Discord und ingame */
export function reportSections(r: EconomyReport): { title: string; lines: string[]; alert?: boolean }[] {
  const d = r.delta;
  const vs = r.previous ? ` zum ${germanDay(r.previous.day)}` : '';
  const sections: { title: string; lines: string[]; alert?: boolean }[] = [
    {
      title: 'Geldmenge',
      lines: [
        `Gesamt ${fmtMoney(r.totals.total)}${d && r.previous ? ` · ${signed(d.total)}${percent(d.total, r.previous.totals.total)}${vs}` : ' · kein Vortagswert'}`,
        `Bar ${fmtMoney(r.totals.hand)}${d ? ` (${signed(d.hand)})` : ''} · Bank ${fmtMoney(r.totals.bank)}${d ? ` (${signed(d.bank)})` : ''}`,
        `Fraktionen ${fmtMoney(r.totals.fraction)}${d ? ` (${signed(d.fraction)})` : ''} · Firmen ${fmtMoney(r.totals.business)}${d ? ` (${signed(d.business)})` : ''}`,
      ],
    },
    {
      title: `Buchungen Spieler ${r.windowHours} h`,
      lines: [
        `Zugänge ${fmtMoney(r.money.in)} · Abgänge ${fmtMoney(r.money.out)} · Netto ${signed(r.money.in - r.money.out)} · ${r.money.count} Buchungen`,
        `Fraktionskassen: +${fmtMoney(r.fraction.in)} / -${fmtMoney(r.fraction.out)} (${r.fraction.count}) · Firmenkassen: +${fmtMoney(r.business.in)} / -${fmtMoney(r.business.out)} (${r.business.count})`,
      ],
    },
    { title: 'Größte Eingänge nach Quelle', lines: r.topIn.length ? r.topIn.map(groupLine) : ['keine'] },
    { title: 'Größte Ausgänge nach Quelle', lines: r.topOut.length ? r.topOut.map(groupLine) : ['keine'] },
    {
      title: `Größte Veränderungen je Charakter (auffällig ab ${fmtMoney(r.anomalyThreshold)}: ${r.anomalies})`,
      lines: [...(r.gainers.length ? r.gainers.map(moverLine) : ['kein Zuwachs']), ...r.losers.map(moverLine)],
    },
    {
      title: 'Spieler',
      lines: [`Online ${r.players.online} · Höchststand ${r.players.peak} · Accounts mit Login in ${r.windowHours} h: ${r.players.uniqueLogins} · Charaktere gesamt ${r.characters}`],
    },
  ];
  // OPS2 (14.12.2026): nur in Berichten ab OPS2 vorhanden (ältere gespeicherte Berichte bleiben unverändert)
  if (r.items !== undefined) {
    const it = r.items;
    sections.push({
      title: it ? `Item-Zuwächse ${it.hours} h (Dupe-Frühwarnung ab ${it.amountThreshold} Stück bzw. ${it.movesThreshold} Verschiebungen)` : 'Item-Zuwächse (Dupe-Frühwarnung)',
      lines: it ? itemAnomalyLines(it) : ['Auswertung fehlgeschlagen (siehe Server-Log)'],
      alert: !!it && (it.gains.length > 0 || it.moves.length > 0),
    });
  }
  if (r.consistency !== undefined) {
    const c = r.consistency;
    sections.push({ title: 'Datenkonsistenz', lines: summaryLines(c), alert: !!c && (c.total > 0 || c.errors > 0) });
  }
  return sections;
}

const DISCORD_LIMIT = 4_000;
export function reportEmbeds(r: EconomyReport): DiscordEmbed[] {
  const sections = reportSections(r);
  const header = `${r.kind === 'daily' ? 'Tagesbericht' : 'Bericht'} Wirtschaft ${germanDay(r.day)} (Stand ${r.createdAt})`;
  return sections.map((s, i) => ({
    title: i === 0 ? `${header} – ${s.title}` : s.title,
    description: s.lines.join('\n').slice(0, DISCORD_LIMIT),
    color: (r.anomalies > 0 && i === 4) || s.alert ? '15158332' : '3447003',
  }));
}

/**
 * Gesamtprüfung 13.12.2026: Discord lehnt eine Nachricht ab, wenn alle Embeds zusammen mehr als 6000 Zeichen (Titel +
 * Beschreibung) oder mehr als 10 Embeds haben – bei vielen Quellen/Auffälligkeiten (je Abschnitt bis 4000 Zeichen) kam
 * der Tagesbericht dann gar nicht an. Deshalb auf mehrere Nachrichten aufteilen, Reihenfolge bleibt erhalten.
 */
export const DISCORD_MESSAGE_LIMIT = 6_000;
const DISCORD_MAX_EMBEDS = 10;
const embedSize = (e: DiscordEmbed): number => e.title.length + e.description.length;
export function packEmbeds(embeds: readonly DiscordEmbed[], limit = DISCORD_MESSAGE_LIMIT): DiscordEmbed[][] {
  const out: DiscordEmbed[][] = [];
  let cur: DiscordEmbed[] = [];
  let size = 0;
  for (const e of embeds) {
    const n = embedSize(e);
    if (cur.length > 0 && (size + n > limit || cur.length >= DISCORD_MAX_EMBEDS)) {
      out.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(e);
    size += n;
  }
  if (cur.length > 0) out.push(cur);
  return out;
}
/** Abstand zwischen mehreren Nachrichten (Reihenfolge und Discord-Ratenlimit für Webhooks) */
const MESSAGE_GAP_MS = 1_500;
export function sendReportToDiscord(url: string, r: EconomyReport): void {
  packEmbeds(reportEmbeds(r)).forEach((batch, i) => {
    if (i === 0) sendWebhookEmbeds(url, 'Wirtschaftsbericht', batch);
    else setTimeout(() => sendWebhookEmbeds(url, 'Wirtschaftsbericht', batch), i * MESSAGE_GAP_MS);
  });
}

export function showReport(p: IvPlayer, r: EconomyReport): void {
  notify(p, 'yellow', 'Wirtschaft', `${r.kind === 'daily' ? 'Tagesbericht' : 'Bericht'} ${germanDay(r.day)} (Stand ${r.createdAt})`, 60);
  for (const s of reportSections(r)) notify(p, (s.title.startsWith('Größte Veränderungen') && r.anomalies > 0) || s.alert ? 'orange' : 'grey', s.title.slice(0, 60), s.lines.join(' · '), 60);
}

/* ---------- Planer ---------- */

export interface SchedulerState {
  lastDailyDay: string | null;
  loaded: boolean;
  peak: number;
  running: boolean;
  /** nach einem Fehler erst ab diesem Zeitpunkt erneut versuchen (kein Fehler-Log je Minute) */
  retryAt: number;
}
export const RETRY_MS = 15 * 60_000;
const state: SchedulerState = { lastDailyDay: null, loaded: false, peak: 0, running: false, retryAt: 0 };


function economyWebhook(): string {
  return GetConvar('islandv_webhook_economy', '') || loadConfig().webhooks.admin;
}

/** Bericht erstellen und speichern; für den Tagesbericht zusätzlich Discord. Liefert null, wenn gerade einer läuft. */
export async function runReport(kind: ReportKind, q: Queryable = db(), now = new Date()): Promise<EconomyReport | null> {
  if (state.running) return null;
  state.running = true;
  try {
    const online = players.all().length;
    const report = await buildEconomyReport(q, { kind, now, online, peak: state.peak, anomalyThreshold: S_ANOMALY.get(), top: S_TOP.get() });
    await saveSnapshot(q, report);
    if (kind === 'daily') {
      state.lastDailyDay = report.day;
      state.peak = online;
      if (S_WEBHOOK.get()) sendReportToDiscord(economyWebhook(), report); // Gesamtprüfung 13.12.2026: 6000-Zeichen-Grenze je Nachricht
      log.info(`Tagesbericht ${report.day}: Geldmenge ${fmtMoney(report.totals.total)}${report.delta ? ` (${signed(report.delta.total)})` : ''}, ${report.anomalies} Auffälligkeit(en)`);
    }
    return report;
  } finally {
    state.running = false;
  }
}

export async function schedulerTick(q: Queryable = db(), now = new Date()): Promise<void> {
  state.peak = Math.max(state.peak, players.all().length);
  if (!S_ENABLED.get() || now.getTime() < state.retryAt) return;
  try {
    if (!state.loaded) {
      const [r] = await q.query("SELECT MAX(`day`) AS `day` FROM `economy_snapshot` WHERE `kind` = 'daily'");
      state.lastDailyDay = r?.day ? String(r.day).slice(0, 10) : null;
      state.loaded = true;
    }
    if (!isDueDaily(now, S_HOUR.get(), S_MINUTE.get(), state.lastDailyDay)) return;
    await runReport('daily', q, now);
  } catch (e) {
    state.retryAt = now.getTime() + RETRY_MS;
    log.warn(`Tagesbericht fehlgeschlagen, nächster Versuch in ${RETRY_MS / 60_000} min: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export function resetEconomySchedulerForTests(): void {
  state.lastDailyDay = null;
  state.loaded = false;
  state.peak = 0;
  state.running = false;
  state.retryAt = 0;
}

export function registerEconomyReport(): void {
  command('/wirtschaft', async ({ p, words }) => {
    if (!can(p, OPS_ECONOMY_RIGHTS.economyReport)) return;
    const fresh = (words[1] ?? '').toLowerCase() === 'neu';
    try {
      const r = fresh ? await runReport('manual') : await latestReport(db());
      if (!r) return notify(p, 'red', 'Wirtschaft', fresh ? 'Es wird gerade ein Bericht erstellt – bitte gleich erneut versuchen.' : 'Noch kein Bericht vorhanden – /wirtschaft neu erstellt einen.', 10);
      if (fresh) {
        const c = characterOf(p);
        logAdmin(p, 'Wirtschaft', `${c ? `${c.firstname} ${c.lastname}` : p.displayName}(${p.accountName ?? ''}) hat den Wirtschaftsbericht neu erstellt.`, false);
      }
      showReport(p, r);
    } catch (e) {
      log.warn(`/wirtschaft fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
      notify(p, 'red', 'Wirtschaft', 'Bericht konnte nicht erstellt werden.');
    }
  });
}

export function startEconomyReport(): void {
  stopEconomyReport();
  every('ops-economy-report', TICK_MS, () => schedulerTick());
}
export function stopEconomyReport(): void {
  stop('ops-economy-report');
}
