import type { Character } from '../character/character';
import { notify } from '../core/notify';
import { adminLevelName } from '../core/permissions';
import type { IvPlayer } from '../core/player';
import { minRankOf, rankAllowed, rightDef } from '../core/rights';
import { ladderName, ladderRanks, stageOf, TEAM_THRESHOLD_ID } from '../core/admin-ladder';
import { defineSetting } from '../core/server-settings';
import {
  COMMAND_HELP_DESC_MAX,
  COMMAND_HELP_ENTRIES_MAX,
  COMMAND_HELP_FILTER_MAX,
  COMMAND_HELP_JSON_MAX,
  COMMAND_HELP_SECTION_MAX,
  COMMAND_HELP_USAGE_MAX,
  type CommandHelpDuty,
  type CommandHelpEntry,
  type CommandHelpPayload,
} from '../../shared/command-help';
import { COMMAND_CATALOG } from './command-catalog';
import { canSeeVariant, canUse, command, COMMAND_GROUPS, commandMeta, describeCommand, registeredCommands, tryInt, type CommandGroup, type CommandMeta } from './registry';

/**
 * CMDS (Betreiberwunsch 14.12.2026) – /befehle: listet NUR die Befehle, die der Spieler gerade ausführen darf.
 * Grundlage ist dieselbe Prüfung wie bei der Ausführung (`canUse` im Befehlsregister): wird jemand Adminrang 1, sieht er
 * sofort die Rang-1-Befehle; Häkchen im Rechte-Panel und Zusatzrollen (Eventverwaltung, Gamedesign …) wirken genauso.
 * Ratenlimit: chat_send läuft über onClient (core/events) mit dem gemeinsamen Ereignis-Limit wie jeder Chatbefehl.
 *
 * CMDSUI (Betreiberwunsch 14.12.2026: „Blättern und suchen gefällt mir nicht, cooler wäre eine scrollbare Liste“):
 * Standard ist ein Fenster (ui CommandHelp.vue) mit scrollbarer Liste, Gruppen-Sprungmarken und Live-Filter. Der Server
 * schickt die bereits gefilterte Liste (nur erlaubte Befehle, begrenzte Größe) per befehle_open. Die bisherige Ausgabe
 * als Benachrichtigungen bleibt als Rückfall-Modus (Einstellung befehle.mode = chat), z. B. falls das Fenster ingame
 * Probleme macht – dafür bleiben befehle.pageSize/showSeconds erhalten.
 */
const HEADER = 'Befehle';

const S_MODE = defineSetting({
  key: 'befehle.mode',
  label: '/befehle: Anzeige',
  category: 'Chat',
  hint: 'fenster = scrollbare Liste mit Gruppen und Filter (Standard); chat = seitenweise Benachrichtigungen (Rückfall)',
  type: 'choice',
  default: 'fenster',
  choices: [
    ['fenster', 'Fenster (scrollbare Liste)'],
    ['chat', 'Benachrichtigungen (seitenweise)'],
  ],
});

const S_PAGE_SIZE = defineSetting({
  key: 'befehle.pageSize',
  label: '/befehle: Einträge je Seite',
  category: 'Chat',
  hint: 'Nur Anzeige „chat“: wie viele Befehle /befehle auf einer Seite zeigt (je Gruppe eine Benachrichtigung). Standard 8',
  type: 'int',
  default: 8,
  min: 3,
  max: 20,
});
const S_SHOW_SECONDS = defineSetting({
  key: 'befehle.showSeconds',
  label: '/befehle: Anzeigedauer (Sekunden)',
  category: 'Chat',
  hint: 'Nur Anzeige „chat“: wie lange die Befehlsliste eingeblendet bleibt. Standard 30',
  type: 'int',
  default: 30,
  min: 5,
  max: 120,
});

