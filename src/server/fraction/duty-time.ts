import { trackAchievement } from '../character/achievements';
import { characterOf, characters, type Character } from '../character/character';
import { lastBackupTime } from '../core/backup';
import { db, type Queryable, type Row } from '../core/db';
import { dbNum as n } from '../core/db-values';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import type { Vec3 } from '../core/player';
import { defineSetting, type ServerSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { Fraction, PUBLIC_SERVICE_FRACTIONS } from '../../shared/fractions';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';

/**
 * DUTY – Dienstzeiterfassung der Staatsfraktionen (Betreiberwunsch 13.12.2026, Spezifikation docs/specs/DUTY-dienstzeiten.md).
 *
 * Erfasst wird jeder Dienstabschnitt des öffentlichen Dienstes (PUBLIC_SERVICE_FRACTIONS: SAMD, SAPD, FIB, DMV, DOJ/GOV,
 * Army; Gangs und Weazel News haben keinen Dienst). Firmen (Business) kennen keinen Dienststatus – keine Erfassung.
 *
 * Grundsatz: Der Zustand am Charakter (`duty`, `specialduty`, `fractionId`) ist maßgeblich; dieses Modul gleicht nur ab
 * (`syncDutyTime`). Aufgerufen wird es
 * - sofort an den zentralen Stellen (fraction/core.ts changeDuty, changeSpecialDuty, endDutyStatus, applyDutyStatus),
 * - beim Laden des Charakters (Dienst bleibt über einen Relog erhalten) und beim Verlassen (Sitzung endet),
 * - jede Minute für alle Online-Charaktere – das fängt auch Wege ab, die Flags direkt setzen (Kündigung, Fraktionswechsel,
 *   /sf …), mit höchstens einer Minute Verzug.
 *
 * Gezählt wird nur Zeit mit Bewegung: Bewegt sich der Spieler länger als `dutyTime.afkMinutes` weder (Position > 2 m)
 * noch dreht er sich (> 20°), zählt die Zeit danach als AFK (nicht als Dienst), bis er sich wieder bewegt. Die Minuten bis
 * zur Grenze zählen weiter (kein rückwirkender Abzug – zugänglich statt Hardcore). Eine vorhandene serverseitige AFK-
 * Erkennung gibt es nicht (afk_kick kommt vom Client und ist nicht vertrauenswürdig).
 *
 * Abschnitte werden um Mitternacht geteilt (Woche/Monat werden nach `started_at` summiert). Beim Start schließt
 * closeStaleDutySessions offene Zeilen eines Absturzes mit dem letzten Herzschlag – keine Phantomstunden.
 * Je Charakter laufen alle Änderungen über eine Warteschlange, damit sich Insert/Update nicht überholen.
 */
const log = createLogger('duty-time');
const CATEGORY = 'Dienstzeiten';

export const TICK_MS = 60_000;
const DAY_MS = 86_400_000;
/** Bewegung: Position mehr als 2 m oder Blickrichtung mehr als 20° geändert */
export const MOVE_METERS = 2;
export const TURN_DEGREES = 20;
const BATCH_SIZE = 5000;
const MAX_BATCHES = 100;

export const DUTY_SETTINGS = {
  afkMinutes: defineSetting({
    key: 'dutyTime.afkMinutes',
    label: 'Dienstzeiten: ohne Bewegung zählt nicht mehr nach',
    category: CATEGORY,
    hint: 'Minuten ohne Bewegung, danach zählt die Zeit als AFK (0 = AFK-Erkennung aus)',
    type: 'int',
    default: 15,
    min: 0,
    max: 240,
  }),
  retentionDays: defineSetting({
    key: 'dutyTime.retentionDays',
    label: 'Dienstzeiten aufbewahren (Tage)',
    category: CATEGORY,
    hint: 'ältere Abschnitte werden täglich gelöscht (nur mit Sicherung < 24 h)',
    type: 'int',
    default: 90,
    min: 35,
    max: 730,
  }),
  // LAPSTAFF 14.12.2026: bisher fest LEAD_RANK (10) in laptop/duty-time.ts – jetzt einstellbar, Standard unverändert 10
  viewOthersMinRank: defineSetting({
    key: 'dutyTime.viewOthersMinRank',
    label: 'Dienstzeiten: Mindestrang für die Zeiten anderer Mitglieder',
    category: CATEGORY,
    hint: 'Eigene Dienstzeiten sieht jedes Mitglied; ab diesem Rang auch die aller Mitglieder der eigenen Fraktion',
    type: 'int',
    default: 10,
    min: 0,
    max: 12,
  }),
};

/** Anzeigename je Fraktion (Laptop, Einstellungen) */
export const DUTY_FRACTION_LABEL: Readonly<Record<number, string>> = {
  [Fraction.SAMD]: 'SAMD/LSMC',
  [Fraction.SAPD]: 'SAPD/LSPD',
  [Fraction.FIB]: 'FIB',
  [Fraction.DMV]: 'DMV/Fahrschule',
  [Fraction.DOJ]: 'DOJ/GOV',
  [Fraction.ARMY]: 'U.S. Army',
};
const MIN_KEY: Readonly<Record<number, string>> = {
  [Fraction.SAMD]: 'Samd',
  [Fraction.SAPD]: 'Sapd',
  [Fraction.FIB]: 'Fib',
  [Fraction.DMV]: 'Dmv',
  [Fraction.DOJ]: 'Doj',
  [Fraction.ARMY]: 'Army',
};
/** Wochen-Mindeststunden je Fraktion (0 = aus) – nur Anzeige (rot), keine Strafe */
export const MIN_HOURS: Readonly<Record<number, ServerSetting<number>>> = Object.fromEntries(
  PUBLIC_SERVICE_FRACTIONS.map((id) => [
    id,
    defineSetting({
      key: `dutyTime.minHours${MIN_KEY[id]}`,
      label: `Dienstzeiten: Wochen-Mindeststunden ${DUTY_FRACTION_LABEL[id]}`,
      category: CATEGORY,
      hint: '0 = aus; nur rote Anzeige für die Leitung, keine automatische Strafe',
      type: 'int',
      default: 0,
      min: 0,
      max: 80,
    }),
  ]),
);
export const minHoursOf = (fractionId: number): number => MIN_HOURS[fractionId]?.get() ?? 0;

export const isDutyTracked = (fractionId: number): boolean => PUBLIC_SERVICE_FRACTIONS.includes(fractionId);

/* ---------- reine Hilfsfunktionen (getestet) ---------- */

export const startOfDay = (ms: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
/** Nächste lokale Mitternacht nach `ms` (DST-sicher über den Kalender) */
export const nextMidnight = (ms: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
};
/** Montag 00:00 der Woche von `ms` (Serverzeit) */
export const weekStart = (ms: number): number => {
  const d = new Date(ms);
  const back = (d.getDay() + 6) % 7; // Mo = 0 … So = 6
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
};
export const monthStart = (ms: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
};

/**
 * Zeit [from, to) in gezählt/AFK aufteilen. Ab `lastMoveAt + afkLimitMs` ist der Spieler AFK; afkLimitMs ≤ 0 = aus.
 * Ergebnis in Sekunden (Bruchteile, gerundet wird beim Speichern).
 */
export function splitActive(from: number, to: number, lastMoveAt: number, afkLimitMs: number): { active: number; afk: number } {
  if (to <= from) return { active: 0, afk: 0 };
  if (afkLimitMs <= 0) return { active: (to - from) / 1000, afk: 0 };
  const afkFrom = Math.min(to, Math.max(from, lastMoveAt + afkLimitMs));
  return { active: (afkFrom - from) / 1000, afk: (to - afkFrom) / 1000 };
}

const headingDiff = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};
/** Hat sich der Spieler seit der letzten Messung bewegt oder gedreht? (erste Messung zählt als Bewegung) */
export function hasMoved(prev: Vec3 | null, prevHeading: number | null, pos: Vec3, heading: number): boolean {
  if (!prev || prevHeading === null) return true;
  const dx = pos.x - prev.x;
  const dy = pos.y - prev.y;
  const dz = pos.z - prev.z;
  return dx * dx + dy * dy + dz * dz > MOVE_METERS * MOVE_METERS || headingDiff(prevHeading, heading) > TURN_DEGREES;
}

/* ---------- laufende Abschnitte ---------- */

export type EndReason = 'off' | 'switch' | 'leave' | 'midnight' | 'shutdown' | 'restart';

export interface DutySession {
  id: number;
  characterId: number;
  fractionId: number;
  rank: number;
  special: boolean;
  startedAt: number;
  lastTick: number;
  lastMoveAt: number;
  lastPos: Vec3 | null;
  lastHeading: number | null;
  active: number;
  afk: number;
  /** zuletzt gespeicherte gezählte Sekunden (für die Live-Anzeige) */
  persistedActive: number;
  /** für Erfolge (ACH) bereits gezählte volle Dienstminuten dieses Abschnitts */
  trackedMinutes: number;
}

const open = new Map<number, DutySession>();
const chains = new Map<number, Promise<void>>();

/** Für Laptop/Tests: laufender Abschnitt eines Charakters */
export const openDutySession = (characterId: number): DutySession | undefined => open.get(characterId);
export const openDutySessions = (): DutySession[] => [...open.values()];

/** Alle Änderungen eines Charakters nacheinander (Insert muss vor Update/Close fertig sein) */
function enqueue(characterId: number, fn: () => Promise<void>): Promise<void> {
  const prev = chains.get(characterId) ?? Promise.resolve();
  const next = prev.then(fn).catch((e: unknown) => log.error(`Dienstzeit von Charakter ${characterId} nicht erfasst`, e));
  chains.set(characterId, next);
  void next.then(() => {
    if (chains.get(characterId) === next) chains.delete(characterId);
  });
  return next;
}

const wantsSession = (c: Character): boolean => c.loaded && c.online && c.duty && isDutyTracked(c.fractionId);

function observe(s: DutySession, c: Character, now: number): void {
  let pos: Vec3;
  let heading: number;
  try {
    pos = c.player.position;
    heading = c.player.heading;
  } catch {
    return; // Ped weg (Verlassen) – keine Bewegung messbar
  }
  if (hasMoved(s.lastPos, s.lastHeading, pos, heading)) s.lastMoveAt = now;
  s.lastPos = pos;
  s.lastHeading = heading;
}

function account(s: DutySession, to: number): void {
  if (to <= s.lastTick) return;
  const r = splitActive(s.lastTick, to, s.lastMoveAt, DUTY_SETTINGS.afkMinutes.get() * 60_000);
  s.active += r.active;
  s.afk += r.afk;
  s.lastTick = to;
}

const secs = (v: number): number => Math.max(0, Math.round(v));

async function persist(s: DutySession, now: number, q: Queryable = db()): Promise<void> {
  await q.execute('UPDATE `duty_session` SET `last_seen` = ?, `active_seconds` = ?, `afk_seconds` = ? WHERE `id` = ? AND `ended_at` IS NULL', [
    toDbDateTime(new Date(now)),
    secs(s.active),
    secs(s.afk),
    s.id,
  ]);
  s.persistedActive = secs(s.active);
}

async function close(s: DutySession, at: number, reason: EndReason): Promise<void> {
  if (open.get(s.characterId) === s) open.delete(s.characterId);
  account(s, at);
  const when = toDbDateTime(new Date(at));
  await db().execute(
    'UPDATE `duty_session` SET `ended_at` = ?, `last_seen` = ?, `active_seconds` = ?, `afk_seconds` = ?, `end_reason` = ? WHERE `id` = ? AND `ended_at` IS NULL',
    [when, when, secs(s.active), secs(s.afk), reason, s.id],
  );
}

async function start(c: Pick<Character, 'characterId' | 'fractionId' | 'fracRank' | 'specialduty'>, at: number, carry?: DutySession): Promise<DutySession> {
  const when = toDbDateTime(new Date(at));
  const r = await db().execute(
    'INSERT INTO `duty_session` (`character_id`, `fraction_id`, `fraction_rank`, `special`, `started_at`, `last_seen`) VALUES (?, ?, ?, ?, ?, ?)',
    [c.characterId, c.fractionId, c.fracRank, c.specialduty ? 1 : 0, when, when],
  );
  const s: DutySession = {
    id: r.insertId,
    characterId: c.characterId,
    fractionId: c.fractionId,
    rank: c.fracRank,
    special: c.specialduty,
    startedAt: at,
    lastTick: at,
    lastMoveAt: carry ? carry.lastMoveAt : at,
    lastPos: carry ? carry.lastPos : null,
    lastHeading: carry ? carry.lastHeading : null,
    active: 0,
    afk: 0,
    persistedActive: 0,
    trackedMinutes: 0,
  };
  open.set(c.characterId, s);
  return s;
}

/** Mitternacht(e) seit dem Beginn: bis Mitternacht abrechnen, schließen, gleichen Dienst ab Mitternacht neu beginnen */
async function splitAtMidnight(s: DutySession, now: number): Promise<DutySession> {
  let cur = s;
  for (let midnight = nextMidnight(cur.startedAt); midnight <= now; midnight = nextMidnight(cur.startedAt)) {
    await close(cur, midnight, 'midnight');
    cur = await start({ characterId: cur.characterId, fractionId: cur.fractionId, fracRank: cur.rank, specialduty: cur.special }, midnight, cur);
  }
  return cur;
}

async function reconcile(c: Character, now: number): Promise<void> {
  let s = open.get(c.characterId);
  const want = wantsSession(c);
  if (s) {
    observe(s, c, now);
    s = await splitAtMidnight(s, now);
    if (!want) await close(s, now, c.online ? 'off' : 'leave');
    else if (s.fractionId !== c.fractionId || s.special !== c.specialduty) await close(s, now, 'switch');
  }
  if (want && !open.has(c.characterId)) {
    const ns = await start(c, now, s);
    observe(ns, c, now);
  }
}

/**
 * Dienststatus abgleichen – nach jeder Änderung an duty/specialduty/Fraktion aufrufen (fire-and-forget erlaubt,
 * Fehler werden protokolliert). Liefert das Promise der Warteschlange (Tests).
 */
export function syncDutyTime(c: Character, now = Date.now()): Promise<void> {
  return enqueue(c.characterId, () => reconcile(c, now));
}

/** Abschnitt beim Verlassen beenden (playerLeaving – Charakter ist noch eingetragen) */
export function endDutyTimeOnLeave(c: Character, now = Date.now()): Promise<void> {
  return enqueue(c.characterId, async () => {
    const s = open.get(c.characterId);
    if (!s) return;
    observe(s, c, now);
    const cur = await splitAtMidnight(s, now);
    await close(cur, now, 'leave');
  });
}

/** Minutentakt: Bewegung messen, abrechnen, abgleichen, Herzschlag speichern */
export async function dutyTimeTick(now = Date.now()): Promise<void> {
  const online = new Map<number, Character>();
  for (const c of characters.values()) if (c.loaded) online.set(c.characterId, c);
  const jobs: Promise<void>[] = [];
  for (const s of [...open.values()]) {
    const c = online.get(s.characterId);
    if (!c) {
      // Charakter ohne Verlassen-Hook verschwunden (z. B. Charakterwechsel) – am letzten Takt beenden
      jobs.push(
        enqueue(s.characterId, async () => {
          if (open.get(s.characterId) !== s) return;
          const cur = await splitAtMidnight(s, s.lastTick);
          await close(cur, cur.lastTick, 'leave');
        }),
      );
    }
  }
  for (const c of online.values()) {
    if (!open.has(c.characterId) && !wantsSession(c)) continue;
    jobs.push(
      enqueue(c.characterId, async () => {
        await reconcile(c, now);
        const s = open.get(c.characterId);
        if (s) {
          account(s, now);
          await persist(s, now);
          // Erfolge (ACH): neu gezählte volle Minuten aktiven Dienstes (erst nach erfolgreichem Speichern, AFK zählt nicht)
          const minutes = Math.floor(s.active / 60) - s.trackedMinutes; // s.active in Sekunden
          if (minutes > 0) {
            s.trackedMinutes += minutes;
            trackAchievement(c, 'dutyMinutes', minutes);
          }
        }
      }),
    );
  }
  await Promise.all(jobs);
}

/** Alle laufenden Abschnitte beenden (geplanter Neustart) */
export async function closeAllDutySessions(reason: EndReason, now = Date.now()): Promise<number> {
  const list = [...open.values()];
  await Promise.all(
    list.map((s) =>
      enqueue(s.characterId, async () => {
        if (open.get(s.characterId) !== s) return;
        const cur = await splitAtMidnight(s, now);
        await close(cur, now, reason);
      }),
    ),
  );
  return list.length;
}

/** Start: offene Zeilen eines Absturzes/harten Neustarts mit dem letzten Herzschlag schließen */
export async function closeStaleDutySessions(q: Queryable = db()): Promise<number> {
  open.clear();
  const r = await q.execute("UPDATE `duty_session` SET `ended_at` = `last_seen`, `end_reason` = 'restart' WHERE `ended_at` IS NULL");
  return r.affectedRows;
}

/* ---------- Auswertung ---------- */

export interface DutyTotals {
  /** gezählte Sekunden: diese Woche (ab Mo 00:00), letzte Woche, dieser Monat */
  week: number;
  lastWeek: number;
  month: number;
  /** letzter Herzschlag/Ende eines Abschnitts */
  lastSeen: Date | null;
}
export const emptyTotals = (): DutyTotals => ({ week: 0, lastWeek: 0, month: 0, lastSeen: null });

export interface Windows {
  week: number;
  lastWeek: number;
  month: number;
  from: number;
}
export const windowsAt = (now: number): Windows => {
  const week = weekStart(now);
  const lastWeek = weekStart(week - DAY_MS);
  const month = monthStart(now);
  return { week, lastWeek, month, from: Math.min(lastWeek, month) };
};

/** Noch nicht gespeicherte Sekunden laufender Abschnitte dazurechnen (Anzeige auf die Minute aktuell) */
function addLive(t: DutyTotals, s: DutySession, w: Windows): void {
  const extra = Math.max(0, secs(s.active) - s.persistedActive);
  if (!extra) return;
  if (s.startedAt >= w.week) t.week += extra;
  else if (s.startedAt >= w.lastWeek) t.lastWeek += extra;
  if (s.startedAt >= w.month) t.month += extra;
}

const TOTALS_SELECT =
  'SELECT `character_id`, ' +
  'SUM(CASE WHEN `started_at` >= ? THEN `active_seconds` ELSE 0 END) AS `week`, ' +
  'SUM(CASE WHEN `started_at` >= ? AND `started_at` < ? THEN `active_seconds` ELSE 0 END) AS `last_week`, ' +
  'SUM(CASE WHEN `started_at` >= ? THEN `active_seconds` ELSE 0 END) AS `month`, ' +
  'MAX(`last_seen`) AS `last_seen` FROM `duty_session` ';

const windowParams = (w: Windows) => [toDbDateTime(new Date(w.week)), toDbDateTime(new Date(w.lastWeek)), toDbDateTime(new Date(w.week)), toDbDateTime(new Date(w.month))];

function totalsOf(r: Row): DutyTotals {
  return { week: n(r.week), lastWeek: n(r.last_week), month: n(r.month), lastSeen: parseDbDate(r.last_seen) };
}

/**
 * SPECIAL-Verwaltung 15.12.2026: Filter „nur Spezialdienst“ (`special` = 1) für Special Units › Verwaltung › Dienstzeiten.
 * Ohne Angabe unverändert alle Abschnitte.
 */
export interface DutyQueryOptions {
  specialOnly?: boolean;
}
const specialSql = (o: DutyQueryOptions) => (o.specialOnly ? ' AND `special` = 1' : '');

/** Summen je Charakter einer Fraktion (nur Abschnitte in dieser Fraktion) */
export async function fractionDutyTotals(fractionId: number, now = Date.now(), opts: DutyQueryOptions = {}): Promise<Map<number, DutyTotals>> {
  const w = windowsAt(now);
  const rows = await db().query(`${TOTALS_SELECT}WHERE \`fraction_id\` = ? AND \`started_at\` >= ?${specialSql(opts)} GROUP BY \`character_id\``, [
    ...windowParams(w),
    fractionId,
    toDbDateTime(new Date(w.from)),
  ]);
  const map = new Map<number, DutyTotals>();
  for (const r of rows) map.set(n(r.character_id), totalsOf(r));
  for (const s of open.values()) {
    if (s.fractionId !== fractionId || (opts.specialOnly && !s.special)) continue;
    const t = map.get(s.characterId) ?? emptyTotals();
    addLive(t, s, w);
    map.set(s.characterId, t);
  }
  return map;
}

/** Summen eines Charakters in einer Fraktion */
export async function characterDutyTotals(characterId: number, fractionId: number, now = Date.now(), opts: DutyQueryOptions = {}): Promise<DutyTotals> {
  const w = windowsAt(now);
  const rows = await db().query(`${TOTALS_SELECT}WHERE \`character_id\` = ? AND \`fraction_id\` = ? AND \`started_at\` >= ?${specialSql(opts)} GROUP BY \`character_id\``, [
    ...windowParams(w),
    characterId,
    fractionId,
    toDbDateTime(new Date(w.from)),
  ]);
  const t = rows[0] ? totalsOf(rows[0]) : emptyTotals();
  const s = open.get(characterId);
  if (s && s.fractionId === fractionId && (!opts.specialOnly || s.special)) addLive(t, s, w);
  return t;
}

export interface DutySessionRow {
  id: number;
  rank: number;
  special: boolean;
  startedAt: Date | null;
  endedAt: Date | null;
  /** läuft noch */
  running: boolean;
  activeSeconds: number;
  afkSeconds: number;
  endReason: string;
}

/** Letzte Abschnitte eines Charakters in einer Fraktion (neueste zuerst) */
export async function recentDutySessions(characterId: number, fractionId: number, limit: number, opts: DutyQueryOptions = {}): Promise<DutySessionRow[]> {
  const rows = await db().query(
    `SELECT \`id\`, \`fraction_rank\`, \`special\`, \`started_at\`, \`ended_at\`, \`last_seen\`, \`active_seconds\`, \`afk_seconds\`, \`end_reason\` FROM \`duty_session\` WHERE \`character_id\` = ? AND \`fraction_id\` = ?${specialSql(opts)} ORDER BY \`started_at\` DESC, \`id\` DESC LIMIT ?`,
    [characterId, fractionId, limit],
  );
  const live = open.get(characterId);
  return rows.map((r) => {
    const id = n(r.id);
    const running = r.ended_at === null || r.ended_at === undefined;
    const fromMemory = running && live && live.id === id;
    return {
      id,
      rank: n(r.fraction_rank),
      special: n(r.special) === 1,
      startedAt: parseDbDate(r.started_at),
      endedAt: running ? null : parseDbDate(r.ended_at),
      running,
      activeSeconds: fromMemory ? secs(live.active) : n(r.active_seconds),
      afkSeconds: fromMemory ? secs(live.afk) : n(r.afk_seconds),
      endReason: r.end_reason === null || r.end_reason === undefined ? '' : String(r.end_reason),
    };
  });
}

/* ---------- Aufbewahrung ---------- */

export interface DutyRetentionResult {
  skipped?: string;
  deleted: number;
}

/** Abschnitte älter als dutyTime.retentionDays löschen – nur mit Sicherung < 24 h (wie core/log-retention.ts) */
export async function runDutyRetention(opts: { now?: number; backupAt?: () => Promise<Date | null>; q?: Queryable } = {}): Promise<DutyRetentionResult> {
  const now = opts.now ?? Date.now();
  const q = opts.q ?? db();
  const backupAt = await (opts.backupAt ?? lastBackupTime)().catch(() => null);
  if (!backupAt || now - backupAt.getTime() > DAY_MS) {
    const skipped = backupAt ? 'letzte Sicherung älter als 24 h' : 'keine Sicherung gefunden';
    log.warn(`Dienstzeiten-Aufbewahrung übersprungen: ${skipped}`);
    return { skipped, deleted: 0 };
  }
  const today = new Date(now);
  const cutoff = toDbDateTime(new Date(today.getFullYear(), today.getMonth(), today.getDate() - DUTY_SETTINGS.retentionDays.get()));
  let deleted = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const r = await q.execute(`DELETE FROM \`duty_session\` WHERE \`started_at\` < ? AND \`ended_at\` IS NOT NULL LIMIT ${BATCH_SIZE}`, [cutoff]);
    deleted += r.affectedRows;
    if (r.affectedRows < BATCH_SIZE) break;
  }
  if (deleted) log.info(`Dienstzeiten-Aufbewahrung: ${deleted} Abschnitte vor ${cutoff} gelöscht`);
  return { deleted };
}

/* ---------- Registrierung ---------- */

let lastRetentionDay = -1;

export function registerDutyTime(): void {
  hooks.characterLoaded.add('dutyTime', (p) => {
    const c = characterOf(p);
    if (c) void syncDutyTime(c);
  });
  hooks.playerLeaving.add('dutyTime', async (p) => {
    const c = characterOf(p);
    if (c) await endDutyTimeOnLeave(c);
  });
  hooks.serverShutdown.add('dutyTime', async () => {
    const count = await closeAllDutySessions('shutdown');
    if (count) log.info(`Dienstzeiten: ${count} laufende Abschnitte zum Neustart beendet`);
  });
  every('dutyTimeTick', TICK_MS, () => dutyTimeTick());
  // Aufbewahrung: stündlich prüfen, einmal je Kalendertag löschen
  every('dutyTimeRetention', 3_600_000, async () => {
    const day = startOfDay(Date.now());
    if (day === lastRetentionDay) return;
    const r = await runDutyRetention();
    if (!r.skipped) lastRetentionDay = day;
  });
}

/** Für Tests */
export function resetDutyTime(): void {
  open.clear();
  chains.clear();
  lastRetentionDay = -1;
}
