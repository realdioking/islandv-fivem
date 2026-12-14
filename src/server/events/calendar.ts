import { arg } from '../../shared/validation';
import { toDbDateTime, parseDbDate } from '../../shared/datetime';
import { logAdmin } from '../admin/log';
import { characterOf, characters, type Character } from '../character/character';
import { rpLabel } from '../character/lookup';
import { command, tryInt } from '../chat/registry';
import { db, type Queryable, type Row } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { announceAll, notify } from '../core/notify';
import { isConnected, type IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { addBlip, removeWorldItem } from '../core/world-entities';
import { lotteryState, nextDrawTime } from '../economy/lottery';
import { reachable } from '../phone/data';
import { applyCalendarEffects, resetCalendarEffects } from './calendar-effects';
import {
  activeOccurrences,
  CALENDAR_CATEGORIES,
  CALENDAR_EFFECTS,
  CALENDAR_LIMITS,
  DAY,
  dayLabel,
  effectText,
  HOUR,
  isCalendarCategory,
  isCalendarEffect,
  lastEnd,
  MINUTE,
  pointText,
  rangeText,
  recurrenceText,
  resolveEffects,
  seasonAt,
  seasonInfo,
  startingWithin,
  toInputDate,
  toInputDateTime,
  untilText,
  upcomingOccurrences,
  validateEntryInput,
  validateSeasonInput,
  type CalendarEntry,
  type CalendarSeason,
  type Occurrence,
  type SeasonInfo,
} from './calendar-core';
import { CALENDAR_EVENT_MODES, type CalendarEventMode } from './calendar-modes';
import { isChristmas, isEaster, isHalloweenDay } from './holidays';
import { isAdvent } from './seasonal';

/**
 * CAL – Saison- und Event-Kalender (13.12.2026, Betreiberwunsch; Spezifikation docs/specs/CAL-kalender.md).
 *
 * - Team (Recht „events.calendar“, Standard Rang 6 / Rolle eventver) legt Termine und Saisons in der Handy-App
 *   „Kalender“ an, bearbeitet und löscht sie (Soft Delete, deleted_at). Effekte nur mit „events.calendarEffects“
 *   (Standard Rang 7 / eventver – wie Geldpreise bei /ev reward).
 * - Spieler sehen in der App die laufende Saison und die Termine der kommenden Woche (eigene Einträge plus
 *   Lotto-Ziehungen und Feiertagsaktionen aus den vorhandenen Systemen) und stellen eine Erinnerung ein
 *   (an/aus, X Minuten vorher, je Charakter gespeichert).
 * - Takt alle 15 s: Beginn → Ankündigung an alle (announceAll wie /announce), Blip am Ort (falls Koordinaten),
 *   Effekte; Ende → Blip weg, Effekte zurück. Effekte aus einer festen Liste: Doppel-Payday (Faktor), Bonus Jobs
 *   (Faktor auf den Nebenjob-Lohn), Event-Modus (vorhandene Event-Skripte, derzeit Halloween). Überlappung: größter
 *   Faktor gilt. Serverneustart: Der erste Takt stellt laufende Effekte und Blips ohne erneute Ankündigung wieder her.
 * - `currentSeason()` für spätere Systeme (Errungenschaften).
 */
const log = createLogger('calendar');
const HEADER = 'Kalender';
const COLOR = '#2f6fb3';
const TICK_MS = 15_000;
const PRUNE_MS = HOUR;

const R = defineRights('Events', {
  calendar: { label: 'Kalender – Termine und Saisons anlegen, bearbeiten, löschen (Handy-App „Kalender“, /kalender löschen)', minRank: 6, roles: ['eventver'] },
  calendarEffects: { label: 'Kalender – Effekte an Terminen setzen (Doppel-Payday, Bonus Jobs, Event-Modus)', minRank: 7, roles: ['eventver'] },
});
export const CALENDAR_RIGHTS = R;

/* ---------- Einstellungen (/settings, Kategorie „Events“) ---------- */
const CAT = 'Events';
export const CALENDAR_SETTINGS = {
  maxPaydayFactor: defineSetting({ key: 'calendar.maxPaydayFactor', label: 'Kalender: höchster Faktor „Doppel-Payday“', category: CAT, type: 'number', default: 2, min: 1, max: 5, hint: 'gilt auch für bereits angelegte Termine (wird begrenzt)' }),
  maxJobFactor: defineSetting({ key: 'calendar.maxJobFactor', label: 'Kalender: höchster Faktor „Bonus Jobs“', category: CAT, type: 'number', default: 2, min: 1, max: 5, hint: 'auf den Nebenjob-Lohn (Auszahlung zum Payday)' }),
  maxDurationHours: defineSetting({ key: 'calendar.maxDurationHours', label: 'Kalender: höchste Dauer eines Termins (Stunden)', category: CAT, type: 'int', default: 72, min: 1, max: 336 }),
  maxAheadDays: defineSetting({ key: 'calendar.maxAheadDays', label: 'Kalender: Termine höchstens so viele Tage im Voraus', category: CAT, type: 'int', default: 180, min: 1, max: 366 }),
  maxEntries: defineSetting({ key: 'calendar.maxEntries', label: 'Kalender: höchstens laufende/kommende Termine', category: CAT, type: 'int', default: 100, min: 1, max: 1000 }),
  previewDays: defineSetting({ key: 'calendar.previewDays', label: 'Kalender: Vorschau in der App (Tage)', category: CAT, type: 'int', default: 7, min: 1, max: 31 }),
  reminderDefault: defineSetting({ key: 'calendar.reminderDefault', label: 'Kalender: Erinnerung Standard (Minuten vorher)', category: CAT, type: 'int', default: 15, min: 1, max: 1440 }),
  reminderMax: defineSetting({ key: 'calendar.reminderMax', label: 'Kalender: Erinnerung höchstens (Minuten vorher)', category: CAT, type: 'int', default: 120, min: 1, max: 1440 }),
  announce: defineSetting({ key: 'calendar.announce', label: 'Kalender: Beginn an alle ankündigen', category: CAT, type: 'bool', default: true }),
  announceSeconds: defineSetting({ key: 'calendar.announceSeconds', label: 'Kalender: Anzeigedauer der Ankündigung (Sekunden)', category: CAT, type: 'int', default: 20, min: 3, max: 120 }),
  blipSprite: defineSetting({ key: 'calendar.blipSprite', label: 'Kalender: Blip-Symbol am Eventort (GTA-Sprite-ID)', category: CAT, type: 'int', default: 304, min: 1, max: 900 }),
  blipColor: defineSetting({ key: 'calendar.blipColor', label: 'Kalender: Blip-Farbe am Eventort (GTA-Farb-ID)', category: CAT, type: 'int', default: 5, min: 0, max: 85 }),
  showLottery: defineSetting({ key: 'calendar.showLottery', label: 'Kalender: Lotto-Ziehungen in der Vorschau zeigen', category: CAT, type: 'bool', default: true }),
  showHolidays: defineSetting({ key: 'calendar.showHolidays', label: 'Kalender: Feiertagsaktionen in der Vorschau zeigen', category: CAT, type: 'bool', default: true }),
};

/* ---------- Zustand ---------- */
const entries = new Map<number, CalendarEntry>();
const seasons = new Map<number, CalendarSeason>();
/** laufende Termine (Schlüssel `<id>@<Start>`) mit ihrem Blip */
const running = new Map<string, { occ: Occurrence; blip: number | null }>();
/** Event-Modi, die der Kalender gestartet hat (nur diese stoppt er wieder) */
const modeOwned = new Set<string>();
/** Termine mit Event-Modus, deren Beginn schon behandelt wurde (ein Admin-Stopp wird nicht überstimmt) */
const modeHandled = new Set<string>();
interface Pref {
  remind: boolean;
  minutes: number;
}
const prefs = new Map<number, Pref>();
const prefLoading = new Set<number>();
/** `<characterId>|<Terminschlüssel>` → Beginn (ms); nach Beginn verworfen */
const reminded = new Map<string, number>();
let firstTick = true;
let lastPrune = 0;
let eventModes: Readonly<Record<string, CalendarEventMode>> = CALENDAR_EVENT_MODES;
let now: () => Date = () => new Date();

const knownModes = (): string[] => Object.keys(eventModes);
const modeLabels = (): Record<string, string> => Object.fromEntries(Object.entries(eventModes).map(([k, m]) => [k, m.label]));
const caps = () => ({ payday: CALENDAR_SETTINGS.maxPaydayFactor.get(), job: CALENDAR_SETTINGS.maxJobFactor.get() });

/* ---------- Laden ---------- */
const ENTRY_COLUMNS =
  '`id`, `title`, `description`, `category`, `starts_at`, `ends_at`, `recurrence`, `repeat_until`, `location`, `pos_x`, `pos_y`, `pos_z`, `effect`, `effect_factor`, `effect_mode`';

function rowToEntry(r: Row): CalendarEntry | null {
  const startsAt = parseDbDate(r.starts_at);
  const endsAt = parseDbDate(r.ends_at);
  const category = String(r.category ?? '');
  const effect = String(r.effect ?? 'none');
  const recurrence = String(r.recurrence ?? '');
  if (!startsAt || !endsAt || endsAt <= startsAt || !isCalendarCategory(category) || !isCalendarEffect(effect) || (recurrence !== 'once' && recurrence !== 'weekly')) return null;
  const hasPos = r.pos_x !== null && r.pos_x !== undefined && r.pos_y !== null && r.pos_y !== undefined && r.pos_z !== null && r.pos_z !== undefined;
  const factor = r.effect_factor === null || r.effect_factor === undefined ? null : Number(r.effect_factor);
  return {
    id: Number(r.id),
    title: String(r.title ?? ''),
    description: String(r.description ?? ''),
    category,
    startsAt,
    endsAt,
    recurrence,
    repeatUntil: parseDbDate(r.repeat_until),
    location: String(r.location ?? ''),
    pos: hasPos ? { x: Number(r.pos_x), y: Number(r.pos_y), z: Number(r.pos_z) } : null,
    effect,
    factor: factor !== null && Number.isFinite(factor) ? factor : null,
    mode: r.effect_mode === null || r.effect_mode === undefined ? null : String(r.effect_mode),
  };
}

/** Laufende und kommende Termine sowie aktuelle/kommende Saisons laden (Serverstart) */
export async function loadCalendar(q: Queryable = db()): Promise<number> {
  const since = toDbDateTime(new Date(now().getTime() - DAY));
  const rows = await q.query(
    `SELECT ${ENTRY_COLUMNS} FROM \`calendar_entries\` WHERE \`deleted_at\` IS NULL AND (\`recurrence\` = 'weekly' OR \`ends_at\` >= ?)`,
    [since],
  );
  entries.clear();
  for (const r of rows) {
    const e = rowToEntry(r);
    if (e) entries.set(e.id, e);
    else log.warn(`Kalendereintrag #${String(r.id)} ungültig – übersprungen`);
  }
  const srows = await q.query('SELECT `id`, `name`, `starts_at`, `ends_at` FROM `calendar_seasons` WHERE `deleted_at` IS NULL AND `ends_at` >= ?', [since.slice(0, 10)]);
  seasons.clear();
  for (const r of srows) {
    const s = parseDbDate(r.starts_at);
    const e = parseDbDate(r.ends_at);
    if (s && e) seasons.set(Number(r.id), { id: Number(r.id), name: String(r.name ?? ''), startsAt: s, endsAt: e });
  }
  pruneFinished(now());
  return entries.size;
}

/** Beendete Einträge aus dem Speicher nehmen (bleiben in der DB) */
function pruneFinished(t: Date): void {
  lastPrune = t.getTime();
  for (const [id, e] of entries) if (lastEnd(e) < t.getTime() - DAY) entries.delete(id);
  const today = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1);
  for (const [id, s] of seasons) if (s.endsAt < today) seasons.delete(id);
}

