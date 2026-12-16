import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import type { IvPlayer } from '../core/player';
import { rankName } from '../interaction/documents';
import { arg } from '../../shared/validation';
import {
  characterDutyTotals,
  DUTY_FRACTION_LABEL,
  fractionDutyTotals,
  isDutyTracked,
  minHoursOf,
  recentDutySessions,
  weekStart,
  type DutySessionRow,
  type DutyTotals,
} from '../fraction/duty-time';
import { dutyOthersMinRankFor, STAFF_RIGHTS } from '../fraction/service-log';
import { memberRight } from '../fraction/member-rights';
import { canViewSpecialRecords, specialRecordsMinRank, unitOf } from '../fraction/special-unit';
import { fullName, num, shortTime } from './staff';

/**
 * DUTY – Reiter „Dienstzeiten“ in den Laptop-Apps der Staatsfraktionen (LSMC, LSPD, FIB, DRIVING, GOVERMENT, ARMY;
 * gemeinsame Vue-Komponente DUTYTIME.vue). Kern: fraction/duty-time.ts.
 *
 * LAPSTAFF 14.12.2026 (docs/specs/LAPSTAFF-dienstzeiten-protokoll.md): kein eigener Reiter mehr – Einstieg über den Knopf
 * „Dienstzeiten“ bei jedem Mitglied im Verwaltungs-Tab (eigener Name: Übersicht wie bisher; andere Mitglieder: Detail).
 * Die Leitungsgrenze war fest LEAD_RANK (10) und ist jetzt die Einstellung dutyTime.viewOthersMinRank (Standard 10).
 * Das Detail enthält zusätzlich Woche/letzte Woche/Monat des Mitglieds (vorher nur in der Leitungsliste sichtbar).
 *
 * Rechte (alles serverseitig, Fraktion immer aus dem Charakter, nie vom Client):
 * - jedes Mitglied einer erfassten Fraktion sieht die eigenen Stunden und die eigenen letzten Abschnitte,
 * - die Leitung (Rang ≥ 10 wie alle Leitungsaktionen, staff.ts LEAD_RANK) sieht alle Mitglieder der eigenen Fraktion
 *   mit Stunden diese Woche / letzte Woche / dieser Monat und je Mitglied die letzten Abschnitte.
 * Nur lesend – deshalb keine Dienst-/Suspendierungspflicht (wie das Ansehen der Dienstnummer).
 *
 * Events (Client → Server):
 * - laptop_dutytime_open()              → laptop_dutytime_setData('overview', JSON)
 * - laptop_dutytime_detail(characterId) → laptop_dutytime_setData('detail', JSON)
 * Fehler: laptop_dutytime_setData('error', JSON { message }).
 */
export const SESSION_LIMIT = 25;
const OWN_SESSION_LIMIT = 10;

/** LAPSTAFF 14.12.2026: Grenze als Einstellung dutyTime.viewOthersMinRank (bisher fest LEAD_RANK = 10, Standard unverändert) */
// FRAKRECHTE 16.12.2026: Recht dutyTimesAll (fraction/service-log.ts, Vorgabe weiter dutyTime.viewOthersMinRank)
export const canViewAllDutyTimes = (c: Pick<Character, 'characterId' | 'fractionId' | 'fracRank'>): boolean => isDutyTracked(c.fractionId) && memberRight(c, STAFF_RIGHTS.dutyTimesAll);

const minutes = (s: number) => Math.floor(s / 60);

export interface TotalsView {
  /** Minuten */
  week: number;
  lastWeek: number;
  month: number;
  lastSeen: string;
}
const totalsView = (t: DutyTotals): TotalsView => ({ week: minutes(t.week), lastWeek: minutes(t.lastWeek), month: minutes(t.month), lastSeen: t.lastSeen ? shortTime(t.lastSeen) : '' });

export interface MemberView extends TotalsView {
  id: number;
  name: string;
  rank: number;
  rankName: string;
  online: boolean;
  onDuty: boolean;
}

export interface SessionView {
  start: string;
  end: string;
  running: boolean;
  special: boolean;
  rank: number;
  rankName: string;
  /** Minuten */
  active: number;
  afk: number;
  endReason: string;
}

