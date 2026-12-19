/**
 * FRAKVERW 17.12.2026: reine Regeln der Fraktionsverwaltung (fraction/manage.ts, später ACP) – ohne Server-Abhängigkeiten.
 * Das Verhalten vieler Systeme hängt an der Fraktions-ID (1–10 Staat, 11–30 Gang, 31–50 Waffen-Gang; bis 19.12.2026 31–40), daher wählt der
 * Typ den ID-Bereich.
 */
export interface FractionType {
  key: string;
  label: string;
  min: number;
  max: number;
}
export const FRACTION_TYPES: readonly FractionType[] = [
  { key: 'staat', label: 'Staatsfraktion (ID 1–10)', min: 1, max: 10 },
  { key: 'gang', label: 'Gang (ID 11–30)', min: 11, max: 30 },
  { key: 'waffengang', label: 'Waffen-Gang (ID 31–50)', min: 31, max: 50 },
];
/** Grundfraktionen mit fest verdrahtetem Verhalten (SAMD, SAPD, FIB, DMV, NEWS, GOV, ARMY) – nicht archivierbar */
export const PROTECTED_FRACTION_MAX = 7;
export const NAME_MIN = 3;
export const NAME_MAX = 40;
const NAME_OK = /^[\p{L}\p{N} .,'()\-–_/&]+$/u;

export const cleanFractionName = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** Länge/Zeichen prüfen; Fehlertext oder null (Eindeutigkeit prüft der Server) */
export function nameFormatError(name: string): string | null {
  if (name.length < NAME_MIN || name.length > NAME_MAX) return `Name: ${NAME_MIN}–${NAME_MAX} Zeichen.`;
  if (!NAME_OK.test(name)) return "Name: nur Buchstaben, Ziffern, Leerzeichen und . , ' ( ) - _ / &.";
  return null;
}

/** Kleinste freie ID im Bereich des Typs (belegte = auch archivierte) */
export function freeFractionId(type: FractionType, used: Iterable<number>): number | null {
  const set = new Set(used);
  for (let id = type.min; id <= type.max; id++) if (!set.has(id)) return id;
  return null;
}
