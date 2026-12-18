import { createLogger } from './logger';
import type { Queryable } from './db';
import { adminRankId, isFrakVer, isTeamVer } from './permissions';
import { isLadderRank, OWNER_ID, ownerPos, stageOf, TEAM_THRESHOLD_ID } from './admin-ladder';
import type { IvPlayer } from './player';

/**
 * Phase 1c – Benannte Admin-Rechte (Betreiberwunsch 12.12.2026).
 *
 * Jede Stelle, die früher `adminLevel(p) < N` prüfte, fragt jetzt `can(p, 'recht')`. Der Standard jedes Rechts
 * entspricht exakt der bisherigen Prüfung – ohne Eintrag ändert sich also nichts.
 *
 * RIGHTS (Welle 4, 14.12.2026, Betreiberwunsch „Wenn ein gewisser Adminrang es kann, können es automatisch alle höheren
 * Adminränge“): statt Häkchen je Rang gibt es je Recht einen **Mindestrang**. Das Recht gilt für jeden Rang ≥ Mindestrang
 * (Vererbung nach oben). Mindestrang 8 = „niemand“ (außer dem Projektleiter). Gespeichert in `admin_right_min_rank`
 * (nur Abweichungen vom Standard, V085); die alte Häkchen-Tabelle `admin_rank_rights` bleibt als Sicherung unverändert
 * stehen und wird nicht mehr gelesen. Rang 8 hat weiterhin immer alle Rechte (niemand kann sich aussperren).
 *
 * Zusatzrollen werden unabhängig vom Rang vergeben und schalten die Rechte frei, die sie nennen:
 * Teamverwaltung und Fraktionsverwaltung (bestehende Spalten `account.teamver/frakver`), Eventverwaltung und
 * Gamedesign (Tabelle `account_roles`) – unverändert (ADR-021).
 */
const log = createLogger('rights');

export const MAX_RANK = 8;
export const ROLES = {
  teamver: 'Teamverwaltung',
  frakver: 'Fraktionsverwaltung',
  eventver: 'Eventverwaltung',
  gamedesign: 'Gamedesign',
  /** STREAMROLE 18.12.2026 (Betreiberwunsch): Zusatzrolle ohne eigene Spielrechte – Kennzeichnung + Discord-Rolle */
  streamver: 'Streamingverwaltung',
} as const;
export type Role = keyof typeof ROLES;
export const isRole = (r: string): r is Role => Object.prototype.hasOwnProperty.call(ROLES, r);

export interface RightDef {
  key: string;
  label: string;
  category: string;
  /** Standard: ab diesem Rang erlaubt (bisherige Prüfung `adminLevel(p) >= minRank`) */
  minRank: number;
  /**
   * Abweichender Standard für Sonderfälle (z. B. „nur Rang 7 und 8“). RIGHTS 14.12.2026: Im Mindestrang-Modell zählt
   * davon nur der niedrigste Rang (alle höheren erben); der Bestand nutzt nur `[7]` (= Mindestrang 7, unverändert).
   */
  defaultRanks?: readonly number[];
  /** Zusatzrollen, die dieses Recht unabhängig vom Rang geben */
  roles?: readonly Role[];
}

const defs = new Map<string, RightDef>();
/** RIGHTS: key → eingestellter Mindestrang (nur Abweichungen vom Standard, aus `admin_right_min_rank`) */
const minRanks = new Map<string, number>();
/** Mindestrang „niemand“ – nur der Projektleiter (Rang 8, hat immer alle Rechte) */
export const NOBODY_RANK = MAX_RANK;

/** Recht anmelden (beim Laden des Moduls). Gleicher Schlüssel mit anderem Standard ist ein Programmierfehler. */
export function defineRight(def: RightDef): string {
  const old = defs.get(def.key);
  if (old && (old.minRank !== def.minRank || String(old.defaultRanks) !== String(def.defaultRanks))) throw new Error(`Recht ${def.key} doppelt mit anderem Standard`);
  defs.set(def.key, old ? { ...old, roles: [...new Set([...(old.roles ?? []), ...(def.roles ?? [])])] } : def);
  return def.key;
}

