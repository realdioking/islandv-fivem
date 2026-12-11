import type { Character } from '../character/character';
import type { IvPlayer } from '../core/player';
import { characters } from '../character/character';

/**
 * Befehlsregister für RemoteEvent/Chat/ChatEvent.cs → chat_send.
 * Der Bestand war eine einzige if/else-Kette über checkWord[0]; jeder Zweig ist hier ein Eintrag.
 * Unbekannte Befehle und normaler Text ohne Support-Chat werden – wie im Bestand – still ignoriert.
 */
export interface CommandContext {
  p: IvPlayer;
  c: Character;
  /** Originalnachricht */
  message: string;
  /** message.Split(" ") – Groß-/Kleinschreibung erhalten */
  words: string[];
  /** message.ToLower().Split(" ") */
  check: string[];
}
export type CommandHandler = (ctx: CommandContext) => void | Promise<void>;

const commands = new Map<string, CommandHandler>();

export function command(name: string, handler: CommandHandler): void {
  const key = name.toLowerCase();
  if (commands.has(key)) throw new Error(`Befehl ${key} ist bereits registriert`);
  commands.set(key, handler);
}
export function commandHandler(name: string): CommandHandler | undefined {
  return commands.get(name.toLowerCase());
}
export function registeredCommands(): string[] {
  return [...commands.keys()].sort();
}

/** Text ab Wortindex `from` wie im Bestand: jedes Wort + " " (endet mit Leerzeichen). */
export function joinFrom(words: readonly string[], from: number): string {
  let s = '';
  for (let i = from; i < words.length; i++) s += words[i] + ' ';
  return s;
}

/** Online-Charakter per Vor-/Nachname (Bestand: Vergleich in Kleinbuchstaben über Var.character). */
export function findOnline(firstname: string, lastname: string): Character | undefined {
  const f = firstname.toLowerCase();
  const l = lastname.toLowerCase();
  for (const c of characters.values()) {
    if (c.firstname.toLowerCase() === f && c.lastname.toLowerCase() === l) return c;
  }
  return undefined;
}

/** Character.getRoleplayName(player) – im aktiven Zivildienst der Tarnname. */
export function rpName(c: Character): string {
  if (c.civildutyActive && c.civildutyFirstName && c.civildutyLastName) return `${c.civildutyFirstName} ${c.civildutyLastName}`;
  return `${c.firstname} ${c.lastname}`;
}
/** "Vorname Nachname(Accountname)" – häufiges Logformat im Bestand */
export function rpLabel(c: Character): string {
  return `${rpName(c)}(${c.player.accountName ?? ''})`;
}

/** C# int.TryParse: nur ganze Zahlen (optional mit Vorzeichen). */
export function tryInt(s: string | undefined): number | null {
  if (s === undefined || !/^\s*[+-]?\d+\s*$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}
/** C# double.Parse(x.Replace(",", ".")) */
export function tryNum(s: string | undefined): number | null {
  if (s === undefined || s.trim() === '') return null;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
