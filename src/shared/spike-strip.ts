/**
 * Nagelband (Item 239, server/world/placed-objects.ts) – gemeinsame Werte und Geometrie für Client-Erkennung und Tests.
 * 13.12.2026: echte Reifenwirkung (im Bestand war das Nagelband nur ein Objekt).
 */

/** Modell p_stinger_03 (PLACEABLES[239].model) */
export const SPIKE_STRIP_MODEL = 1276148988;
export const SPIKE_STRIP_ITEM = 239;
/** GTA-Reifenindizes 0–5 (vorn links/rechts, Mitte links/rechts, hinten links/rechts) → Bitmaske 1–63 */
export const SPIKE_TYRE_MASK_MAX = 0b111111;
/** Radknochen → GTA-Reifenindex (SetVehicleTyreBurst) */
export const WHEEL_BONES: readonly (readonly [bone: string, tyre: number])[] = [
  ['wheel_lf', 0],
  ['wheel_rf', 1],
  ['wheel_lm1', 2],
  ['wheel_rm1', 3],
  ['wheel_lr', 4],
  ['wheel_rr', 5],
];

export interface Xy {
  x: number;
  y: number;
}

/**
 * Schneidet die Strecke a → b (Radmittelpunkt vorher/jetzt, im lokalen Koordinatensystem des Nagelbands) das Rechteck
 * min–max (Modellabmessungen, um `margin` vergrößert)? Liang-Barsky – so wird auch ein schnell darüber rollendes Rad
 * erkannt, dessen Abtastpunkte vor und hinter dem schmalen Band liegen.
 */
export function segmentHitsRect(a: Xy, b: Xy, min: Xy, max: Xy, margin = 0): boolean {
  const x0 = min.x - margin;
  const x1 = max.x + margin;
  const y0 = min.y - margin;
  const y1 = max.y + margin;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return clip(-dx, a.x - x0) && clip(dx, x1 - a.x) && clip(-dy, a.y - y0) && clip(dy, y1 - a.y) && t0 <= t1;
}

/** Bitmaske → Reifenindizes */
export const tyresOf = (mask: number): number[] => WHEEL_BONES.map(([, t]) => t).filter((t) => (mask & (1 << t)) !== 0);
