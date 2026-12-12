import { createLogger } from './logger';
import type { Queryable } from './db';
import { adminLevel, isFrakVer, isTeamVer } from './permissions';
import type { IvPlayer } from './player';

/**
 * Phase 1c – Benannte Admin-Rechte mit Häkchen je Adminrang (Betreiberwunsch 12.12.2026).
 *
 * Jede Stelle, die früher `adminLevel(p) < N` prüfte, fragt jetzt `can(p, 'recht')`. Der Standard jedes Rechts
 * entspricht exakt der bisherigen Prüfung – ohne Eintrag in `admin_rank_rights` ändert sich also nichts.
 * Der Projektleiter (Rang 8) setzt im Rechte-Panel Häkchen je Rang 1–7; Rang 8 hat immer alle Rechte
 * (niemand kann sich aussperren).
 *
 * Zusatzrollen werden unabhängig vom Rang vergeben und schalten die Rechte frei, die sie nennen:
 * Teamverwaltung und Fraktionsverwaltung (bestehende Spalten `account.teamver/frakver`), Eventverwaltung und
 * Gamedesign (neu, Tabelle `account_roles`).
 */
const log = createLogger('rights');

export const MAX_RANK = 8;
export const ROLES = {
  teamver: 'Teamverwaltung',
  frakver: 'Fraktionsverwaltung',
  eventver: 'Eventverwaltung',
  gamedesign: 'Gamedesign',
} as const;
export type Role = keyof typeof ROLES;
export const isRole = (r: string): r is Role => Object.prototype.hasOwnProperty.call(ROLES, r);

export interface RightDef {
  key: string;
  label: string;
  category: string;
  /** Standard: ab diesem Rang erlaubt (bisherige Prüfung `adminLevel(p) >= minRank`) */
  minRank: number;
  /** Abweichender Standard für Sonderfälle (z. B. „nur Rang 7 und 8“) – hat Vorrang vor minRank */
  defaultRanks?: readonly number[];
  /** Zusatzrollen, die dieses Recht unabhängig vom Rang geben */
  roles?: readonly Role[];
}

const defs = new Map<string, RightDef>();
/** rank → key → erlaubt (nur abweichende Einträge aus der DB) */
const matrix = new Map<number, Map<string, boolean>>();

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

export function defaultAllowed(def: RightDef, rank: number): boolean {
  if (rank >= MAX_RANK) return true;
  if (rank <= 0) return false;
  return def.defaultRanks ? def.defaultRanks.includes(rank) : rank >= def.minRank;
}

/** Darf ein Rang das Recht (Häkchen aus der DB, sonst Standard)? */
export function rankAllowed(key: string, rank: number): boolean {
  const def = defs.get(key);
  if (!def) {
    log.warn(`Unbekanntes Recht abgefragt: ${key}`);
    return rank >= MAX_RANK;
  }
  if (rank >= MAX_RANK) return true;
  if (rank <= 0) return false;
  return matrix.get(rank)?.get(key) ?? defaultAllowed(def, rank);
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
  if (rankAllowed(key, adminLevel(p))) return true;
  const roles = defs.get(key)?.roles;
  return !!roles && roles.some((r) => hasRole(p, r));
}

/* ---------- Datenbank ---------- */

export async function loadRankRights(q: Queryable): Promise<void> {
  const rows = await q.query<{ rank: number; right_key: string; allowed: number }>('SELECT `rank`, `right_key`, `allowed` FROM `admin_rank_rights`');
  matrix.clear();
  for (const r of rows) {
    const rank = Number(r.rank);
    if (!matrix.has(rank)) matrix.set(rank, new Map());
    matrix.get(rank)!.set(String(r.right_key), Number(r.allowed) === 1);
  }
  log.info(`Rechte geladen (${defs.size} Rechte, ${rows.length} abweichende Häkchen)`);
}

/** Häkchen setzen; entspricht es dem Standard, wird der Eintrag entfernt (Tabelle enthält nur Abweichungen) */
export async function setRankRight(q: Queryable, rank: number, key: string, allowed: boolean): Promise<void> {
  const def = defs.get(key);
  if (!def) throw new Error(`Unbekanntes Recht ${key}`);
  if (rank < 1 || rank >= MAX_RANK) throw new Error(`Rang ${rank} ist nicht einstellbar`);
  if (allowed === defaultAllowed(def, rank)) {
    await q.execute('DELETE FROM `admin_rank_rights` WHERE `rank` = ? AND `right_key` = ?', [rank, key]);
    matrix.get(rank)?.delete(key);
  } else {
    await q.execute('INSERT INTO `admin_rank_rights` (`rank`, `right_key`, `allowed`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `allowed` = VALUES(`allowed`)', [rank, key, allowed ? 1 : 0]);
    if (!matrix.has(rank)) matrix.set(rank, new Map());
    matrix.get(rank)!.set(key, allowed);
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
  matrix.clear();
}
