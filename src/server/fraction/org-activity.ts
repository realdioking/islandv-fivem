import { characterOf, characters, type Character } from '../character/character';
import { lastBackupTime } from '../core/backup';
import { db, type Queryable, type Row } from '../core/db';
import { dbNum as n } from '../core/db-values';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { isBadFraction } from '../../shared/fractions';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import { isSuspended } from '../../shared/suspension';
import { startOfDay, windowsAt } from './duty-time';
import type { StaffTools } from './service-log';
import { memberRight } from './member-rights';

/**
 * ORGACT (Betreiberwunsch 14.12.2026, docs/specs/ORGACT-aktivitaet-protokoll.md) – „Aktivität“ der Gangs und Unternehmen.
 *
 * Betreiber: „gangs und business sollen auch Zeiten anzeigen aber nenn es nicht dienstzeiten. Protokoll falls nur
 * irgendwas wichtiges können was leader sehen sollten.“ Gangs und Firmen kennen keinen Dienst – erfasst wird deshalb die
 * Online-Zeit als Mitglied: ein Abschnitt je Login und Organisation (Gang = Fraktion ab ID 11 wie die Darknet-App,
 * Unternehmen = `inBusiness`/`businessId`). Wer gleichzeitig in einer Gang und einer Firma ist, hat zwei Abschnitte.
 *
 * Anzeigename: ACTIVITY_LABEL („Aktivität“, vom Betreiber noch nicht bestätigt) – einzige Stelle; die Laptop-Knöpfe
 * und Fenster bekommen ihn vom Server (staffTools.dutyLabel, label der Antworten).
 *
 * Kein Tick je Spieler (Betreibervorgabe):
 * - Abschnitt beginnt beim Laden des Charakters (characterLoaded) bzw. beim Eintritt, endet beim Verlassen
 *   (playerLeaving), beim Charakterwechsel (characterLoaded eines anderen Charakters desselben Accounts), beim Austritt
 *   und beim geplanten Neustart (serverShutdown).
 * - Ein-/Austritte laufen im Bestand über viele Wege (Einladung annehmen, Kick, /sf, Firma schließen …). Statt jede
 *   Stelle anzufassen, gleicht ein gemeinsamer Abgleich alle 60 s NUR im Speicher ab (Mitgliedschaft am Charakter vs.
 *   offene Abschnitte, keine Datenbank, solange sich nichts ändert) – höchstens eine Minute Verzug.
 * - `last_seen` aller offenen Abschnitte schreibt EINE Abfrage alle 5 Minuten fort; beim Start schließt
 *   closeStaleActivitySessions offene Zeilen eines Absturzes mit diesem Wert (keine Phantomstunden).
 * - Mitternacht wird nicht geteilt: Heute/Woche/letzte Woche/Monat werden als Überlappung der Abschnitte mit dem
 *   jeweiligen Zeitraum berechnet (activityTotals).
 *
 * Leitung (sieht alle Mitglieder und das Protokoll): Gang ab Rang orgActivity.gangLeadMinRank (Standard 10 = Leitung der
 * Darknet-App, LEAD_RANK in laptop/darknet.ts), Unternehmen der Besitzer, Manager auch (orgActivity.businessManagersLead, Standard an seit 15.12.2026).
 */
const log = createLogger('org-activity');
const CATEGORY = 'Aktivität & Protokoll (Gangs/Unternehmen)';

/** Anzeigename des Knopfs/Fensters – Betreiber hat „Aktivität“ noch nicht bestätigt, deshalb nur hier */
export const ACTIVITY_LABEL = 'Aktivität';
/** Anzeigename des Protokolls der Gangs/Unternehmen (bei Staatsfraktionen „Dienstprotokoll“) */
export const ORG_LOG_LABEL = 'Protokoll';

export const HEARTBEAT_MS = 5 * 60_000;
export const SYNC_MS = 60_000;
const DAY_MS = 86_400_000;
const BATCH_SIZE = 5000;
const MAX_BATCHES = 100;