export const sessionView = (fractionId: number, r: DutySessionRow): SessionView => ({
  start: r.startedAt ? shortTime(r.startedAt) : '',
  end: r.endedAt ? shortTime(r.endedAt) : '',
  running: r.running,
  special: r.special,
  rank: r.rank,
  rankName: rankName(fractionId, r.rank),
  active: minutes(r.activeSeconds),
  afk: minutes(r.afkSeconds),
  endReason: r.endReason,
});

export interface DutyOverview {
  fractionId: number;
  fractionLabel: string;
  isLeader: boolean;
  /** Wochen-Mindeststunden (0 = aus) */
  minHours: number;
  weekStart: string;
  own: TotalsView;
  ownSessions: SessionView[];
  members: MemberView[];
}

/** Mitglieder der Fraktion: online aus dem Speicher (aktueller Rang), sonst aus der DB (ORGACT 14.12.2026: auch für Gangs genutzt) */
export async function fractionMembers(fractionId: number): Promise<{ id: number; name: string; rank: number; online: boolean; onDuty: boolean }[]> {
  const list = new Map<number, { id: number; name: string; rank: number; online: boolean; onDuty: boolean }>();
  for (const o of characters.values()) {
    if (o.fractionId !== fractionId || !o.loaded) continue;
    list.set(o.characterId, { id: o.characterId, name: fullName(o), rank: o.fracRank, online: true, onDuty: o.duty });
  }
  const rows = await db().query('SELECT `id`, `firstname`, `lastname`, `fracRank` FROM `characters` WHERE `fractionID` = ?', [fractionId]);
  for (const r of rows) {
    const id = num(r.id);
    if (list.has(id)) continue;
    list.set(id, { id, name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim(), rank: num(r.fracRank), online: false, onDuty: false });
  }
  return [...list.values()];
}

/** Daten für den Reiter oder Fehlertext */
export async function dutyOverview(c: Character, now = Date.now()): Promise<DutyOverview | string> {
  if (!isDutyTracked(c.fractionId)) return 'Deine Fraktion hat keine Dienstzeiterfassung.';
  const fractionId = c.fractionId;
  const isLeader = canViewAllDutyTimes(c);
  const base = {
    fractionId,
    fractionLabel: DUTY_FRACTION_LABEL[fractionId] ?? '',
    isLeader,
    minHours: minHoursOf(fractionId),
    weekStart: shortTime(new Date(weekStart(now))).slice(0, 10),
  };
  if (!isLeader) {
    const own = await characterDutyTotals(c.characterId, fractionId, now);
    const sessions = await recentDutySessions(c.characterId, fractionId, OWN_SESSION_LIMIT);
    return { ...base, own: totalsView(own), ownSessions: sessions.map((s) => sessionView(fractionId, s)), members: [] };
  }
  const [totals, members] = await Promise.all([fractionDutyTotals(fractionId, now), fractionMembers(fractionId)]);
  const empty: DutyTotals = { week: 0, lastWeek: 0, month: 0, lastSeen: null };
  const view: MemberView[] = members.map((m) => ({ ...m, rankName: rankName(fractionId, m.rank), ...totalsView(totals.get(m.id) ?? empty) }));
  view.sort((a, b) => b.week - a.week || b.rank - a.rank || a.name.localeCompare(b.name, 'de'));
  const ownSessions = await recentDutySessions(c.characterId, fractionId, OWN_SESSION_LIMIT);
  return { ...base, own: totalsView(totals.get(c.characterId) ?? empty), ownSessions: ownSessions.map((s) => sessionView(fractionId, s)), members: view };
}

export interface DutyDetail {
  id: number;
  name: string;
  /** LAPSTAFF 14.12.2026: Summen des Mitglieds (Minuten) – vorher nur in der Leitungsliste sichtbar */
  totals: TotalsView;
  /** Wochen-Mindeststunden (0 = aus), für die Markierung „unter Mindestzeit“ */
  minHours: number;
  sessions: SessionView[];
}

