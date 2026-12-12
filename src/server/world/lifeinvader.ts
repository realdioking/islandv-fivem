import { arg } from '../../shared/validation';
import { characters, characterOf, type Character } from '../character/character';
import { command } from '../chat/registry';
import { afterStartupBackup } from '../core/backup';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { onPressE } from '../keypress/press-e';
import { news } from '../phone/service';
import { can, defineRights } from '../core/rights';
import { distance3 as d3 } from '../../shared/math';

const R = defineRights('Welt', {
  remnews: { label: '/remnews – Lifeinvader-Anzeige löschen', minRank: 3 },
});

/**
 * WRL-06 Lifeinvader (RemoteEvent/Lifeinvader/Lifeinvader.cs, Handler/Lifeinvader/LifeinvaderHandler.cs,
 * PressEEvent „Lifeinvader“, ChatEvent /remnews, Log.logLifeinvader, CheckEntry.deleteOldLifeinvader).
 *
 * - E am Lifeinvader-Gebäude (3 m) öffnet das Fenster. Eine Anzeige kostet 250 $ bar.
 * - Alle Spieler mit Handy (Item 4) ohne Flugmodus bekommen „Es gibt neue News!“ und einen SMS-Ton.
 * - Das Handy zeigt die letzten 8 Anzeigen (phone/service.newsList). Admins ab Stufe 3 löschen mit /remnews <id>.
 * - Log in log_lifeinvader; Einträge älter als 60 Tage werden beim Start gelöscht – im Port erst nach dem
 *   erfolgreichen Start-Backup (CORE-04), siehe registerLifeinvader.
 *
 * Abweichungen (Fehler im Bestand):
 * - BUG-99: Die Anzeigen-ID war die aktuelle Anzahl. Nach /remnews bekam die nächste Anzeige eine schon vergebene ID –
 *   Dictionary.Add warf, die Anzeige ging verloren (Log war schon geschrieben). Das Handy fragte gelöschte IDs ab und
 *   bekam gar keine Liste mehr. Port: fortlaufende ID, Löschen entfernt nur den Eintrag.
 */
const log = createLogger('lifeinvader');

export const LIFEINVADER_POS: Vec3 = { x: -1083.1791, y: -245.891, z: 37.763317 };
export const NEWS_PRICE = 250;
const PHONE_ITEM = 4;
let nextNewsId = 0;
/** Im Speicher gehaltene Anzeigen (älteste fallen heraus; Log bleibt in log_lifeinvader) */
export const NEWS_KEEP = 100;


/** Bestand: Regex.Replace(text, @"[^0-9a-zA-Z:,.: üöäÜÄÖß?!]+ -", "") und Anführungszeichen durch Leerzeichen */
export function cleanNewsText(text: string): string {
  return text.replace(/[^0-9a-zA-Z:,.: üöäÜÄÖß?!]+ -/g, '').replace(/'/g, ' ').replace(/"/g, ' ');
}

/** DateTime.Now.ToString("dd-MM-yyyy HH:mm:ss") */
export function newsStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function sendNews(p: IvPlayer, c: Character, text: string, now = new Date()): void {
  if (c.moneyHand - NEWS_PRICE < 0) {
    notify(p, 'red', 'Lifeinvader', 'Du hast nicht genug Geld!');
    return;
  }
  const clean = cleanNewsText(text);
  const id = nextNewsId++;
  db()
    .execute('INSERT INTO `log_lifeinvader`(`accID`, `charID`, `msgID`, `text`) VALUES (?, ?, ?, ?)', [c.accountId, c.characterId, id, clean])
    .catch((e) => log.error('Lifeinvader-Log fehlgeschlagen', e));
  news.push({ id, text: `${newsStamp(now)} - ${clean}`, number: c.phoneNumber });
  // Audit 12.12.2026: Liste begrenzen (wuchs bis zum Neustart unbegrenzt; das Handy zeigt ohnehin nur die letzten 8)
  if (news.length > NEWS_KEEP) news.splice(0, news.length - NEWS_KEEP);
  notify(p, 'green', 'Lifeinvader', 'Du hast die Nachricht versendet!');
  c.handTransaction('Versenden von News', -NEWS_PRICE);
  for (const o of characters.values()) {
    if (!o.inv.hasItem(PHONE_ITEM) || o.flightMode) continue;
    notify(o.player, 'yellow', 'Lifeinvader', 'Es gibt neue News!');
    o.player.triggerEvent('sound_play', 'sms', 30, false);
  }
}

/** /remnews <id> */
export function removeNews(id: number): boolean {
  const i = news.findIndex((n) => n.id === id);
  if (i < 0) return false;
  news.splice(i, 1);
  return true;
}

export function pressELifeinvader(p: IvPlayer): boolean {
  if (d3(p.position, LIFEINVADER_POS) > 3) return false;
  p.triggerEvent('window_show', 'Lifeinvader');
  p.triggerEvent('mouse_set', true);
  return true;
}

/** CheckEntry.deleteOldLifeinvader – nur nach erfolgreichem Backup aufrufen */
export async function deleteOldLifeinvaderLogs(): Promise<void> {
  const r = await db().execute('DELETE FROM log_lifeinvader WHERE time < (NOW() - INTERVAL 86400 MINUTE)');
  log.info(`Alte Lifeinvader Logs gelöscht! (${r.affectedRows})`);
}

export function registerLifeinvader(): void {
  onPressE('lifeinvader', (p) => pressELifeinvader(p));
  afterStartupBackup('Lifeinvader-Logs', deleteOldLifeinvaderLogs);
  onClient('lifeinvader_sendText', [arg.str(1000)] as const, (p, text) => {
    const c = characterOf(p);
    // Audit 12.12.2026: nur am Lifeinvader-Schalter (das Fenster öffnet nur dort – serverseitig vorher ungeprüft)
    if (!c || d3(p.position, LIFEINVADER_POS) > 5 || text.trim() === '') return;
    sendNews(p, c, text);
  });
  command('/remnews', ({ p, words }) => {
    const id = Number(words[1]);
    if (!Number.isInteger(id)) return;
    if (!can(p, R.remnews)) return;
    if (removeNews(id)) notify(p, 'green', 'Lifeinvader', 'Nachricht gelöscht!', 15);
  });
}
