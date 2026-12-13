import { defineSetting } from '../core/server-settings';
import { MINUTES_MS, tunedSetting } from '../core/tuning';

/**
 * DOJ-Paket (V068, 13.12.2026, Betreiberwunsch): Kaution, Anwaltszulassung, Durchsuchungsbeschlüsse.
 * Alle Zahlen live änderbar (/settings, Kategorie „Justiz“). Die Mindestränge liegen hier (und nicht in den
 * Fachmodulen), damit fraction/member-rights.ts ohne Import-Zyklus darauf verweisen kann – wie S_WARRANT_MIN_RANK.
 */
export const JUSTICE_CATEGORY = 'Justiz';

/* ---------- Kaution ---------- */
export const S_BAIL_MIN_RANK = defineSetting({
  key: 'doj.bailMinRank',
  label: 'Kaution: DOJ-Mindestrang zum Festsetzen/Aufheben',
  category: JUSTICE_CATEGORY,
  hint: 'Darunter nur mit Einzelrecht der DOJ-Leitung (Rang 4 = Attorney)',
  type: 'int',
  default: 4,
  min: 0,
  max: 12,
});
export const S_BAIL_MAX = defineSetting({
  key: 'doj.bailMax',
  label: 'Kaution: höchster Betrag ($)',
  category: JUSTICE_CATEGORY,
  type: 'int',
  default: 100_000,
  min: 1,
  max: 100_000_000,
});
export const S_BAIL_MIN_REMAINING = defineSetting({
  key: 'doj.bailMinRemainingMinutes',
  label: 'Kaution: Mindest-Resthaft zum Festsetzen (Minuten)',
  category: JUSTICE_CATEGORY,
  hint: 'Bei weniger Resthaft lohnt keine Kaution; 0 = immer möglich',
  type: 'int',
  default: 5,
  min: 0,
  max: 10_000,
});
export const S_BAIL_SHARE = defineSetting({
  key: 'doj.bailSharePercent',
  label: 'Kaution: Anteil an die DOJ-Kasse (%)',
  category: JUSTICE_CATEGORY,
  hint: 'Rest verfällt (Geldabfluss aus dem Spiel)',
  type: 'int',
  default: 100,
  min: 0,
  max: 100,
});

/* ---------- Anwaltszulassung ---------- */
export const S_LAWYER_MIN_RANK = defineSetting({
  key: 'doj.lawyerLicenseMinRank',
  label: 'Anwaltszulassung: DOJ-Mindestrang zum Erteilen/Entziehen',
  category: JUSTICE_CATEGORY,
  hint: 'Standard Leitung (Rang 10 = Attorney General); darunter nur mit Einzelrecht',
  type: 'int',
  default: 10,
  min: 0,
  max: 12,
});
export const S_LAWYER_MAX_DAYS = defineSetting({
  key: 'doj.lawyerLicenseMaxDays',
  label: 'Anwaltszulassung: höchste Befristung (Tage)',
  category: JUSTICE_CATEGORY,
  hint: '0 bei der Vergabe = unbefristet',
  type: 'int',
  default: 90,
  min: 1,
  max: 3650,
});
export const S_MANDATE_DAYS = defineSetting({
  key: 'doj.mandateDays',
  label: 'Mandat: Gültigkeit nach Zustimmung (Tage)',
  category: JUSTICE_CATEGORY,
  type: 'int',
  default: 7,
  min: 1,
  max: 90,
});

/* ---------- Durchsuchungsbeschlüsse ---------- */
export const S_SEARCH_APPROVE_MIN_RANK = defineSetting({
  key: 'doj.searchApproveMinRank',
  label: 'Durchsuchungsbeschluss: DOJ-Mindestrang zum Genehmigen/Ablehnen',
  category: JUSTICE_CATEGORY,
  hint: 'Darunter nur mit Einzelrecht der DOJ-Leitung (Rang 6 = Supervising Attorney)',
  type: 'int',
  default: 6,
  min: 0,
  max: 12,
});
export const S_SEARCH_REQUEST_MIN_RANK = defineSetting({
  key: 'doj.searchRequestMinRank',
  label: 'Durchsuchungsbeschluss: SAPD/FIB-Mindestrang zum Beantragen',
  category: JUSTICE_CATEGORY,
  type: 'int',
  default: 0,
  min: 0,
  max: 12,
});
/** Gültigkeit eines genehmigten Beschlusses (Standard 2 h); im Testserver-Schnellmodus 10 Minuten */
export const searchWarrantValidMs = tunedSetting(
  'doj.searchWarrantMinutes',
  'Durchsuchungsbeschluss: Gültigkeit',
  JUSTICE_CATEGORY,
  MINUTES_MS,
  120 * 60_000,
  10 * 60_000,
  { min: 5, max: 7 * 24 * 60 },
);
export const S_SEARCH_PENDING_HOURS = defineSetting({
  key: 'doj.searchPendingHours',
  label: 'Durchsuchungsbeschluss: Antrag verfällt ohne Entscheidung nach (Stunden)',
  category: JUSTICE_CATEGORY,
  type: 'int',
  default: 24,
  min: 1,
  max: 720,
});
export const S_SEARCH_VEHICLE_RELOCK_MINUTES = defineSetting({
  key: 'doj.searchVehicleRelockMinutes',
  label: 'Durchsuchungsbeschluss: Fahrzeug nach dem Öffnen wieder verriegeln nach (Minuten)',
  category: JUSTICE_CATEGORY,
  hint: '0 = bleibt offen',
  type: 'int',
  default: 10,
  min: 0,
  max: 240,
});
