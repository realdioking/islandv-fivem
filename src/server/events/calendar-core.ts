import { cleanText } from '../../shared/validation';

/**
 * CAL – Saison- und Event-Kalender, reine Logik ohne FiveM/DB (13.12.2026, docs/specs/CAL-kalender.md).
 * Termine (einmalig / wöchentlich), laufende Termine, Wochenvorschau, Effekt-Auflösung (größter Faktor gilt),
 * Prüfung der Eingaben aus dem Team-Fenster und Saisons. Alle Zeiten sind Serverzeit (lokal), wie Lotterie und Payday.
 */

export const CALENDAR_CATEGORIES = {
  event: 'Event',
  race: 'Rennen',
  party: 'Party',
  contest: 'Wettbewerb',
  market: 'Markt',
  info: 'Info',
} as const;
export type CalendarCategory = keyof typeof CALENDAR_CATEGORIES;
export const isCalendarCategory = (v: unknown): v is CalendarCategory => typeof v === 'string' && Object.prototype.hasOwnProperty.call(CALENDAR_CATEGORIES, v);

/** Feste, sichere Effektliste – keine frei eingebbaren Befehle oder Skripte */
export const CALENDAR_EFFECTS = {
  none: 'Nur Ankündigung',
  double_payday: 'Doppel-Payday',
  event_mode: 'Event-Modus',
  job_bonus: 'Bonus Jobs',
} as const;
export type CalendarEffect = keyof typeof CALENDAR_EFFECTS;
export const isCalendarEffect = (v: unknown): v is CalendarEffect => typeof v === 'string' && Object.prototype.hasOwnProperty.call(CALENDAR_EFFECTS, v);
/** Effekte mit Faktor */
export const FACTOR_EFFECTS: readonly CalendarEffect[] = ['double_payday', 'job_bonus'];

export type Recurrence = 'once' | 'weekly';

export const CALENDAR_LIMITS = {
  titleMin: 3,
  titleMax: 64,
  descriptionMax: 500,
  locationMax: 64,
  seasonNameMin: 3,
  seasonNameMax: 48,
  /** größte Saison-Spanne (Tage) */
  seasonMaxDays: 366,
} as const;

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const WEEK = 7 * DAY;

export interface CalendarPos {
  x: number;
  y: number;
  z: number;
}
export interface CalendarEntry {
  id: number;
  title: string;
  description: string;
  category: CalendarCategory;
  startsAt: Date;
  endsAt: Date;
  recurrence: Recurrence;
  /** wöchentlich: letzter Tag (00:00), an dem noch ein Termin beginnen darf; null = unbegrenzt */
  repeatUntil: Date | null;
  location: string;
  pos: CalendarPos | null;
  effect: CalendarEffect;
  /** Faktor für double_payday / job_bonus, sonst null */
  factor: number | null;
  /** Event-Name für event_mode, sonst null */
  mode: string | null;
}
export interface Occurrence {
  entry: CalendarEntry;
  start: Date;
  end: Date;
  /** eindeutig je Termin: `<id>@<Startzeit ms>` */
  key: string;
}

/** Gleiche Uhrzeit k Wochen später (Kalendertage, damit die Zeitumstellung die Uhrzeit nicht verschiebt) */
export function shiftWeeks(d: Date, k: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7 * k, d.getHours(), d.getMinutes(), d.getSeconds());
}

const occ = (entry: CalendarEntry, start: Date, end: Date): Occurrence => ({ entry, start, end, key: `${entry.id}@${start.getTime()}` });

/** Termine eines Eintrags, die das Intervall [from, to) berühren */
export function occurrencesBetween(entry: CalendarEntry, from: Date, to: Date): Occurrence[] {
  const duration = entry.endsAt.getTime() - entry.startsAt.getTime();
  if (!(duration > 0)) return [];
  if (entry.recurrence === 'once') return entry.startsAt < to && entry.endsAt > from ? [occ(entry, entry.startsAt, entry.endsAt)] : [];
  const limit = entry.repeatUntil ? entry.repeatUntil.getTime() + DAY : Number.POSITIVE_INFINITY;
  const out: Occurrence[] = [];
  // Startwoche grob schätzen (eine Woche Puffer für Zeitumstellung), danach exakt prüfen
  let k = Math.max(0, Math.floor((from.getTime() - entry.startsAt.getTime() - duration) / WEEK) - 1);
  for (let guard = 0; guard < 600; guard++, k++) {
    const start = shiftWeeks(entry.startsAt, k);
    if (start >= to || start.getTime() >= limit) break;
    const end = new Date(start.getTime() + duration);
    if (end > from) out.push(occ(entry, start, end));
  }
  return out;
}

