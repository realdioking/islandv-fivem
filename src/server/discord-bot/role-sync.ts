/**
 * DISCORDSYNC (Betreiber 17.12.2026): Discord-Rollen und -Mitgliedschaften folgen dem Spiel. Reine Planung ohne
 * Netzwerk/Datenbank – getestet in tests/discord-role-sync.test.ts; ausgeführt vom Bot-Dienst (sync-runner.ts).
 *
 * Quelle der Wahrheit ist das Spiel (Tabelle account: adminLevel, teamver, frakver; account_roles: eventver, gamedesign;
 * characters: fractionID/fracRank). Abgeglichen werden NUR Discord-Nutzer, deren Discord-ID mit einem IslandV-Account
 * verknüpft ist, und NUR die Rollen, die der Bot verwaltet (Namen unten). Alle anderen Rollen (Entwickler, Booster,
 * Streamingpartner, Bürger …) und nicht verknüpfte Nutzer fasst der Bot nie an.
 *
 * Drei Discords:
 *  - main      Haupt-Discord: Teamrang + „Team“, Zusatzrollen, „Leader“ (irgendein Charakter Fraktionsrang ≥ 10),
 *              „Ehrenmitglied“ (war Team, ist es nicht mehr), „Alpha-Tester“ (hat in der Closed Alpha gespielt,
 *              account_alpha – ALPHAREWARD 18.12.2026). Niemand wird gekickt.
 *  - team      Team-Discord: nur Teammitglieder (Adminrang ≥ 1 oder eine Zusatzrolle); Teamrang + Zusatzrollen.
 *              Wer nicht (mehr) Team ist, wird gekickt; wer Team ist und fehlt, bekommt eine Einladung per DM.
 *  - faction   Fraktions-Discord: Rolle je Fraktion (Name der Fraktion), Leader-Rolle der Fraktion. Ohne Fraktion → Kick,
 *              außer Fraktionsverwaltung oder Adminrang ≥ exemptAdminLevel (Betreiber: „sollen weiterhin überwachen“).
 */

import { isBadFraction, PUBLIC_SERVICE_FRACTIONS } from '../../shared/fractions';

/** Ingame-Adminränge (core/permissions.ts adminLevelName) → Discord-Rollenname */
export const RANK_ROLE_NAMES: Readonly<Record<number, string>> = {
  // ADMINLEITER 17.12.2026: Gamedesigner ist kein Adminrang mehr, sondern Zusatzrolle (EXTRA_ROLE_NAMES.gamedesign)
  2: 'Einreisebeamter',
  3: 'Supporter',
  4: 'Moderator',
  5: 'Administrator',
  6: 'Superadministrator',
  7: 'Manager',
  8: 'Projektleiter',
};
/** Zusatzrollen (core/rights.ts ROLES) → Discord-Rollenname */
export const EXTRA_ROLE_NAMES: Readonly<Record<string, string>> = {
  teamver: 'Teamverwaltung',
  frakver: 'Fraktionsverwaltung',
  eventver: 'Eventverwaltung',
  gamedesign: 'Gamedesigner',
  streamver: 'Streamingverwaltung',
};
export const TEAM_ROLE_NAME = 'Team';
export const LEADER_ROLE_NAME = 'Leader';
export const HONORARY_ROLE_NAME = 'Ehrenmitglied';
/** ALPHAREWARD 18.12.2026: Haupt-Discord, wer in der Closed Alpha gespielt hat (die Rolle muss im Discord angelegt sein) */
export const ALPHA_ROLE_NAME = 'Alpha-Tester';
/** Fraktions-Discord: Gruppenrollen (Zugang zu den Staats- bzw. Badfrak-Kanälen) */
export const STATE_GROUP_ROLE = 'Staatsfraktion';
export const BAD_GROUP_ROLE = 'Badfraktion';
/** Gruppe einer Fraktion: Staat = öffentlicher Dienst (SAMD, SAPD, FIB, DMV, GOV, ARMY), Bad = ab 11, sonst keine */
export const factionGroupRole = (id: number): string | null => (PUBLIC_SERVICE_FRACTIONS.includes(id) ? STATE_GROUP_ROLE : isBadFraction(id) ? BAD_GROUP_ROLE : null);
/** Fraktionsrang ab dem jemand Leader ist (fraction/member-rights.ts LEADER_RANK) */
export const LEADER_RANK = 10;

/** Rollen, die der Bot auf dem Haupt- bzw. Team-Discord selbst anlegt, wenn sie fehlen (Betreiber 17.12.2026) */
export const CREATE_IF_MISSING: readonly string[] = ['Eventverwaltung'];

