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

/**
 * WAFFEN2 19.12.2026 (Betreiber: „Staatsfraktionen sind von ID 1 bis 10, bis 30 sind es badfraktionen und bis 50 sind es
 * waffenfraktionen fürs erste“). Für den Ausrüstungsschrank (Waffenfraktions-Prüfung) und die Aufsatz-Herstellung.
 */
export const WEAPON_FRACTION_MIN = 31;
export const WEAPON_FRACTION_MAX = 50;
export const isWeaponFraction = (fractionId: number): boolean => fractionId >= WEAPON_FRACTION_MIN && fractionId <= WEAPON_FRACTION_MAX;
/** Bad-Fraktion im Sinne der Waffenfraktions-Prüfung (11–30) */
/** Werkbank (Waffen-, Munitions-, Aufsatzherstellung): Waffenfraktionen 31–50 (bis 19.12.2026 31–40) */
export const isWeaponGang = isWeaponFraction;
export const isCheckedBadFraction = (fractionId: number): boolean => fractionId >= BAD_FRACTION_MIN && fractionId < WEAPON_FRACTION_MIN;

/**
 * LOCKACCESS 19.12.2026 – wer neben der eigenen Fraktion Türen/Jumppoints einer Fraktion auf- und abschließen darf.
 * Betreiber 19.12.2026 (2. Fassung): „für MD türen und jumppoints sollen PD, FIB, GOV und Army zugriff haben, für PD soll
 * FIB, Army und Gov zugriff haben, für army soll GOV und FIB zugriff haben“ + „das soll auch DMV umfassen da soll FIB auch
 * zugriff haben, in FIB soll nur FIB zugriff haben, nur PD, GOV und Army leader sollen bei FIB zugriff haben, PD und Army
 * sollen auch bei GOV zugriff haben, PD soll auch zugriff auf army haben“.
 */
export const LOCK_ACCESS: Readonly<Record<number, readonly number[]>> = {
  [Fraction.SAMD]: [Fraction.SAPD, Fraction.FIB, Fraction.DOJ, Fraction.ARMY],
  [Fraction.SAPD]: [Fraction.FIB, Fraction.ARMY, Fraction.DOJ],
  [Fraction.ARMY]: [Fraction.DOJ, Fraction.FIB, Fraction.SAPD],
  [Fraction.DOJ]: [Fraction.FIB, Fraction.SAPD, Fraction.ARMY],
  [Fraction.DMV]: [Fraction.FIB],
  [Fraction.FIB]: [],
};
/** Zusätzlich nur für die Leitung (Rang ≥ 10) dieser Fraktionen */
export const LOCK_LEADER_ACCESS: Readonly<Record<number, readonly number[]>> = {
  [Fraction.FIB]: [Fraction.SAPD, Fraction.DOJ, Fraction.ARMY],
};
/** Darf ein Mitglied von `memberFraction` Schlösser von `ownerFraction` (Tür/Jumppoint) bedienen? (ohne Rangschwelle) */
export const mayUseFractionLock = (ownerFraction: number, memberFraction: number, memberIsLeader = false): boolean =>
  ownerFraction > 0 &&
  memberFraction > 0 &&
  (ownerFraction === memberFraction ||
    (LOCK_ACCESS[ownerFraction] ?? []).includes(memberFraction) ||
    (memberIsLeader && (LOCK_LEADER_ACCESS[ownerFraction] ?? []).includes(memberFraction)));
