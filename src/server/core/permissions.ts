import type { IvPlayer } from './player';
import { rankIdFor } from './admin-ladder';

/**
 * Objects/Account.cs – getAdminLevel / isTeamVer / isFrakVer.
 * Der Bestand las die Rechte aus SharedData (clientseitig sichtbar). Hier ist die serverseitige
 * Kopie (player.data) maßgeblich; der State Bag wird nur zur Anzeige im Client mitgeführt,
 * damit ein manipulierter Client sich keine Rechte geben kann.
 */
export function adminLevel(p: IvPlayer | null | undefined): number {
  if (!p) return 0;
  return Number(p.data.get('adminlevel')) || 0;
}
export function setAdminLevel(p: IvPlayer, level: number): void {
  p.data.set('adminlevel', level);
  p.setShared('adminRank', level);
}
/**
 * ADMINLEITER 17.12.2026: Rang-ID des Spielers (eigener Rang oder Grundrang seines Levels; 0 = kein Rang).
 * `adminLevel` bleibt die Vergleichsstufe für feste Abfragen; Rechte prüfen über die Rang-ID (core/admin-ladder.ts).
 */
export function adminRankId(p: IvPlayer | null | undefined): number {
  if (!p) return 0;
  return rankIdFor(adminLevel(p), Number(p.data.get('adminRankId')) || null);
}

/** isTeamVer: "teamVer" == 1 (seit OPEN-08 beim Login aus `account.teamver` geladen). */
export function isTeamVer(p: IvPlayer | null | undefined): boolean {
  return !!p && p.data.get('teamVer') === 1;
}
export function setTeamVer(p: IvPlayer, state: 0 | 1): void {
  p.data.set('teamVer', state);
  p.setShared('teamVer', state);
}
export function isFrakVer(p: IvPlayer | null | undefined): boolean {
  return !!p && p.data.get('frakVer') === 1;
}
export function setFrakVer(p: IvPlayer, state: 0 | 1): void {
  p.data.set('frakVer', state);
  p.setShared('frakVer', state);
}

/** ADMINRANG 17.12.2026: Namen der Grundränge aus `admin_rank` (umbenennbar, admin/ranks.ts) */
let builtinNames: ReadonlyMap<number, string> = new Map();
export function setBuiltinRankNames(names: ReadonlyMap<number, string>): void {
  builtinNames = names;
}

/** /sa – GetAdminLevelName (Grundrang der Stufe; eigene Ränge: admin/ranks.ts adminRankName) */
export function adminLevelName(lv: number): string {
  const custom = builtinNames.get(lv);
  if (custom) return custom;
  switch (lv) {
    case 1: return 'Gamedesigner';
    case 2: return 'Einreisebeamter';
    case 3: return 'Supporter';
    case 4: return 'Moderator';
    case 5: return 'Administrator';
    case 6: return 'Superadministrator';
    case 7: return 'Manager';
    case 8: return 'Projektleiter';
    default: return 'Spieler';
  }
}