/* ---------- Saison ---------- */
/** Laufende Saison oder null – Schnittstelle für spätere Systeme (z. B. Errungenschaften) */
export function currentSeason(at: Date = now()): SeasonInfo | null {
  const s = seasonAt(seasons.values(), at);
  return s ? seasonInfo(s, at) : null;
}

/* ---------- Takt ---------- */
function startText(o: Occurrence): string {
  const e = o.entry;
  const parts = [`${e.title} hat begonnen`];
  if (e.location) parts[0] += ` – ${e.location}`;
  const fx = effectText(e, modeLabels());
  if (fx) parts.push(`${fx} bis ${untilText(o.start, o.end)}`);
  return parts.join('. ') + '.';
}

function applyModes(active: readonly Occurrence[], wanted: readonly string[]): void {
  const activeKeys = new Set(active.filter((o) => o.entry.effect === 'event_mode').map((o) => o.key));
  for (const k of [...modeHandled]) if (!activeKeys.has(k)) modeHandled.delete(k);
  for (const [name, mode] of Object.entries(eventModes)) {
    if (wanted.includes(name)) {
      const fresh = active.filter((o) => o.entry.effect === 'event_mode' && o.entry.mode === name && !modeHandled.has(o.key));
      if (fresh.length === 0) continue;
      for (const o of fresh) modeHandled.add(o.key);
      // läuft das Event schon (Admin per /event oder Kalender), nichts tun; ein Admin-Stopp wird nicht überstimmt
      if (mode.running()) continue;
      try {
        if (mode.start()) {
          modeOwned.add(name);
          log.info(`Event-Modus ${name} durch Kalender gestartet (${fresh.map((o) => `#${o.entry.id}`).join(', ')})`);
        }
      } catch (e) {
        log.error(`Event-Modus ${name} konnte nicht gestartet werden`, e);
      }
    } else if (modeOwned.has(name)) {
      modeOwned.delete(name);
      try {
        if (mode.running()) mode.stop();
        log.info(`Event-Modus ${name} durch Kalender beendet`);
      } catch (e) {
        log.error(`Event-Modus ${name} konnte nicht beendet werden`, e);
      }
    }
  }
}

function sendReminders(t: Date): void {
  for (const [k, start] of reminded) if (start <= t.getTime()) reminded.delete(k);
  let maxMinutes = 0;
  const targets: [Character, Pref][] = [];
  const limit = CALENDAR_SETTINGS.reminderMax.get();
  for (const c of characters.values()) {
    const pref = prefs.get(c.characterId);
    if (!pref?.remind || !c.loaded || !isConnected(c.player)) continue;
    const minutes = Math.min(pref.minutes, limit);
    targets.push([c, { remind: true, minutes }]);
    maxMinutes = Math.max(maxMinutes, minutes);
  }
  if (targets.length === 0) return;
  const soon = startingWithin(entries.values(), t, maxMinutes);
  if (soon.length === 0) return;
  for (const [c, pref] of targets) {
    for (const o of soon) {
      if (o.start.getTime() > t.getTime() + pref.minutes * MINUTE) continue;
      const key = `${c.characterId}|${o.key}`;
      if (reminded.has(key)) continue;
      reminded.set(key, o.start.getTime());
      if (!reachable(c)) continue; // Erinnerung kommt aufs Handy
      const mins = Math.max(1, Math.round((o.start.getTime() - t.getTime()) / MINUTE));
      notify(c.player, 'yellow', HEADER, `In ${mins} ${mins === 1 ? 'Minute' : 'Minuten'}: ${o.entry.title}${o.entry.location ? ` (${o.entry.location})` : ''}`, 20);
    }
  }
}

/** Ein Kalendertakt: Beginn/Ende erkennen, Blips, Ankündigungen, Effekte, Erinnerungen */
export function calendarTick(t: Date = now()): void {
  const active = activeOccurrences(entries.values(), t);
  const keys = new Set(active.map((o) => o.key));
  for (const [key, r] of [...running]) {
    if (keys.has(key)) continue;
    running.delete(key);
    if (r.blip !== null) removeWorldItem(r.blip);
    const e = r.occ.entry;
    log.info(`Termin #${e.id} „${e.title}“ beendet`);
    if (e.effect !== 'none' && CALENDAR_SETTINGS.announce.get()) announceAll(HEADER, `${e.title} ist beendet.`, COLOR, CALENDAR_SETTINGS.announceSeconds.get());
  }
  for (const o of active) {
    if (running.has(o.key)) continue;
    const e = o.entry;
    const blip = e.pos ? addBlip(CALENDAR_SETTINGS.blipSprite.get(), e.pos, 1.0, CALENDAR_SETTINGS.blipColor.get(), `Event: ${e.title}`, 255, false, 'other') : null;
    running.set(o.key, { occ: o, blip });
    // Nach einem Neustart: laufende Termine still wiederherstellen (keine zweite Ankündigung)
    if (firstTick) log.info(`Termin #${e.id} „${e.title}“ läuft bereits – wiederhergestellt`);
    else {
      log.info(`Termin #${e.id} „${e.title}“ beginnt`);
      if (CALENDAR_SETTINGS.announce.get()) announceAll(HEADER, startText(o), COLOR, CALENDAR_SETTINGS.announceSeconds.get());
    }
  }
  firstTick = false;
  const fx = resolveEffects(active, caps(), knownModes());
  applyCalendarEffects(fx);
  applyModes(active, fx.modes);
  sendReminders(t);
  if (t.getTime() - lastPrune >= PRUNE_MS) pruneFinished(t);
}

/* ---------- Daten für die App ---------- */
export interface WeekItem {
  id: number;
  key: string;
  title: string;
  description: string;
  category: string;
  categoryLabel: string;
  range: string;
  start: number;
  running: boolean;
  location: string;
  hasPos: boolean;
  effect: string;
  recurrence: string;
  system: boolean;
}

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Feiertagsaktionen aus vorhandenen Systemen (events/seasonal.ts, events/holidays.ts) als zusammenhängende Tage */
const HOLIDAY_ITEMS: readonly { key: string; title: string; description: string; test: (d: Date) => boolean }[] = [
  { key: 'easter', title: 'Ostereiersuche', description: 'Zehn goldene Eier sind versteckt – die Notizen führen dich zum nächsten.', test: isEaster },
  { key: 'advent', title: 'Adventskalender', description: 'Jeden Tag ein Geschenk am Adventskalender.', test: isAdvent },
  { key: 'xmas', title: 'Weihnachten', description: 'Schnee in der ganzen Stadt.', test: isChristmas },
  { key: 'halloween', title: 'Halloween', description: 'Gruseliges Halloween-Wetter.', test: isHalloweenDay },
];

function systemItems(t: Date, days: number): WeekItem[] {
  const out: WeekItem[] = [];
  const end = new Date(t.getTime() + days * DAY);
  if (CALENDAR_SETTINGS.showLottery.get() && lotteryState().open) {
    const draws: Date[] = [];
    for (let d = nextDrawTime(t); d < end && draws.length < 32; d = nextDrawTime(d)) draws.push(d);
    // Schnellmodus/kurze Takte: nur die nächste Ziehung statt einer langen Liste
    for (const d of draws.length > 10 ? draws.slice(0, 1) : draws) {
      out.push({ id: 0, key: `lottery@${d.getTime()}`, title: 'Lotto-Ziehung', description: 'Staatslotterie – Lose am Lotto-Stand am Würfelpark.', category: 'info', categoryLabel: CALENDAR_CATEGORIES.info, range: pointText(d), start: d.getTime(), running: false, location: 'Würfelpark', hasPos: false, effect: '', recurrence: '', system: true });
    }
  }
  if (CALENDAR_SETTINGS.showHolidays.get()) {
    const first = dayStart(t);
    for (const h of HOLIDAY_ITEMS) {
      let runStart: Date | null = null;
      for (let i = 0; i <= days; i++) {
        const d = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i);
        const on = i < days && h.test(d);
        if (on && !runStart) runStart = d;
        if (!on && runStart) {
          const s = runStart;
          // Ende = Tagesende des letzten Tages der Aktion (über das Vorschaufenster hinaus weiterzählen)
          let last = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
          for (let j = 0; j < 40 && h.test(new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1)); j++) last = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
          const e = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
          const range = e.getTime() - s.getTime() <= DAY ? `${dayLabel(s)} ganztägig` : `${dayLabel(s)} – ${dayLabel(last)}`;
          out.push({ id: 0, key: `${h.key}@${s.getTime()}`, title: h.title, description: h.description, category: 'event', categoryLabel: CALENDAR_CATEGORIES.event, range, start: s.getTime(), running: s <= t && t < e, location: '', hasPos: false, effect: '', recurrence: '', system: true });
          runStart = null;
        }
      }
    }
  }
  return out;
}

