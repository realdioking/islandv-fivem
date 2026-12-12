import type { Character } from '../character/character';
import { PUBLIC_SERVICE_FRACTIONS } from '../../shared/fractions';

/**
 * Gegenseitige Einsicht der Staatsfraktions-Apps (Betreiberwunsch 12.12.2026): Leitung ab Rang 10 einer
 * Staatsfraktion (SAMD, SAPD, FIB, DMV, DOJ, Army) sieht im Dienst die Apps der anderen Staatsfraktionen – aber nur
 * die Reiter „Übersicht“ und „Streifen“ (Streifen orten/anfordern, keine Verwaltung, kein Erstellen/Bearbeiten).
 * Die übrigen Reiter bleiben für Fremde gesperrt (Server je App, UI shared/laptop-permissions.js).
 * Gilt zusätzlich zu den älteren Sonderregeln (z. B. FIB ab Rang 8/9).
 */
export const CROSS_VIEW_RANK = 10;

export function stateCrossView(c: Character | undefined, targetFraction: number): boolean {
  if (!c || !c.duty || c.fractionId === targetFraction) return false;
  return c.fracRank >= CROSS_VIEW_RANK && PUBLIC_SERVICE_FRACTIONS.includes(c.fractionId) && PUBLIC_SERVICE_FRACTIONS.includes(targetFraction);
}