/** Letzte Abschnitte eines Mitglieds: Leitung für alle der eigenen Fraktion, sonst nur sich selbst */
export async function dutyDetail(c: Character, characterId: number, now = Date.now()): Promise<DutyDetail | string> {
  if (!isDutyTracked(c.fractionId)) return 'Deine Fraktion hat keine Dienstzeiterfassung.';
  const self = characterId === c.characterId;
  if (!self && !canViewAllDutyTimes(c)) return `Nur die Leitung (ab Rang ${dutyOthersMinRankFor(c.fractionId)}) sieht die Dienstzeiten anderer Mitglieder.`;
  let name = self ? fullName(c) : '';
  if (!self) {
    const online = [...characters.values()].find((o) => o.characterId === characterId && o.loaded);
    if (online) {
      if (online.fractionId !== c.fractionId) return 'Diese Person gehört nicht zu deiner Fraktion.';
      name = fullName(online);
    } else {
      const [r] = await db().query('SELECT `firstname`, `lastname` FROM `characters` WHERE `id` = ? AND `fractionID` = ? LIMIT 1', [characterId, c.fractionId]);
      if (!r) return 'Diese Person gehört nicht zu deiner Fraktion.';
      name = `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim();
    }
  }
  const [sessions, totals] = await Promise.all([recentDutySessions(characterId, c.fractionId, SESSION_LIMIT), characterDutyTotals(characterId, c.fractionId, now)]);
  return { id: characterId, name, totals: totalsView(totals), minHours: minHoursOf(c.fractionId), sessions: sessions.map((s) => sessionView(c.fractionId, s)) };
}

const send = (p: IvPlayer, win: string, data: unknown) => p.triggerEvent('laptop_dutytime_setData', win, JSON.stringify(data));
const sendResult = (p: IvPlayer, win: string, data: object | string) => (typeof data === 'string' ? send(p, 'error', { message: data }) : send(p, win, data));

/* ---------- Special Units: nur Zeit im Special Duty (SPECIAL-Verwaltung 15.12.2026) ---------- */
/**
 * Betreiberwunsch 15.12.2026: In Special Units › Verwaltung sehen R10+ (specialUnit.recordsMinRank), Chief und Commander
 * je Unit-Mitglied der eigenen Fraktion die Dienstzeiten – „nur was innerhalb des special duty passiert“. Quelle ist
 * dieselbe Dienstzeiterfassung (duty_session) mit Filter `special = 1`; keine neue Tabelle, keine Migration.
 * Events: laptop_specialtime_open() → ('overview'), laptop_specialtime_detail(characterId) → ('detail') über
 * laptop_specialtime_setData (Fehler: 'error' { message }). Nur lesend, Kosten 2 wie laptop_dutytime_*.
 */
export const SPECIAL_TIME_LABEL = 'Special-Duty-Zeiten';
const SPECIAL = { specialOnly: true } as const;

/** Unit-Mitglieder (gtf) der Fraktion: online aus dem Speicher, sonst aus der DB */
async function unitMembers(fractionId: number): Promise<{ id: number; name: string; rank: number; online: boolean; onDuty: boolean }[]> {
  const list = new Map<number, { id: number; name: string; rank: number; online: boolean; onDuty: boolean }>();
  for (const o of characters.values()) {
    if (o.fractionId !== fractionId || !o.loaded || !o.gtf) continue;
    list.set(o.characterId, { id: o.characterId, name: fullName(o), rank: o.fracRank, online: true, onDuty: o.duty && o.specialduty });
  }
  const rows = await db().query('SELECT `id`, `firstname`, `lastname`, `fracRank` FROM `characters` WHERE `fractionID` = ? AND `gtf` = 1', [fractionId]);
  for (const r of rows) {
    const id = num(r.id);
    if (list.has(id) || [...characters.values()].some((o) => o.characterId === id && o.loaded)) continue; // online ohne gtf: nicht (mehr) in der Unit
    list.set(id, { id, name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim(), rank: num(r.fracRank), online: false, onDuty: false });
  }
  return [...list.values()];
}

/** Übersicht: eigene Special-Duty-Zeiten + alle Unit-Mitglieder der eigenen Fraktion (nur für Berechtigte) */
export async function specialTimeOverview(c: Character, now = Date.now()): Promise<(DutyOverview & { label: string }) | string> {
  if (!unitOf(c.fractionId)) return 'Deine Fraktion hat keine Special Unit.';
  if (!canViewSpecialRecords(c)) return `Nur ab Rang ${specialRecordsMinRank()}, Chief oder Commander sehen die Special-Duty-Zeiten.`;
  const fractionId = c.fractionId;
  const [totals, members, ownSessions] = await Promise.all([fractionDutyTotals(fractionId, now, SPECIAL), unitMembers(fractionId), recentDutySessions(c.characterId, fractionId, OWN_SESSION_LIMIT, SPECIAL)]);
  const empty: DutyTotals = { week: 0, lastWeek: 0, month: 0, lastSeen: null };
  const view: MemberView[] = members.map((m) => ({ ...m, rankName: rankName(fractionId, m.rank), ...totalsView(totals.get(m.id) ?? empty) }));
  view.sort((a, b) => b.week - a.week || b.rank - a.rank || a.name.localeCompare(b.name, 'de'));
  return {
    label: SPECIAL_TIME_LABEL,
    fractionId,
    fractionLabel: unitOf(fractionId)!.unit,
    isLeader: true,
    // Wochen-Mindeststunden gelten für den normalen Dienst – hier keine Markierung
    minHours: 0,
    weekStart: shortTime(new Date(weekStart(now))).slice(0, 10),
    own: totalsView(totals.get(c.characterId) ?? empty),
    ownSessions: ownSessions.map((s) => sessionView(fractionId, s)),
    members: view,
  };
}

/** Detail: Special-Duty-Abschnitte eines Mitglieds der eigenen Fraktion */
export async function specialTimeDetail(c: Character, characterId: number, now = Date.now()): Promise<(DutyDetail & { label: string }) | string> {
  if (!unitOf(c.fractionId)) return 'Deine Fraktion hat keine Special Unit.';
  if (!canViewSpecialRecords(c)) return `Nur ab Rang ${specialRecordsMinRank()}, Chief oder Commander sehen die Special-Duty-Zeiten.`;
  let name = '';
  if (characterId === c.characterId) name = fullName(c);
  else {
    const online = [...characters.values()].find((o) => o.characterId === characterId && o.loaded);
    if (online) {
      if (online.fractionId !== c.fractionId) return 'Diese Person gehört nicht zu deiner Fraktion.';
      name = fullName(online);
    } else {
      const [r] = await db().query('SELECT `firstname`, `lastname` FROM `characters` WHERE `id` = ? AND `fractionID` = ? LIMIT 1', [characterId, c.fractionId]);
      if (!r) return 'Diese Person gehört nicht zu deiner Fraktion.';
      name = `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim();
    }
  }
  const [sessions, totals] = await Promise.all([recentDutySessions(characterId, c.fractionId, SESSION_LIMIT, SPECIAL), characterDutyTotals(characterId, c.fractionId, now, SPECIAL)]);
  return { label: SPECIAL_TIME_LABEL, id: characterId, name, totals: totalsView(totals), minHours: 0, sessions: sessions.map((s) => sessionView(c.fractionId, s)) };
}