export function weekItems(t: Date = now()): WeekItem[] {
  const days = CALENDAR_SETTINGS.previewDays.get();
  const labels = modeLabels();
  const own: WeekItem[] = upcomingOccurrences(entries.values(), t, days).map((o) => ({
    id: o.entry.id,
    key: o.key,
    title: o.entry.title,
    description: o.entry.description,
    category: o.entry.category,
    categoryLabel: CALENDAR_CATEGORIES[o.entry.category],
    range: rangeText(o.start, o.end),
    start: o.start.getTime(),
    running: o.start <= t && o.end > t,
    location: o.entry.location,
    hasPos: !!o.entry.pos,
    effect: effectText(o.entry, labels),
    recurrence: recurrenceText(o.entry),
    system: false,
  }));
  return [...own, ...systemItems(t, days)].sort((a, b) => Number(b.running) - Number(a.running) || a.start - b.start).slice(0, 80);
}

const prefOf = (c: Character): Pref => prefs.get(c.characterId) ?? { remind: false, minutes: CALENDAR_SETTINGS.reminderDefault.get() };

export function calendarData(c: Character, t: Date = now()) {
  const pref = prefOf(c);
  return {
    season: currentSeason(t),
    items: weekItems(t),
    previewDays: CALENDAR_SETTINGS.previewDays.get(),
    reminder: { on: pref.remind, minutes: Math.min(pref.minutes, CALENDAR_SETTINGS.reminderMax.get()), max: CALENDAR_SETTINGS.reminderMax.get() },
    canManage: can(c.player, R.calendar),
  };
}