/** Mehrere Rechte einer Kategorie anmelden; liefert die Schlüssel als Objekt */
export function defineRights<K extends string>(category: string, list: Record<K, Omit<RightDef, 'key' | 'category'> & { key?: string }>): Record<K, string> {
  const out = {} as Record<K, string>;
  for (const [name, d] of Object.entries(list) as [K, Omit<RightDef, 'key' | 'category'> & { key?: string }][]) out[name] = defineRight({ ...d, key: d.key ?? `${category.toLowerCase()}.${name}`, category });
  return out;
}

export function rightDef(key: string): RightDef | undefined {
  return defs.get(key);
}
export function allRights(): RightDef[] {
  return [...defs.values()].sort((a, b) => a.category.localeCompare(b.category) || a.label.localeCompare(b.label));
}

/** RIGHTS: Standard-Mindestrang eines Rechts (bisherige Schwelle; bei `defaultRanks` deren niedrigster Rang) */
export function defaultMinRank(def: RightDef): number {
  const r = def.defaultRanks && def.defaultRanks.length > 0 ? Math.min(...def.defaultRanks) : def.minRank;
  return Math.min(MAX_RANK, Math.max(1, r));
}

/** RIGHTS: wirksamer Mindestrang (Einstellung aus dem Rechte-Panel, sonst Standard); unbekanntes Recht → nur Rang 8 */
export function minRankOf(key: string): number {
  const def = defs.get(key);
  if (!def) return MAX_RANK;
  return minRanks.get(key) ?? defaultMinRank(def);
}

/**
 * ADMINLEITER 17.12.2026: Ränge und Mindestränge sind Rang-IDs; verglichen wird ihre Stufe in der Leiter
 * (core/admin-ladder.ts). Mindestrang 1 = „alle Teamränge“ (+ Zusatzrolle Gamedesigner, siehe can).
 */
const stageAllowed = (rankId: number, minRankId: number): boolean => {
  if (rankId <= 0 || !isLadderRank(rankId)) return false;
  if (rankId === OWNER_ID || stageOf(rankId) >= ownerPos()) return true;
  return stageOf(rankId) >= stageOf(minRankId);
};

export function defaultAllowed(def: RightDef, rank: number): boolean {
  return stageAllowed(rank, defaultMinRank(def));
}

/** Darf ein Rang (ID) das Recht? Stufe ≥ Stufe des Mindestrangs (höhere erben), Projektleiter immer, kein Rang nie */
export function rankAllowed(key: string, rank: number): boolean {
  const def = defs.get(key);
  if (!def) {
    log.warn(`Unbekanntes Recht abgefragt: ${key}`);
    return rank === OWNER_ID;
  }
  return stageAllowed(rank, minRankOf(key));
}

/** Zusatzrollen eines Spielers (beim Login geladen) */
export function rolesOf(p: IvPlayer): Role[] {
  const out: Role[] = [];
  if (isTeamVer(p)) out.push('teamver');
  if (isFrakVer(p)) out.push('frakver');
  const extra = p.data.get('roles');
  if (Array.isArray(extra)) for (const r of extra) if (isRole(String(r)) && !out.includes(r as Role)) out.push(r as Role);
  return out;
}
export function hasRole(p: IvPlayer | null | undefined, role: Role): boolean {
  return !!p && rolesOf(p).includes(role);
}

/** Zentrale Prüfung: Rang laut Häkchen oder eine Zusatzrolle, die das Recht gibt */
export function can(p: IvPlayer | null | undefined, key: string): boolean {
  if (!p) return false;
  return canSubject({ rankId: adminRankId(p), roles: rolesOf(p) }, key);
}

