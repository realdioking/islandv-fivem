import { characterOf, characters, type Character } from '../character/character';
import { businessInfo } from '../business/bank';
import { db } from '../core/db';
import { onClient } from '../core/events';
import type { IvPlayer } from '../core/player';
import { arg } from '../../shared/validation';
import { fractionById } from '../fraction/core';
import {
  ACTIVITY_LABEL,
  activityTotals,
  emptyActivityTotals,
  gangLeadMinRank,
  isActivityGang,
  isActivityScope,
  isBusinessLead,
  isGangLead,
  ORG_ACTIVITY_SETTINGS,
  recentActivitySessions,
  type ActivityScope,
  type ActivitySessionRow,
  type ActivityTotals,
  type OrgType,
} from '../fraction/org-activity';
import { weekStart } from '../fraction/duty-time';
import { member, rankLabel, type BusinessMember } from './company';
import { fractionMembers } from './duty-time';
import { fullName, num, shortTime } from './staff';

/**
 * ORGACT (Betreiberwunsch 14.12.2026, docs/specs/ORGACT-aktivitaet-protokoll.md) – Knopf „Aktivität“ (ACTIVITY_LABEL)
 * je Mitglied in der Verwaltung der Darknet-App (Gangs) und der Unternehmens-App. Anzeige mit derselben Vue-Komponente
 * wie die Dienstzeiten (DUTYTIME.vue im Modus „activity“, eingebettet in StaffRecords.vue). Kern: fraction/org-activity.ts.
 *
 * Rechte (alles serverseitig, Organisation immer aus dem Charakter, nie vom Client):
 * - jedes Mitglied sieht die eigene Online-Zeit (heute/Woche/letzte Woche/Monat) und die eigenen letzten Abschnitte,
 * - die Leitung (Gang ab orgActivity.gangLeadMinRank, Unternehmen: Besitzer, Manager nur mit
 *   orgActivity.businessManagersLead) sieht alle Mitglieder der eigenen Organisation und je Mitglied den Verlauf.
 * Nur lesend; Kosten 2 je Aufruf (Ratenlimit wie die Dienstzeiten).
 *
 * Events (Client → Server):
 * - laptop_activity_open(scope)              → laptop_activity_setData('overview', JSON)
 * - laptop_activity_detail(scope, characterId) → laptop_activity_setData('detail', JSON)
 *   scope: 'gang' | 'business'. Fehler: laptop_activity_setData('error', JSON { message }).
 */
export const SESSION_LIMIT = 25;
const OWN_SESSION_LIMIT = 10;
const minutes = (s: number) => Math.floor(s / 60);

export interface ActivityTotalsView {
  /** Minuten */
  today: number;
  week: number;
  lastWeek: number;
  month: number;
  lastSeen: string;
}
const totalsView = (t: ActivityTotals): ActivityTotalsView => ({
  today: minutes(t.today),
  week: minutes(t.week),
  lastWeek: minutes(t.lastWeek),
  month: minutes(t.month),
  lastSeen: t.lastSeen ? shortTime(t.lastSeen) : '',
});

export interface ActivitySessionView {
  start: string;
  end: string;
  running: boolean;
  /** Minuten */
  active: number;
  endReason: string;
}
const sessionView = (r: ActivitySessionRow): ActivitySessionView => ({
  start: r.startedAt ? shortTime(r.startedAt) : '',
  end: r.endedAt ? shortTime(r.endedAt) : '',
  running: r.running,
  active: minutes(r.seconds),
  endReason: r.endReason,
});

interface OrgMember {
  id: number;
  name: string;
  rank: number;
  rankName: string;
  online: boolean;
}

/** Organisation des Handelnden für den Bereich – Fehlertext oder Kontext */
interface OrgContext {
  scope: ActivityScope;
  type: OrgType;
  ownerId: number;
  isLeader: boolean;
}
async function contextOf(c: Character, scope: ActivityScope): Promise<OrgContext | string> {
  if (scope === 'gang') {
    if (!isActivityGang(c.fractionId)) return 'Du gehörst keiner Gang an.';
    return { scope, type: 'fraction', ownerId: c.fractionId, isLeader: isGangLead(c) };
  }
  if (!c.inBusiness || c.businessId <= 0) return 'Du gehörst keinem Unternehmen an.';
  const me = await member(c.businessId, c.characterId);
  if (!me) return 'Du gehörst keinem Unternehmen an.';
  return { scope, type: 'business', ownerId: c.businessId, isLeader: isBusinessLead(me) };
}

const leadText = (ctx: OrgContext) =>
  ctx.scope === 'gang'
    ? `Nur die Leitung (ab Rang ${gangLeadMinRank()}) sieht die ${ACTIVITY_LABEL} anderer Mitglieder.`
    : ORG_ACTIVITY_SETTINGS.businessManagersLead.get()
      ? `Nur Besitzer und Manager sehen die ${ACTIVITY_LABEL} anderer Mitglieder.`
      : `Nur der Besitzer sieht die ${ACTIVITY_LABEL} anderer Mitglieder.`;

async function orgLabel(ctx: OrgContext): Promise<string> {
  if (ctx.type === 'fraction') return fractionById(ctx.ownerId)?.name ?? '';
  return (await businessInfo(ctx.ownerId))?.name ?? '';
}

