import type { Queryable } from '../core/db';
import { BUILTIN_RANKS, type RankInfo } from '../discord-bot/role-sync';

/**
 * WEBSITE 17.12.2026 (ADR-048): Daten für Onepager und UCP. Nur lesende, parametrisierte Abfragen. Die Website schreibt
 * nichts in die Spieldatenbank; Änderungen (ACP) laufen später über den Spielserver (ADR-046/047).
 */

export interface TeamGroup {
  rank: string;
  /** #rrggbb oder null */
  color: string | null;
  members: string[];
}

const hex = (rgb: number | null | undefined): string | null => (rgb == null || !Number.isFinite(rgb) ? null : `#${(Number(rgb) & 0xffffff).toString(16).padStart(6, '0')}`);

const optional = <T>(p: Promise<T[]>): Promise<T[]> =>
  p.catch((e: { code?: string }) => {
    if (e?.code === 'ER_NO_SUCH_TABLE' || e?.code === 'ER_BAD_FIELD_ERROR') return [];
    throw e;
  });

export interface TeamAccount {
  name: string;
  adminLevel: number;
  rankId: number | null;
}

/** Team nach Rang gruppiert, höchste Stufe zuerst; Gamedesigner (Zusatzrolle) als eigene Gruppe am Ende */
export function buildTeam(accounts: readonly TeamAccount[], ranks: readonly RankInfo[], gamedesigners: readonly string[]): TeamGroup[] {
  const active = ranks.filter((r) => !r.archived && r.id !== 1);
  const stage = (r: RankInfo) => r.position ?? (r.builtin ? r.id - 1 : 1e6);
  const groups = new Map<number, { r: RankInfo; members: string[] }>();
  for (const a of accounts) {
    if (a.adminLevel < 2) continue;
    const r = (a.rankId ? active.find((x) => x.id === a.rankId) : undefined) ?? active.find((x) => x.builtin && x.id === a.adminLevel);
    if (!r) continue;
    const g = groups.get(r.id) ?? { r, members: [] };
    g.members.push(a.name);
    groups.set(r.id, g);
  }
  const out: TeamGroup[] = [...groups.values()]
    .sort((x, y) => stage(y.r) - stage(x.r))
    .map((g) => ({ rank: g.r.name, color: hex(g.r.color), members: g.members.sort((a, b) => a.localeCompare(b, 'de')) }));
  const gd = [...new Set(gamedesigners)].sort((a, b) => a.localeCompare(b, 'de'));
  if (gd.length) out.push({ rank: 'Gamedesigner', color: null, members: gd });
  return out;
}

export async function loadTeam(q: Queryable): Promise<TeamGroup[]> {
  const accSql = (extra: string) => `SELECT \`username\` AS \`name\`, \`adminLevel\` AS \`adminLevel\`${extra} FROM \`account\` WHERE \`adminLevel\` >= 2`;
  const accounts = await q.query<{ name: string; adminLevel: number; adminRankId?: number | null }>(accSql(', `adminRankId` AS `adminRankId`')).catch((e: { code?: string }) => {
    if (e?.code !== 'ER_BAD_FIELD_ERROR') throw e;
    return q.query<{ name: string; adminLevel: number; adminRankId?: number | null }>(accSql(''));
  });
  const rankRows = await optional(q.query<{ id: number; name: string; color: number | null; builtin: number; archived: number; position: number | null }>('SELECT `id`, `name`, `color`, `builtin`, `archived`, `position` FROM `admin_rank`'));
  const ranks: RankInfo[] = rankRows.length
    ? rankRows.map((r) => ({ id: Number(r.id), name: String(r.name).trim(), color: r.color == null ? undefined : Number(r.color), builtin: Number(r.builtin) === 1, archived: Number(r.archived) === 1, position: r.position == null ? undefined : Number(r.position) }))
    : [...BUILTIN_RANKS];
  const gd = await optional(q.query<{ name: string }>("SELECT a.`username` AS `name` FROM `account_roles` r JOIN `account` a ON a.`id` = r.`account_id` WHERE r.`role` = 'gamedesign'"));
  return buildTeam(
    accounts.map((a) => ({ name: String(a.name), adminLevel: Number(a.adminLevel) || 0, rankId: a.adminRankId == null ? null : Number(a.adminRankId) })),
    ranks,
    gd.map((g) => String(g.name)),
  );
}

// ---------- UCP ----------

export interface UcpCharacter {
  id: number;
  name: string;
  level: number;
  cash: number;
  bank: number;
  fraction: string | null;
  fractionRank: number;
  created: string | null;
  lastLogin: string | null;
}
export interface UcpAccount {
  id: number;
  name: string;
  registered: string | null;
  rank: string | null;
  roles: string[];
  warns: number;
  maxCharacters: number;
}

const ROLE_LABELS: Readonly<Record<string, string>> = { gamedesign: 'Gamedesigner', eventver: 'Eventverwaltung', teamver: 'Teamverwaltung', frakver: 'Fraktionsverwaltung' };

export async function accountIdByDiscord(q: Queryable, discordId: string): Promise<number | null> {
  if (!/^\d{17,20}$/.test(discordId)) return null;
  const rows = await q.query<{ id: number }>('SELECT `id` FROM `account` WHERE `discordID` = ? LIMIT 1', [discordId]);
  return rows[0] ? Number(rows[0].id) : null;
}

