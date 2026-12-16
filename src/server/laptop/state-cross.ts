import type { Character } from '../character/character';
import { Fraction, PUBLIC_SERVICE_FRACTIONS } from '../../shared/fractions';
import { defineSetting } from '../core/server-settings';
import { defineFractionRight, effectiveMinRank, memberRight } from '../fraction/member-rights';

/**
 * Gegenseitige Einsicht der Staatsfraktions-Apps (Betreiberwunsch 12.12.2026): Leitung ab Rang 10 einer
 * Staatsfraktion (SAMD, SAPD, FIB, DMV, DOJ, Army) sieht im Dienst die Apps der anderen Staatsfraktionen – aber nur
 * die Reiter „Übersicht“ und „Streifen“ (Streifen orten/anfordern, keine Verwaltung, kein Erstellen/Bearbeiten).
 * Die übrigen Reiter bleiben für Fremde gesperrt (Server je App, UI shared/laptop-permissions.js).
 * Gilt zusätzlich zu den älteren Sonderregeln (z. B. FIB ab Rang 8/9).
 */
export const CROSS_VIEW_RANK = 10;

/**
 * STAATSUEBERSICHT 15.12.2026 (Betreiber: „nur Leader dürfen in die Übersicht der Staatsfraktions-Apps einsehen, also
 * R10+; beim FIB dürfen diese ab R1 (in /settings anpassbar) die Übersicht aller Staatsfraktions-Apps sehen“).
 * Gilt für die Fremdeinsicht; die eigene Fraktions-App ist davon nicht betroffen. Die UI bekommt den Wert mit
 * laptop_setUserFractionID (5. Wert) für shared/laptop-permissions.js.
 */
export const S_FIB_OVERVIEW_MIN_RANK = defineSetting({
  key: 'fib.stateOverviewMinRank',
  label: 'FIB: Mindestrang für die Übersicht aller Staatsfraktions-Apps',
  category: 'FIB',
  hint: 'Ab diesem Rang sieht das FIB im Dienst die Übersicht von SAMD, SAPD, DMV, GOV und Army; andere Staatsfraktionen nur als Leitung ab Rang 10',
  type: 'int',
  default: 1,
  min: 1,
  max: 12,
});
/**
 * FRAKRECHTE 16.12.2026: Fremdeinsicht als delegierbares Recht. Vorgabe wie bisher: FIB ab fib.stateOverviewMinRank,
 * alle anderen Staatsfraktionen ab CROSS_VIEW_RANK (10). Dienst und Zielfraktion prüft stateCrossView unverändert.
 */
export const STATE_OVERVIEW_RIGHT = defineFractionRight({
  key: 'stateOverview',
  label: 'Übersicht und Streifen der anderen Staatsfraktions-Apps einsehen',
  group: 'Laptop & Akten',
  fractions: PUBLIC_SERVICE_FRACTIONS,
  minRankFor: (fid) => (fid === Fraction.FIB ? S_FIB_OVERVIEW_MIN_RANK.get() : CROSS_VIEW_RANK),
});
/** Wirksame Rangschwelle der Fremdeinsicht der Fraktion (Anzeige; Einzelrechte zählen über stateCrossView) */
export const crossViewRank = (fractionId: number): number => effectiveMinRank(fractionId, STATE_OVERVIEW_RIGHT);

export function stateCrossView(c: Character | undefined, targetFraction: number): boolean {
  if (!c || !c.duty || c.fractionId === targetFraction) return false;
  return memberRight(c, STATE_OVERVIEW_RIGHT) && PUBLIC_SERVICE_FRACTIONS.includes(c.fractionId) && PUBLIC_SERVICE_FRACTIONS.includes(targetFraction);
}