/** Laufende Termine zum Zeitpunkt `now` (Start ≤ now < Ende) */
export function activeOccurrences(entries: Iterable<CalendarEntry>, now: Date): Occurrence[] {
  const next = new Date(now.getTime() + 1);
  const out: Occurrence[] = [];
  for (const e of entries) for (const o of occurrencesBetween(e, now, next)) if (o.start <= now && o.end > now) out.push(o);
  return out.sort(byStart);
}

const byStart = (a: Occurrence, b: Occurrence) => a.start.getTime() - b.start.getTime() || a.entry.id - b.entry.id;

/** Laufende und kommende Termine im Fenster [now, now + days), nach Beginn sortiert */
export function upcomingOccurrences(entries: Iterable<CalendarEntry>, now: Date, days: number, max = 60): Occurrence[] {
  const to = new Date(now.getTime() + days * DAY);
  const out: Occurrence[] = [];
  for (const e of entries) out.push(...occurrencesBetween(e, now, to));
  return out.sort(byStart).slice(0, max);
}

/** Termine, die im Fenster (now, now + minutes] beginnen (Erinnerung) */
export function startingWithin(entries: Iterable<CalendarEntry>, now: Date, minutes: number): Occurrence[] {
  const to = new Date(now.getTime() + minutes * MINUTE + 1);
  const out: Occurrence[] = [];
  for (const e of entries) for (const o of occurrencesBetween(e, now, to)) if (o.start > now && o.start.getTime() <= now.getTime() + minutes * MINUTE) out.push(o);
  return out.sort(byStart);
}

/** Ende des letzten Termins (wöchentlich ohne Enddatum: unendlich) – zum Aufräumen beendeter Einträge */
export function lastEnd(entry: CalendarEntry): number {
  const duration = entry.endsAt.getTime() - entry.startsAt.getTime();
  if (entry.recurrence === 'once') return entry.endsAt.getTime();
  if (!entry.repeatUntil) return Number.POSITIVE_INFINITY;
  const limit = entry.repeatUntil.getTime() + DAY;
  if (entry.startsAt.getTime() >= limit) return entry.endsAt.getTime();
  let k = Math.max(0, Math.floor((limit - entry.startsAt.getTime()) / WEEK) + 1);
  while (k > 0 && shiftWeeks(entry.startsAt, k).getTime() >= limit) k--;
  return shiftWeeks(entry.startsAt, k).getTime() + duration;
}

/* ---------- Effekte ---------- */
export interface ResolvedEffects {
  payday: number;
  job: number;
  /** gewünschte Event-Modi (nur bekannte Namen) */
  modes: string[];
}

/**
 * Effekte der laufenden Termine: je Faktor-Effekt der größte Faktor (kein Aufaddieren), begrenzt auf die aktuellen
 * Höchstwerte der Einstellungen; Event-Modi nur aus der Liste vorhandener Event-Namen.
 */
export function resolveEffects(active: readonly Occurrence[], caps: { payday: number; job: number }, knownModes: readonly string[]): ResolvedEffects {
  let payday = 1;
  let job = 1;
  const modes = new Set<string>();
  for (const { entry } of active) {
    const f = Number(entry.factor);
    if (entry.effect === 'double_payday' && Number.isFinite(f)) payday = Math.max(payday, Math.min(f, caps.payday));
    else if (entry.effect === 'job_bonus' && Number.isFinite(f)) job = Math.max(job, Math.min(f, caps.job));
    else if (entry.effect === 'event_mode' && entry.mode && knownModes.includes(entry.mode)) modes.add(entry.mode);
  }
  return { payday: Math.max(1, payday), job: Math.max(1, job), modes: [...modes].sort() };
}

/* ---------- Datum aus dem Fenster ---------- */
const pad = (n: number) => String(n).padStart(2, '0');

