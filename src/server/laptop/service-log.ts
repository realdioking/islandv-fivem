import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import type { IvPlayer } from '../core/player';
import { arg } from '../../shared/validation';
import {
  canViewServiceLog,
  isServiceCategory,
  OWNER_BUSINESS,
  OWNER_FRACTION,
  OWNER_SPECIAL,
  SCOPE_CATEGORIES,
  SERVICE_CATEGORIES,
  SERVICE_LOG_SETTINGS,
  scopeOfFraction,
  serviceLogMinRankFor,
  serviceLogPage,
  type OwnerType,
  type ServiceCategory,
  type ServiceLogEntry,
  type ServiceLogScope,
} from '../fraction/service-log';
import { isBusinessLead, ORG_ACTIVITY_SETTINGS, ORG_LOG_LABEL } from '../fraction/org-activity';
import { canViewSpecialRecords, specialRecordsMinRank, unitOf } from '../fraction/special-unit';
import { member } from './company';
import { fullName } from './staff';

/** SPECIAL-Verwaltung 15.12.2026: Überschrift des Special-Duty-Protokolls (Special Units › Verwaltung › Protokoll) */
export const SPECIAL_LOG_LABEL = 'Special-Duty-Protokoll';

/**
 * LAPSTAFF (14.12.2026, docs/specs/LAPSTAFF-dienstzeiten-protokoll.md) – Anzeige „Protokoll“ im Verwaltungs-Tab der
 * Fraktions-Laptops (gemeinsame Vue-Komponente SERVICELOG.vue in StaffRecords.vue). Kern: fraction/service-log.ts.
 *
 * Rechte (serverseitig, Fraktion immer aus dem Charakter): Rang ≥ serviceLog.minRank (Standard 10), nicht suspendiert,
 * und das Mitglied gehört JETZT zur eigenen Fraktion. Gezeigt werden nur Einträge, die in der eigenen Fraktion entstanden
 * sind (faction_id), höchstens serviceLog.retentionDays Tage alt. Nur lesend – keine Dienstpflicht (wie Dienstzeiten).
 *
 * ORGACT 14.12.2026 (docs/specs/ORGACT-aktivitaet-protokoll.md): gleiches Event für die Darknet-App (Gangs ab ID 11:
 * Leitung ab orgActivity.gangLeadMinRank) und die Unternehmens-App (scope 'business': Besitzer, Manager nur mit
 * orgActivity.businessManagersLead; Unternehmen immer aus dem Charakter, Ziel muss Mitglied desselben Unternehmens sein).
 * Gangs und Unternehmen sehen nur ihre Filtergruppen (SCOPE_CATEGORIES).
 *
 * Event (Client → Server): laptop_servicelog_open(characterId, category, beforeId, scope)
 *   category: '' = alle, sonst Schlüssel aus SERVICE_CATEGORIES; beforeId: 0 = erste Seite, sonst kleinste geladene ID;
 *   scope: '' (Fraktion des Handelnden, Standard) oder 'business'; seit 15.12.2026 auch 'special' (Special-Duty-Protokoll
 *   der Special Unit, docs/specs/SPECIAL-verwaltung-einsatz.md).
 * Antwort: laptop_servicelog_setData('page', JSON) bzw. ('error', JSON { message }).
 */

export interface ServiceLogPageView {
  id: number;
  name: string;
  category: string;
  /** true = Folgeseite (an die Liste anhängen) */
  append: boolean;
  days: number;
  categories: { key: string; label: string }[];
  entries: ServiceLogEntry[];
  more: boolean;
  /** ORGACT: 'state' | 'gang' | 'business' – Überschrift/Hinweis der Anzeige */
  scope: ServiceLogScope;
  /** ORGACT: Überschrift („Dienstprotokoll“ bzw. „Protokoll“) */
  title: string;
}

const categoryList = (scope: ServiceLogScope) => SCOPE_CATEGORIES[scope].map((key) => ({ key, label: SERVICE_CATEGORIES[key] }));

