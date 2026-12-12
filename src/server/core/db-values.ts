/**
 * Phase 1c – Lesen von DB-Werten (vorher in ~15 Dateien einzeln kopiert). Verhalten exakt wie die bisherigen Kopien.
 */

/** Zahl; NULL, fehlend oder keine Zahl → Ersatzwert (Standard 0) */
export const dbNum = (v: unknown, fallback = 0): number => (v === null || v === undefined || Number.isNaN(Number(v)) ? fallback : Number(v));

/** Wahrheitswert wie in MySQL: true oder 1 */
export const dbBool = (v: unknown): boolean => v === true || Number(v) === 1;
