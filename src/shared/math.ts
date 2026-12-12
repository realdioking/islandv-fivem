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

/** Auf zwei Nachkommastellen runden (Mengen, Liter, Promille, Stückpreise/Sätze) */
export const round2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * Phase 3 – Geld ohne Nachkomma (Betreiber: kaufmännisch runden): ganze Dollar, x,5 von null weg (2,5 → 3; −2,5 → −3).
 * Erst auf Cent, damit Gleitkomma-Reste (2,4999999) nicht falsch abrunden.
 */
export const roundMoney = (v: number): number => {
  if (!Number.isFinite(v)) return v;
  const r = Math.sign(v) * Math.round(round2(Math.abs(v)));
  return r === 0 ? 0 : r;
};
