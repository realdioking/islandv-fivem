import { characterOf } from '../character/character';
import type { Queryable } from '../core/db';
import { rankIdFor } from '../core/admin-ladder';
import { adminLevel, adminRankId } from '../core/permissions';
import type { IvPlayer } from '../core/player';
import { canSubject, isRole, rolesOf, type RightsSubject, type Role } from '../core/rights';
import { logAdmin, logAdminAccount, type AdminLogDetail } from './log';

/**
 * ACP 17.12.2026 (ADR-049): Wer eine Verwaltungsaktion auslöst – ein Spieler ingame (/settings) oder ein Account über
 * das Web-ACP. Beide laufen durch dieselbe Prüfung (canSubject) und dasselbe Admin-Log, damit Web und ingame gleich sind.
 */
export interface AdminActor {
  accountId: number;
  name: string;
  /** Kompatibilitäts-Adminlevel (Log, Benachrichtigungen) */
  adminLevel: number;
  subject: RightsSubject;
  /** null = Web-ACP (keine Spielfigur, kein Ort) */
  player: IvPlayer | null;
}

export function actorOfPlayer(p: IvPlayer): AdminActor {
  return { accountId: p.accountId ?? 0, name: p.accountName ?? `Spieler ${p.id}`, adminLevel: adminLevel(p), subject: { rankId: adminRankId(p), roles: rolesOf(p) }, player: p };
}

/** Spieler oder Akteur → Akteur (Funktionen, die ingame und im Web-ACP laufen) */
export function asActor(x: IvPlayer | AdminActor): AdminActor {
  return 'subject' in x && 'player' in x ? (x as AdminActor) : actorOfPlayer(x as IvPlayer);
}

/** Name für Log-Texte: ingame RP-Name (sonst Accountname), im Web „Accountname (ACP)“ */
export function actorLabel(a: AdminActor): string {
  if (!a.player) return `${a.name} (ACP)`;
  const c = characterOf(a.player);
  return c ? `${c.firstname} ${c.lastname}` : a.name;
}

export const canActor = (a: AdminActor, key: string): boolean => canSubject(a.subject, key);

export function logActor(a: AdminActor, type: string, text: string, sendText = false, detail: AdminLogDetail = {}): void {
  if (a.player) logAdmin(a.player, type, text, sendText, detail);
  else logAdminAccount(a, type, text, sendText, detail);
}

type AccountRow = {
  id: number;
  username: string;
  adminLevel: number | null;
  adminRankId: number | null;
  teamver: number | null;
  frakver: number | null;
  banned: number | null;
  timeban: Date | string | null;
  roles: string | null;
};

/** Account aus der DB als Akteur (Web-ACP). Gesperrte Accounts → null. */
export async function loadAccountActor(q: Queryable, accountId: number, now = new Date()): Promise<AdminActor | null> {
  if (!Number.isInteger(accountId) || accountId <= 0) return null;
  const rows = await q.query<AccountRow>(
    'SELECT a.`id`, a.`username`, a.`adminLevel`, a.`adminRankId`, a.`teamver`, a.`frakver`, a.`banned`, a.`timeban`, GROUP_CONCAT(r.`role`) AS `roles` ' +
      'FROM `account` a LEFT JOIN `account_roles` r ON r.`account_id` = a.`id` WHERE a.`id` = ? GROUP BY a.`id`',
    [accountId],
  );
  const r = rows[0];
  if (!r) return null;
  if (Number(r.banned) === 1) return null;
  if (r.timeban && new Date(r.timeban).getTime() > now.getTime()) return null;
  const roles: Role[] = [];
  if (Number(r.teamver) === 1) roles.push('teamver');
  if (Number(r.frakver) === 1) roles.push('frakver');
  for (const x of String(r.roles ?? '').split(',')) if (x && isRole(x) && !roles.includes(x)) roles.push(x);
  const level = Number(r.adminLevel) || 0;
  return { accountId: Number(r.id), name: String(r.username), adminLevel: level, subject: { rankId: rankIdFor(level, r.adminRankId), roles }, player: null };
}
