import type { Queryable } from '../core/db';
import { CHARACTER_LICENSES } from '../../shared/licenses';
import { BUILTIN_RANK_COLORS, GAMEDESIGN_COLOR } from '../../shared/fraction-colors';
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
    .map((g) => ({ rank: g.r.name, color: hex(g.r.color ?? (g.r.builtin ? BUILTIN_RANK_COLORS[g.r.id] : undefined)), members: g.members.sort((a, b) => a.localeCompare(b, 'de')) }));
  const gd = [...new Set(gamedesigners)].sort((a, b) => a.localeCompare(b, 'de'));
  if (gd.length) out.push({ rank: 'Gamedesigner', color: hex(GAMEDESIGN_COLOR), members: gd });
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
  /** UCP2 17.12.2026: eigene Fahrzeuge (ohne Fraktions-/Firmenfahrzeuge) */
  vehicles: { name: string; plate: string; inGarage: boolean; km: number }[];
  /** UCP2: Häuser – Eigentum, Schlüssel oder Mieter */
  houses: { id: number; relation: 'Eigentümer' | 'Schlüssel' | 'Mieter' }[];
  /** UCP3 18.12.2026: Erfahrung zur aktuellen Visumstufe, Payday-Restzeit (s, Spielzeit), letzter gespeicherter Standort */
  exp: number;
  paydaySeconds: number;
  position: { x: number; y: number; z: number } | null;
  phone: number | null;
  job: string | null;
  business: string | null;
  partner: string | null;
  inPrison: boolean;
  status: { health: number; food: number; thirst: number };
  licenses: string[];
}
export interface UcpWarn {
  reason: string;
  date: string | null;
  active: boolean;
}
export interface UcpAccount {
  id: number;
  name: string;
  registered: string | null;
  rank: string | null;
  roles: string[];
  warns: number;
  maxCharacters: number;
  /** UCP2: Sperre – null = keine; until null = dauerhaft */
  ban: { until: string | null } | null;
  warnList: UcpWarn[];
}

const ROLE_LABELS: Readonly<Record<string, string>> = { gamedesign: 'Gamedesigner', eventver: 'Eventverwaltung', teamver: 'Teamverwaltung', frakver: 'Fraktionsverwaltung', streamver: 'Streamingverwaltung' };

export async function accountIdByDiscord(q: Queryable, discordId: string): Promise<number | null> {
  if (!/^\d{17,20}$/.test(discordId)) return null;
  const rows = await q.query<{ id: number }>('SELECT `id` FROM `account` WHERE `discordID` = ? LIMIT 1', [discordId]);
  return rows[0] ? Number(rows[0].id) : null;
}

type UcpExtraRow = {
  exp: number;
  paydayTime: number;
  x: number;
  y: number;
  z: number;
  phoneNumber: number;
  jobName: string | null;
  businessName: string | null;
  partnerFirst: string | null;
  partnerLast: string | null;
  inPrison: number;
  health: number;
  food: number;
  thirst: number;
} & Record<(typeof LICENSES)[number][0], number>;

/** Lizenzspalten → Anzeige */
const LICENSES = CHARACTER_LICENSES;
const UCP_EXTRA_SELECT =
  ', c.`exp`, c.`paydayTime`, c.`x`, c.`y`, c.`z`, c.`phoneNumber`, j.`name` AS `jobName`, b.`name` AS `businessName`, m.`firstname` AS `partnerFirst`, m.`lastname` AS `partnerLast`, c.`inPrison`, c.`health`, c.`food`, c.`thirst`, ' +
  LICENSES.map(([k]) => `c.\`${k}\``).join(', ');
const UCP_EXTRA_JOIN =
  ' LEFT JOIN `jobs` j ON j.`jobID` = c.`jobID` LEFT JOIN `business` b ON b.`id` = c.`businessID` LEFT JOIN `characters` m ON m.`id` = c.`marriedCharacterID`';

function ucpExtra(c: Partial<UcpExtraRow>): Pick<UcpCharacter, 'exp' | 'paydaySeconds' | 'position' | 'phone' | 'job' | 'business' | 'partner' | 'inPrison' | 'status' | 'licenses'> {
  const x = Number(c.x);
  const y = Number(c.y);
  const hasPos = Number.isFinite(x) && Number.isFinite(y) && (x !== 0 || y !== 0);
  return {
    exp: Number(c.exp) || 0,
    paydaySeconds: Math.max(0, Number(c.paydayTime) || 0),
    position: hasPos ? { x: Math.round(x), y: Math.round(y), z: Math.round(Number(c.z) || 0) } : null,
    phone: Number(c.phoneNumber) > 0 ? Number(c.phoneNumber) : null,
    job: c.jobName ?? null,
    business: c.businessName ?? null,
    partner: c.partnerFirst ? `${c.partnerFirst} ${c.partnerLast ?? ''}`.trim() : null,
    inPrison: Number(c.inPrison) === 1,
    status: { health: Number(c.health) || 0, food: Number(c.food) || 0, thirst: Number(c.thirst) || 0 },
    licenses: LICENSES.filter(([k]) => Number((c as Record<string, unknown>)[k]) === 1).map(([, label]) => label),
  };
}

