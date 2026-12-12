import { characterOf } from '../character/character';
import { command } from '../chat/registry';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { notify } from '../core/notify';
import { adminLevel, adminLevelName, setFrakVer, setTeamVer } from '../core/permissions';
import type { IvPlayer } from '../core/player';
import { allRights, defaultAllowed, isRole, MAX_RANK, rankAllowed, ROLES, setRankRight, type Role } from '../core/rights';
import { arg } from '../../shared/validation';
import { fullName, resolveJailTarget } from './jail';
import { logAdmin } from './log';

/**
 * Phase 1c – Rechte-Panel (Betreiberwunsch 12.12.2026): Der Projektleiter (Rang 8) setzt je Adminrang 1–7 Häkchen
 * für jedes benannte Recht und vergibt Zusatzrollen. Geöffnet mit /rechte. Jede Änderung wird geloggt.
 * Rang 8 ist fest (hat immer alle Rechte) – so kann sich niemand aus dem Panel aussperren.
 */
export const RIGHTS_WINDOW = 'RightsPanel';
const EDITABLE_RANKS = Array.from({ length: MAX_RANK - 1 }, (_, i) => i + 1);

const isOwner = (p: IvPlayer) => adminLevel(p) >= MAX_RANK;

function adminName(p: IvPlayer): string {
  const c = characterOf(p);
  return c ? fullName(c) : p.accountName ?? '';
}

interface RoleHolder {
  accountId: number;
  username: string;
  roles: Role[];
}

async function roleHolders(): Promise<RoleHolder[]> {
  const rows = await db().query<{ id: number; username: string; teamver: number; frakver: number; roles: string | null }>(
    'SELECT a.`id`, a.`username`, a.`teamver`, a.`frakver`, GROUP_CONCAT(r.`role`) AS `roles` FROM `account` a LEFT JOIN `account_roles` r ON r.`account_id` = a.`id` ' +
      'WHERE a.`teamver` = 1 OR a.`frakver` = 1 OR r.`role` IS NOT NULL GROUP BY a.`id`, a.`username`, a.`teamver`, a.`frakver` ORDER BY a.`username`',
  );
  return rows.map((r) => {
    const roles: Role[] = [];
    if (Number(r.teamver) === 1) roles.push('teamver');
    if (Number(r.frakver) === 1) roles.push('frakver');
    for (const x of String(r.roles ?? '').split(',')) if (isRole(x) && !roles.includes(x)) roles.push(x);
    return { accountId: Number(r.id), username: String(r.username), roles };
  });
}

export async function panelData(): Promise<string> {
  return JSON.stringify({
    ranks: EDITABLE_RANKS.map((rank) => ({ rank, name: adminLevelName(rank) })),
    rights: allRights().map((d) => ({
      key: d.key,
      label: d.label,
      category: d.category,
      allowed: EDITABLE_RANKS.map((rank) => rankAllowed(d.key, rank)),
      defaults: EDITABLE_RANKS.map((rank) => defaultAllowed(d, rank)),
      roles: d.roles ?? [],
    })),
    roles: ROLES,
    holders: await roleHolders(),
  });
}

async function refresh(p: IvPlayer): Promise<void> {
  p.triggerEvent('rights_setData', await panelData());
}

/** Häkchen setzen (nur Rang 8) */
export async function toggleRight(p: IvPlayer, rank: number, key: string, allowed: boolean): Promise<void> {
  if (!isOwner(p)) return;
  const def = allRights().find((d) => d.key === key);
  if (!def || !EDITABLE_RANKS.includes(rank)) return;
  if (rankAllowed(key, rank) === allowed) return refresh(p);
  await setRankRight(db(), rank, key, allowed);
  logAdmin(p, 'Rechte', `${adminName(p)} hat ${adminLevelName(rank)} (Rang ${rank}) das Recht „${def.label}“ (${key}) ${allowed ? 'gegeben' : 'entzogen'}.`, true);
  await refresh(p);
}

