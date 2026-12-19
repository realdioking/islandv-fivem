import type { Character } from '../character/character';
import { defineSetting } from '../core/server-settings';

/**
 * Bezeichnungen der Special Units für Special-Units-App und Dienstausweis (19.12.2026). Eigene Datei ohne Importe aus
 * fraction/core, weil interaction/documents.ts von dort geladen wird (sonst Ringimport).
 */
export const S_LEAD_RANK = defineSetting({
  key: 'specialUnit.chiefAssignMinRank',
  label: 'Special Units: Leitungsrang (Chief/Commander ankreuzen)',
  category: 'Fraktionen',
  hint: 'Ab diesem Fraktionsrang: Chief und Commander ankreuzen, Unit-Mitglieder aufnehmen/entfernen; selbst nicht Chief/Commander, zählt nicht ins Mitglieder-Cap',
  type: 'int',
  default: 10,
  min: 1,
  max: 12,
});
export const unitLeadRank = (): number => S_LEAD_RANK.get();

/** Kürzel vor Chief/Commander je Fraktion */
const UNIT_SHORT: Readonly<Record<number, string>> = { 2: 'SWAT', 3: 'HRT', 6: 'SS', 7: 'SF' };

/**
 * Bezeichnung vor dem Namen (Betreiberwunsch 19.12.2026): Leitung (R10+) „Directorate“, sonst „SWAT Chief“,
 * „HRT Commander“ … nach der Unit der eigenen Fraktion; normale Mitglieder leer. Ersetzt die Chief-/Commander-Spalte.
 */
export function dutyRank(fractionId: number, fracRank: number, chief: boolean, commander: boolean): string {
  if (fracRank >= unitLeadRank()) return 'Directorate';
  const unit = UNIT_SHORT[fractionId];
  if (!unit) return '';
  return chief ? `${unit} Chief` : commander ? `${unit} Commander` : '';
}

/** Dienstgrad normaler Mitglieder auf dem Dienstausweis */
const UNIT_MEMBER_TITLE: Readonly<Record<number, string>> = { 2: 'SWAT Officer', 3: 'HRT Agent', 6: 'SS Beamter', 7: 'SF Soldat' };
/** Chief-Feld je Fraktion (wie SPECIAL_UNITS in special-unit.ts) */
const CHIEF_FIELD = { 2: 'swatchief', 3: 'hrtchief', 6: 'secrservchief', 7: 'sfchief' } as const;
/** Dienstgrad auf dem Dienstausweis im Special Duty (Betreiberwunsch 19.12.2026): wie dutyRank, Mitglieder mit Titel */
export function unitBadgeRank(c: Pick<Character, 'fractionId' | 'fracRank' | 'unitCommander' | 'swatchief' | 'hrtchief' | 'secrservchief' | 'sfchief'>): string {
  const field = CHIEF_FIELD[c.fractionId as keyof typeof CHIEF_FIELD];
  return dutyRank(c.fractionId, c.fracRank, !!field && c[field], c.unitCommander) || (UNIT_MEMBER_TITLE[c.fractionId] ?? 'Special Unit');
}