export interface HelpEntry {
  name: string;
  group: CommandGroup;
  /** Überschrift innerhalb der Gruppe, z. B. „Team · ab Rang 3 (Supporter)“ */
  section: string;
  /** Sortierschlüssel der Überschrift */
  order: number;
  usage: string;
  desc: string;
}

const asList = (r: string | readonly string[] | undefined): readonly string[] => (r === undefined ? [] : typeof r === 'string' ? [r] : r);

/** Beschreibung aus dem Rechte-Label („/heal – Spieler heilen“ → „Spieler heilen“) */
function descFromRight(right: string | readonly string[] | undefined): string {
  const label = rightDef(asList(right)[0] ?? '')?.label ?? '';
  const i = label.indexOf(' – ');
  return label.startsWith('/') && i >= 0 ? label.slice(i + 3) : label;
}

/** Niedrigster Adminrang, der eines der Rechte (laut Rechte-Panel) hat; null = kein Rangrecht */
function lowestRank(right: string | readonly string[] | undefined): number | null {
  const keys = asList(right);
  if (keys.length === 0) return null;
  // ADMINLEITER: Leiter von unten; Schwelle „alle Teamränge“ (ID 1) zuerst
  for (const id of [TEAM_THRESHOLD_ID, ...ladderRanks().map((r) => r.id)]) if (keys.some((k) => (id === TEAM_THRESHOLD_ID ? minRankOf(k) === TEAM_THRESHOLD_ID : rankAllowed(k, id)))) return id;
  return null;
}

function sectionOf(group: CommandGroup, right: string | readonly string[] | undefined, rankOf: (r: string | readonly string[] | undefined) => number | null = lowestRank): { section: string; order: number } {
  const base = COMMAND_GROUPS.indexOf(group) * 100;
  if (group !== 'Team') return { section: group, order: base };
  const rank = rankOf(right);
  if (rank === null) return { section: 'Team', order: base + 99 };
  if (rank === TEAM_THRESHOLD_ID) return { section: 'Team · alle Teamränge', order: base };
  return { section: `Team · ab Stufe ${stageOf(rank)} (${ladderName(rank) ?? adminLevelName(rank)})`, order: base + stageOf(rank) };
}

/**
 * Gesamtprüfung 13.12.2026 (Perf., Fund 11): rechteunabhängiger Teil des Katalogs (Name, Gruppe, Syntax, Beschreibung,
 * Varianten, Reihenfolge nach Name/Syntax) wird einmal aufgebaut und erst neu erstellt, wenn sich die Zahl der
 * registrierten Befehle ändert (Registrierung beim Start). Je Aufruf bleiben nur die rechteabhängigen Schritte:
 * canUse/canSeeVariant, Team-Überschrift nach niedrigstem Rang (Rechte-Panel wirkt weiterhin sofort, je Recht nur
 * einmal je Aufruf ermittelt) und eine stabile Sortierung nach Überschrift. Ergebnis identisch zu vorher.
 */
interface CatalogItem {
  name: string;
  meta: CommandMeta | undefined;
  usage: string;
  desc: string;
  right: string | readonly string[] | undefined;
  /** null = Hauptbefehl, sonst die Variante (Sichtbarkeit je Aufruf über canSeeVariant) */
  variant: NonNullable<CommandMeta['variants']>[number] | null;
}
let catalog: { key: number; items: CatalogItem[] } | null = null;
function helpCatalog(): CatalogItem[] {
  const names = registeredCommands();
  if (catalog && catalog.key === names.length) return catalog.items;
  const items: CatalogItem[] = [];
  for (const name of names) {
    const meta = commandMeta(name);
    if (meta?.hidden) continue;
    items.push({ name, meta, usage: meta?.usage ?? name, desc: meta?.desc ?? descFromRight(meta?.right), right: meta?.right, variant: null });
    for (const v of meta?.variants ?? []) items.push({ name, meta, usage: v.usage, desc: v.desc, right: v.right ?? meta?.right, variant: v });
  }
  // Reihenfolge innerhalb gleicher Überschrift wie bisher (Name, dann Syntax); je Aufruf nur noch stabil nach order
  items.sort((a, b) => a.name.localeCompare(b.name) || a.usage.localeCompare(b.usage));
  catalog = { key: names.length, items };
  return items;
}
/** Für Tests: Katalog neu aufbauen lassen */
export function resetHelpCatalog(): void {
  catalog = null;
}

