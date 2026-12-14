/**
 * CMDSUI (14.12.2026) – gemeinsame Festwerte des /befehle-Fensters (Server chat/command-help.ts, Client
 * modules/command-help.ts, Oberfläche ui/src/components/window/CommandHelp.vue).
 */
export const COMMAND_HELP_WINDOW = 'CommandHelp';

/** Obergrenzen der Nutzlast (Server schneidet, Client verwirft größere Nachrichten) */
export const COMMAND_HELP_USAGE_MAX = 120;
export const COMMAND_HELP_DESC_MAX = 200;
export const COMMAND_HELP_SECTION_MAX = 80;
export const COMMAND_HELP_FILTER_MAX = 40;
export const COMMAND_HELP_ENTRIES_MAX = 600;
/** Gesamtlänge des JSON in Zeichen */
export const COMMAND_HELP_JSON_MAX = 60_000;

/** Dienst-Hinweis eines Eintrags: „im Dienst“ (Fraktion/Taxi) bzw. „im Admindienst“ */
export type CommandHelpDuty = 'dienst' | 'admindienst';

export interface CommandHelpEntry {
  /** Syntax, z. B. „/kick <Vorname> <Nachname> <Grund>“ */
  u: string;
  /** Beschreibung */
  d: string;
  duty?: CommandHelpDuty;
}
export interface CommandHelpSection {
  /** Gruppe (Allgemein, Firma & Jobs, Fraktion, Events, Team, Testserver) */
  group: string;
  /** Überschrift, z. B. „Team · ab Rang 3 (Supporter)“ */
  title: string;
  entries: CommandHelpEntry[];
}
export interface CommandHelpPayload {
  /** vorausgefüllter Filter (/befehle <Suchwort>) */
  filter: string;
  sections: CommandHelpSection[];
  /** Anzahl Einträge */
  total: number;
  /** true, wenn wegen der Obergrenzen Einträge fehlen */
  truncated: boolean;
}

/**
 * Text für die Chat-Eingabe aus einer Syntax: Befehl samt fester Unterbefehle, ohne Platzhalter/Alternativen
 * („/kick <Vorname> …“ → „/kick “, „/kalender löschen <ID>“ → „/kalender löschen “, „/aduty“ → „/aduty“).
 * null bei ungültiger Eingabe (kein Text, beginnt nicht mit „/“, zu lang).
 */
export function chatPrefix(usage: unknown): string | null {
  if (typeof usage !== 'string' || usage.length > COMMAND_HELP_USAGE_MAX) return null;
  // eslint-disable-next-line no-control-regex
  const clean = usage.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (!/^\/[a-zA-Z0-9_]+/.test(clean)) return null;
  const words = clean.split(/\s+/);
  const fixed: string[] = [];
  for (const w of words) {
    if (/[<>[\](){}|…]/.test(w)) break;
    fixed.push(w);
  }
  return fixed.length < words.length ? `${fixed.join(' ')} ` : fixed.join(' ');
}
