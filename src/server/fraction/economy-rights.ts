import { Fraction } from '../../shared/fractions';
import { defineFractionRight } from './member-rights';

/**
 * FRAKRECHTE 16.12.2026: Fraktionsrechte für Kasse, Lager und Fahrzeuge (fraction/core.ts, vehicles/garage.ts,
 * vehicles/dealer.ts). Eigene Datei ohne weitere Abhängigkeiten, damit core/garage/dealer sie ohne Import-Zyklus
 * nutzen können. Die Vorgaben entsprechen exakt den bisherigen festen Rangschwellen; darunter nur mit Einzelrecht
 * oder abgesenkter Fraktions-Schwelle (Reiter „Rangrechte“). Nicht-Rang-Bedingungen (Ort, Dienst, Chef-Rollen,
 * Spezialdienst) bleiben in den Aufrufern unverändert.
 */

/** FRAKRECHTE 16.12.2026: Gangs/Organisationen – wie bisher `fractionId >= 11` (ohne Obergrenze) */
const gangFraction = (fid: number): boolean => fid >= 11;
const anyFraction = (fid: number): boolean => fid > 0;

/**
 * FRAKRECHTE 16.12.2026: Abheben aus der Fraktionskasse (core.ts bankWithdraw, bisher fest Rang 10+).
 * Wer das Recht unterhalb von Rang 10 hat, bekommt das Tageslimit von Rang 10 (bank.ts dailyWithdrawLimit).
 */
export const RIGHT_BANK_WITHDRAW = defineFractionRight({
  key: 'bankWithdraw',
  label: 'Aus der Fraktionskasse abheben',
  group: 'Lager & Kasse',
  fractions: anyFraction,
  minRank: 10,
});

/** FRAKRECHTE 16.12.2026: Lagerausbau der Gangs (core.ts Menüpunkt „Lagerupgrade“ + upgradeStorage, bisher Rang 11+) */
export const RIGHT_STORAGE_UPGRADE = defineFractionRight({
  key: 'storageUpgrade',
  label: 'Lager ausbauen',
  group: 'Lager & Kasse',
  fractions: gangFraction,
  minRank: 11,
});

/**
 * FRAKRECHTE 16.12.2026: Leitungsgaragen („leader“) und Spezialeinheiten-Garagen (SWAT/HRT/SF/Secret Service) –
 * garage.ts canOpenGarage, bisher Rang 10+. Die Alternativen (Spezialdienst mit GTF, Chef-Rollen) bleiben bestehen.
 */
export const RIGHT_LEADER_GARAGE = defineFractionRight({
  key: 'leaderGarage',
  label: 'Leitungs- und Spezialeinheiten-Garagen nutzen',
  group: 'Fahrzeuge',
  fractions: anyFraction,
  minRank: 10,
});

/** FRAKRECHTE 16.12.2026: Abschleppen in die Verwahrstelle (garage.ts tow, menu_veh_tow; DMV, bisher Rang 3+) */
export const RIGHT_TOW_SERVICE = defineFractionRight({
  key: 'towService',
  label: 'Fahrzeuge in die Verwahrstelle abschleppen',
  group: 'Fahrzeuge',
  fractions: [Fraction.DMV],
  minRank: 3,
});

/** FRAKRECHTE 16.12.2026: Fraktionsfahrzeuge beim Autohaus auf Fraktionskosten kaufen (dealer.ts buyFraction, Gangs, bisher Rang 12) */
export const RIGHT_GANG_DEALER = defineFractionRight({
  key: 'gangDealer',
  label: 'Fraktionsfahrzeuge beim Autohaus kaufen',
  group: 'Fahrzeuge',
  fractions: gangFraction,
  minRank: 12,
});
