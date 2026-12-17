import { characterOf } from '../character/character';
import { command } from '../chat/registry';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { notify } from '../core/notify';
import { adminLevel, adminLevelName, adminRankId, setFrakVer, setTeamVer } from '../core/permissions';
import { isLadderRank, ladderName, ladderRanks, OWNER_ID, stageOf, TEAM_THRESHOLD_ID } from '../core/admin-ladder';
import type { IvPlayer } from '../core/player';
import { allRights, defaultMinRank, isRole, MAX_RANK, minRankOf, NOBODY_RANK, rightDef, ROLES, setMinRank, type Role } from '../core/rights';
import { arg } from '../../shared/validation';
import { fullName, resolveJailTarget } from './jail';
import { logAdmin } from './log';

/**
 * Phase 1c – Rechte-Panel (Betreiberwunsch 12.12.2026): Der Projektleiter (Rang 8) stellt die benannten Rechte ein und
 * vergibt Zusatzrollen. Geöffnet mit /rechte. Jede Änderung wird geloggt.
 * RIGHTS (Welle 4, 14.12.2026, Betreiberwunsch): je Recht ein Mindestrang statt Häkchen je Rang – „gilt ab diesem Rang
 * aufwärts“, höhere Ränge erben automatisch; „niemand“ = nur Projektleiter. Zusatzrollen unverändert.
 * Rang 8 ist fest (hat immer alle Rechte) – so kann sich niemand aus dem Panel aussperren.
 */
export const RIGHTS_WINDOW = 'RightsPanel';
/**
 * ADMINLEITER 17.12.2026: wählbare Mindestränge = Rang-IDs in Leiter-Reihenfolge (Projektleiter = „niemand“),
 * vorne die Schwelle „alle Teamränge + Gamedesigner“ (ID 1). Rechte zeigen auf IDs und wandern beim Einfügen mit.
 */
const editableRanks = () => [
  { rank: TEAM_THRESHOLD_ID, name: 'allen Teamrängen + Gamedesigner' },
  ...ladderRanks()
    .filter((r) => r.id !== OWNER_ID)
    .map((r) => ({ rank: r.id, name: `${r.name} · Stufe ${stageOf(r.id)}` })),
];
const rankLabel = (id: number): string => (id === TEAM_THRESHOLD_ID ? 'allen Teamrängen + Gamedesigner' : (ladderName(id) ?? `Rang-ID ${id}`));

const isOwner = (p: IvPlayer) => adminRankId(p) === OWNER_ID || adminLevel(p) >= MAX_RANK;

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
    ranks: editableRanks(),
    /** RIGHTS: Mindestrang 8 = „niemand“ (nur Projektleiter) */
    nobodyRank: NOBODY_RANK,
    ownerName: ladderName(OWNER_ID) ?? adminLevelName(MAX_RANK),
    rights: allRights().map((d) => ({
      key: d.key,
      label: d.label,
      category: d.category,
      minRank: minRankOf(d.key),
      defaultMinRank: defaultMinRank(d),
      roles: d.roles ?? [],
    })),
    roles: ROLES,
    holders: await roleHolders(),
  });
}

async function refresh(p: IvPlayer): Promise<void> {
  p.triggerEvent('rights_setData', await panelData());
}

const rankText = (rank: number): string => (rank === NOBODY_RANK ? 'niemand (nur Projektleiter)' : rank === TEAM_THRESHOLD_ID ? `ab ${rankLabel(rank)}` : `ab ${rankLabel(rank)} (Stufe ${stageOf(rank)})`);

/**
 * RIGHTS (Welle 4, 14.12.2026): Mindestrang eines Rechts setzen (nur Rang 8). Ersetzt die Häkchen je Rang
 * (rights_toggle): Das Recht gilt ab diesem Rang aufwärts, 8 = niemand außer dem Projektleiter. Wirkt sofort, wird geloggt.
 */
export async function setRightMinRank(p: IvPlayer, key: string, minRank: number): Promise<void> {
  if (!isOwner(p)) return;
  const def = rightDef(key);
  if (!def || !Number.isInteger(minRank) || (minRank !== TEAM_THRESHOLD_ID && !isLadderRank(minRank))) return;
  const before = minRankOf(key);
  if (before === minRank) return refresh(p);
  await setMinRank(db(), key, minRank, p.accountId);
  logAdmin(p, 'Rechte', `${adminName(p)} hat das Recht „${def.label}“ (${key}) von ${rankText(before)} auf ${rankText(minRank)} gesetzt.`, true, { before, after: minRank });
  await refresh(p);
}

/** RIGHTS: Rechte auf den Standard-Mindestrang zurücksetzen – ein Recht oder eine ganze Kategorie (nur Rang 8) */
export async function resetToDefault(p: IvPlayer, scope: 'right' | 'category', value: string): Promise<void> {
  if (!isOwner(p)) return;
  const list = allRights().filter((d) => (scope === 'right' ? d.key === value : d.category === value));
  if (list.length === 0) return;
  const changed: string[] = [];
  for (const d of list) {
    if (minRankOf(d.key) === defaultMinRank(d)) continue;
    changed.push(`${d.key}: ${minRankOf(d.key)} → ${defaultMinRank(d)}`);
    await setMinRank(db(), d.key, defaultMinRank(d), p.accountId);
  }
  if (changed.length) logAdmin(p, 'Rechte', `${adminName(p)} hat ${scope === 'right' ? `das Recht ${value}` : `die Kategorie ${value}`} auf den Standard zurückgesetzt (${changed.join(', ')}).`, true);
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
  // RIGHTS 14.12.2026: Mindestrang je Recht statt Häkchen je Rang (ersetzt rights_toggle / rights_resetRank)
  onClient('rights_setMinRank', [arg.str(64, 1), arg.int(1, 1_000_000)] as const, setRightMinRank); // Rang-ID (ADMINLEITER)
  onClient('rights_reset', [arg.str(64, 1)] as const, (p, key) => resetToDefault(p, 'right', key));
  onClient('rights_resetCategory', [arg.str(64, 1)] as const, (p, category) => resetToDefault(p, 'category', category));
  onClient('rights_role', [arg.str(64, 1), arg.str(32, 1), arg.bool()] as const, async (p, target, role, grant) => {
    const error = await setRole(p, target, role, grant);
    if (error) return notify(p, 'red', 'Rechte', error);
    notify(p, 'green', 'Rechte', 'Rolle gespeichert.');
    await refresh(p);
  });
}