/** "YYYY-MM-DDTHH:MM" bzw. "YYYY-MM-DD HH:MM" (Serverzeit) → Date; ungültige Kalendertage (31.02.) → null */
export function parseLocalDateTime(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  const date = new Date(y, mo - 1, d, h, mi, 0, 0);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d || h > 23 || mi > 59) return null;
  return date;
}
/** "YYYY-MM-DD" → Date (00:00 Serverzeit) */
export function parseLocalDate(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number) as [number, number, number];
  const date = new Date(y, mo - 1, d);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d ? date : null;
}
/** Gegenstück für das Fenster (datetime-local) */
export const toInputDateTime = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const toInputDate = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WEEKDAYS_LONG = ['sonntags', 'montags', 'dienstags', 'mittwochs', 'donnerstags', 'freitags', 'samstags'];
const hm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dayText = (d: Date) => `${WEEKDAYS[d.getDay()]} ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`;
/** z. B. „Sa 19.12. 20:00–22:00“ bzw. über Tage „Sa 19.12. 20:00 – So 20.12. 02:00“ */
export function rangeText(start: Date, end: Date): string {
  const sameDay = start.toDateString() === end.toDateString() || (end.getTime() - start.getTime() <= DAY && end.getHours() === 0 && end.getMinutes() === 0 && new Date(end.getTime() - 1).toDateString() === start.toDateString());
  return sameDay ? `${dayText(start)} ${hm(start)}–${hm(end).replace(/^00:00$/, '24:00')}` : `${dayText(start)} ${hm(start)} – ${dayText(end)} ${hm(end)}`;
}
/** z. B. „Sa 19.12. 20:00“ */
export const pointText = (d: Date): string => `${dayText(d)} ${hm(d)}`;
/** z. B. „Sa 19.12.“ */
export const dayLabel = (d: Date): string => dayText(d);
/** Ende für Ankündigungen: am selben Tag „22:00 Uhr“, sonst „So 20.12. 02:00 Uhr“ */
export const untilText = (start: Date, end: Date): string => `${start.toDateString() === end.toDateString() ? hm(end) : pointText(end)} Uhr`;
/** z. B. „wöchentlich samstags 20:00 (bis 31.12.2026)“ */
export function recurrenceText(e: CalendarEntry): string {
  if (e.recurrence === 'once') return 'einmalig';
  const until = e.repeatUntil ? ` (bis ${pad(e.repeatUntil.getDate())}.${pad(e.repeatUntil.getMonth() + 1)}.${e.repeatUntil.getFullYear()})` : '';
  return `wöchentlich ${WEEKDAYS_LONG[e.startsAt.getDay()]} ${hm(e.startsAt)}${until}`;
}
export function effectText(e: Pick<CalendarEntry, 'effect' | 'factor' | 'mode'>, modeLabels: Readonly<Record<string, string>> = {}): string {
  if (e.effect === 'none') return '';
  if (e.effect === 'event_mode') return `${CALENDAR_EFFECTS.event_mode}: ${modeLabels[e.mode ?? ''] ?? e.mode ?? ''}`;
  return `${CALENDAR_EFFECTS[e.effect]} ×${formatFactor(Number(e.factor))}`;
}
export const formatFactor = (f: number): string => (Number.isFinite(f) ? f.toFixed(2).replace(/\.?0+$/, '').replace('.', ',') : '1');

/* ---------- Eingaben aus dem Team-Fenster ---------- */
export interface EntryInput {
  title: string;
  description: string;
  category: CalendarCategory;
  startsAt: Date;
  endsAt: Date;
  recurrence: Recurrence;
  repeatUntil: Date | null;
  location: string;
  /** keep = Koordinaten unverändert, set = aktuelle Position des Bearbeiters, clear = entfernen */
  position: 'keep' | 'set' | 'clear';
  effect: CalendarEffect;
  factor: number | null;
  mode: string | null;
}
export interface EntryRules {
  now: Date;
  /** höchste Dauer eines Termins (ms) */
  maxDurationMs: number;
  /** wie weit im Voraus ein Termin beginnen darf (ms) */
  maxAheadMs: number;
  maxPaydayFactor: number;
  maxJobFactor: number;
  /** vorhandene Event-Namen für den Event-Modus */
  modes: readonly string[];
  /** darf Effekte setzen/ändern */
  allowEffects: boolean;
  /** beim Bearbeiten: bisheriger Eintrag */
  existing?: CalendarEntry | null;
}