export function manageData(c: Character) {
  const labels = modeLabels();
  return {
    entries: [...entries.values()]
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.id - b.id)
      .map((e) => ({
        id: e.id,
        title: e.title,
        description: e.description,
        category: e.category,
        start: toInputDateTime(e.startsAt),
        end: toInputDateTime(e.endsAt),
        recurrence: e.recurrence,
        until: e.repeatUntil ? toInputDate(e.repeatUntil) : '',
        location: e.location,
        hasPos: !!e.pos,
        effect: e.effect,
        factor: e.factor,
        mode: e.mode ?? '',
        summary: `${e.recurrence === 'once' ? rangeText(e.startsAt, e.endsAt) : recurrenceText(e)}${e.effect !== 'none' ? ` · ${effectText(e, labels)}` : ''}`,
      })),
    seasons: [...seasons.values()].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()).map((s) => ({ id: s.id, name: s.name, start: toInputDate(s.startsAt), end: toInputDate(s.endsAt) })),
    categories: Object.entries(CALENDAR_CATEGORIES).map(([value, label]) => ({ value, label })),
    effects: Object.entries(CALENDAR_EFFECTS).map(([value, label]) => ({ value, label })),
    modes: Object.entries(labels).map(([value, label]) => ({ value, label })),
    canEffects: can(c.player, R.calendarEffects),
    limits: { ...CALENDAR_LIMITS, maxPaydayFactor: CALENDAR_SETTINGS.maxPaydayFactor.get(), maxJobFactor: CALENDAR_SETTINGS.maxJobFactor.get(), maxDurationHours: CALENDAR_SETTINGS.maxDurationHours.get() },
  };
}

