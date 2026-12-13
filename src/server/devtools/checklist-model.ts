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