const str = (o: Record<string, unknown>, k: string): unknown => o[k];

/** Prüft die Rohdaten aus dem Fenster vollständig serverseitig; Fehlertext für den Spieler oder die bereinigte Eingabe */
export function validateEntryInput(raw: unknown, rules: EntryRules): { ok: EntryInput } | { error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'Ungültige Eingabe.' };
  const o = raw as Record<string, unknown>;
  const title = cleanText(str(o, 'title'), CALENDAR_LIMITS.titleMax);
  if (title.length < CALENDAR_LIMITS.titleMin) return { error: `Der Titel braucht mindestens ${CALENDAR_LIMITS.titleMin} Zeichen.` };
  const description = cleanText(str(o, 'description'), CALENDAR_LIMITS.descriptionMax);
  const category = str(o, 'category');
  if (!isCalendarCategory(category)) return { error: 'Bitte eine gültige Art wählen.' };
  const startsAt = parseLocalDateTime(str(o, 'start'));
  const endsAt = parseLocalDateTime(str(o, 'end'));
  if (!startsAt || !endsAt) return { error: 'Bitte Beginn und Ende angeben.' };
  if (endsAt <= startsAt) return { error: 'Das Ende muss nach dem Beginn liegen.' };
  const duration = endsAt.getTime() - startsAt.getTime();
  if (duration > rules.maxDurationMs) return { error: `Ein Termin darf höchstens ${Math.round(rules.maxDurationMs / HOUR)} Stunden dauern.` };
  if (startsAt.getTime() > rules.now.getTime() + rules.maxAheadMs) return { error: `Termine höchstens ${Math.round(rules.maxAheadMs / DAY)} Tage im Voraus.` };
  const recurrence = str(o, 'recurrence');
  if (recurrence !== 'once' && recurrence !== 'weekly') return { error: 'Bitte „einmalig“ oder „wöchentlich“ wählen.' };
  let repeatUntil: Date | null = null;
  if (recurrence === 'weekly') {
    if (duration >= WEEK) return { error: 'Ein wöchentlicher Termin muss kürzer als eine Woche sein.' };
    const u = str(o, 'until');
    if (u !== undefined && u !== null && u !== '') {
      repeatUntil = parseLocalDate(u);
      if (!repeatUntil) return { error: 'Ungültiges Datum für „Wiederholen bis“.' };
      const startDay = new Date(startsAt.getFullYear(), startsAt.getMonth(), startsAt.getDate());
      if (repeatUntil < startDay) return { error: '„Wiederholen bis“ liegt vor dem ersten Termin.' };
    }
  }
  const location = cleanText(str(o, 'location'), CALENDAR_LIMITS.locationMax);
  const position = str(o, 'position');
  if (position !== 'keep' && position !== 'set' && position !== 'clear') return { error: 'Ungültige Ortsangabe.' };

  const effect = str(o, 'effect') ?? 'none';
  if (!isCalendarEffect(effect)) return { error: 'Unbekannter Effekt.' };
  let factor: number | null = null;
  let mode: string | null = null;
  if (FACTOR_EFFECTS.includes(effect)) {
    const f = typeof o.factor === 'string' ? Number(o.factor.replace(',', '.')) : Number(o.factor);
    const cap = effect === 'double_payday' ? rules.maxPaydayFactor : rules.maxJobFactor;
    if (!Number.isFinite(f) || f <= 1) return { error: 'Der Faktor muss größer als 1 sein.' };
    if (f > cap + 1e-9) return { error: `Der Faktor darf höchstens ${formatFactor(cap)} sein.` };
    factor = Math.round(f * 100) / 100;
    if (factor <= 1) return { error: 'Der Faktor muss größer als 1 sein.' };
  } else if (effect === 'event_mode') {
    const m = str(o, 'mode');
    if (typeof m !== 'string' || !rules.modes.includes(m)) return { error: 'Bitte einen vorhandenen Event-Modus wählen.' };
    mode = m;
  }
  // Effekte nur mit eigenem Recht; ohne dieses Recht muss ein vorhandener Effekt unverändert bleiben
  if (!rules.allowEffects) {
    const ex = rules.existing;
    const same = ex ? ex.effect === effect && (ex.factor ?? null) === factor && (ex.mode ?? null) === mode : effect === 'none';
    if (!same) return { error: 'Effekte (Doppel-Payday, Event-Modus, Bonus Jobs) darfst du nicht setzen oder ändern.' };
    // Gesamtprüfung 13.12.2026: Bei einem Termin MIT Effekt bestimmen Zeiten und Wiederholung, wann der Effekt wirkt
    // (z. B. 2×-Payday verlängern, Halloween-Modus wöchentlich). Ohne Effekt-Recht bleiben sie daher unverändert –
    // Titel, Beschreibung, Art und Ort dürfen weiter bearbeitet werden (Löschen ist ohne Recht ohnehin gesperrt).
    if (ex && ex.effect !== 'none') {
      const minute = (d: Date) => Math.floor(d.getTime() / 60_000);
      const day = (d: Date | null) => (d ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : null);
      const sameTimes =
        minute(ex.startsAt) === minute(startsAt) && minute(ex.endsAt) === minute(endsAt) && ex.recurrence === recurrence && day(ex.repeatUntil) === day(repeatUntil);
      if (!sameTimes) return { error: 'Zeiten und Wiederholung eines Termins mit Effekt darfst du nicht ändern.' };
    }
  }

  const input: EntryInput = { title, description, category, startsAt, endsAt, recurrence, repeatUntil, location, position, effect, factor, mode };
  const probe: CalendarEntry = { id: 0, ...input, pos: null };
  if (lastEnd(probe) <= rules.now.getTime()) return { error: 'Der Termin liegt vollständig in der Vergangenheit.' };
  return { ok: input };
}