export const ORG_ACTIVITY_SETTINGS = {
  gangLeadMinRank: defineSetting({
    key: 'orgActivity.gangLeadMinRank',
    label: 'Gangs: Mindestrang für Aktivität aller Mitglieder und Protokoll',
    category: CATEGORY,
    hint: 'Eigene Aktivität sieht jedes Mitglied; ab diesem Rang die aller Mitglieder und das Protokoll (Standard 10 = Gang-Leitung)',
    type: 'int',
    default: 10,
    min: 0,
    max: 12,
  }),
  businessManagersLead: defineSetting({
    key: 'orgActivity.businessManagersLead',
    label: 'Unternehmen: Manager sehen Aktivität aller Mitglieder und Protokoll',
    category: CATEGORY,
    hint: 'aus = nur der Besitzer; eigene Aktivität sieht jedes Mitglied',
    type: 'bool',
    default: true, // 15.12.2026 Betreiber: „bei Firmen soll es auch der Manager sehen“
  }),
  retentionDays: defineSetting({
    key: 'orgActivity.retentionDays',
    label: 'Aktivität (Gangs/Unternehmen) aufbewahren (Tage)',
    category: CATEGORY,
    hint: 'ältere Abschnitte werden täglich gelöscht (nur mit Sicherung < 24 h)',
    type: 'int',
    default: 90,
    min: 35,
    max: 730,
  }),
};

export type OrgType = 'fraction' | 'business';
export type ActivityScope = 'gang' | 'business';
export const isActivityScope = (v: string): v is ActivityScope => v === 'gang' || v === 'business';

/* ---------- Leitung ---------- */

export const gangLeadMinRank = (): number => ORG_ACTIVITY_SETTINGS.gangLeadMinRank.get();
/** Gang mit Aktivitätserfassung (wie die Darknet-App: Fraktion ab ID 11) */
export const isActivityGang = (fractionId: number): boolean => isBadFraction(fractionId);
/**
 * Gang-Leitung für die Aktivität aller Mitglieder. FRAKRECHTE 16.12.2026: Recht dutyTimesAll (fraction/service-log.ts,
 * Vorgabe für Gangs orgActivity.gangLeadMinRank) – über den Schlüssel, weil service-log dieses Modul importiert.
 */
export const isGangLead = (c: Pick<Character, 'characterId' | 'fractionId' | 'fracRank'>): boolean => isActivityGang(c.fractionId) && memberRight(c, 'dutyTimesAll');
export const isBusinessLead = (m: { owner: boolean; coOwner: boolean } | undefined): boolean =>
  !!m && (m.owner || (m.coOwner && ORG_ACTIVITY_SETTINGS.businessManagersLead.get()));

/**
 * Knöpfe in den Verwaltungslisten der Darknet-/Unternehmens-App (nur Anzeige – jede Abfrage prüft der Server erneut).
 * Gleiche Felder wie staffTools der Staats-Laptops (fraction/service-log.ts), dazu die Beschriftung und der Bereich.
 */
export interface OrgStaffTools extends StaffTools {
  dutyLabel: string;
  logLabel: string;
  /** Bereich für laptop_activity_* und laptop_servicelog_open */
  scope: ActivityScope;
}
/** Darknet-App: jedes Gang-Mitglied eigene Aktivität, Leitung (gangLeadMinRank) alle Mitglieder und das Protokoll */
export function gangStaffTools(c: Pick<Character, 'characterId' | 'fractionId' | 'fracRank' | 'suspend'>): OrgStaffTools {
  const gang = isActivityGang(c.fractionId);
  const lead = gang && isGangLead(c);
  // FRAKRECHTE 16.12.2026: Protokoll eigenes Recht serviceLog (Vorgabe ebenfalls gangLeadMinRank)
  const protocol = gang && memberRight(c, 'serviceLog') && !isSuspended(c);
  return { dutyTime: gang, dutyTimeAll: lead, serviceLog: protocol, dutyLabel: ACTIVITY_LABEL, logLabel: ORG_LOG_LABEL, scope: 'gang' };
}
/** Unternehmens-App: jedes Mitglied eigene Aktivität, Besitzer (Manager per Einstellung) alle Mitglieder und das Protokoll */
export function businessStaffTools(me: { owner: boolean; coOwner: boolean } | undefined): OrgStaffTools {
  const lead = isBusinessLead(me);
  return { dutyTime: !!me, dutyTimeAll: lead, serviceLog: lead, dutyLabel: ACTIVITY_LABEL, logLabel: ORG_LOG_LABEL, scope: 'business' };
}

/* ---------- laufende Abschnitte ---------- */

export type EndReason = 'leave' | 'switch' | 'left_org' | 'shutdown' | 'restart';

export interface ActivitySession {
  id: number;
  type: OrgType;
  ownerId: number;
  characterId: number;
  accountId: number;
  startedAt: number;
}

const open = new Map<string, ActivitySession>();
const chains = new Map<number, Promise<void>>();
const key = (type: OrgType, characterId: number) => `${type}:${characterId}`;

