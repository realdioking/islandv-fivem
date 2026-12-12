import { Fraction } from '../../shared/fractions';

/**
 * Rekrutenrang und Fraktionssperre nach Kündigung (Betreiberwunsch 12.12.2026).
 *
 * SAMD, SAPD und Army stellen neue Mitglieder mit Rang 0 („Rekrut“) ein. Die Sperre nach einer Kündigung gilt erst ab
 * Rang 1 und richtet sich nach der Zeit seit der Einstellung:
 * - unter 3 Tagen → 7 Tage Sperre
 * - ab Tag 3 bis einschließlich Tag 7 → 3 Tage Sperre
 * - nach 7 Tagen → keine Sperre
 *
 * Die übrigen Fraktionen behalten die Bestandsregel (Einstellung mit Rang 1; ≤ 7 Tage → 7 Tage, ≤ 14 Tage → 3 Tage).
 * Vorher stand die Bestandsregel dreifach im Code (laptop/lspd.ts, laptop/staff.ts, laptop/state-app.ts).
 */
export const RECRUIT_FRACTIONS: ReadonlySet<number> = new Set([Fraction.SAMD, Fraction.SAPD, Fraction.ARMY]);
export const RECRUIT_RANK_NAME = 'Rekrut';

const DAY = 86_400_000;

/** Rang beim Annehmen einer Fraktionseinladung */
export const startRank = (fractionId: number): number => (RECRUIT_FRACTIONS.has(fractionId) ? 0 : 1);

/** Ende der Fraktionssperre nach einer Kündigung oder null (keine Sperre) */
export function kickSperre(fractionId: number, rank: number, frakInvite: Date | null, now: Date | number = Date.now()): Date | null {
  const t = typeof now === 'number' ? now : now.getTime();
  if (rank <= 0 || !frakInvite) return null;
  const days = (t - frakInvite.getTime()) / DAY;
  if (RECRUIT_FRACTIONS.has(fractionId)) {
    if (days < 3) return new Date(t + 7 * DAY);
    if (days <= 7) return new Date(t + 3 * DAY);
    return null;
  }
  if (days <= 7) return new Date(t + 7 * DAY);
  if (days <= 14) return new Date(t + 3 * DAY);
  return null;
}
