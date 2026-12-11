import type { IvPlayer } from './player';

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

/** isTeamVer: SharedData "teamVer" == 1 (Bestand lädt den Wert beim Login nicht – siehe KNOWN_ISSUES OPEN-08). */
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

/** /sa – GetAdminLevelName */
export function adminLevelName(lv: number): string {
  switch (lv) {
    case 1: return 'Gamedesign';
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
