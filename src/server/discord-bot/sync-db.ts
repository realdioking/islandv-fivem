import type { Queryable } from '../core/db';
import { BUILTIN_RANKS, mergeAccounts, type AccountState, type FactionInfo, type RankInfo } from './role-sync';
import { rgbOfBlip } from '../../shared/fraction-colors';

/**
 * DISCORDSYNC 17.12.2026: Spielstand für den Rollen-Abgleich aus der Datenbank lesen (nur SELECT, außer den beiden
 * Bot-Tabellen discord_team_history/discord_invite). Discord-IDs als Text (BIGINT > 2^53).
 */

/** Einstellungen des Abgleichs: Schlüssel = /settings (FXServer, auth/discord-sync-settings.ts), hier die Standards */
export const SYNC_SETTING_DEFAULTS = {
  'discord.syncLive': false,
  'discord.syncSeconds': 60,
  'discord.exemptAdminLevel': 6,
  'discord.inviteDays': 7,
} as const;
export type SyncSettings = { -readonly [K in keyof typeof SYNC_SETTING_DEFAULTS]: (typeof SYNC_SETTING_DEFAULTS)[K] extends boolean ? boolean : number };

export async function loadSyncSettings(q: Queryable): Promise<SyncSettings> {
  const out: SyncSettings = { ...SYNC_SETTING_DEFAULTS };
  const rows = await q.query<{ key: string; value: string }>("SELECT `key`, `value` FROM `server_setting` WHERE `key` LIKE 'discord.%'");
  for (const r of rows) {
    const key = String(r.key) as keyof SyncSettings;
    if (!(key in out)) continue;
    let v: unknown;
    try {
      v = JSON.parse(String(r.value));
    } catch {
      continue;
    }
    if (typeof v === typeof SYNC_SETTING_DEFAULTS[key]) (out as Record<string, unknown>)[key] = v;
  }
  return out;
}

export interface SyncData {
  /** je Discord-ID (zusammengefasst über alle Accounts dieser ID) */
  accounts: Map<string, AccountState>;
  factions: FactionInfo[];
  /** ADMINRANG: alle Adminränge (ohne V120: Grundränge) */
  ranks: RankInfo[];
}

const SNOWFLAKE = /^\d{17,20}$/;

/** Tabelle fehlt (Bot läuft schon, Spielserver hat V118 noch nicht ausgeführt) → leer statt Fehler */
async function optional<T>(p: Promise<T[]>): Promise<T[]> {
  try {
    return await p;
  } catch (e) {
    if (String((e as { code?: unknown })?.code) === 'ER_NO_SUCH_TABLE') return [];
    throw e;
  }
}