export const openActivitySession = (type: OrgType, characterId: number): ActivitySession | undefined => open.get(key(type, characterId));
export const openActivitySessions = (): ActivitySession[] => [...open.values()];

/** Alle Änderungen eines Charakters nacheinander (Insert muss vor dem Schließen fertig sein) */
function enqueue(characterId: number, fn: () => Promise<void>): Promise<void> {
  const prev = chains.get(characterId) ?? Promise.resolve();
  const next = prev.then(fn).catch((e: unknown) => log.error(`Aktivität von Charakter ${characterId} nicht erfasst`, e));
  chains.set(characterId, next);
  void next.then(() => {
    if (chains.get(characterId) === next) chains.delete(characterId);
  });
  return next;
}

/** Organisation(en), in denen der Charakter jetzt erfasst werden soll */
export function wantedOrgs(c: Pick<Character, 'loaded' | 'online' | 'fractionId' | 'inBusiness' | 'businessId'>): Map<OrgType, number> {
  const m = new Map<OrgType, number>();
  if (!c.loaded || !c.online) return m;
  if (isActivityGang(c.fractionId)) m.set('fraction', c.fractionId);
  if (c.inBusiness && c.businessId > 0) m.set('business', c.businessId);
  return m;
}

async function start(c: Pick<Character, 'characterId' | 'accountId'>, type: OrgType, ownerId: number, at: number): Promise<void> {
  const when = toDbDateTime(new Date(at));
  const r = await db().execute(
    'INSERT INTO `org_activity_session` (`owner_type`, `owner_id`, `character_id`, `started_at`, `last_seen`) VALUES (?, ?, ?, ?, ?)',
    [type, ownerId, c.characterId, when, when],
  );
  open.set(key(type, c.characterId), { id: r.insertId, type, ownerId, characterId: c.characterId, accountId: c.accountId, startedAt: at });
}

async function close(s: ActivitySession, at: number, reason: EndReason): Promise<void> {
  if (open.get(key(s.type, s.characterId)) === s) open.delete(key(s.type, s.characterId));
  const when = toDbDateTime(new Date(Math.max(at, s.startedAt)));
  await db().execute('UPDATE `org_activity_session` SET `ended_at` = ?, `last_seen` = ?, `end_reason` = ? WHERE `id` = ? AND `ended_at` IS NULL', [
    when,
    when,
    reason,
    s.id,
  ]);
}

async function reconcile(c: Character, now: number): Promise<void> {
  const want = wantedOrgs(c);
  for (const type of ['fraction', 'business'] as const) {
    const s = open.get(key(type, c.characterId));
    const ownerId = want.get(type);
    if (s && s.ownerId !== ownerId) await close(s, now, ownerId === undefined && !c.online ? 'leave' : 'left_org');
    if (ownerId !== undefined && !open.has(key(type, c.characterId))) await start(c, type, ownerId, now);
  }
}

/** Mitgliedschaft abgleichen (fire-and-forget erlaubt, Fehler werden protokolliert). Liefert das Promise (Tests). */
export function syncOrgActivity(c: Character, now = Date.now()): Promise<void> {
  return enqueue(c.characterId, () => reconcile(c, now));
}

/** Alle offenen Abschnitte eines Charakters schließen */
function closeAllOf(characterId: number, at: number, reason: EndReason): Promise<void> {
  return enqueue(characterId, async () => {
    for (const s of [...open.values()]) if (s.characterId === characterId) await close(s, at, reason);
  });
}

/** Laden eines Charakters: Abschnitte anderer Charaktere desselben Accounts beenden (Charakterwechsel), dann abgleichen */
export async function onActivityCharacterLoaded(c: Character, now = Date.now()): Promise<void> {
  const others = new Set<number>();
  for (const s of open.values()) if (s.accountId === c.accountId && s.characterId !== c.characterId) others.add(s.characterId);
  await Promise.all([...others].map((id) => closeAllOf(id, now, 'switch')));
  await syncOrgActivity(c, now);
}

/** Verlassen: alle Abschnitte des Charakters beenden (Charakter ist noch eingetragen) */
export const endActivityOnLeave = (c: Character, now = Date.now()): Promise<void> => closeAllOf(c.characterId, now, 'leave');