/* ---------- Team: Termine und Saisons ---------- */
export type Result = { ok: string } | { error: string };

const entryText = (e: CalendarEntry) =>
  `#${e.id} „${e.title}“ (${CALENDAR_CATEGORIES[e.category]}, ${e.recurrence === 'once' ? rangeText(e.startsAt, e.endsAt) : recurrenceText(e)}${e.location ? `, ${e.location}` : ''}${e.pos ? ', mit Blip' : ''}${e.effect !== 'none' ? `, ${effectText(e, modeLabels())}` : ''})`;

/** Termin anlegen (id = 0) oder bearbeiten. Prüft Rechte und Eingaben vollständig serverseitig. */
export async function saveEntry(c: Character, id: number, raw: unknown, q: Queryable = db()): Promise<Result> {
  const p = c.player;
  if (!can(p, R.calendar)) return { error: 'Dazu fehlt dir das Recht.' };
  const existing = id > 0 ? entries.get(id) ?? null : null;
  if (id > 0 && !existing) return { error: 'Den Termin gibt es nicht mehr (beendet oder gelöscht).' };
  if (!existing && entries.size >= CALENDAR_SETTINGS.maxEntries.get()) return { error: `Es gibt bereits ${entries.size} laufende/kommende Termine (Höchstzahl).` };
  const v = validateEntryInput(raw, {
    now: now(),
    maxDurationMs: CALENDAR_SETTINGS.maxDurationHours.get() * HOUR,
    maxAheadMs: CALENDAR_SETTINGS.maxAheadDays.get() * DAY,
    maxPaydayFactor: CALENDAR_SETTINGS.maxPaydayFactor.get(),
    maxJobFactor: CALENDAR_SETTINGS.maxJobFactor.get(),
    modes: knownModes(),
    allowEffects: can(p, R.calendarEffects),
    existing,
  });
  if ('error' in v) return v;
  const input = v.ok;
  let pos = existing?.pos ?? null;
  if (input.position === 'clear') pos = null;
  else if (input.position === 'set') {
    if (p.dimension !== 0) return { error: 'Die Position kann nur in der normalen Welt übernommen werden.' };
    const at = p.position;
    pos = { x: Math.round(at.x * 100) / 100, y: Math.round(at.y * 100) / 100, z: Math.round(at.z * 100) / 100 };
  }
  const values = [
    input.title,
    input.description,
    input.category,
    toDbDateTime(input.startsAt),
    toDbDateTime(input.endsAt),
    input.recurrence,
    input.repeatUntil ? toInputDate(input.repeatUntil) : null,
    input.location,
    pos?.x ?? null,
    pos?.y ?? null,
    pos?.z ?? null,
    input.effect,
    input.factor,
    input.mode,
  ];
  const entry: CalendarEntry = { id, title: input.title, description: input.description, category: input.category, startsAt: input.startsAt, endsAt: input.endsAt, recurrence: input.recurrence, repeatUntil: input.repeatUntil, location: input.location, pos, effect: input.effect, factor: input.factor, mode: input.mode };
  if (existing) {
    const res = await q.execute(
      'UPDATE `calendar_entries` SET `title` = ?, `description` = ?, `category` = ?, `starts_at` = ?, `ends_at` = ?, `recurrence` = ?, `repeat_until` = ?, `location` = ?, `pos_x` = ?, `pos_y` = ?, `pos_z` = ?, `effect` = ?, `effect_factor` = ?, `effect_mode` = ?, `updated_by` = ?, `updated_at` = NOW() WHERE `id` = ? AND `deleted_at` IS NULL',
      [...values, c.characterId, id],
    );
    if (res.affectedRows === 0) {
      entries.delete(id);
      return { error: 'Den Termin gibt es nicht mehr (gelöscht).' };
    }
    // Zeit geändert → laufenden Termin sauber neu bewerten (Blip/Effekte im nächsten Schritt)
    entries.set(id, entry);
    logAdmin(p, 'Kalender', `${rpLabel(c)} hat den Termin ${entryText(entry)} bearbeitet`, false, { before: entryText(existing), after: entryText(entry) });
  } else {
    const res = await q.execute(
      'INSERT INTO `calendar_entries` (`title`, `description`, `category`, `starts_at`, `ends_at`, `recurrence`, `repeat_until`, `location`, `pos_x`, `pos_y`, `pos_z`, `effect`, `effect_factor`, `effect_mode`, `created_by`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [...values, c.characterId],
    );
    entry.id = res.insertId;
    entries.set(entry.id, entry);
    logAdmin(p, 'Kalender', `${rpLabel(c)} hat den Termin ${entryText(entry)} angelegt`);
  }
  refreshRunning(entry.id);
  calendarTick();
  return { ok: existing ? 'Termin gespeichert.' : 'Termin angelegt.' };
}

