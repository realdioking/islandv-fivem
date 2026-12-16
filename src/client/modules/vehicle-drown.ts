/**
 * DROWN 16.12.2026 (Betreibermeldung „Woran liegt es, dass Fahrzeuge unter Wasser nicht kaputt gehen?“).
 *
 * In GTA geht ein Landfahrzeug unter Wasser aus („ertrunken“). Der Port setzte den Motor aber jede Frame aus dem
 * State Bag „engine“ durch (vehicles.ts: SetVehicleUndriveable false + SetVehicleEngineOn) und hob den Zustand damit
 * wieder auf – das betraf jedes Fahrzeug, nicht nur /veh. Jetzt: Landfahrzeug mit Wasser bis über den Motor → der
 * Motor wird nicht mehr erzwungen und die Motor-Gesundheit auf 0 gesetzt. Der Server übernimmt das über den
 * bestehenden Weg (driveStep liest GetVehicleEngineHealth → Motor aus, Zustand 0; Start erst nach Reparatur).
 *
 * Boote, Jetskis, U-Boote (Klasse 14) und Amphibienfahrzeuge sind ausgenommen.
 */

/** Anteil des Fahrzeugs unter Wasser (GetEntitySubmergedLevel 0…1), ab dem es als ertrunken gilt */
export const DROWN_SUBMERGED_LEVEL = 0.6;
/** Fahrzeugklasse Boote (inkl. U-Boote) */
const CLASS_BOATS = 14;

export interface DrownInput {
  inWater: boolean;
  submerged: number;
  vehicleClass: number;
  /** Boot, Jetski oder Amphibienfahrzeug (Modellprüfung) */
  waterCapable: boolean;
}

/** Reine Entscheidung (testbar): ist das Fahrzeug ertrunken? */
export function isDrownedState(s: DrownInput): boolean {
  if (!s.inWater || s.waterCapable || s.vehicleClass === CLASS_BOATS) return false;
  return Number.isFinite(s.submerged) && s.submerged >= DROWN_SUBMERGED_LEVEL;
}

/** Ertrunken? – billige Prüfung zuerst (IsEntityInWater), Modellprüfungen nur im Wasser */
export function isVehicleDrowned(veh: number): boolean {
  if (!IsEntityInWater(veh)) return false;
  const model = GetEntityModel(veh);
  return isDrownedState({
    inWater: true,
    submerged: GetEntitySubmergedLevel(veh),
    vehicleClass: GetVehicleClass(veh),
    waterCapable: IsThisModelABoat(model) || IsThisModelAJetski(model) || IsThisModelAnAmphibiousCar(model) || IsThisModelAnAmphibiousQuadbike(model),
  });
}

/** Motor eines ertrunkenen Fahrzeugs dauerhaft aus (nur der simulierende Client darf die Gesundheit setzen) */
export function drownVehicle(veh: number): void {
  if (GetVehicleEngineHealth(veh) > 0) SetVehicleEngineHealth(veh, 0);
  if (GetIsVehicleEngineRunning(veh)) SetVehicleEngineOn(veh, false, true, true);
  SetVehicleUndriveable(veh, true);
}
