/**
 * Gesamtprüfung 13.12.2026 (Performance, Fund 7): Blitzer-Prüfung ohne Native je Kamera.
 *
 * Bisher alle 100 ms GetDistanceBetweenCoords je Blitzer. Jetzt Abstand in JS und Takt SPEEDCAM_CHECK_MS (250 ms),
 * bei schneller Fahrt weiter 100 ms (nextCheckDelay). Damit auch bei hoher Geschwindigkeit oder kleinem Radius kein
 * Blitzer „übersprungen“ wird, zählt nicht nur der aktuelle Punkt, sondern die seit dem letzten Takt gefahrene Strecke:
 * Blitzer gilt als erreicht, wenn die Strecke vom letzten zum aktuellen Punkt den Radius schneidet. Sprünge
 * (Teleport, Wiedereinstieg) über MAX_SEGMENT_M zählen nur mit dem aktuellen Punkt.
 */
export const SPEEDCAM_CHECK_MS = 250;
/**
 * Bei schneller Fahrt (über FAST_SPEED_MS m/s ≈ 90 km/h) weiterhin im bisherigen 100-ms-Takt: der Server prüft die
 * Meldung gegen seine Position (Radius + 15 m, vehicles/speedcam.ts) – der Punkt bei der Meldung soll also wie bisher
 * höchstens ~8 m hinter dem Radius liegen. Langsamer reicht 250 ms (≤ 6 m Strecke je Takt).
 */
export const SPEEDCAM_FAST_CHECK_MS = 100;
export const FAST_SPEED_MS = 25;
export const nextCheckDelay = (speedMs: number): number => (speedMs > FAST_SPEED_MS ? SPEEDCAM_FAST_CHECK_MS : SPEEDCAM_CHECK_MS);
/** längste gewertete Strecke je Takt (≈ 1 400 km/h bei 250 ms) – darüber war es ein Sprung */
export const MAX_SEGMENT_M = 100;

export type V3 = readonly [number, number, number];

/** Quadrat des Abstands von Punkt p zur Strecke a→b (3D) */
export function segmentDistanceSq(a: V3, b: V3, p: V3): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = dx * dx + dy * dy + dz * dz;
  let t = len > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy + (p[2] - a[2]) * dz) / len : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = a[0] + t * dx - p[0];
  const y = a[1] + t * dy - p[1];
  const z = a[2] + t * dz - p[2];
  return x * x + y * y + z * z;
}

/** Liegt der Blitzer (Radius `distance`) auf der Strecke prev→cur bzw. – ohne prev oder bei Sprung – am Punkt cur? */
export function inCameraRange(prev: V3 | null, cur: V3, cam: { x: number; y: number; z: number; distance: number }): boolean {
  const p: V3 = [cam.x, cam.y, cam.z];
  const r2 = cam.distance * cam.distance;
  if (prev) {
    const dx = cur[0] - prev[0];
    const dy = cur[1] - prev[1];
    const dz = cur[2] - prev[2];
    if (dx * dx + dy * dy + dz * dz <= MAX_SEGMENT_M * MAX_SEGMENT_M) return segmentDistanceSq(prev, cur, p) <= r2;
  }
  return segmentDistanceSq(cur, cur, p) <= r2;
}