/** Alle Einträge, die der Spieler sehen darf (versteckte Befehle nie) */
export function helpEntries(p: IvPlayer, c: Character): HelpEntry[] {
  const out: HelpEntry[] = [];
  const allowed = new Map<string, boolean>();
  const ranks = new Map<string, number | null>();
  const rankOf = (right: string | readonly string[] | undefined): number | null => {
    const k = asList(right).join('|');
    if (!ranks.has(k)) ranks.set(k, lowestRank(right));
    return ranks.get(k)!;
  };
  for (const it of helpCatalog()) {
    let ok = allowed.get(it.name);
    if (ok === undefined) allowed.set(it.name, (ok = canUse(p, c, it.name)));
    if (!ok || (it.variant && !canSeeVariant(p, c, it.variant))) continue;
    const group = it.meta?.group ?? 'Allgemein';
    out.push({ name: it.name, group, ...sectionOf(group, it.right, rankOf), usage: it.usage, desc: it.desc });
  }
  return out.sort((a, b) => a.order - b.order);
}

export interface HelpPage {
  page: number;
  pages: number;
  total: number;
  sections: { title: string; lines: string[] }[];
}

/** Filter (Suchwort in Name, Syntax, Beschreibung oder Gruppe) und Seite schneiden */
export function helpPage(entries: readonly HelpEntry[], query: string, page: number, pageSize: number): HelpPage {
  const q = query.trim().toLowerCase();
  const hits = q ? entries.filter((e) => `${e.usage} ${e.desc} ${e.section}`.toLowerCase().includes(q)) : [...entries];
  const pages = Math.max(1, Math.ceil(hits.length / pageSize));
  const current = Math.min(Math.max(1, page), pages);
  const slice = hits.slice((current - 1) * pageSize, current * pageSize);
  const sections: HelpPage['sections'] = [];
  for (const e of slice) {
    const last = sections[sections.length - 1];
    const line = e.desc ? `${e.usage} – ${e.desc}` : e.usage;
    if (last && last.title === e.section) last.lines.push(line);
    else sections.push({ title: e.section, lines: [line] });
  }
  return { page: current, pages, total: hits.length, sections };
}

/** Argumente: [Suchwort …] [Seite] – eine Zahl am Ende ist die Seite */
export function parseHelpArgs(words: readonly string[]): { query: string; page: number } {
  const rest = words.slice(1).filter((w) => w !== '');
  const last = rest.length ? tryInt(rest[rest.length - 1]) : null;
  if (last !== null) rest.pop();
  return { query: rest.join(' ').slice(0, 40), page: last ?? 1 };
}

/** Dienst-Hinweis aus der Beschreibung („(im Dienst)“, „(FIB im Dienst)“, „(Taxidienst)“, „(im Admindienst)“) */
export function dutyOf(desc: string): CommandHelpDuty | undefined {
  if (/\bim Admindienst\b/.test(desc)) return 'admindienst';
  if (/\bim Dienst\b|\(Taxidienst\)/.test(desc)) return 'dienst';
  return undefined;
}

const dutyCache = new Map<string, CommandHelpDuty | undefined>();
function cachedDuty(desc: string): CommandHelpDuty | undefined {
  if (!dutyCache.has(desc)) {
    if (dutyCache.size > 2000) dutyCache.clear(); // Beschreibungen sind fest; Schutz gegen unbegrenztes Wachsen
    dutyCache.set(desc, dutyOf(desc));
  }
  return dutyCache.get(desc);
}

