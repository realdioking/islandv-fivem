import type { Character } from '../character/character';
import type { IvPlayer } from '../core/player';
import { loadConfig } from '../core/config';
import { can } from '../core/rights';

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

/* ---------- CMDS (14.12.2026): Beschreibung und Zugangsbedingung je Befehl ---------- */

/** Gruppen der Befehlsliste (/befehle) in Anzeigereihenfolge */
export const COMMAND_GROUPS = ['Allgemein', 'Firma & Jobs', 'Fraktion', 'Events', 'Team', 'Testserver'] as const;
export type CommandGroup = (typeof COMMAND_GROUPS)[number];
export type CommandCondition = (p: IvPlayer, c: Character) => boolean;

/** Unterbefehl, der nur in der Liste erscheint (Ausführung prüft der Handler selbst) */
export interface CommandVariant {
  usage: string;
  desc: string;
  /** mindestens eines dieser Rechte (core/rights `can`) */
  right?: string | readonly string[];
  allow?: CommandCondition;
}

/**
 * Deklarative Zugangsbedingung eines Befehls. `canUse` wertet sie aus – sowohl vor der Ausführung (chat.ts) als auch
 * für die Befehlsliste /befehle; es gibt keine zweite Rechte-Kopie. Die Bedingung ist eine NOTWENDIGE Bedingung:
 * Handler dürfen danach weiter prüfen (z. B. Admindienst, Dienst, Ziel, Ort), aber nichts erlauben, was hier verboten ist.
 */
export interface CommandMeta {
  group: CommandGroup;
  /** Syntax inkl. Befehlsname, z. B. „/heal <Vorname> <Nachname>“ (Standard: nur der Name) */
  usage?: string;
  /** Kurzbeschreibung; ohne Angabe der Text nach „–“ aus dem Label des ersten Rechts */
  desc?: string;
  /** mindestens eines dieser Rechte (Rang laut Rechte-Panel oder Zusatzrolle) */
  right?: string | readonly string[];
  /** zusätzliche Bedingung (UND), z. B. Fraktion und Rang */
  allow?: CommandCondition;
  /** nur auf dem Testserver (Convar islandv_testserver) */
  testServerOnly?: boolean;
  /** bewusst nicht in /befehle (Test-/Debugbefehle des Bestands); die Ausführung bleibt unverändert */
  hidden?: boolean;
  /** Meldung bei fehlender Berechtigung (wie bisher im Handler); ohne Angabe wird – wie bei unbekannten Befehlen – geschwiegen */
  denied?: string | readonly [title: string, text: string];
  /** zusätzliche Listeneinträge für Unterbefehle mit eigenen Rechten */
  variants?: readonly CommandVariant[];
}

const commands = new Map<string, CommandHandler>();
const metas = new Map<string, CommandMeta>();

export function command(name: string, handler: CommandHandler, meta?: CommandMeta): void {
  const key = name.toLowerCase();
  if (commands.has(key)) throw new Error(`Befehl ${key} ist bereits registriert`);
  commands.set(key, handler);
  if (meta) describeCommand(key, meta);
}

/** Beschreibung/Bedingung eines Befehls hinterlegen (auch vor dessen Registrierung möglich). Doppelt = Programmierfehler. */
export function describeCommand(name: string, meta: CommandMeta): void {
  const key = name.toLowerCase();
  if (metas.has(key)) throw new Error(`Befehl ${key} ist bereits beschrieben`);
  metas.set(key, meta);
}
export function commandMeta(name: string): CommandMeta | undefined {
  return metas.get(name.toLowerCase());
}

const anyRight = (p: IvPlayer, right: string | readonly string[] | undefined): boolean =>
  right === undefined || (typeof right === 'string' ? can(p, right) : right.some((r) => can(p, r)));

/**
 * Darf der Spieler den Befehl ausführen? Einzige Prüfstelle für Ausführung (chat.ts handleChat) und Befehlsliste.
 * Befehle ohne Beschreibung gelten als frei (Bestand: Spielerbefehle ohne Rechteprüfung).
 */
export function canUse(p: IvPlayer, c: Character, name: string): boolean {
  const m = metas.get(name.toLowerCase());
  if (!m) return true;
  if (m.testServerOnly && !loadConfig().testServer) return false;
  if (!anyRight(p, m.right)) return false;
  return !m.allow || m.allow(p, c);
}
/** Unterbefehl für die Liste sichtbar? (Befehl selbst muss erlaubt sein) */
export function canSeeVariant(p: IvPlayer, c: Character, v: CommandVariant): boolean {
  return anyRight(p, v.right) && (!v.allow || v.allow(p, c));
}
/** Meldung bei verweigertem Befehl: [Titel, Text] oder undefined (schweigen) */
export function deniedNotice(name: string): readonly [string, string] | undefined {
  const d = metas.get(name.toLowerCase())?.denied;
  return d === undefined ? undefined : typeof d === 'string' ? ['Fehler', d] : d;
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
