/**
 * HANDLING2 19.12.2026 (Betreiber: „mein ingame Fahrzeughandling system soll die handling meta überschreiben“):
 * Das Balancing speichert und zeigt Werte in den Einheiten der handling.meta (so, wie sie in Add-on-Dateien stehen).
 * GTA rechnet beim Laden einige Felder in Spieleinheiten um; Get-/SetVehicleHandlingFloat arbeiten mit den
 * umgerechneten Werten:
 * - fInitialDriveMaxFlatVel: handling.meta in km/h-Basis → intern ÷ 3,6 (m/s)
 * - fSteeringLock: handling.meta in Grad → intern Bogenmaß
 * Alle anderen Felder aus HANDLING_FIELDS (balance/index.ts) werden unverändert übernommen.
 *
 * Ingame-Gegenprobe: Das Balancing-Panel zeigt für das eigene Fahrzeug den Wert aus der handling.meta (aus dem
 * Spielwert zurückgerechnet). Steht dort für ein bekanntes Fahrzeug nicht der Wert aus seiner handling.meta, stimmt
 * die Umrechnung des Felds nicht.
 */
type Conv = { toGame: (meta: number) => number; toMeta: (game: number) => number };

const CONVERSIONS: Readonly<Record<string, Conv>> = {
  fInitialDriveMaxFlatVel: { toGame: (v) => v / 3.6, toMeta: (v) => v * 3.6 },
  fSteeringLock: { toGame: (v) => (v * Math.PI) / 180, toMeta: (v) => (v * 180) / Math.PI },
};

/** Felder, deren Spieleinheit von der handling.meta abweicht */
export const CONVERTED_HANDLING_FIELDS: readonly string[] = Object.freeze(Object.keys(CONVERSIONS));

/** handling.meta-Wert → Wert für SetVehicleHandlingFloat */
export function handlingToGame(field: string, meta: number): number {
  const c = Object.prototype.hasOwnProperty.call(CONVERSIONS, field) ? CONVERSIONS[field] : undefined;
  return c ? c.toGame(meta) : meta;
}

/** Wert aus GetVehicleHandlingFloat → handling.meta-Einheit (auf 4 Nachkommastellen gerundet) */
export function handlingToMeta(field: string, game: number): number {
  const c = Object.prototype.hasOwnProperty.call(CONVERSIONS, field) ? CONVERSIONS[field] : undefined;
  const v = c ? c.toMeta(game) : game;
  return Math.round(v * 10_000) / 10_000;
}