/* ---------- Saisons ---------- */
export interface CalendarSeason {
  id: number;
  name: string;
  /** erster Tag (00:00) */
  startsAt: Date;
  /** letzter Tag (00:00, einschließlich) */
  endsAt: Date;
}
export interface SeasonInfo {
  id: number;
  name: string;
  /** "YYYY-MM-DD" */
  start: string;
  end: string;
  /** Tage bis Saisonende (einschließlich heute) */
  daysLeft: number;
}

export function validateSeasonInput(name: unknown, start: unknown, end: unknown): { ok: { name: string; startsAt: Date; endsAt: Date } } | { error: string } {
  const clean = cleanText(name, CALENDAR_LIMITS.seasonNameMax);
  if (clean.length < CALENDAR_LIMITS.seasonNameMin) return { error: `Der Saisonname braucht mindestens ${CALENDAR_LIMITS.seasonNameMin} Zeichen.` };
  const s = parseLocalDate(start);
  const e = parseLocalDate(end);
  if (!s || !e) return { error: 'Bitte Beginn und Ende der Saison angeben.' };
  if (e < s) return { error: 'Das Saisonende liegt vor dem Beginn.' };
  if (Math.round((e.getTime() - s.getTime()) / DAY) > CALENDAR_LIMITS.seasonMaxDays) return { error: `Eine Saison dauert höchstens ${CALENDAR_LIMITS.seasonMaxDays} Tage.` };
  return { ok: { name: clean, startsAt: s, endsAt: e } };
}

/** Laufende Saison (bei Überschneidung die zuletzt begonnene) */
export function seasonAt(seasons: Iterable<CalendarSeason>, now: Date): CalendarSeason | null {
  let best: CalendarSeason | null = null;
  for (const s of seasons) {
    const endExcl = new Date(s.endsAt.getFullYear(), s.endsAt.getMonth(), s.endsAt.getDate() + 1);
    if (s.startsAt <= now && now < endExcl && (!best || s.startsAt > best.startsAt || (s.startsAt.getTime() === best.startsAt.getTime() && s.id > best.id))) best = s;
  }
  return best;
}

export function seasonInfo(s: CalendarSeason, now: Date): SeasonInfo {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return { id: s.id, name: s.name, start: toInputDate(s.startsAt), end: toInputDate(s.endsAt), daysLeft: Math.max(0, Math.round((s.endsAt.getTime() - today.getTime()) / DAY) + 1) };
}
