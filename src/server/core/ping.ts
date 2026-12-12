import { notify } from './notify';
import type { IvPlayer } from './player';

/**
 * Ping-Grenze für Geld-/Item-Aktionen (Bestand: an 17 Stellen `player.Ping > 120` → stiller Abbruch).
 * BUG-08 behoben: Die Grenze bleibt (Schutz vor Lag-Exploits), der Spieler erfährt aber, warum nichts passiert –
 * höchstens alle 10 s eine Meldung, damit sie bei wiederholten Versuchen nicht flutet.
 */
export const ACTION_PING_LIMIT = 120;
const NOTICE_COOLDOWN_MS = 10_000;
const lastNotice = new WeakMap<IvPlayer, number>();

export function pingTooHigh(p: IvPlayer, limit = ACTION_PING_LIMIT): boolean {
  const ping = GetPlayerPing(p.src);
  if (ping <= limit) return false;
  const now = Date.now();
  if (now - (lastNotice.get(p) ?? 0) >= NOTICE_COOLDOWN_MS) {
    lastNotice.set(p, now);
    notify(p, 'red', 'Verbindung', `Deine Verbindung ist gerade zu langsam (Ping ${ping} ms). Bitte versuche es gleich noch einmal.`);
  }
  return true;
}