/**
 * ADMINRANG 17.12.2026: Adminränge aus `admin_rank` (V120). Grundränge 1–8 (builtin) plus eigene Ränge mit Name, Farbe und
 * Stufe in der Leiter (ADMINLEITER, core/admin-ladder.ts). Ohne Tabelle gelten die Grundränge (RANK_ROLE_NAMES).
 */
export interface RankInfo {
  id: number;
  name: string;
  /** Stufe in der Leiter (nur Anzeige) */
  position?: number | null;
  color?: number;
  archived?: boolean;
  builtin?: boolean;
}
export const BUILTIN_RANKS: readonly RankInfo[] = Object.entries(RANK_ROLE_NAMES).map(([l, name], i) => ({ id: Number(l), name, position: i + 1, builtin: true }));

/** Rangname eines Accounts: eigener Rang (aktiv) vor Grundrang seiner Stufe */
export function rankNameOf(a: Pick<AccountState, 'adminLevel' | 'rankId'>, ranks: readonly RankInfo[]): string | undefined {
  if (a.adminLevel < 1) return undefined;
  // eigener Rang (aktiv) vor Grundrang seines Vergleichs-Levels (Grundrang-ID = Level)
  const own = a.rankId ? ranks.find((r) => r.id === a.rankId && !r.archived) : undefined;
  return (own ?? ranks.find((r) => r.builtin && !r.archived && r.id === a.adminLevel))?.name ?? RANK_ROLE_NAMES[a.adminLevel];
}

export type GuildKind = 'main' | 'team' | 'faction';

export interface AccountState {
  accountId: number;
  discordId: string;
  adminLevel: number;
  /** Zusatzrollen: teamver, frakver, eventver, gamedesign */
  extraRoles: ReadonlySet<string>;
  /** Fraktionen aller Charaktere des Accounts */
  factions: readonly { id: number; rank: number }[];
  /** war schon einmal Team (discord_team_history) */
  wasTeam: boolean;
  /** ADMINRANG: eigener Rang (admin_rank.id), sonst Grundrang der Stufe */
  rankId?: number | null;
  /** ALPHAREWARD: hat in der Closed Alpha gespielt (account_alpha) */
  alphaTester?: boolean;
}

export interface FactionInfo {
  id: number;
  name: string;
  /** FRAKVERW: archiviert – Rollen werden noch verwaltet (entzogen), aber niemandem mehr gegeben, kein Bereich angelegt */
  archived?: boolean;
  /** Discord-Rollenfarbe (RGB, aus der Blip-Farbe; 0 = keine) */
  color?: number;
}

export interface GuildRole {
  id: string;
  name: string;
  position: number;
  managed?: boolean;
}

export interface GuildMember {
  userId: string;
  roles: readonly string[];
  bot?: boolean;
}

export interface SyncOptions {
  exemptAdminLevel: number;
  /** ADMINRANG: alle Ränge (auch archivierte – deren Rollen werden verwaltet, aber niemandem gegeben) */
  ranks?: readonly RankInfo[];
}

/** Mehrere Accounts mit derselben Discord-ID (Alt-Bestand) zu einem Zustand zusammenfassen */
export function mergeAccounts(list: readonly AccountState[]): AccountState {
  const first = list[0]!;
  const top = list.reduce((best, a) => (a.adminLevel > best.adminLevel ? a : best), first);
  return {
    accountId: first.accountId,
    discordId: first.discordId,
    adminLevel: top.adminLevel,
    rankId: top.rankId ?? null,
    extraRoles: new Set(list.flatMap((a) => [...a.extraRoles])),
    factions: list.flatMap((a) => a.factions),
    wasTeam: list.some((a) => a.wasTeam),
    alphaTester: list.some((a) => a.alphaTester === true),
  };
}

export const isTeam = (a: AccountState): boolean => a.adminLevel >= 1 || a.extraRoles.size > 0;
const inFaction = (a: AccountState): boolean => a.factions.some((f) => f.id > 0);
export const isLeader = (a: AccountState): boolean => a.factions.some((f) => f.id > 0 && f.rank >= LEADER_RANK);

/** Vergleichsform eines Rollennamens: Groß-/Kleinschreibung und ein Zusatz in eckigen Klammern am Ende egal
 * („United States Army [NOCH NICHT!]“ = „United States Army“) */
export const norm = (s: string) => s.replace(/\s*\[[^\]]*\]\s*$/, '').trim().toLowerCase();

/** Rollen-ID je Name (Groß-/Kleinschreibung egal; verwaltete Integrationsrollen ausgenommen) */
export function roleIndex(roles: readonly GuildRole[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of roles) if (!r.managed && !m.has(norm(r.name))) m.set(norm(r.name), r.id);
  return m;
}

