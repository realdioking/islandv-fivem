import { characters, type Character } from '../../character/character';
import { adminLevel } from '../../core/permissions';

/** Gemeinsame Bausteine der Teambefehle. */
export const ADMIN_ISLAND = { x: -151.16011, y: -971.0538, z: 254.13017 };
/** PedHash.Rhesus */
export const PED_RHESUS = 3268439891;

/** GetAnnounceColor */
export function announceColor(color: string): string {
  switch (color.toLowerCase()) {
    case 'red': return '#773f3f';
    case 'blue': return '#2f6fcc';
    case 'cyan': return '#2fc4cc';
    case 'green': return '#2fcc7a';
    case 'yellow': return '#ccaa2f';
    case 'orange': return '#cc6a2f';
    case 'purple': return '#7a2fcc';
    default: return '#773f3f';
  }
}

/**
 * Empfänger für Team-/Admin-Chat und Kick/Bann-Meldungen.
 * Bestand prüfte versehentlich das Level des Absenders statt des Empfängers, wodurch jeder Spieler mit
 * toggleChat (Standard: an) die Nachrichten sah – siehe KNOWN_ISSUES SEC-20.
 */
export function teamRecipients(minLevel: number): Character[] {
  return [...characters.values()].filter((c) => c.toggleChat && adminLevel(c.player) >= minLevel);
}