export async function loadUcp(q: Queryable, accountId: number): Promise<{ account: UcpAccount; characters: UcpCharacter[] } | null> {
  const accSql = (extra: string) => `SELECT \`id\`, \`username\`, \`regDate\`, \`adminLevel\`, \`warns\`, \`maxCharacters\`, \`teamver\`, \`frakver\`, \`banned\`, \`timeban\`${extra} FROM \`account\` WHERE \`id\` = ? LIMIT 1`;
  type A = { id: number; username: string; regDate: string | null; adminLevel: number; warns: number; maxCharacters: number; teamver: number | null; frakver: number | null; banned: number | null; timeban: string | Date | null; adminRankId?: number | null };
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
  type C = { id: number; firstname: string; lastname: string; level: number; moneyHand: number; moneyBank: number; fracName: string | null; fracRank: number; createdDate: string | null; lastLogin: string | null } & Partial<UcpExtraRow>;
  const baseSql = 'SELECT c.`id`, c.`firstname`, c.`lastname`, c.`level`, c.`moneyHand`, c.`moneyBank`, f.`name` AS `fracName`, c.`fracRank`, c.`createdDate`, c.`lastLogin`';
  const from = ' FROM `characters` c LEFT JOIN `fraction` f ON f.`id` = c.`fractionID`';
  // UCP3: Zusatzfelder; fehlt eine Spalte/Tabelle (ältere DB), bleibt es bei den Grunddaten
  const chars = await q
    .query<C>(baseSql + UCP_EXTRA_SELECT + from + UCP_EXTRA_JOIN + ' WHERE c.`account_id` = ? ORDER BY c.`id`', [accountId])
    .catch((e: { code?: string }) => {
      if (e?.code !== 'ER_BAD_FIELD_ERROR' && e?.code !== 'ER_NO_SUCH_TABLE') throw e;
      return q.query<C>(baseSql + from + ' WHERE c.`account_id` = ? ORDER BY c.`id`', [accountId]);
    });
  // UCP2 17.12.2026: Fahrzeuge, Häuser, Verwarnungen, Sperre (nur lesen; fehlende Tabellen → leer)
  const ids = chars.map((c) => Number(c.id));
  const inIds = ids.length ? ids.map(() => '?').join(', ') : 'NULL';
  const vehicles = ids.length
    ? await optional(
        q.query<{ owner: number; name: string | null; plate: string | null; inGarage: number; km: number }>(
          'SELECT cv.`ownerCharacterID` AS `owner`, COALESCE(v.`displayName`, v.`vehicleName`) AS `name`, cv.`numberPlate` AS `plate`, cv.`inGarage`, cv.`km` ' +
            `FROM \`character_vehicles\` cv LEFT JOIN \`vehicles\` v ON v.\`id\` = cv.\`vehicleID\` WHERE cv.\`ownerCharacterID\` IN (${inIds}) AND COALESCE(cv.\`fractionID\`, 0) = 0 AND COALESCE(cv.\`businessID\`, 0) = 0 ORDER BY cv.\`id\``,
          ids,
        ),
      )
    : [];
  const houseRows = ids.length
    ? await optional(
        q.query<{ who: number; id: number; rel: string }>(
          `SELECT \`ownerCharacterID\` AS \`who\`, \`id\`, 'Eigentümer' AS \`rel\` FROM \`house\` WHERE \`ownerCharacterID\` IN (${inIds}) AND \`disabled\` = 0 ` +
            `UNION ALL SELECT \`characterID\`, \`houseID\`, 'Schlüssel' FROM \`house_key\` WHERE \`characterID\` IN (${inIds}) ` +
            `UNION ALL SELECT \`characterID\`, \`houseID\`, 'Mieter' FROM \`house_renter\` WHERE \`characterID\` IN (${inIds})`,
          [...ids, ...ids, ...ids],
        ),
      )
    : [];
  const warnList = await optional(
    q.query<{ reason: string; created_at: string | Date | null; revoked_at: string | Date | null }>(
      'SELECT `reason`, `created_at`, `revoked_at` FROM `account_warn` WHERE `account_id` = ? ORDER BY `created_at` DESC LIMIT 50',
      [accountId],
    ),
  );
  const iso = (v: string | Date | null | undefined) => (v ? new Date(v).toISOString() : null);
  const banUntil = acc.timeban ? new Date(acc.timeban) : null;
  const ban = Number(acc.banned) === 1 ? { until: null } : banUntil && banUntil.getTime() > Date.now() ? { until: banUntil.toISOString() } : null;
  return {
    account: {
      id: Number(acc.id),
      name: String(acc.username),
      registered: acc.regDate ?? null,
      rank,
      roles,
      warns: Number(acc.warns) || 0,
      maxCharacters: Number(acc.maxCharacters) || 1,
      ban,
      warnList: warnList.map((w) => ({ reason: String(w.reason ?? ''), date: iso(w.created_at), active: !w.revoked_at })),
    },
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
      vehicles: vehicles.filter((v) => Number(v.owner) === Number(c.id)).map((v) => ({ name: String(v.name ?? 'Fahrzeug'), plate: String(v.plate ?? ''), inGarage: Number(v.inGarage) === 1, km: Math.round(Number(v.km) || 0) })),
      houses: houseRows.filter((h) => Number(h.who) === Number(c.id)).map((h) => ({ id: Number(h.id), relation: h.rel as 'Eigentümer' | 'Schlüssel' | 'Mieter' })),
      ...ucpExtra(c),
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
