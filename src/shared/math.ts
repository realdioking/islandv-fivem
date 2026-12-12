/**
 * Phase 1c – gemeinsame Rechenhelfer (vorher in ~20 Dateien einzeln kopiert).
 * Verhalten exakt wie die bisherigen Kopien.
 */
export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** Abstand im Raum (Math.hypot über x/y/z) */
export const distance3 = (a: Point3, b: Point3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Auf Cent runden wie bisher überall: Math.round(v * 100) / 100 (Geld ohne Nachkomma folgt in Phase 3) */
export const round2 = (v: number): number => Math.round(v * 100) / 100;
