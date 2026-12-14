import { cleanText } from '../../shared/validation';

/**
 * 13.12.2026 – Ingame-Testcheckliste (/checkliste, nur Testserver): Datenmodell und reine Prüffunktionen.
 * Die Struktur erzeugt scripts/gen-testcheckliste.mjs aus docs/TESTCHECKLISTE.md (checklist-data.ts).
 */
export interface ChecklistItem {
  /** Stabile Kennung (FNV-1a-Hash des Punkttexts, bei Dubletten mit Suffix -2, -3 …) */
  readonly id: string;
  /** Punkttext wie im Markdown (inkl. `code` und **fett**) */
  readonly text: string;
  /** In der Markdown-Datei schon mit [x] markiert („erledigt (Doku)“) */
  readonly done: boolean;
  /**
   * CHECKAUTO 14.12.2026: Auslöser für die automatische Erkennung (Marker <!-- auto: … --> in docs/TESTCHECKLISTE.md),
   * je Eintrag „cmd:/befehl“, „event:eventname“ oder „hook:hookname“. Fehlt, wenn der Punkt keinen Marker hat.
   */
  readonly auto?: readonly string[];
  /**
   * CHECKAUTO 14.12.2026: Befehle, die aus der Checkliste ausgeführt werden dürfen (Whitelist): Befehle in `Backticks`
   * im Punkttext und Marker <!-- run: /befehl … -->. Fehlt, wenn der Punkt keinen Befehl enthält.
   */
  readonly run?: readonly string[];
}
export interface ChecklistGroup {
  readonly title: string;
  readonly items: readonly ChecklistItem[];
}
export interface ChecklistSection {
  readonly title: string;
  readonly groups: readonly ChecklistGroup[];
}
export interface ChecklistData {
  readonly title: string;
  readonly sections: readonly ChecklistSection[];
}

export const CHECKLIST_STATUSES = ['offen', 'ok', 'fehler'] as const;
export type ChecklistStatus = (typeof CHECKLIST_STATUSES)[number];
/** Höchstlänge der Notiz je Punkt (Spalte test_checklist.note) */
export const CHECKLIST_NOTE_MAX = 255;
/** Höchstlänge einer Kennung (Spalte test_checklist.item_id) */
export const CHECKLIST_ID_MAX = 16;

/** Gemeinsamer Stand eines Punkts (an die Oberfläche: at = Zeitpunkt in ms seit 1970) */
export interface ChecklistEntry {
  id: string;
  status: ChecklistStatus;
  note: string;
  /** Charaktername der letzten Änderung */
  by: string;
  at: number;
}

/** Alle Kennungen der Liste */
export function checklistIds(data: ChecklistData): Set<string> {
  const ids = new Set<string>();
  for (const s of data.sections) for (const g of s.groups) for (const i of g.items) ids.add(i.id);
  return ids;
}

export function parseStatus(value: unknown): ChecklistStatus | null {
  return typeof value === 'string' && (CHECKLIST_STATUSES as readonly string[]).includes(value) ? (value as ChecklistStatus) : null;
}

/**
 * Notiz bereinigen (Steuerzeichen raus, Leerraum zusammenfassen, trimmen). null, wenn sie danach länger als
 * CHECKLIST_NOTE_MAX ist – abgelehnt statt still gekürzt, damit niemand unbemerkt Text verliert.
 */
export function cleanNote(value: unknown): string | null {
  const text = cleanText(value, CHECKLIST_NOTE_MAX * 8);
  return text.length > CHECKLIST_NOTE_MAX ? null : text;
}

/* ---------- CHECKAUTO 14.12.2026: Befehle aus der Checkliste ausführen ---------- */

/** Höchstzahl ausführbarer Befehle je Punkt (Index im Client-Event) */
export const CHECKLIST_RUN_MAX = 10;
/** Höchstlänge eines eingesetzten Werts (Platzhalter) */
export const CHECKLIST_VALUE_MAX = 32;
/** Höchstlänge einer Befehlsvorlage */
const TEMPLATE_MAX = 200;

/**
 * Baustein einer Befehlsvorlage: fester Text, Platzhalter (`<ID>` → Zahl, sonst ein Wort) oder Auswahl (`neu|alt`, `aus/an`).
 * Platzhalter und Auswahl stehen immer als ganzes Wort.
 */
export type RunToken =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'id'; readonly name: string }
  | { readonly kind: 'word'; readonly name: string }
  | { readonly kind: 'choice'; readonly options: readonly string[] };