export async function loadSyncData(q: Queryable): Promise<SyncData> {
  type AccRow = { id: number; discord: string; adminLevel: number; teamver: number; frakver: number; adminRankId?: number | null };
  const accSql = (extra: string) =>
    `SELECT \`id\` AS \`id\`, CAST(\`discordID\` AS CHAR) AS \`discord\`, \`adminLevel\` AS \`adminLevel\`, \`teamver\` AS \`teamver\`, \`frakver\` AS \`frakver\`${extra} FROM \`account\` WHERE \`discordID\` > 0`;
  // ADMINRANG: adminRankId ab V120 – davor ohne
  const accounts = await q.query<AccRow>(accSql(', `adminRankId` AS `adminRankId`')).catch((e: { code?: string }) => {
    if (e?.code !== 'ER_BAD_FIELD_ERROR') throw e;
    return q.query<AccRow>(accSql(''));
  });
  const rankRows = await optional(
    q.query<{ id: number; name: string; color: number | null; builtin: number; archived: number }>('SELECT `id`, `name`, `color`, `builtin`, `archived` FROM `admin_rank`'),
  );
  const ranks: RankInfo[] = rankRows.length
    ? rankRows.map((r) => ({ id: Number(r.id), name: String(r.name).trim(), color: r.color == null ? undefined : Number(r.color), builtin: Number(r.builtin) === 1, archived: Number(r.archived) === 1 }))
    : [...BUILTIN_RANKS];
  const roles = await optional(q.query<{ account_id: number; role: string }>('SELECT `account_id`, `role` FROM `account_roles`'));
  const chars = await q.query<{ account_id: number; fractionID: number; fracRank: number }>(
    'SELECT `account_id` AS `account_id`, `fractionID` AS `fractionID`, `fracRank` AS `fracRank` FROM `characters` WHERE `fractionID` > 0',
  );
  const history = await optional(q.query<{ account_id: number }>('SELECT `account_id` FROM `discord_team_history`'));
  // ALPHAREWARD: Alpha-Teilnahme (V117) – ohne Tabelle niemand
  const alpha = new Set((await optional(q.query<{ account_id: number }>('SELECT `account_id` FROM `account_alpha`'))).map((r) => Number(r.account_id)));
  // FRAKVERW: archived ab V119 – davor ohne (gilt dann als aktiv)
  const factions = await q
    .query<{ id: number; name: string; blipColor: number; archived?: number }>('SELECT `id`, `name`, `blipColor`, `archived` FROM `fraction` ORDER BY `id`')
    .catch((e: { code?: string }) => {
      if (e?.code !== 'ER_BAD_FIELD_ERROR') throw e;
      return q.query<{ id: number; name: string; blipColor: number; archived?: number }>('SELECT `id`, `name`, `blipColor` FROM `fraction` ORDER BY `id`');
    });

  const rolesOf = new Map<number, string[]>();
  for (const r of roles) rolesOf.set(Number(r.account_id), [...(rolesOf.get(Number(r.account_id)) ?? []), String(r.role)]);
  const charsOf = new Map<number, { id: number; rank: number }[]>();
  for (const c of chars) charsOf.set(Number(c.account_id), [...(charsOf.get(Number(c.account_id)) ?? []), { id: Number(c.fractionID), rank: Number(c.fracRank) }]);
  const was = new Set(history.map((h) => Number(h.account_id)));

  const byDiscord = new Map<string, AccountState[]>();
  for (const a of accounts) {
    const discordId = String(a.discord);
    if (!SNOWFLAKE.test(discordId)) continue;
    const id = Number(a.id);
    const extra = new Set(rolesOf.get(id) ?? []);
    if (Number(a.teamver) === 1) extra.add('teamver');
    if (Number(a.frakver) === 1) extra.add('frakver');
    const state: AccountState = { accountId: id, discordId, adminLevel: Number(a.adminLevel) || 0, extraRoles: extra, factions: charsOf.get(id) ?? [], wasTeam: was.has(id), rankId: Number(a.adminRankId) || null, alphaTester: alpha.has(id) };
    byDiscord.set(discordId, [...(byDiscord.get(discordId) ?? []), state]);
  }
  const merged = new Map<string, AccountState>();
  for (const [id, list] of byDiscord) merged.set(id, mergeAccounts(list));
  return { accounts: merged, ranks, factions: factions
      .map((f) => ({ id: Number(f.id), name: String(f.name).trim(), archived: Number(f.archived) === 1, color: rgbOfBlip(Number(f.blipColor)) }))
      .filter((f) => f.name !== ''),
  };
}

/** Accounts als „war Team“ vermerken (Ingame-Team oder Team-Rolle im Haupt-Discord gesehen) */
export async function recordTeam(q: Queryable, accountIds: readonly number[]): Promise<void> {
  if (accountIds.length === 0) return;
  const unique = [...new Set(accountIds)];
  await q.execute(
    `INSERT INTO \`discord_team_history\` (\`account_id\`) VALUES ${unique.map(() => '(?)').join(',')} ON DUPLICATE KEY UPDATE \`last_seen\` = NOW()`,
    unique,
  );
}

/** Letzte Einladung je Nutzer in diesen Discord: Zeitpunkt (ms) und ob die DM ankam */
export async function lastInvites(q: Queryable, guildId: string): Promise<Map<string, { at: number; delivered: boolean }>> {
  const rows = await optional(
    q.query<{ discord_id: string; ts: number; delivered: number }>('SELECT `discord_id`, UNIX_TIMESTAMP(`sent_at`) AS `ts`, `delivered` FROM `discord_invite` WHERE `guild_id` = ?', [guildId]),
  );
  return new Map(rows.map((r) => [String(r.discord_id), { at: Number(r.ts) * 1000, delivered: Number(r.delivered) === 1 }]));
}

/**
 * INVITEHINT 18.12.2026: Ist eine neue Einladung fällig? Zugestellte erst nach `discord.inviteDays`, nicht zugestellte
 * (DMs geschlossen) schon nach einer Stunde – der Spieler bekommt ingame den Hinweis, DMs zuzulassen, und soll dann nicht
 * tagelang warten.
 */
export const UNDELIVERED_RETRY_MS = 3_600_000;
export function inviteDue(last: { at: number; delivered: boolean } | undefined, inviteDays: number, now: number): boolean {
  if (!last) return true;
  return now - last.at >= (last.delivered ? Math.max(1, inviteDays) * 86_400_000 : UNDELIVERED_RETRY_MS);
}

export async function recordInvite(q: Queryable, discordId: string, guildId: string, delivered: boolean): Promise<void> {
  await q.execute(
    'INSERT INTO `discord_invite` (`discord_id`, `guild_id`, `delivered`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `sent_at` = NOW(), `delivered` = VALUES(`delivered`)',
    [discordId, guildId, delivered ? 1 : 0],
  );
}