/** Abgleich (alle 60 s, nur Speicher): Austritte/Eintritte über beliebige Wege und Charaktere ohne Verlassen-Hook */
export async function activitySync(now = Date.now()): Promise<void> {
  const online = new Map<number, Character>();
  for (const c of characters.values()) if (c.loaded) online.set(c.characterId, c);
  const jobs: Promise<void>[] = [];
  const gone = new Set<number>();
  for (const s of open.values()) if (!online.has(s.characterId)) gone.add(s.characterId);
  for (const id of gone) jobs.push(closeAllOf(id, now, 'leave'));
  for (const c of online.values()) {
    const want = wantedOrgs(c);
    const f = open.get(key('fraction', c.characterId));
    const b = open.get(key('business', c.characterId));
    if (f?.ownerId === want.get('fraction') && b?.ownerId === want.get('business')) continue;
    jobs.push(syncOrgActivity(c, now));
  }
  await Promise.all(jobs);
}

/** Gemeinsamer Herzschlag: EINE Abfrage für alle offenen Abschnitte */
export async function activityHeartbeat(now = Date.now(), q: Queryable = db()): Promise<void> {
  if (!open.size) return;
  await q.execute('UPDATE `org_activity_session` SET `last_seen` = ? WHERE `ended_at` IS NULL', [toDbDateTime(new Date(now))]);
}

/** Geplanter Neustart: alle laufenden Abschnitte beenden */
export async function closeAllActivitySessions(reason: EndReason, now = Date.now()): Promise<number> {
  const ids = new Set([...open.values()].map((s) => s.characterId));
  await Promise.all([...ids].map((id) => closeAllOf(id, now, reason)));
  return ids.size;
}

/** Start: offene Zeilen eines Absturzes/harten Neustarts mit dem letzten Herzschlag schließen */
export async function closeStaleActivitySessions(q: Queryable = db()): Promise<number> {
  open.clear();
  const r = await q.execute("UPDATE `org_activity_session` SET `ended_at` = `last_seen`, `end_reason` = 'restart' WHERE `ended_at` IS NULL");
  return r.affectedRows;
}

/* ---------- Auswertung ---------- */

export interface ActivityTotals {
  /** Sekunden: heute, diese Woche (ab Mo 00:00), letzte Woche, dieser Monat */
  today: number;
  week: number;
  lastWeek: number;
  month: number;
  /** Ende des letzten Abschnitts bzw. jetzt (online) */
  lastSeen: Date | null;
}
export const emptyActivityTotals = (): ActivityTotals => ({ today: 0, week: 0, lastWeek: 0, month: 0, lastSeen: null });

const overlap = (from: number, to: number, a: number, b: number): number => Math.max(0, Math.min(to, b) - Math.max(from, a)) / 1000;

/** Abschnitt [start, end) auf die Zeiträume verteilen (Mitternacht/Wochen-/Monatswechsel ohne Teilung der Zeilen) */
export function addSpan(t: ActivityTotals, start: number, end: number, now: number): void {
  if (end <= start) return;
  const w = windowsAt(now);
  const today = startOfDay(now);
  t.today += overlap(start, end, today, now);
  t.week += overlap(start, end, w.week, now);
  t.lastWeek += overlap(start, end, w.lastWeek, w.week);
  t.month += overlap(start, end, w.month, now);
  if (!t.lastSeen || end > t.lastSeen.getTime()) t.lastSeen = new Date(end);
}

/** Ende eines Abschnitts: beendet → ended_at, läuft (im Speicher) → jetzt, offen ohne Speicher → last_seen */
function spanEnd(r: Row, now: number): { start: number; end: number; running: boolean } | null {
  const start = parseDbDate(r.started_at)?.getTime();
  if (start === undefined) return null;
  const ended = parseDbDate(r.ended_at);
  if (ended) return { start, end: ended.getTime(), running: false };
  const live = [...open.values()].some((s) => s.id === n(r.id));
  const seen = parseDbDate(r.last_seen)?.getTime() ?? start;
  return { start, end: live ? Math.max(now, start) : seen, running: live };
}

/** Summen je Charakter einer Organisation (characterId gesetzt: nur dieser Charakter) */
export async function activityTotals(type: OrgType, ownerId: number, characterId: number | null, now = Date.now(), q: Queryable = db()): Promise<Map<number, ActivityTotals>> {
  const w = windowsAt(now);
  const where = ['`owner_type` = ?', '`owner_id` = ?', '(`ended_at` IS NULL OR `ended_at` >= ?)'];
  const params: (string | number)[] = [type, ownerId, toDbDateTime(new Date(w.from))];
  if (characterId !== null) {
    where.push('`character_id` = ?');
    params.push(characterId);
  }
  const rows = await q.query(`SELECT \`id\`, \`character_id\`, \`started_at\`, \`ended_at\`, \`last_seen\` FROM \`org_activity_session\` WHERE ${where.join(' AND ')}`, params);
  const map = new Map<number, ActivityTotals>();
  for (const r of rows) {
    const span = spanEnd(r, now);
    if (!span) continue;
    const id = n(r.character_id);
    const t = map.get(id) ?? emptyActivityTotals();
    addSpan(t, span.start, span.end, now);
    map.set(id, t);
  }
  return map;
}

