import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { loadConfig } from '../core/config';
import { sendWebhook } from '../core/discord';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { every } from '../core/timers';
import { db } from '../core/db';
import { logAnticheat } from '../core/gamelog';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { adminLevel } from '../core/permissions';
import { isConnected, type IvPlayer } from '../core/player';

const log = createLogger('anticheat');

/**
 * Gemeinsame Anti-Cheat-Bausteine. Im Bestand stand derselbe Block (Team informieren, `banned`=1, log_acp,
 * „Bye Bye!“, Kick nach 500 ms) in jeder Prüfung kopiert.
 */

/** Teammitglieder ab Level 3 informieren; im Bestand meist nur bei eingeschaltetem Teamchat. */
export function notifyTeam(header: string, text: string, opts: { onlyToggleChat?: boolean; color?: string; seconds?: number } = {}): void {
  const { onlyToggleChat = true, color = 'white', seconds } = opts;
  for (const t of characters.values()) {
    if (adminLevel(t.player) < 3 || (onlyToggleChat && !t.toggleChat)) continue;
    if (seconds === undefined) notify(t.player, color, header, text);
    else notify(t.player, color, header, text, seconds);
  }
}

/** Log.logAnticheat für einen Charakter */
export function anticheatLog(c: Character, text: string): void {
  logAnticheat(c.accountId, c.characterId, text);
}

/** Automatischer Bann durch das System (account.banned, log_acp mit adminID -1), dann Kick. */
export async function systemBan(p: IvPlayer, reason: string): Promise<void> {
  if (p.accountId === null) return;
  log.warn(`Systembann: ${p.accountName ?? p.id} – ${reason}`);
  try {
    await db().execute('UPDATE `account` SET `banned` = 1 WHERE `id` = ?', [p.accountId]);
    await db().execute('INSERT INTO `log_acp` (`accountID`, `sanktion`, `count`, `reason`, `adminID`) VALUES (?, 1, 0, ?, -1)', [p.accountId, reason]);
  } catch (e) {
    log.error('Systembann konnte nicht gespeichert werden', e);
  }
  notify(p, 'red', 'Bann', 'Bye Bye!');
  setTimeout(() => isConnected(p) && p.kick(`Gebannt: ${reason}`), 500);
}

/* ---------- ADM-02: anticheat_send / afk_kick (RemoteEvent/AntiCheat/AntiCheatEvent.cs) ---------- */

/** Flyhack-Meldungen ab dieser Anzahl (innerhalb 30 Minuten): Kick */
export const FLYHACK_STRIKE_KICK = 3;
const FLYHACK = 'Flyhack/Teleport';
const UNALLOWED_WEAPON = 'Unallowed Weapon';
const cheatAmount = new Map<number, number>();
export const cheatCount = (c: Character) => cheatAmount.get(c.characterId) ?? 0;

function sendAnticheatWebhook(p: IvPlayer, c: Character | null, title: string, description: string, color: string): void {
  const username = c ? `${c.fullName}(${p.accountName ?? GetPlayerName(String(p.id))})` : `Account:${p.accountName ?? GetPlayerName(String(p.id))}`;
  sendWebhook(loadConfig().webhooks.anticheat, username, { title, description, color });
}

export function anticheatReport(p: IvPlayer, c: Character, reason: string): void {
  if (c.newLogin) return;
  const fly = reason.toLowerCase() === FLYHACK.toLowerCase();
  if (fly && (c.exitPoint || GetVehiclePedIsIn(p.ped, false) !== 0 || c.fracFight)) return;
  const n = cheatCount(c) + 1;
  cheatAmount.set(c.characterId, n);
  if (fly) {
    if (n >= FLYHACK_STRIKE_KICK) {
      const msg = `Cheat erkannt! Anzahl Meldungen in den letzten 30 Minuten: ${n}. Grund: ${reason}`;
      anticheatLog(c, msg);
      sendAnticheatWebhook(p, c, 'Information', msg, '65425');
      setTimeout(() => isConnected(p) && p.kick('Anti-Cheat: Flyhack/Teleport (wiederholte Meldungen).'), 500);
    }
    return;
  }
  if (adminLevel(p) <= 4) {
    for (const t of characters.values()) {
      if (adminLevel(t.player) >= 4 && t.toggleChat) notify(t.player, 'white', 'Anti Cheat', `${c.fullName}(${p.accountName ?? GetPlayerName(String(p.id))}) als Cheater erkannt! Grund: ${reason}`, 15);
    }
    // EVT-01 P-02: In der Arena vergibt der Server die Waffen (auch MG) – keine Meldung/kein Bann
    if (c.inPaintball && reason.toLowerCase() === UNALLOWED_WEAPON.toLowerCase()) return;
    if (reason.toLowerCase() === UNALLOWED_WEAPON.toLowerCase()) {
      void systemBan(p, UNALLOWED_WEAPON);
      sendAnticheatWebhook(p, c, 'Information', `Cheat erkannt! Grund: ${reason}`, '65425');
    }
    anticheatLog(c, `Cheat erkannt! Grund: ${reason}`);
  }
  sendAnticheatWebhook(p, null, 'ANTICHEAT', reason, '16777215');
}

export function afkKick(p: IvPlayer, c: Character): void {
  anticheatLog(c, 'Zu lange AFK');
  setTimeout(() => isConnected(p) && p.kick('AFK zu lange.'), 1500);
}

export function registerAnticheat(): void {
  onClient('anticheat_send', [arg.str(64)] as const, (p, reason) => {
    const c = characterOf(p);
    if (c) anticheatReport(p, c, reason);
  });
  onClient('afk_kick', [], (p) => {
    const c = characterOf(p);
    if (c) afkKick(p, c);
  });
  // SaveThreads.refreshAnticheat: alle 30 Minuten zurücksetzen
  every('anticheatReset', 30 * 60 * 1000, () => cheatAmount.clear());
  hooks.playerLeaving.add('anticheat', (p) => {
    const c = characterOf(p);
    if (c) cheatAmount.delete(c.characterId);
  });
}

/** Für Tests */
export const resetAnticheat = () => cheatAmount.clear();