/** ACP 17.12.2026: Rang und Zusatzrollen ohne Spielerobjekt (z. B. Account aus der DB für das Web-ACP) */
export interface RightsSubject {
  rankId: number;
  roles: readonly Role[];
}
/** Gleiche Regeln wie can(): Rang laut Mindestrang, eine Zusatzrolle des Rechts, Gamedesigner bei „ab Team“ */
export function canSubject(s: RightsSubject, key: string): boolean {
  if (rankAllowed(key, s.rankId)) return true;
  const roles = defs.get(key)?.roles;
  if (roles && roles.some((r) => s.roles.includes(r))) return true;
  // ADMINLEITER: Gamedesigner (Zusatzrolle, bisher Adminrang 1) hat alle Rechte „ab Team“ wie zuvor
  return defs.has(key) && minRankOf(key) === TEAM_THRESHOLD_ID && s.roles.includes('gamedesign');
}

/* ---------- Datenbank ---------- */

/**
 * RIGHTS: Mindestränge laden (Name bleibt `loadRankRights`, damit der Ladeschritt in modules.ts unverändert bleibt).
 * Liest nur `admin_right_min_rank`; die alte Häkchen-Tabelle `admin_rank_rights` ist seit V085 nur noch Sicherung.
 */
export async function loadRankRights(q: Queryable): Promise<void> {
  const rows = await q.query<{ right_key: string; min_rank: number }>('SELECT `right_key`, `min_rank` FROM `admin_right_min_rank`');
  minRanks.clear();
  for (const r of rows) {
    const rank = Number(r.min_rank);
    if (Number.isInteger(rank) && (rank === TEAM_THRESHOLD_ID || isLadderRank(rank))) minRanks.set(String(r.right_key), rank); // Rang-ID (ADMINLEITER)
    else log.warn(`Ungültiger Mindestrang ${String(r.min_rank)} für ${String(r.right_key)} ignoriert`);
  }
  log.info(`Rechte geladen (${defs.size} Rechte, ${minRanks.size} abweichende Mindestränge)`);
}

/**
 * RIGHTS: Mindestrang eines Rechts setzen (1–7, 8 = niemand außer dem Projektleiter). Entspricht er dem Standard, wird
 * der Eintrag entfernt (Tabelle enthält nur Abweichungen). Cache und DB werden zusammen geändert → wirkt sofort.
 * Ersetzt das frühere `setRankRight` (Häkchen je Rang), das im Mindestrang-Modell keine Entsprechung mehr hat.
 */
export async function setMinRank(q: Queryable, key: string, minRank: number, changedBy: number | null = null): Promise<void> {
  const def = defs.get(key);
  if (!def) throw new Error(`Unbekanntes Recht ${key}`);
  if (!Number.isInteger(minRank) || (minRank !== TEAM_THRESHOLD_ID && !isLadderRank(minRank))) throw new Error(`Mindestrang ${minRank} ist ungültig`);
  if (minRank === defaultMinRank(def)) {
    await q.execute('DELETE FROM `admin_right_min_rank` WHERE `right_key` = ?', [key]);
    minRanks.delete(key);
  } else {
    await q.execute(
      'INSERT INTO `admin_right_min_rank` (`right_key`, `min_rank`, `changed_by`) VALUES (?, ?, ?) ' +
        'ON DUPLICATE KEY UPDATE `min_rank` = VALUES(`min_rank`), `changed_by` = VALUES(`changed_by`), `changed_at` = CURRENT_TIMESTAMP',
      [key, minRank, changedBy],
    );
    minRanks.set(key, minRank);
  }
}

/** Neue Zusatzrollen (Eventverwaltung, Gamedesign) beim Login laden */
export async function loadRoles(q: Queryable, p: IvPlayer): Promise<void> {
  if (p.accountId === null) return;
  const rows = await q.query<{ role: string }>('SELECT `role` FROM `account_roles` WHERE `account_id` = ?', [p.accountId]);
  p.data.set('roles', rows.map((r) => String(r.role)).filter(isRole));
}

/** Für Tests */
export function resetRights(): void {
  minRanks.clear();
}