const COMMAND_WORD = /^\/[\p{L}\p{N}_]+$/u;
const PLACEHOLDER = /^<([^<>]{1,24})>$/;
const CHOICE = /^[\p{L}\p{N}_.-]+(?:[|/][\p{L}\p{N}_.-]+)+$/u;
const ID_NAME = /(^|[^a-z])id([^a-z]|$)/i;
const ID_VALUE = /^\d{1,9}$/;
const WORD_VALUE = new RegExp(`^[\\p{L}\\p{N}_.\\-]{1,${CHECKLIST_VALUE_MAX}}$`, 'u');

/**
 * Vorlage zerlegen. null = nicht ausführbar (kein Befehlsname am Anfang, angeschnittener Platzhalter, zu lang).
 * Beispiel: „/vmute <ID> 2 Test“ → text(/vmute), id(ID), text(2), text(Test).
 */
export function parseRunTemplate(template: string): RunToken[] | null {
  const t = template.trim();
  if (!t || t.length > TEMPLATE_MAX) return null;
  const words = t.split(/ +/);
  if (!COMMAND_WORD.test(words[0]!)) return null;
  const tokens: RunToken[] = [{ kind: 'text', text: words[0]! }];
  for (const w of words.slice(1)) {
    const ph = PLACEHOLDER.exec(w);
    if (ph) tokens.push({ kind: ID_NAME.test(ph[1]!) ? 'id' : 'word', name: ph[1]! });
    else if (CHOICE.test(w)) tokens.push({ kind: 'choice', options: w.split(/[|/]/) });
    else if (/[<>]/.test(w)) return null;
    else tokens.push({ kind: 'text', text: w });
  }
  return tokens;
}

/** Anzahl der einzusetzenden Werte einer Vorlage */
export function runValueCount(tokens: readonly RunToken[]): number {
  return tokens.filter((t) => t.kind !== 'text').length;
}

/**
 * Werte in die Vorlage einsetzen und streng prüfen: ID nur Ziffern (≤ 9), Wort nur Buchstaben/Ziffern/._- ohne
 * Leerzeichen (≤ 32), Auswahl nur eine der Optionen. Liefert die fertige Chatzeile oder einen Fehlertext.
 */
export function fillRunTemplate(tokens: readonly RunToken[], values: readonly string[]): { message: string } | { error: string } {
  if (values.length !== runValueCount(tokens)) return { error: 'Falsche Anzahl an Werten.' };
  const out: string[] = [];
  let i = 0;
  for (const t of tokens) {
    if (t.kind === 'text') {
      out.push(t.text);
      continue;
    }
    const v = String(values[i++] ?? '').trim();
    if (t.kind === 'id' && !ID_VALUE.test(v)) return { error: `${t.name}: nur eine Zahl erlaubt.` };
    if (t.kind === 'word' && !WORD_VALUE.test(v)) return { error: `${t.name}: ein Wort ohne Leer- und Sonderzeichen (höchstens ${CHECKLIST_VALUE_MAX} Zeichen).` };
    if (t.kind === 'choice' && !t.options.includes(v)) return { error: `Ungültige Auswahl (erlaubt: ${t.options.join(', ')}).` };
    out.push(v);
  }
  return { message: out.join(' ') };
}

/* ---------- CHECKAUTO 14.12.2026: automatische Erkennung und Pins ---------- */

/** Automatisch erkannter Punkt (an die Oberfläche: at = ms seit 1970) */
export interface ChecklistAuto {
  id: string;
  /** Auslöser, z. B. „cmd:/defcon“ */
  trigger: string;
  /** Charaktername des Spielers, bei dem es erkannt wurde */
  by: string;
  at: number;
}

/** Höchstzahl angepinnter Punkte je Account (HUD) */
export const CHECKLIST_PIN_MAX = 3;

/** Auslöser-Kennung → Kennungen der Punkte mit diesem Marker */
export function autoTriggerIndex(data: ChecklistData): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const s of data.sections)
    for (const g of s.groups)
      for (const i of g.items)
        for (const t of i.auto ?? []) {
          const list = map.get(t);
          if (list) list.push(i.id);
          else map.set(t, [i.id]);
        }
  return map;
}

/** Punkttext für das HUD: ohne Markdown-Zeichen, gekürzt */
export function plainItemText(text: string, max = 90): string {
  const plain = text.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\s+/g, ' ').trim();
  return plain.length > max ? plain.slice(0, max - 1).trimEnd() + '…' : plain;
}