/** Laufende Termine eines Eintrags verwerfen, damit der nächste Takt sie mit den neuen Daten (Blip, Zeiten) neu bewertet */
function refreshRunning(entryId: number): void {
  for (const [key, r] of [...running]) {
    if (r.occ.entry.id !== entryId) continue;
    running.delete(key);
    if (r.blip !== null) removeWorldItem(r.blip);
    // läuft der Termin weiter, gilt er nicht als neu begonnen (keine zweite Ankündigung)
    const e = entries.get(entryId);
    if (e) {
      const still = activeOccurrences([e], now()).find((o) => o.start.getTime() === r.occ.start.getTime());
      if (still) running.set(still.key, { occ: still, blip: e.pos ? addBlip(CALENDAR_SETTINGS.blipSprite.get(), e.pos, 1.0, CALENDAR_SETTINGS.blipColor.get(), `Event: ${e.title}`, 255, false, 'other') : null });
    }
  }
}

/**
 * GOALS 14.12.2026 (docs/specs/GOALS-tages-wochenziele.md): Systemtermin mit Effekt anlegen – für das erreichte
 * Gemeinschaftsziel (events/community-goal.ts). Kein Rechte-/Eingabe-Pfad aus dem Client: Aufrufer ist nur Servercode
 * mit festen Werten. Zweistufig, damit der Aufrufer das INSERT in SEINE Transaktion legen kann (Ziel „erreicht“ und
 * Termin entstehen zusammen oder gar nicht): createSystemCalendarEntry schreibt nur, activateSystemCalendarEntry
 * übernimmt den Termin nach dem Commit in den Speicher (der nächste Takt kündigt an und setzt den Effekt; nach einem
 * Neustart lädt loadCalendar ihn wie jeden Termin). Faktoren werden wie bei Team-Terminen im Takt auf die
 * Höchstwerte (/settings) begrenzt. created_by = 0 kennzeichnet Systemtermine.
 */
export async function createSystemCalendarEntry(
  input: { title: string; description: string; startsAt: Date; endsAt: Date; effect: 'double_payday' | 'job_bonus' | 'none'; factor: number | null },
  q: Queryable = db(),
): Promise<CalendarEntry> {
  const title = input.title.slice(0, CALENDAR_LIMITS.titleMax);
  const description = input.description.slice(0, CALENDAR_LIMITS.descriptionMax);
  const factor = input.effect === 'none' ? null : input.factor;
  const res = await q.execute(
    'INSERT INTO `calendar_entries` (`title`, `description`, `category`, `starts_at`, `ends_at`, `recurrence`, `repeat_until`, `location`, `pos_x`, `pos_y`, `pos_z`, `effect`, `effect_factor`, `effect_mode`, `created_by`) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, NULL, NULL, NULL, ?, ?, NULL, 0)',
    [title, description, 'event', toDbDateTime(input.startsAt), toDbDateTime(input.endsAt), 'once', '', input.effect, factor],
  );
  return { id: res.insertId, title, description, category: 'event', startsAt: input.startsAt, endsAt: input.endsAt, recurrence: 'once', repeatUntil: null, location: '', pos: null, effect: input.effect, factor, mode: null };
}
/** Nach dem Commit: Systemtermin in den Speicher übernehmen und sofort bewerten (Ankündigung, Effekt) */
export function activateSystemCalendarEntry(entry: CalendarEntry): void {
  entries.set(entry.id, entry);
  calendarTick();
}

/** Termin löschen (Soft Delete: deleted_at/deleted_by). Läuft er gerade, enden Blip und Effekte sofort. */
export async function deleteEntry(p: IvPlayer, c: Character, id: number, q: Queryable = db()): Promise<Result> {
  if (!can(p, R.calendar)) return { error: 'Dazu fehlt dir das Recht.' };
  const e = entries.get(id);
  if (!e) return { error: 'Den Termin gibt es nicht (mehr).' };
  if (e.effect !== 'none' && !can(p, R.calendarEffects)) return { error: 'Termine mit Effekt darfst du nicht löschen.' };
  const res = await q.execute('UPDATE `calendar_entries` SET `deleted_at` = NOW(), `deleted_by` = ? WHERE `id` = ? AND `deleted_at` IS NULL', [c.characterId, id]);
  entries.delete(id);
  if (res.affectedRows === 0) return { error: 'Der Termin war bereits gelöscht.' };
  logAdmin(p, 'Kalender', `${rpLabel(c)} hat den Termin ${entryText(e)} gelöscht`);
  calendarTick();
  return { ok: 'Termin gelöscht.' };
}

