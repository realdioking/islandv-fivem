import type { Character } from '../character/character';
import { defineFractionRight, isLeader, memberRight } from '../fraction/member-rights';
import { BAD_FRACTION_MIN, Fraction } from '../../shared/fractions';

/**
 * FRAKRECHTE 16.12.2026 – Verwaltungsrechte der Fraktions-Apps (LSPD, FIB, SAMD, DMV, GOV, Army, Darknet).
 * Bisher fest „Leitung ab Rang 10“ (Feldmedic ab Rang 11); jetzt delegierbar per Einzelrecht oder Reiter „Rangrechte“.
 * Die Vorgaben entsprechen exakt den bisherigen Schwellen – ohne Änderung durch die Fraktion verhält sich alles wie vorher.
 * Fest bleiben (keine Rechte): Rechtevergabe selbst (Rang ≥ 10, members.ts), die Rangbeziehung (nur Mitglieder mit
 * niedrigerem Rang kündigen/befördern/degradieren, Beförderung höchstens bis eigener Rang − 1) und die Dienst-/
 * Suspendierungssperre (staff.ts manageBlockError/denyManage).
 */
const ALL_FRACTIONS = (fid: number): boolean => fid > 0;

/** Einladen (laptop_<app>_addMember) – bisher Rang ≥ 10 */
export const RIGHT_MEMBER_INVITE = defineFractionRight({ key: 'memberInvite', label: 'Mitglieder einladen', group: 'Verwaltung', fractions: ALL_FRACTIONS, minRank: 10 });
/** Kündigen (laptop_<app>_kick) – bisher Rang ≥ 10; Ziel weiterhin nur mit niedrigerem Rang */
export const RIGHT_MEMBER_KICK = defineFractionRight({ key: 'memberKick', label: 'Mitglieder entlassen', group: 'Verwaltung', fractions: ALL_FRACTIONS, minRank: 10 });
/** Befördern/Degradieren (laptop_<app>_uprank/_downrank) – bisher Rang ≥ 10; Ziel weiterhin nur mit niedrigerem Rang */
export const RIGHT_MEMBER_RANK = defineFractionRight({ key: 'memberRank', label: 'Ränge ändern (befördern/degradieren)', group: 'Verwaltung', fractions: ALL_FRACTIONS, minRank: 10 });

/** Feldmedic gibt es bisher in SAPD, FIB (lspd.ts toggleFmedic), DOJ, Army (state-app.ts) und den Gangs (darknet.ts) */
const FMEDIC_FRACTIONS: readonly number[] = [Fraction.SAPD, Fraction.FIB, Fraction.DOJ, Fraction.ARMY];
/** F-Medic vergeben/entziehen (laptop_<app>_fmedic) – bisher Rang ≥ 11 */
export const RIGHT_FMEDIC = defineFractionRight({
  key: 'fmedic',
  label: 'F-Medic vergeben/entziehen',
  group: 'Verwaltung',
  fractions: (fid: number) => FMEDIC_FRACTIONS.includes(fid) || fid >= BAD_FRACTION_MIN,
  minRank: 11,
});

/** Fraktion 32 (Darknet-App): Nicht-Leitung sieht nur den eigenen Rang (darknet.ts) */
export const RANK_HIDDEN_FRACTION = 32;
/** Ränge aller Mitglieder sehen (nur Fraktion 32) – bisher Rang ≥ 10 */
export const RIGHT_MEMBER_RANKS_VIEW = defineFractionRight({ key: 'memberRanksView', label: 'Ränge aller Mitglieder sehen', group: 'Verwaltung', fractions: [RANK_HIDDEN_FRACTION], minRank: 10 });

export interface ManageFlags {
  canInvite: boolean;
  canKick: boolean;
  canRank: boolean;
  canFmedic: boolean;
  /** Reiter „Rangrechte“ (nur Leitung, kein delegierbares Recht) */
  canRankRights: boolean;
}

/**
 * Anzeige-Flags für den Verwaltungs-Reiter der App von `fractionId` (nur für die eigene Fraktion – FIB-Suspendierer
 * in fremden Apps bekommen alles false). Reine Anzeige: jede Aktion prüft der Server erneut.
 */
export function manageFlags(c: Pick<Character, 'characterId' | 'fracRank' | 'fractionId'>, fractionId: number): ManageFlags {
  const own = c.fractionId === fractionId && fractionId > 0;
  return {
    canInvite: own && memberRight(c, RIGHT_MEMBER_INVITE),
    canKick: own && memberRight(c, RIGHT_MEMBER_KICK),
    canRank: own && memberRight(c, RIGHT_MEMBER_RANK),
    canFmedic: own && memberRight(c, RIGHT_FMEDIC),
    canRankRights: own && isLeader(c),
  };
}

/**
 * FRAKRECHTE 16.12.2026: Dienstnummern. Bestand prüft zwei verschiedene Schwellen – Laptop (service-number.ts) ab
 * Rang 10, Befehl /dienstnummer (admin/commands/fraction-ranks.ts) ab Rang 9. Beide bleiben unverändert und sind
 * deshalb zwei Rechte (sonst verlöre Rang 9 den Befehl oder bekäme den Laptop dazu).
 */
const SERVICE_NUMBER_FRACTIONS = (fid: number): boolean => fid >= 1 && fid <= 10;
export const RIGHT_SERVICE_NUMBER = defineFractionRight({ key: 'serviceNumber', label: 'Dienstnummern vergeben (Laptop)', group: 'Verwaltung', fractions: SERVICE_NUMBER_FRACTIONS, minRank: 10 });
export const RIGHT_SERVICE_NUMBER_CMD = defineFractionRight({ key: 'serviceNumberCmd', label: 'Dienstnummern vergeben (/dienstnummer)', group: 'Verwaltung', fractions: SERVICE_NUMBER_FRACTIONS, minRank: 9 });
/** /chief: Chief der Sondereinheit ernennen/absetzen (SAPD, FIB, GOV, Army) – bisher Rang ≥ 12 */
export const RIGHT_CHIEF_ASSIGN = defineFractionRight({ key: 'chiefAssign', label: 'Chief der Sondereinheit ernennen (/chief)', group: 'Special Units', fractions: [Fraction.SAPD, Fraction.FIB, Fraction.DOJ, Fraction.ARMY], minRank: 12 });
