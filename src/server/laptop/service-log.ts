import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import type { IvPlayer } from '../core/player';
import { arg } from '../../shared/validation';
import {
  canViewServiceLog,
  isServiceCategory,
  SERVICE_CATEGORIES,
  SERVICE_LOG_SETTINGS,
  serviceLogMinRank,
  serviceLogPage,
  type ServiceLogEntry,
} from '../fraction/service-log';
import { fullName } from './staff';

/**
 * LAPSTAFF (14.12.2026, docs/specs/LAPSTAFF-dienstzeiten-protokoll.md) – Anzeige „Protokoll“ im Verwaltungs-Tab der
 * Fraktions-Laptops (gemeinsame Vue-Komponente SERVICELOG.vue in StaffRecords.vue). Kern: fraction/service-log.ts.
 *
 * Rechte (serverseitig, Fraktion immer aus dem Charakter): Rang ≥ serviceLog.minRank (Standard 10), nicht suspendiert,
 * und das Mitglied gehört JETZT zur eigenen Fraktion. Gezeigt werden nur Einträge, die in der eigenen Fraktion entstanden
 * sind (faction_id), höchstens serviceLog.retentionDays Tage alt. Nur lesend – keine Dienstpflicht (wie Dienstzeiten).
 *
 * Event (Client → Server): laptop_servicelog_open(characterId, category, beforeId)
 *   category: '' = alle, sonst Schlüssel aus SERVICE_CATEGORIES; beforeId: 0 = erste Seite, sonst kleinste geladene ID.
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
}

const CATEGORY_LIST = Object.entries(SERVICE_CATEGORIES).map(([key, label]) => ({ key, label }));

/** Name des Mitglieds, wenn es zur Fraktion gehört – sonst null */
async function memberName(fractionId: number, characterId: number): Promise<string | null> {
  const online = [...characters.values()].find((o) => o.characterId === characterId && o.loaded);
  if (online) return online.fractionId === fractionId ? fullName(online) : null;
  const [r] = await db().query('SELECT `firstname`, `lastname` FROM `characters` WHERE `id` = ? AND `fractionID` = ? LIMIT 1', [characterId, fractionId]);
  return r ? `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim() : null;
}

/** Eine Seite für die Anzeige oder Fehlertext */
export async function serviceLogView(c: Character, characterId: number, category: string, beforeId: number, now = Date.now()): Promise<ServiceLogPageView | string> {
  if (c.fractionId <= 0) return 'Du gehörst keiner Fraktion an.';
  if (!canViewServiceLog(c)) return `Nur die Leitung (ab Rang ${serviceLogMinRank()}) sieht das Dienstprotokoll.`;
  const cat = category && isServiceCategory(category) ? category : '';
  const name = await memberName(c.fractionId, characterId);
  if (name === null) return 'Diese Person gehört nicht zu deiner Fraktion.';
  const page = await serviceLogPage(c.fractionId, characterId, { category: cat, beforeId, now });
  return {
    id: characterId,
    name,
    category: cat,
    append: beforeId > 0,
    days: SERVICE_LOG_SETTINGS.retentionDays.get(),
    categories: CATEGORY_LIST,
    entries: page.entries,
    more: page.more,
  };
}

const send = (p: IvPlayer, win: string, data: unknown) => p.triggerEvent('laptop_servicelog_setData', win, JSON.stringify(data));

export function registerLaptopServiceLog(): void {
  // Nur lesend mit DB-Abfrage: Kosten 2 je Aufruf gegen Dauerklicken (wie laptop_dutytime_*)
  onClient(
    'laptop_servicelog_open',
    [arg.int(1, 2_147_483_647), arg.optional(arg.str(32), ''), arg.optional(arg.int(0, 2_147_483_647), 0)] as const,
    async (p, characterId, category, beforeId) => {
      const c = characterOf(p);
      if (!c) return;
      const r = await serviceLogView(c, characterId, category, beforeId);
      if (typeof r === 'string') send(p, 'error', { message: r });
      else send(p, 'page', r);
    },
    { cost: 2 },
  );
}