const cut = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/**
 * Fensterdaten: nur die übergebenen (bereits erlaubten) Einträge, nach Überschrift zusammengefasst, Texte gekürzt.
 * Überschreitet das JSON COMMAND_HELP_JSON_MAX oder die Anzahl COMMAND_HELP_ENTRIES_MAX, fehlen die letzten Einträge
 * (truncated = true; das Fenster weist darauf hin).
 */
export function helpPayload(entries: readonly HelpEntry[], filter: string): CommandHelpPayload {
  const payload: CommandHelpPayload = { filter: cut(filter.trim(), COMMAND_HELP_FILTER_MAX), sections: [], total: 0, truncated: false };
  // Grundgröße + Reserve für die Anzahl und „true“
  let size = JSON.stringify(payload).length + 16;
  for (const e of entries) {
    const item: CommandHelpEntry = { u: cut(e.usage, COMMAND_HELP_USAGE_MAX), d: cut(e.desc, COMMAND_HELP_DESC_MAX) };
    const duty = cachedDuty(e.desc); // Gesamtprüfung 13.12.2026 (Perf.): Dienst-Hinweis je Beschreibung nur einmal ermitteln
    if (duty) item.duty = duty;
    const title = cut(e.section, COMMAND_HELP_SECTION_MAX);
    const last = payload.sections[payload.sections.length - 1];
    const section = last && last.title === title ? last : null;
    const add = JSON.stringify(item).length + 1 + (section ? 0 : JSON.stringify({ group: e.group, title, entries: [] }).length + 1);
    if (payload.total >= COMMAND_HELP_ENTRIES_MAX || size + add > COMMAND_HELP_JSON_MAX) {
      payload.truncated = true;
      break;
    }
    size += add;
    if (section) section.entries.push(item);
    else payload.sections.push({ group: e.group, title, entries: [item] });
    payload.total++;
  }
  return payload;
}

export function showHelp(p: IvPlayer, c: Character, words: readonly string[]): void {
  const { query, page } = parseHelpArgs(words);
  const entries = helpEntries(p, c);
  if (S_MODE.get() !== 'chat') {
    if (entries.length === 0) {
      notify(p, 'red', HEADER, 'Für dich sind gerade keine Befehle verfügbar.', 10);
      return;
    }
    // Fenster: immer die ganze erlaubte Liste; das Suchwort füllt nur den Filter vor (eine Seitenzahl entfällt)
    p.triggerEvent('befehle_open', JSON.stringify(helpPayload(entries, query)));
    return;
  }
  // Rückfall-Modus „chat“: bisherige Ausgabe als Benachrichtigungen
  const seconds = S_SHOW_SECONDS.get();
  const r = helpPage(entries, query, page, S_PAGE_SIZE.get());
  if (r.total === 0) {
    notify(p, 'red', HEADER, query ? `Kein Befehl passt zu „${query}“. Ohne Suchwort: /befehle` : 'Für dich sind gerade keine Befehle verfügbar.', 10);
    return;
  }
  const filter = query ? ` „${query}“` : '';
  r.sections.forEach((s, i) => {
    let text = s.lines.join(' · ');
    if (i === r.sections.length - 1) {
      text += r.page < r.pages ? ` — Weiter: /befehle${query ? ` ${query}` : ''} ${r.page + 1}` : r.pages > 1 ? ' — Ende der Liste.' : '';
    }
    notify(p, 'yellow', `${HEADER}${filter} ${r.page}/${r.pages} · ${s.title}`, text, seconds);
  });
}

export function registerCommandHelp(): void {
  for (const [name, meta] of Object.entries(COMMAND_CATALOG)) describeCommand(name, meta);
  command('/befehle', ({ p, c, words }) => showHelp(p, c, words), {
    group: 'Allgemein',
    usage: '/befehle [Suchwort]',
    desc: 'alle Befehle, die du gerade nutzen darfst',
  });
}