/** Mitglieder der Organisation (online aus dem Speicher, sonst Datenbank) */
async function orgMembers(ctx: OrgContext): Promise<OrgMember[]> {
  if (ctx.type === 'fraction') {
    return (await fractionMembers(ctx.ownerId)).map((m) => ({ id: m.id, name: m.name, rank: m.rank, rankName: `Rang ${m.rank}`, online: m.online }));
  }
  const rows = await db().query(
    'SELECT bm.`memberCharacterID`, bm.`owner`, bm.`coOwner`, bm.`bankPermission`, c.`firstname`, c.`lastname` FROM `business_member` bm ' +
      'INNER JOIN `characters` c ON c.`id` = bm.`memberCharacterID` WHERE bm.`businessID` = ?',
    [ctx.ownerId],
  );
  const online = new Set<number>();
  for (const o of characters.values()) if (o.loaded && o.businessId === ctx.ownerId) online.add(o.characterId);
  return rows.map((r) => {
    const m: BusinessMember = { owner: num(r.owner) === 1, coOwner: num(r.coOwner) === 1, bankPermission: num(r.bankPermission) === 1 };
    const id = num(r.memberCharacterID);
    // Rang für die Sortierung: Besitzer 3, Manager 2, Finanzmanager 1, Mitarbeiter 0
    const rank = m.owner ? 3 : m.coOwner ? 2 : m.bankPermission ? 1 : 0;
    return { id, name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim(), rank, rankName: rankLabel(m), online: online.has(id) };
  });
}

export interface ActivityOverview {
  scope: ActivityScope;
  /** Anzeigename („Aktivität“) */
  label: string;
  /** Gang- bzw. Unternehmensname */
  orgLabel: string;
  isLeader: boolean;
  weekStart: string;
  own: ActivityTotalsView;
  ownSessions: ActivitySessionView[];
  members: (OrgMember & ActivityTotalsView & { onDuty: false })[];
}

/** Übersicht: eigene Zeiten, bei der Leitung zusätzlich alle Mitglieder */
export async function activityOverview(c: Character, scope: ActivityScope, now = Date.now()): Promise<ActivityOverview | string> {
  const ctx = await contextOf(c, scope);
  if (typeof ctx === 'string') return ctx;
  const base = { scope, label: ACTIVITY_LABEL, orgLabel: await orgLabel(ctx), isLeader: ctx.isLeader, weekStart: shortTime(new Date(weekStart(now))).slice(0, 10) };
  const ownSessions = (await recentActivitySessions(ctx.type, ctx.ownerId, c.characterId, OWN_SESSION_LIMIT, now)).map(sessionView);
  if (!ctx.isLeader) {
    const own = (await activityTotals(ctx.type, ctx.ownerId, c.characterId, now)).get(c.characterId) ?? emptyActivityTotals();
    return { ...base, own: totalsView(own), ownSessions, members: [] };
  }
  const [totals, list] = await Promise.all([activityTotals(ctx.type, ctx.ownerId, null, now), orgMembers(ctx)]);
  const members = list.map((m) => ({ ...m, onDuty: false as const, ...totalsView(totals.get(m.id) ?? emptyActivityTotals()) }));
  members.sort((a, b) => b.week - a.week || b.rank - a.rank || a.name.localeCompare(b.name, 'de'));
  return { ...base, own: totalsView(totals.get(c.characterId) ?? emptyActivityTotals()), ownSessions, members };
}

export interface ActivityDetail {
  id: number;
  name: string;
  label: string;
  totals: ActivityTotalsView;
  sessions: ActivitySessionView[];
}

/** Verlauf eines Mitglieds: Leitung für alle der eigenen Organisation, sonst nur sich selbst */
export async function activityDetail(c: Character, scope: ActivityScope, characterId: number, now = Date.now()): Promise<ActivityDetail | string> {
  const ctx = await contextOf(c, scope);
  if (typeof ctx === 'string') return ctx;
  const self = characterId === c.characterId;
  if (!self && !ctx.isLeader) return leadText(ctx);
  let name = self ? fullName(c) : '';
  if (!self) {
    const m = (await orgMembers(ctx)).find((x) => x.id === characterId);
    if (!m) return ctx.type === 'business' ? 'Diese Person gehört nicht zu deinem Unternehmen.' : 'Diese Person gehört nicht zu deiner Gang.';
    name = m.name;
  }
  const [sessions, totals] = await Promise.all([
    recentActivitySessions(ctx.type, ctx.ownerId, characterId, SESSION_LIMIT, now),
    activityTotals(ctx.type, ctx.ownerId, characterId, now),
  ]);
  return { id: characterId, name, label: ACTIVITY_LABEL, totals: totalsView(totals.get(characterId) ?? emptyActivityTotals()), sessions: sessions.map(sessionView) };
}

/* ---------- Events ---------- */

const send = (p: IvPlayer, win: string, data: unknown) => p.triggerEvent('laptop_activity_setData', win, JSON.stringify(data));
const sendResult = (p: IvPlayer, win: string, data: object | string) => (typeof data === 'string' ? send(p, 'error', { message: data }) : send(p, win, data));

export function registerLaptopOrgActivity(): void {
  onClient(
    'laptop_activity_open',
    [arg.str(16)] as const,
    async (p, scope) => {
      const c = characterOf(p);
      if (!c || !isActivityScope(scope)) return;
      sendResult(p, 'overview', await activityOverview(c, scope));
    },
    { cost: 2 },
  );
  onClient(
    'laptop_activity_detail',
    [arg.str(16), arg.int(1, 2_147_483_647)] as const,
    async (p, scope, characterId) => {
      const c = characterOf(p);
      if (!c || !isActivityScope(scope)) return;
      sendResult(p, 'detail', await activityDetail(c, scope, characterId));
    },
    { cost: 2 },
  );
}