/** Leader-Rolle einer Fraktion auf dem Fraktions-Discord: „<Name> Leader“, „Leader <Name>“, „<Name> | Leader“ */
export const factionLeaderRoleNames = (name: string): string[] => [`${name} Leader`, `Leader ${name}`, `${name} | Leader`];

/** Namen der Rollen, die der Bot in diesem Discord verwaltet (nur vorhandene zählen) */
export function managedRoleNames(kind: GuildKind, factions: readonly FactionInfo[], ranks: readonly RankInfo[] = BUILTIN_RANKS): string[] {
  const team = [...Object.values(RANK_ROLE_NAMES), ...ranks.map((r) => r.name), ...Object.values(EXTRA_ROLE_NAMES), TEAM_ROLE_NAME];
  if (kind === 'main') return [...team, LEADER_ROLE_NAME, HONORARY_ROLE_NAME, ALPHA_ROLE_NAME];
  if (kind === 'team') return team;
  // Fraktions-Discord: auch die dort vorhandenen Teamränge (z. B. Projektleiter, Superadministrator, Fraktionsverwaltung)
  return [...team, LEADER_ROLE_NAME, STATE_GROUP_ROLE, BAD_GROUP_ROLE, ...factions.flatMap((f) => [f.name, ...factionLeaderRoleNames(f.name)])];
}

/** Gewünschte Rollen (Namen) eines verknüpften Accounts in diesem Discord */
export function desiredRoleNames(kind: GuildKind, a: AccountState, factions: readonly FactionInfo[], index: Map<string, string>, ranks: readonly RankInfo[] = BUILTIN_RANKS): string[] {
  const out: string[] = [];
  if (kind === 'main' || kind === 'team') {
    const rank = rankNameOf(a, ranks);
    if (rank) out.push(rank);
    if (a.adminLevel >= 1) out.push(TEAM_ROLE_NAME);
    for (const r of a.extraRoles) if (EXTRA_ROLE_NAMES[r]) out.push(EXTRA_ROLE_NAMES[r]!);
    if (kind === 'main') {
      if (isLeader(a)) out.push(LEADER_ROLE_NAME);
      if (a.wasTeam && !isTeam(a)) out.push(HONORARY_ROLE_NAME);
      if (a.alphaTester) out.push(ALPHA_ROLE_NAME);
    }
    return out;
  }
  // Teamränge nur, soweit es sie auf dem Fraktions-Discord gibt (dort nur die Leitung) – fehlende sind kein Fehler
  const team = [rankNameOf(a, ranks), ...[...a.extraRoles].map((r) => EXTRA_ROLE_NAMES[r])].filter((n): n is string => Boolean(n) && index.has(norm(n!)));
  out.push(...team);
  const byId = new Map(factions.map((f) => [f.id, f]));
  for (const m of a.factions) {
    const f = byId.get(m.id);
    if (!f || f.archived) continue;
    out.push(f.name);
    const group = factionGroupRole(f.id);
    if (group) out.push(group);
    if (m.rank >= LEADER_RANK) {
      // eigene Leader-Rolle der Fraktion, sonst die allgemeine „Leader“-Rolle
      const own = factionLeaderRoleNames(f.name).find((n) => index.has(norm(n)));
      out.push(own ?? LEADER_ROLE_NAME);
    }
  }
  return out;
}

/** Darf/soll der Account in diesem Discord sein? (main: immer – dort wird nie gekickt) */
export function entitled(kind: GuildKind, a: AccountState, opts: SyncOptions): 'member' | 'exempt' | 'none' {
  if (kind === 'main') return 'member';
  if (kind === 'team') return isTeam(a) ? 'member' : 'none';
  if (inFaction(a)) return 'member';
  return a.extraRoles.has('frakver') || a.adminLevel >= opts.exemptAdminLevel ? 'exempt' : 'none';
}

export interface RoleChange {
  userId: string;
  accountId: number;
  add: { id: string; name: string }[];
  remove: { id: string; name: string }[];
}

export interface GuildPlan {
  kind: GuildKind;
  changes: RoleChange[];
  kicks: { userId: string; accountId: number; reason: string }[];
  invites: { discordId: string; accountId: number }[];
  /** Mitglieder, die gerade eine Team-Rolle tragen (für die Ehrenmitglied-Historie) */
  seenTeam: number[];
  /** fehlende Rollen (Name), die gebraucht würden */
  missingRoles: string[];
  /** nicht verknüpfte Mitglieder (werden nicht angefasst) */
  unlinked: number;
}

/**
 * Plan für einen Discord. `accounts` je Discord-ID zusammengefasst. Der Bot selbst, andere Bots und der Eigentümer des
 * Discords (ownerId) werden nie geändert oder gekickt.
 */