/** Alle Häkchen eines Rangs auf den Standard zurücksetzen (nur Rang 8) */
export async function resetRank(p: IvPlayer, rank: number): Promise<void> {
  if (!isOwner(p) || !EDITABLE_RANKS.includes(rank)) return;
  await db().execute('DELETE FROM `admin_rank_rights` WHERE `rank` = ?', [rank]);
  for (const d of allRights()) if (rankAllowed(d.key, rank) !== defaultAllowed(d, rank)) await setRankRight(db(), rank, d.key, defaultAllowed(d, rank));
  logAdmin(p, 'Rechte', `${adminName(p)} hat alle Rechte von ${adminLevelName(rank)} (Rang ${rank}) auf den Standard zurückgesetzt.`, true);
  await refresh(p);
}

/**
 * Zusatzrolle vergeben/entziehen (nur Rang 8). Teamverwaltung/Fraktionsverwaltung nutzen die bestehenden Spalten
 * `account.teamver/frakver` (wie /settv, /setfv), die übrigen Rollen `account_roles`. Online-Spieler sofort.
 */
export async function setRole(p: IvPlayer, target: string, role: string, grant: boolean): Promise<string | null> {
  if (!isOwner(p)) return 'Keine Berechtigung';
  if (!isRole(role)) return 'Unbekannte Rolle';
  const words = target.trim().split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 2) return 'Bitte Accountname oder Vorname Nachname angeben';
  const t = await resolveJailTarget(words.length === 1, words[0]!, words[1] ?? '');
  if (!t) return 'Spieler nicht gefunden';
  const online = t.online?.player;
  if (role === 'teamver' || role === 'frakver') {
    await db().execute(`UPDATE \`account\` SET \`${role}\` = ? WHERE \`id\` = ?`, [grant ? 1 : 0, t.accountId]);
    if (online) (role === 'teamver' ? setTeamVer : setFrakVer)(online, grant ? 1 : 0);
  } else {
    if (grant) await db().execute('INSERT IGNORE INTO `account_roles` (`account_id`, `role`, `granted_by`) VALUES (?, ?, ?)', [t.accountId, role, p.accountId]);
    else await db().execute('DELETE FROM `account_roles` WHERE `account_id` = ? AND `role` = ?', [t.accountId, role]);
    if (online) {
      const current = (online.data.get('roles') as string[] | undefined) ?? [];
      online.data.set('roles', grant ? [...new Set([...current, role])] : current.filter((r) => r !== role));
    }
  }
  if (online) notify(online, grant ? 'green' : 'red', 'Team', `Dir wurde die Rolle ${ROLES[role]} ${grant ? 'gegeben' : 'entzogen'}.`);
  logAdmin(p, 'Rechte', `${adminName(p)} hat ${t.displayName} (Acc ${t.accountId}) die Rolle ${ROLES[role]} ${grant ? 'gegeben' : 'entzogen'}.`, true);
  return null;
}

export function registerRightsPanel(): void {
  command('/rechte', async ({ p }) => {
    if (!isOwner(p)) return notify(p, 'red', 'Fehler', 'Nur der Projektleiter kann Rechte verwalten!');
    p.triggerEvent('window_show', RIGHTS_WINDOW, await panelData());
  });
  onClient('rights_toggle', [arg.int(1, MAX_RANK - 1), arg.str(64, 1), arg.bool()] as const, toggleRight);
  onClient('rights_resetRank', [arg.int(1, MAX_RANK - 1)] as const, resetRank);
  onClient('rights_role', [arg.str(64, 1), arg.str(32, 1), arg.bool()] as const, async (p, target, role, grant) => {
    const error = await setRole(p, target, role, grant);
    if (error) return notify(p, 'red', 'Rechte', error);
    notify(p, 'green', 'Rechte', 'Rolle gespeichert.');
    await refresh(p);
  });
}
