/**
 * Phase 1c – Fraktions-IDs mit Namen statt nackter Zahlen (Tabelle `fraction`, IDs fest seit dem Bestand).
 * 11–30 Gangs, 31–40 Waffen-Gangs. LSC ist seit dem Umbau ein Business, keine Fraktion.
 */
export const Fraction = {
  SAMD: 1,
  SAPD: 2,
  FIB: 3,
  DMV: 4,
  NEWS: 5,
  /** Department of Justice (Regierung, im Code oft „GOV“) */
  DOJ: 6,
  ARMY: 7,
} as const;

/** Staatsfraktionen mit Polizeibefugnis: SAPD, FIB, DOJ, Army */
export const STATE_FRACTIONS: readonly number[] = [Fraction.SAPD, Fraction.FIB, Fraction.DOJ, Fraction.ARMY];
/** Staatsfraktionen + SAMD */
export const STATE_AND_MEDIC_FRACTIONS: readonly number[] = [Fraction.SAMD, ...STATE_FRACTIONS];
/** Öffentlicher Dienst: SAMD, SAPD, FIB, DMV, DOJ, Army (Nachtzuschlag, Westen, Suspendierung) */
export const PUBLIC_SERVICE_FRACTIONS: readonly number[] = [Fraction.SAMD, Fraction.SAPD, Fraction.FIB, Fraction.DMV, Fraction.DOJ, Fraction.ARMY];

/** Erste ID der Bad-Fraktionen (Gangs/Darknet, wie Darknet-App und Cap-Prüfung: `fractionID >= 11`) */
export const BAD_FRACTION_MIN = 11;
/** Bad-Fraktion (Gang/Darknet): alles ab ID 11; IDs 1–10 sind Staats-/Dienstfraktionen */
export const isBadFraction = (fractionId: number): boolean => fractionId >= BAD_FRACTION_MIN;

export const isGang =(fractionId: number): boolean => fractionId >= 11 && fractionId <= 40;
export const isWeaponGang = (fractionId: number): boolean => fractionId >= 31 && fractionId <= 40;