export function planGuild(
  kind: GuildKind,
  roles: readonly GuildRole[],
  members: readonly GuildMember[],
  accounts: ReadonlyMap<string, AccountState>,
  factions: readonly FactionInfo[],
  opts: SyncOptions & { ownerId?: string; botId?: string },
): GuildPlan {
  const index = roleIndex(roles);
  const nameOf = new Map(roles.map((r) => [r.id, r.name]));
  const ranks = opts.ranks ?? BUILTIN_RANKS;
  const managed = new Set(managedRoleNames(kind, factions, ranks).map(norm).filter((n) => index.has(n)).map((n) => index.get(n)!));
  const teamRoleIds = new Set([...Object.values(RANK_ROLE_NAMES), ...ranks.filter((r) => !r.archived).map((r) => r.name), TEAM_ROLE_NAME].map(norm).filter((n) => index.has(n)).map((n) => index.get(n)!));
  const plan: GuildPlan = { kind, changes: [], kicks: [], invites: [], seenTeam: [], missingRoles: [], unlinked: 0 };
  const missing = new Set<string>();
  const present = new Set<string>();

  for (const m of members) {
    if (m.bot || m.userId === opts.ownerId || m.userId === opts.botId) continue;
    present.add(m.userId);
    const a = accounts.get(m.userId);
    if (!a) {
      plan.unlinked++;
      continue;
    }
    if (kind === 'main' && m.roles.some((r) => teamRoleIds.has(r))) plan.seenTeam.push(a.accountId);
    const ent = entitled(kind, a, opts);
    if (ent === 'none') {
      plan.kicks.push({ userId: m.userId, accountId: a.accountId, reason: kind === 'team' ? 'kein Teammitglied mehr' : 'in keiner Fraktion mehr' });
      continue;
    }
    // Wer gerade eine Team-Rolle trägt, gilt als „war Team“ – auch für die Rolle Ehrenmitglied in diesem Durchlauf
    const state = kind === 'main' && !a.wasTeam && m.roles.some((r) => teamRoleIds.has(r)) ? { ...a, wasTeam: true } : a;
    const want = new Set<string>();
    for (const name of desiredRoleNames(kind, state, factions, index, ranks)) {
      const id = index.get(norm(name));
      if (id) want.add(id);
      else missing.add(name);
    }
    const have = new Set(m.roles);
    const add = [...want].filter((id) => !have.has(id)).map((id) => ({ id, name: nameOf.get(id) ?? id }));
    const remove = m.roles.filter((id) => managed.has(id) && !want.has(id)).map((id) => ({ id, name: nameOf.get(id) ?? id }));
    if (add.length || remove.length) plan.changes.push({ userId: m.userId, accountId: a.accountId, add, remove });
  }

  if (kind !== 'main') {
    for (const a of accounts.values()) {
      if (present.has(a.discordId) || a.discordId === opts.ownerId) continue;
      if (entitled(kind, a, opts) === 'member') plan.invites.push({ discordId: a.discordId, accountId: a.accountId });
    }
  }
  plan.missingRoles = [...missing].sort();
  return plan;
}

/**
 * Sicherung gegen Massen-Kicks (z. B. leere Datenbankabfrage, falsch konfigurierter Discord): mehr als
 * max(3, 25 % der verknüpften Mitglieder) Kicks in einem Durchlauf → keine Kicks, nur Warnung.
 */
export function kicksAllowed(plan: GuildPlan, linkedMembers: number): boolean {
  return plan.kicks.length <= Math.max(3, Math.floor(linkedMembers * 0.25));
}

/** Sicherung gegen massenhaften Rollen-Entzug: mehr als max(5, 25 % der verknüpften Mitglieder) verlieren Rollen → nichts entziehen */
export function removalsAllowed(plan: GuildPlan, linkedMembers: number): boolean {
  return plan.changes.filter((c) => c.remove.length > 0).length <= Math.max(5, Math.floor(linkedMembers * 0.25));
}

/** Kurzer, stabiler Text des Plans (für den Probelauf: Log nur, wenn sich etwas geändert hat) */
export function describePlan(p: GuildPlan): string[] {
  const lines: string[] = [];
  for (const c of p.changes) {
    const parts = [...c.add.map((r) => `+${r.name}`), ...c.remove.map((r) => `-${r.name}`)];
    lines.push(`Account ${c.accountId} (Discord ${c.userId}): ${parts.join(' ')}`);
  }
  for (const k of p.kicks) lines.push(`Kick Account ${k.accountId} (Discord ${k.userId}): ${k.reason}`);
  for (const i of p.invites) lines.push(`Einladung Account ${i.accountId} (Discord ${i.discordId})`);
  if (p.missingRoles.length) lines.push(`Fehlende Rollen: ${p.missingRoles.join(', ')}`);
  return lines;
}
