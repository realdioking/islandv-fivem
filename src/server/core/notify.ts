import { markFailure } from './activity';
import { players, type IvPlayer } from './player';

/** CHECKLIST3 16.12.2026: Farben, mit denen der Bestand Fehler meldet (Testcheckliste zählt solche Abläufe nicht) */
const FAILURE_COLORS = new Set(['red', 'darkred']);

/**
 * Objects/Announce.cs (Klasse Notification) und Objects/Notification.cs (Klasse Announce).
 * Hinweis: Im Bestand sind die Dateinamen vertauscht; die Klassennamen sind maßgeblich.
 */

/** Notification.send(player, color, header, text, time = 15) → "notification_send" (Zeit in ms). */
export function notify(player: IvPlayer, color: string, header: string, text: string, timeSeconds = 15): void {
  if (FAILURE_COLORS.has(color)) markFailure(player);
  player.triggerEvent('notification_send', JSON.stringify({ color, header, text, time: timeSeconds * 1000 }));
}

function normalizeColor(color: string | null | undefined): string {
  if (!color) return '#773f3f';
  return color.startsWith('#') ? color : `#${color}`;
}

export function announceMessage(header: string, text: string, color = '#773f3f', timeSeconds = 5): string {
  return JSON.stringify({ sender: header, text, time: timeSeconds * 1000, color: normalizeColor(color) });
}

/** Announce.send → "announce_send". */
export function announce(player: IvPlayer, header: string, text: string, color = '#773f3f', timeSeconds = 5): void {
  player.triggerEvent('announce_send', announceMessage(header, text, color, timeSeconds));
}

/** Announce.sendAll / sendAllIndividual – an alle verbundenen Spieler (auch ohne Charakter). */
export function announceAll(header: string, text: string, color = '#773f3f', timeSeconds = 5): void {
  const msg = announceMessage(header, text, color, timeSeconds);
  for (const p of players.all()) p.triggerEvent('announce_send', msg);
}
