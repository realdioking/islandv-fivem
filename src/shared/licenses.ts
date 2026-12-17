/**
 * Lizenz-Spalten eines Charakters (`characters`) mit Anzeigenamen – gemeinsam für UCP (Website) und Web-ACP
 * (Spielserver), ACPEDIT 18.12.2026.
 */
export const CHARACTER_LICENSES = [
  ['car', 'Auto'],
  ['truck', 'LKW'],
  ['bike', 'Motorrad'],
  ['boat', 'Boot'],
  ['planeA', 'Flugschein A'],
  ['planeB', 'Flugschein B'],
  ['weapon', 'Waffenschein'],
  ['firstAid', 'Erste Hilfe'],
  ['transport', 'Personenbeförderung'],
  ['hunting', 'Jagdschein'],
] as const;
export type LicenseKey = (typeof CHARACTER_LICENSES)[number][0];
export const isLicenseKey = (k: unknown): k is LicenseKey => typeof k === 'string' && CHARACTER_LICENSES.some(([x]) => x === k);
