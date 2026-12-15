import { characterOf } from '../character/character';
import { hooks } from '../core/hooks';
import { adminLevel } from '../core/permissions';
import { isConnected, players, type IvPlayer } from '../core/player';

/**
 * ADMINTAG (15.12.2026, Betreibermeldung „im Admindienst soll über dem Spieler Name und Leben stehen“):
 * Port der Admin-Nametags aus IslandV-Client/module/player/index.js (render-Handler, Zeilen 432–499).
 *
 * Bestand: Im Admindienst (player.aduty) oder mit eingeblendeten Namen (player.aShowName, F7/Admindienst ab Level 4)
 * zeichnete der Client über jedem anderen Spieler „Vorname Nachname (Spielername) [Charakter-ID]“ plus Lebens- und
 * Rüstungsbalken – nur für Spieler mit adminRank ≤ eigenem adminRank. Name und Charakter-ID las er aus SharedData.
 *
 * Port: Die Zuordnung Spieler → Name/Charakter-ID schickt der Server NUR an Admins, die die Namen gerade sehen dürfen
 * (Admindienst oder showName), bereits gefiltert nach Adminrang. Alle anderen bekommen eine leere Liste. Leben/Rüstung
 * liest der Client aus dem synchronisierten Ped (keine zusätzlichen Daten). Aktualisiert wird ereignisgesteuert:
 * beim Umschalten (Admindienst, F7) und wenn ein Charakter geladen wird bzw. ein Spieler geht – kein Intervall.
 */
export interface NametagEntry {
  /** Server-ID des Spielers */
  id: number;
  /** Vor- und Nachname des Charakters */
  name: string;
  /** Charakter-ID (Bestand: SharedData „charID“) */
  charId: number;
  /** ADMINTAG2 15.12.2026 (Betreiber): Accountname aus der DB statt FiveM-Name */
  account: string;
  /** ADMINTAG2: Fraktions-ID (0 = keine) */
  frac: number;
}

/** Client-Event mit der Liste (JSON, leeres Array = keine Nametags); in sendNametags wörtlich (Event-Abdeckungstest) */
export const NAMETAG_EVENT = 'iv:admintag:set';

/** Bestand: `player.aduty || player.aShowName` */
export function isNametagViewer(p: IvPlayer): boolean {
  const c = characterOf(p);
  return !!c && (c.aduty || c.showName);
}

/** Alle anderen Spieler mit geladenem Charakter, deren Adminrang den des Betrachters nicht übersteigt (Bestand) */
export function nametagEntries(viewer: IvPlayer, exclude?: IvPlayer): NametagEntry[] {
  const rank = adminLevel(viewer);
  const out: NametagEntry[] = [];
  for (const t of players.all()) {
    if (t === viewer || t === exclude || !isConnected(t)) continue;
    const c = characterOf(t);
    if (!c || !c.online) continue;
    if (adminLevel(t) > rank) continue;
    out.push({ id: t.id, name: c.fullName, charId: c.characterId, account: t.accountName ?? '', frac: c.fractionId || 0 });
  }
  return out;
}

/** Liste an einen Spieler schicken: Betrachter bekommen die Einträge, alle anderen eine leere Liste */
export function sendNametags(p: IvPlayer, exclude?: IvPlayer): void {
  if (!isConnected(p)) return;
  p.triggerEvent('iv:admintag:set', JSON.stringify(isNametagViewer(p) ? nametagEntries(p, exclude) : []));
}

/** Allen aktiven Betrachtern die aktuelle Liste schicken (Admins im Dienst sind wenige) */
export function refreshNametagViewers(exclude?: IvPlayer): void {
  for (const p of players.all()) {
    if (p !== exclude && isNametagViewer(p)) sendNametags(p, exclude);
  }
}

export function registerAdminNametags(): void {
  hooks.characterLoaded.add('admin-nametags', () => refreshNametagViewers());
  hooks.playerLeaving.add('admin-nametags', (p) => refreshNametagViewers(p));
  // ADMINTAG2: Fraktions-ID im Nametag aktuell halten (Einladen, Entlassen, Adminbefehle)
  hooks.fractionChanged.add('admin-nametags', () => refreshNametagViewers());
}
