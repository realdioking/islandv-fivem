import { players, type IvPlayer } from '../core/player';
import { characterOf, characters, type Character } from './character';

/**
 * Suche nach Online-Spielern – ein Ort für alle Befehle und Events.
 * Vergleiche ohne Groß-/Kleinschreibung wie im Bestand (ToLower bzw. OrdinalIgnoreCase).
 */
const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Online-Charakter per Vor- und Nachname. */
export function findCharacterByName(firstname: string, lastname: string): Character | undefined {
  for (const c of characters.values()) if (eq(c.firstname, firstname) && eq(c.lastname, lastname)) return c;
  return undefined;
}

/** Online-Charakter per Accountname (RAGE: player.Name). */
export function findCharacterByAccountName(accountName: string): Character | undefined {
  for (const c of characters.values()) if (eq(c.player.accountName ?? '', accountName)) return c;
  return undefined;
}

/** Accountmodus (ein Wort) oder Namensmodus (Vor- und Nachname). */
export function findCharacter(accountMode: boolean, first: string, last = ''): Character | undefined {
  return accountMode ? findCharacterByAccountName(first) : findCharacterByName(first, last);
}

/**
 * Spieler per Accountname oder RP-Name. Im Accountmodus auch ohne geladenen Charakter
 * (Muster aus /sa, /settv, /setfv).
 */
export function findPlayer(accountMode: boolean, accountName: string, firstname: string, lastname: string): IvPlayer | undefined {
  for (const p of players.all()) {
    if (accountMode) {
      if (eq(p.accountName ?? '', accountName)) return p;
    } else {
      const c = characterOf(p);
      if (c && eq(c.firstname, firstname) && eq(c.lastname, lastname)) return p;
    }
  }
  return undefined;
}

/* ---------- Anzeigenamen ---------- */

/** Character.getRoleplayName(player) – im aktiven Zivildienst der Tarnname. */
export function rpName(c: Character): string {
  if (c.civildutyActive && c.civildutyFirstName && c.civildutyLastName) return `${c.civildutyFirstName} ${c.civildutyLastName}`;
  return `${c.firstname} ${c.lastname}`;
}
/** "Vorname Nachname(Accountname)" – häufiges Logformat im Bestand */
export function rpLabel(c: Character): string {
  return `${rpName(c)}(${c.player.accountName ?? ''})`;
}
