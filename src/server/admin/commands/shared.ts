import { characters, type Character } from '../../character/character';
import { adminLevel } from '../../core/permissions';

/** Gemeinsame Bausteine der Teambefehle. */
export const ADMIN_ISLAND = { x: -151.16011, y: -971.0538, z: 254.13017 };
/** PedHash.Rhesus */
export const PED_RHESUS = 3268439891;

/** Farbnamen, die /announce am Textende als Farbe erkennt */
export const ANNOUNCE_COLOR_NAMES = ['red', 'blue', 'cyan', 'green', 'yellow', 'orange', 'purple'] as const;

/**
 * /announce <nachricht> [farbe] (Betreiberwunsch 12.12.2026, Bestand: /announce <farbe> <nachricht>):
 * Standard rot; ist das letzte Wort ein Farbname, gilt diese Farbe und das Wort gehört nicht zum Text.
 */
export function parseAnnounce(words: string[]): { text: string; colorName: string } {
  const last = (words[words.length - 1] ?? '').toLowerCase();
  if (words.length >= 2 && (ANNOUNCE_COLOR_NAMES as readonly string[]).includes(last)) {
    return { text: words.slice(0, -1).join(' ').trim(), colorName: last };
  }
  return { text: words.join(' ').trim(), colorName: 'red' };
}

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