export async function saveSeason(c: Character, id: number, name: string, start: string, end: string, q: Queryable = db()): Promise<Result> {
  const p = c.player;
  if (!can(p, R.calendar)) return { error: 'Dazu fehlt dir das Recht.' };
  const existing = id > 0 ? seasons.get(id) ?? null : null;
  if (id > 0 && !existing) return { error: 'Die Saison gibt es nicht mehr.' };
  const v = validateSeasonInput(name, start, end);
  if ('error' in v) return v;
  const { name: clean, startsAt, endsAt } = v.ok;
  const today = dayStart(now());
  if (endsAt < today) return { error: 'Die Saison läge vollständig in der Vergangenheit.' };
  const text = (s: { name: string; startsAt: Date; endsAt: Date }) => `„${s.name}“ (${toInputDate(s.startsAt)} bis ${toInputDate(s.endsAt)})`;
  if (existing) {
    const res = await q.execute('UPDATE `calendar_seasons` SET `name` = ?, `starts_at` = ?, `ends_at` = ?, `updated_by` = ?, `updated_at` = NOW() WHERE `id` = ? AND `deleted_at` IS NULL', [clean, toInputDate(startsAt), toInputDate(endsAt), c.characterId, id]);
    if (res.affectedRows === 0) {
      seasons.delete(id);
      return { error: 'Die Saison gibt es nicht mehr.' };
    }
    seasons.set(id, { id, name: clean, startsAt, endsAt });
    logAdmin(p, 'Kalender', `${rpLabel(c)} hat die Saison #${id} ${text({ name: clean, startsAt, endsAt })} bearbeitet`, false, { before: text(existing), after: text({ name: clean, startsAt, endsAt }) });
    return { ok: 'Saison gespeichert.' };
  }
  const res = await q.execute('INSERT INTO `calendar_seasons` (`name`, `starts_at`, `ends_at`, `created_by`) VALUES (?, ?, ?, ?)', [clean, toInputDate(startsAt), toInputDate(endsAt), c.characterId]);
  seasons.set(res.insertId, { id: res.insertId, name: clean, startsAt, endsAt });
  logAdmin(p, 'Kalender', `${rpLabel(c)} hat die Saison #${res.insertId} ${text({ name: clean, startsAt, endsAt })} angelegt`);
  return { ok: 'Saison angelegt.' };
}

export async function deleteSeason(c: Character, id: number, q: Queryable = db()): Promise<Result> {
  const p = c.player;
  if (!can(p, R.calendar)) return { error: 'Dazu fehlt dir das Recht.' };
  const s = seasons.get(id);
  if (!s) return { error: 'Die Saison gibt es nicht (mehr).' };
  const res = await q.execute('UPDATE `calendar_seasons` SET `deleted_at` = NOW(), `deleted_by` = ? WHERE `id` = ? AND `deleted_at` IS NULL', [c.characterId, id]);
  seasons.delete(id);
  if (res.affectedRows === 0) return { error: 'Die Saison war bereits gelöscht.' };
  logAdmin(p, 'Kalender', `${rpLabel(c)} hat die Saison #${id} „${s.name}“ gelöscht`);
  return { ok: 'Saison gelöscht.' };
}

/* ---------- Erinnerung je Charakter ---------- */
async function loadPref(c: Character, q: Queryable = db()): Promise<void> {
  if (prefs.has(c.characterId) || prefLoading.has(c.characterId)) return;
  prefLoading.add(c.characterId);
  try {
    const rows = await q.query('SELECT `remind`, `minutes` FROM `character_calendar_settings` WHERE `character_id` = ?', [c.characterId]);
    if (!isConnected(c.player) || characterOf(c.player) !== c) return;
    const r = rows[0];
    if (r) prefs.set(c.characterId, { remind: Number(r.remind) === 1, minutes: Math.max(1, Number(r.minutes) || CALENDAR_SETTINGS.reminderDefault.get()) });
  } finally {
    prefLoading.delete(c.characterId);
  }
}

export async function setReminder(c: Character, on: boolean, minutes: number, q: Queryable = db()): Promise<Result> {
  const max = CALENDAR_SETTINGS.reminderMax.get();
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > max) return { error: `Erinnerung zwischen 1 und ${max} Minuten vorher.` };
  await q.execute(
    'INSERT INTO `character_calendar_settings` (`character_id`, `remind`, `minutes`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `remind` = VALUES(`remind`), `minutes` = VALUES(`minutes`), `updated_at` = NOW()',
    [c.characterId, on ? 1 : 0, minutes],
  );
  prefs.set(c.characterId, { remind: on, minutes });
  return { ok: on ? `Erinnerung ${minutes} Minuten vorher ist an.` : 'Erinnerung ist aus.' };
}

/* ---------- Registrierung ---------- */
function answer(p: IvPlayer, what: string, r: Result): void {
  const ok = 'ok' in r;
  const msg = ok ? r.ok : r.error;
  notify(p, ok ? 'green' : 'red', HEADER, msg);
  p.triggerEvent('smartphone_calendarDone', what, ok, msg);
}

async function guard(what: string, fn: () => Promise<Result>): Promise<Result> {
  try {
    return await fn();
  } catch (e) {
    log.error(`${what} fehlgeschlagen`, e);
    return { error: 'Der Kalender ist gerade nicht erreichbar.' };
  }
}

/** Handy nötig (wie die übrigen Apps); ohne Charakter/Handy still verwerfen */
const withPhone =
  <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => Promise<void> | void) =>
  async (p: IvPlayer, ...a: A): Promise<void> => {
    const c = characterOf(p);
    if (!c || !c.loaded || !reachable(c)) return;
    await fn(p, c, ...a);
  };

const sendData = (p: IvPlayer, c: Character) => p.triggerEvent('smartphone_setCalendarData', JSON.stringify(calendarData(c)));
const sendManage = (p: IvPlayer, c: Character) => {
  if (can(p, R.calendar)) p.triggerEvent('smartphone_setCalendarManage', JSON.stringify(manageData(c)));
};

