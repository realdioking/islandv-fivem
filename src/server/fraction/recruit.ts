/**
 * Rekrutenrang und Fraktionssperre nach Kündigung (Betreiberwunsch 12.12.2026, für alle Fraktionen).
 *
 * Neue Mitglieder werden mit Rang 0 („Rekrut“) eingestellt. Kündigung als Rekrut ist nur im öffentlichen Dienst
 * (SAMD, SAPD, FIB, DMV, DOJ, Army) sperrfrei; bei Gangs/Badfraks gilt die Staffel auch für Rang 0
 * (Betreiber 12.12.2026). Die Sperre richtet sich nach der Zeit seit der Einstellung:
 * - unter 3 Tagen → 7 Tage Sperre
 * - ab Tag 3 bis einschließlich Tag 7 → 3 Tage Sperre
 * - nach 7 Tagen → keine Sperre
 *
 * Vorher stand die Bestandsregel (≤ 7 Tage → 7, ≤ 14 Tage → 3; Einstellung mit Rang 1) dreifach im Code
 * (laptop/lspd.ts, laptop/staff.ts, laptop/state-app.ts); das Darknet sperrte pauschal 7 Tage.
 */
import { PUBLIC_SERVICE_FRACTIONS } from '../../shared/fractions';

export const RECRUIT_RANK = 0;
export const RECRUIT_RANK_NAME = 'Rekrut';

const DAY = 86_400_000;

/** Rang beim Annehmen einer Fraktionseinladung */
export const startRank = (_fractionId: number): number => RECRUIT_RANK;

/** Ende der Fraktionssperre nach einer Kündigung oder null (keine Sperre) */
export function kickSperre(fractionId: number, rank: number, frakInvite: Date | null, now: Date | number = Date.now()): Date | null {
  const t = typeof now === 'number' ? now : now.getTime();
  if (!frakInvite) return null;
  if (rank <= RECRUIT_RANK && PUBLIC_SERVICE_FRACTIONS.includes(fractionId)) return null; // Rekrut im Staatsdienst
  const days = (t - frakInvite.getTime()) / DAY;
  if (days < 3) return new Date(t + 7 * DAY);
  if (days <= 7) return new Date(t + 3 * DAY);
  return null;
}