export async function loadUcp(q: Queryable, accountId: number): Promise<{ account: UcpAccount; characters: UcpCharacter[] } | null> {
  const accSql = (extra: string) => `SELECT \`id\`, \`username\`, \`regDate\`, \`adminLevel\`, \`warns\`, \`maxCharacters\`${extra} FROM \`account\` WHERE \`id\` = ? LIMIT 1`;
  type A = { id: number; username: string; regDate: string | null; adminLevel: number; warns: number; maxCharacters: number; teamver: number | null; frakver: number | null; adminRankId?: number | null };
  const acc = (
    await q.query<A>(accSql(', `adminRankId`'), [accountId]).catch((e: { code?: string }) => {
      if (e?.code !== 'ER_BAD_FIELD_ERROR') throw e;
      return q.query<A>(accSql(''), [accountId]);
    })
  )[0];
  if (!acc) return null;
  const level = Number(acc.adminLevel) || 0;
  let rank: string | null = null;
  if (level >= 2) {
    const rows = await optional(q.query<{ id: number; name: string; archived: number }>('SELECT `id`, `name`, `archived` FROM `admin_rank` WHERE `id` IN (?, ?)', [acc.adminRankId ?? level, level]));
    const own = rows.find((r) => Number(r.id) === Number(acc.adminRankId) && Number(r.archived) !== 1);
    rank = (own ?? rows.find((r) => Number(r.id) === level))?.name ?? BUILTIN_RANKS.find((r) => r.id === level)?.name ?? null;
  }
  const roles: string[] = [];
  if (Number(acc.teamver) === 1) roles.push(ROLE_LABELS.teamver!);
  if (Number(acc.frakver) === 1) roles.push(ROLE_LABELS.frakver!);
  roles.push(...(await optional(q.query<{ role: string }>('SELECT `role` FROM `account_roles` WHERE `account_id` = ?', [accountId]))).map((r) => ROLE_LABELS[r.role] ?? r.role));
  const chars = await q.query<{ id: number; firstname: string; lastname: string; level: number; moneyHand: number; moneyBank: number; fracName: string | null; fracRank: number; createdDate: string | null; lastLogin: string | null }>(
    'SELECT c.`id`, c.`firstname`, c.`lastname`, c.`level`, c.`moneyHand`, c.`moneyBank`, f.`name` AS `fracName`, c.`fracRank`, c.`createdDate`, c.`lastLogin` ' +
      'FROM `characters` c LEFT JOIN `fraction` f ON f.`id` = c.`fractionID` WHERE c.`account_id` = ? ORDER BY c.`id`',
    [accountId],
  );
  return {
    account: { id: Number(acc.id), name: String(acc.username), registered: acc.regDate ?? null, rank, roles, warns: Number(acc.warns) || 0, maxCharacters: Number(acc.maxCharacters) || 1 },
    characters: chars.map((c) => ({
      id: Number(c.id),
      name: `${c.firstname} ${c.lastname}`,
      level: Number(c.level) || 0,
      cash: Number(c.moneyHand) || 0,
      bank: Number(c.moneyBank) || 0,
      fraction: c.fracName ?? null,
      fractionRank: Number(c.fracRank) || 0,
      created: c.createdDate ?? null,
      lastLogin: c.lastLogin ?? null,
    })),
  };
}

// ---------- Serverstatus ----------

export interface ServerStatus {
  online: boolean;
  players: number;
  maxPlayers: number;
}

export function parseDynamic(json: unknown): ServerStatus {
  const j = (json ?? {}) as { clients?: unknown; sv_maxclients?: unknown };
  const players = Number(j.clients);
  const max = Number(j.sv_maxclients);
  return { online: Number.isFinite(players), players: Number.isFinite(players) ? players : 0, maxPlayers: Number.isFinite(max) ? max : 0 };
}

// ---------- Kennzahlen (Startseite) ----------

export interface SiteStats {
  accounts: number;
  characters: number;
  factions: number;
  team: number;
}

/** Echte Zahlen aus der Datenbank (keine geschätzten Werte auf der Seite) */
export async function loadStats(q: Queryable): Promise<SiteStats> {
  const count = async (sql: string, fallback?: string): Promise<number> => {
    try {
      return Number((await q.query<{ n: number }>(sql))[0]?.n) || 0;
    } catch (e) {
      if (fallback && (e as { code?: string })?.code === 'ER_BAD_FIELD_ERROR') return Number((await q.query<{ n: number }>(fallback))[0]?.n) || 0;
      throw e;
    }
  };
  const [accounts, characters, factions, team] = await Promise.all([
    count('SELECT COUNT(*) AS `n` FROM `account`'),
    count('SELECT COUNT(*) AS `n` FROM `characters`'),
    count('SELECT COUNT(*) AS `n` FROM `fraction` WHERE `archived` = 0', 'SELECT COUNT(*) AS `n` FROM `fraction`'),
    count('SELECT COUNT(*) AS `n` FROM `account` WHERE `adminLevel` >= 2'),
  ]);
  return { accounts, characters, factions, team };
}