export interface ActivitySessionRow {
  id: number;
  startedAt: Date | null;
  endedAt: Date | null;
  running: boolean;
  seconds: number;
  endReason: string;
}

/** Letzte Abschnitte eines Mitglieds in einer Organisation (neueste zuerst) */
export async function recentActivitySessions(type: OrgType, ownerId: number, characterId: number, limit: number, now = Date.now(), q: Queryable = db()): Promise<ActivitySessionRow[]> {
  const rows = await q.query(
    'SELECT `id`, `started_at`, `ended_at`, `last_seen`, `end_reason` FROM `org_activity_session` WHERE `owner_type` = ? AND `owner_id` = ? AND `character_id` = ? ORDER BY `started_at` DESC, `id` DESC LIMIT ?',
    [type, ownerId, characterId, limit],
  );
  return rows.map((r) => {
    const span = spanEnd(r, now);
    return {
      id: n(r.id),
      startedAt: parseDbDate(r.started_at),
      endedAt: span && !span.running ? new Date(span.end) : null,
      running: !!span?.running,
      seconds: span ? Math.max(0, Math.round((span.end - span.start) / 1000)) : 0,
      endReason: r.end_reason === null || r.end_reason === undefined ? '' : String(r.end_reason),
    };
  });
}

/* ---------- Aufbewahrung ---------- */

export interface ActivityRetentionResult {
  skipped?: string;
  deleted: number;
}

/** Abschnitte älter als orgActivity.retentionDays löschen – nur mit Sicherung < 24 h (wie fraction/duty-time.ts) */
export async function runActivityRetention(opts: { now?: number; backupAt?: () => Promise<Date | null>; q?: Queryable } = {}): Promise<ActivityRetentionResult> {
  const now = opts.now ?? Date.now();
  const q = opts.q ?? db();
  const backupAt = await (opts.backupAt ?? lastBackupTime)().catch(() => null);
  if (!backupAt || now - backupAt.getTime() > DAY_MS) {
    const skipped = backupAt ? 'letzte Sicherung älter als 24 h' : 'keine Sicherung gefunden';
    log.warn(`Aktivitäts-Aufbewahrung übersprungen: ${skipped}`);
    return { skipped, deleted: 0 };
  }
  const today = new Date(now);
  const cutoff = toDbDateTime(new Date(today.getFullYear(), today.getMonth(), today.getDate() - ORG_ACTIVITY_SETTINGS.retentionDays.get()));
  let deleted = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const r = await q.execute(`DELETE FROM \`org_activity_session\` WHERE \`started_at\` < ? AND \`ended_at\` IS NOT NULL LIMIT ${BATCH_SIZE}`, [cutoff]);
    deleted += r.affectedRows;
    if (r.affectedRows < BATCH_SIZE) break;
  }
  if (deleted) log.info(`Aktivitäts-Aufbewahrung: ${deleted} Abschnitte vor ${cutoff} gelöscht`);
  return { deleted };
}

/* ---------- Registrierung ---------- */

let lastRetentionDay = -1;

export function registerOrgActivity(): void {
  hooks.characterLoaded.add('orgActivity', (p) => {
    const c = characterOf(p);
    if (c) void onActivityCharacterLoaded(c);
  });
  hooks.playerLeaving.add('orgActivity', async (p) => {
    const c = characterOf(p);
    if (c) await endActivityOnLeave(c);
  });
  hooks.serverShutdown.add('orgActivity', async () => {
    const count = await closeAllActivitySessions('shutdown');
    if (count) log.info(`Aktivität: Abschnitte von ${count} Charakteren zum Neustart beendet`);
  });
  every('orgActivitySync', SYNC_MS, () => activitySync());
  every('orgActivityHeartbeat', HEARTBEAT_MS, () => activityHeartbeat());
  every('orgActivityRetention', 3_600_000, async () => {
    const day = startOfDay(Date.now());
    if (day === lastRetentionDay) return;
    const r = await runActivityRetention();
    if (!r.skipped) lastRetentionDay = day;
  });
}

/** Für Tests */
export function resetOrgActivity(): void {
  open.clear();
  chains.clear();
  lastRetentionDay = -1;
}