const ID = arg.int(0, 4_294_967_295);

export function registerCalendar(): void {
  hooks.characterLoaded.add('calendar', (p) => {
    const c = characterOf(p);
    if (c) void loadPref(c).catch((e) => log.error('Kalender-Erinnerung laden', e));
  });
  hooks.playerLeaving.add('calendar', (p) => {
    const c = characterOf(p);
    if (!c) return;
    prefs.delete(c.characterId);
    for (const k of [...reminded.keys()]) if (k.startsWith(`${c.characterId}|`)) reminded.delete(k);
  });

  onClient('calendar_request', [], withPhone((p, c) => sendData(p, c)));
  onClient('calendar_requestManage', [], withPhone((p, c) => sendManage(p, c)));
  onClient(
    'calendar_setReminder',
    [arg.bool(), arg.int(1, 1440)] as const,
    withPhone(async (p, c, on, minutes) => {
      answer(p, 'reminder', await guard('Kalender-Erinnerung speichern', () => setReminder(c, on, minutes)));
      sendData(p, c);
    }),
    { cost: 2 },
  );
  onClient(
    'calendar_locate',
    [arg.int(1, 4_294_967_295)] as const,
    withPhone((p, _c, id) => {
      const e = entries.get(id);
      if (!e?.pos) return notify(p, 'red', HEADER, 'Für diesen Termin ist kein Ort hinterlegt.');
      p.triggerEvent('smartphone_locate', e.pos.x, e.pos.y);
      notify(p, 'green', HEADER, `Route zu „${e.title}“ gesetzt.`);
    }),
  );
  onClient(
    'calendar_saveEntry',
    [ID, arg.json(8000)] as const,
    withPhone(async (p, c, id, data) => {
      if (!can(p, R.calendar)) return;
      answer(p, 'entry', await guard('Kalendertermin speichern', () => saveEntry(c, id, data)));
      sendManage(p, c);
    }),
    { cost: 3 },
  );
  onClient(
    'calendar_deleteEntry',
    [arg.int(1, 4_294_967_295)] as const,
    withPhone(async (p, c, id) => {
      if (!can(p, R.calendar)) return;
      answer(p, 'delete', await guard('Kalendertermin löschen', () => deleteEntry(p, c, id)));
      sendManage(p, c);
    }),
    { cost: 3 },
  );
  onClient(
    'calendar_saveSeason',
    [ID, arg.str(CALENDAR_LIMITS.seasonNameMax * 2, 1), arg.str(10, 10), arg.str(10, 10)] as const,
    withPhone(async (p, c, id, name, start, end) => {
      if (!can(p, R.calendar)) return;
      answer(p, 'season', await guard('Saison speichern', () => saveSeason(c, id, name, start, end)));
      sendManage(p, c);
    }),
    { cost: 3 },
  );
  onClient(
    'calendar_deleteSeason',
    [arg.int(1, 4_294_967_295)] as const,
    withPhone(async (p, c, id) => {
      if (!can(p, R.calendar)) return;
      answer(p, 'seasonDelete', await guard('Saison löschen', () => deleteSeason(c, id)));
      sendManage(p, c);
    }),
    { cost: 3 },
  );

  // /kalender – nächste Termine (für alle, ohne Handy); Team: /kalender löschen <ID>
  command('/kalender', async ({ p, c, check }) => {
    const action = check[1];
    if (action === 'löschen' || action === 'loeschen') {
      if (!can(p, R.calendar)) return;
      const id = tryInt(check[2]);
      if (id === null || id < 1) return notify(p, 'red', HEADER, 'Benutzung: /kalender löschen <ID>');
      const r = await guard('Kalendertermin löschen', () => deleteEntry(p, c, id));
      return notify(p, 'ok' in r ? 'green' : 'red', HEADER, 'ok' in r ? r.ok : r.error);
    }
    const team = can(p, R.calendar);
    const items = weekItems().slice(0, 5);
    const season = currentSeason();
    const lines = items.map((x) => `${x.running ? '● ' : ''}${x.range}: ${x.title}${team && x.id ? ` (#${x.id})` : ''}${x.effect ? ` – ${x.effect}` : ''}`);
    const head = season ? `Saison „${season.name}“ (noch ${season.daysLeft} ${season.daysLeft === 1 ? 'Tag' : 'Tage'}). ` : '';
    notify(p, 'yellow', HEADER, head + (lines.length ? lines.join(' | ') : 'In den nächsten Tagen stehen keine Termine an.'), 25);
  });

  every('calendar', TICK_MS, () => calendarTick());
  // erster Takt sofort: laufende Effekte/Blips nach einem Neustart wiederherstellen
  calendarTick();
}

/* ---------- Für Tests ---------- */
export function setCalendarClock(fn: () => Date): void {
  now = fn;
}
export function setCalendarEventModes(m: Readonly<Record<string, CalendarEventMode>>): void {
  eventModes = m;
}
export function resetCalendar(): void {
  for (const r of running.values()) if (r.blip !== null) removeWorldItem(r.blip);
  entries.clear();
  seasons.clear();
  running.clear();
  modeOwned.clear();
  modeHandled.clear();
  prefs.clear();
  prefLoading.clear();
  reminded.clear();
  firstTick = true;
  lastPrune = 0;
  eventModes = CALENDAR_EVENT_MODES;
  now = () => new Date();
  resetCalendarEffects();
}
export const calendarState = () => ({ entries, seasons, running, modeOwned, prefs });
export { loadPref as loadCalendarPref };
