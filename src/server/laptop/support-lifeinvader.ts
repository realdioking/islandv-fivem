import { characterOf } from '../character/character';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { can } from '../core/rights';
import { LIFEINVADER_RIGHTS, MODERATION_ACTIONS, moderateNews, moderationList, type ModerationAction, type ModerationFilter } from '../world/lifeinvader';
import { isWeazelFilter, isWeazelKind, moderateWeazel, WEAZEL_RIGHTS, weazelModerationList, type WeazelModerationFilter } from '../business/weazel-news';
import { arg } from '../../shared/validation';
import { SUPPORT_RIGHTS } from './support';

/**
 * Reiter „Lifeinvader“ im Support-Laptop (13.12.2026): gemeldete Anzeigen (meiste Meldungen zuerst) bzw. ausgeblendete
 * Anzeigen, Aktionen Ausblenden/Löschen/Meldungen verwerfen/Wieder einblenden – jeweils mit Grund und Admin-Log.
 * Logik in world/lifeinvader.ts (moderationList/moderateNews); hier nur Events, Rechte (support.use +
 * welt.lifeinvaderModerate) und die Antwort an SUPPORT.vue über laptop_support_setData('lifeinvader', …).
 *
 * Erweiterung 13.12.2026 (Weazel News, business/weazel-news.ts): dieselbe Liste und dieselben Events mit den Filtern
 * „weazel“ (veröffentlichte Artikel und laufende Werbung) und „weazelHidden“ (vom Team ausgeblendet). Bei Aktionen
 * gibt der fünfte Parameter die Art an ('article'/'ad'; ohne Angabe Lifeinvader wie bisher). Recht support.use +
 * welt.weazelModerate.
 */
const log = createLogger('laptop-lifeinvader');

type Filter = ModerationFilter | WeazelModerationFilter;
const isLiFilter = (v: string): v is ModerationFilter => v === 'reported' || v === 'hidden';
const isFilter = (v: string): v is Filter => isLiFilter(v) || isWeazelFilter(v);
const isAction = (v: string): v is ModerationAction => (MODERATION_ACTIONS as readonly string[]).includes(v);

function allowed(p: IvPlayer, weazel: boolean): boolean {
  if (!characterOf(p) || !can(p, SUPPORT_RIGHTS.use)) return false;
  if (weazel ? !can(p, WEAZEL_RIGHTS.weazelModerate) : !can(p, LIFEINVADER_RIGHTS.lifeinvaderModerate)) {
    notify(p, 'red', weazel ? 'Weazel News' : 'Lifeinvader', weazel ? 'Keine Berechtigung für die Weazel-News-Moderation.' : 'Keine Berechtigung für die Lifeinvader-Moderation.');
    return false;
  }
  return true;
}

async function sendList(p: IvPlayer, filter: Filter): Promise<void> {
  try {
    const ads = isWeazelFilter(filter) ? await weazelModerationList(filter) : await moderationList(filter);
    p.triggerEvent('laptop_support_setData', 'lifeinvader', JSON.stringify({ filter, ads }));
  } catch (e) {
    log.error('Moderationsliste fehlgeschlagen', e);
    notify(p, 'red', isWeazelFilter(filter) ? 'Weazel News' : 'Lifeinvader', 'Liste konnte nicht geladen werden.');
  }
}

export function registerSupportLifeinvader(): void {
  onClient('laptop_support_li_list', [arg.optional(arg.str(16), 'reported')] as const, async (p, filterIn) => {
    const filter: Filter = isFilter(filterIn) ? filterIn : 'reported';
    if (!allowed(p, isWeazelFilter(filter))) return;
    await sendList(p, filter);
  });
  onClient(
    'laptop_support_li_action',
    [arg.int(0, 4_294_967_295), arg.str(16, 1), arg.str(500), arg.optional(arg.str(16), 'reported'), arg.optional(arg.str(16), 'lifeinvader')] as const,
    async (p, adId, action, reason, filterIn, kind) => {
      const weazel = isWeazelKind(kind);
      if (!weazel && kind !== 'lifeinvader') return;
      if (!allowed(p, weazel)) return;
      if (!isAction(action)) return;
      const c = characterOf(p)!;
      const header = weazel ? 'Weazel News' : 'Lifeinvader';
      try {
        const r = weazel ? await moderateWeazel(p, c, kind, adId, action, reason) : await moderateNews(p, c, adId, action, reason);
        if ('error' in r) notify(p, 'red', header, r.error);
        else notify(p, 'green', header, r.ok);
      } catch (e) {
        log.error(`Moderation ${kind} ${action} (#${adId}) fehlgeschlagen`, e);
        notify(p, 'red', header, 'Aktion fehlgeschlagen.');
      }
      const filter: Filter = isFilter(filterIn) ? filterIn : weazel ? 'weazel' : 'reported';
      if (isWeazelFilter(filter) === weazel) await sendList(p, filter);
    },
  );
}
