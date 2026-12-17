import { allowSelfTarget } from '../core/self-target';
import { db } from '../core/db';
import { adminLevel } from '../core/permissions';
import { players, type IvPlayer } from '../core/player';
import type { AdminActor } from './actor';

/**
 * Audit 12.12.2026: Darf `p` gegen den Account vorgehen (Kick, Bann, Zeitbann, Verwarnung)?
 * Nur gegen niedrigere Teamränge; Rang 8 (Projektleitung) darf alles. Vorher konnte z. B. ein Moderator (Rang 4)
 * die Projektleitung dauerhaft bannen. Offline wird der Rang aus `account.adminLevel` gelesen.
 */
export async function canTarget(who: IvPlayer | AdminActor, accountId: number): Promise<boolean> {
  // ACPEDIT 18.12.2026: auch für das Web-ACP (Akteur ohne Spielfigur) – gleiche Rangregel
  const isActor = 'subject' in who && 'player' in who;
  const mine = isActor ? (who as AdminActor).adminLevel : adminLevel(who as IvPlayer);
  if (mine >= 8) return true;
  // 13.12.2026: Testserver – gegen sich selbst (Kick, Admin-Knast, Checkpoint-Prison, Verwarnung); Bann/Zeitbann
  // schließen sich selbst weiterhin eigens aus (sonst sperrt man sich aus)
  if (who.accountId === accountId && allowSelfTarget()) return true;
  const online = players.byAccount(accountId);
  let theirs = online ? adminLevel(online) : 0;
  if (!online) {
    const [r] = await db().query('SELECT `adminLevel` FROM `account` WHERE `id` = ? LIMIT 1', [accountId]);
    theirs = Number(r?.adminLevel ?? 0) || 0;
  }
  return theirs < mine;
}

export const TARGET_DENIED = 'Du kannst nicht gegen ein gleich- oder höherrangiges Teammitglied vorgehen!';