const nameOf = (r: { firstname?: unknown; lastname?: unknown }) => `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim();

/** Name des Mitglieds, wenn es zur Fraktion gehört – sonst null */
async function memberName(fractionId: number, characterId: number): Promise<string | null> {
  const online = [...characters.values()].find((o) => o.characterId === characterId && o.loaded);
  if (online) return online.fractionId === fractionId ? fullName(online) : null;
  const [r] = await db().query('SELECT `firstname`, `lastname` FROM `characters` WHERE `id` = ? AND `fractionID` = ? LIMIT 1', [characterId, fractionId]);
  return r ? nameOf(r) : null;
}

/** ORGACT: Name des Unternehmensmitglieds (Mitgliedseintrag in business_member) – sonst null */
export async function businessMemberName(businessId: number, characterId: number): Promise<string | null> {
  const [r] = await db().query(
    'SELECT c.`firstname`, c.`lastname` FROM `business_member` bm INNER JOIN `characters` c ON c.`id` = bm.`memberCharacterID` WHERE bm.`businessID` = ? AND bm.`memberCharacterID` = ? LIMIT 1',
    [businessId, characterId],
  );
  return r ? nameOf(r) : null;
}

interface Access {
  ownerType: OwnerType;
  ownerId: number;
  scope: ServiceLogScope;
  name: (characterId: number) => Promise<string | null>;
}

/** Wer darf welches Protokoll sehen – Fehlertext oder Zugriff */
async function accessOf(c: Character, scope: string): Promise<Access | string> {
  if (scope === 'business') {
    if (!c.inBusiness || c.businessId <= 0) return 'Du gehörst keinem Unternehmen an.';
    if (!isBusinessLead(await member(c.businessId, c.characterId)))
      return ORG_ACTIVITY_SETTINGS.businessManagersLead.get() ? 'Nur Besitzer und Manager sehen das Protokoll.' : 'Nur der Besitzer sieht das Protokoll.';
    const businessId = c.businessId;
    return { ownerType: OWNER_BUSINESS, ownerId: businessId, scope: 'business', name: (id) => businessMemberName(businessId, id) };
  }
  if (scope === 'special') {
    // SPECIAL-Verwaltung 15.12.2026: Special-Duty-Protokoll – ab specialUnit.recordsMinRank, Chief oder Commander der Unit
    // der eigenen Fraktion; Ziel muss jetzt Mitglied derselben Fraktion sein
    if (!unitOf(c.fractionId)) return 'Deine Fraktion hat keine Special Unit.';
    if (!canViewSpecialRecords(c)) return `Nur ab Rang ${specialRecordsMinRank()}, Chief oder Commander sehen das Special-Duty-Protokoll.`;
    const fractionId = c.fractionId;
    return { ownerType: OWNER_SPECIAL, ownerId: fractionId, scope: 'special', name: (id) => memberName(fractionId, id) };
  }
  if (c.fractionId <= 0) return 'Du gehörst keiner Fraktion an.';
  const fractionScope = scopeOfFraction(c.fractionId);
  if (!canViewServiceLog(c))
    return `Nur die Leitung (ab Rang ${serviceLogMinRankFor(c.fractionId)}) sieht das ${fractionScope === 'gang' ? ORG_LOG_LABEL : 'Dienstprotokoll'}.`;
  const fractionId = c.fractionId;
  return { ownerType: OWNER_FRACTION, ownerId: fractionId, scope: fractionScope, name: (id) => memberName(fractionId, id) };
}

/** Eine Seite für die Anzeige oder Fehlertext */
export async function serviceLogView(c: Character, characterId: number, category: string, beforeId: number, now = Date.now(), scope = ''): Promise<ServiceLogPageView | string> {
  const access = await accessOf(c, scope);
  if (typeof access === 'string') return access;
  const allowed = SCOPE_CATEGORIES[access.scope];
  const cat: ServiceCategory | '' = category && isServiceCategory(category) && allowed.includes(category) ? category : '';
  const name = await access.name(characterId);
  if (name === null) return access.ownerType === OWNER_BUSINESS ? 'Diese Person gehört nicht zu deinem Unternehmen.' : 'Diese Person gehört nicht zu deiner Fraktion.';
  const page = await serviceLogPage(access.ownerId, characterId, { category: cat, beforeId, now, ownerType: access.ownerType });
  return {
    id: characterId,
    name,
    category: cat,
    append: beforeId > 0,
    days: SERVICE_LOG_SETTINGS.retentionDays.get(),
    categories: categoryList(access.scope),
    entries: page.entries,
    more: page.more,
    scope: access.scope,
    title: access.scope === 'state' ? 'Dienstprotokoll' : access.scope === 'special' ? SPECIAL_LOG_LABEL : ORG_LOG_LABEL,
  };
}

const send = (p: IvPlayer, win: string, data: unknown) => p.triggerEvent('laptop_servicelog_setData', win, JSON.stringify(data));

export function registerLaptopServiceLog(): void {
  // Nur lesend mit DB-Abfrage: Kosten 2 je Aufruf gegen Dauerklicken (wie laptop_dutytime_*)
  onClient(
    'laptop_servicelog_open',
    [arg.int(1, 2_147_483_647), arg.optional(arg.str(32), ''), arg.optional(arg.int(0, 2_147_483_647), 0), arg.optional(arg.str(16), '')] as const,
    async (p, characterId, category, beforeId, scope) => {
      const c = characterOf(p);
      if (!c) return;
      const r = await serviceLogView(c, characterId, category, beforeId, Date.now(), scope);
      if (typeof r === 'string') send(p, 'error', { message: r });
      else send(p, 'page', r);
    },
    { cost: 2 },
  );
}