const sendSpecial = (p: IvPlayer, win: string, data: object | string) =>
  p.triggerEvent('laptop_specialtime_setData', typeof data === 'string' ? 'error' : win, JSON.stringify(typeof data === 'string' ? { message: data } : data));

export function registerLaptopDutyTime(): void {
  // Nur lesend, aber mit DB-Abfragen: Kosten 2 je Aufruf gegen Dauerklicken (Ratenlimit wie andere Laptop-Events)
  onClient(
    'laptop_dutytime_open',
    [],
    async (p) => {
      const c = characterOf(p);
      if (c) sendResult(p, 'overview', await dutyOverview(c));
    },
    { cost: 2 },
  );
  onClient(
    'laptop_dutytime_detail',
    [arg.int(1, 2_147_483_647)] as const,
    async (p, characterId) => {
      const c = characterOf(p);
      if (c) sendResult(p, 'detail', await dutyDetail(c, characterId));
    },
    { cost: 2 },
  );
  // SPECIAL-Verwaltung 15.12.2026: Special-Duty-Zeiten (Special Units › Verwaltung)
  onClient(
    'laptop_specialtime_open',
    [],
    async (p) => {
      const c = characterOf(p);
      if (c) sendSpecial(p, 'overview', await specialTimeOverview(c));
    },
    { cost: 2 },
  );
  onClient(
    'laptop_specialtime_detail',
    [arg.int(1, 2_147_483_647)] as const,
    async (p, characterId) => {
      const c = characterOf(p);
      if (c) sendSpecial(p, 'detail', await specialTimeDetail(c, characterId));
    },
    { cost: 2 },
  );
}

