import type { Queryable } from '../core/db';
import type { Vec3 } from '../core/player';

/**
 * Krankenhäuser (Load/LoadHospitals.cs): Einladepunkte (hospital_loadingpoint, für den RTW) und OP-Plätze
 * (hospital_operating_room, dort wird mit Defibrilator behandelt).
 */
export interface LoadingPoint extends Vec3 {
  id: number;
  hospitalId: number;
}
export interface OperationPoint extends Vec3 {
  id: number;
  r: number;
  hospitalId: number;
}

let loading: LoadingPoint[] = [];
let operation: OperationPoint[] = [];

export async function loadHospitals(q: Queryable): Promise<{ loading: number; operation: number }> {
  const lp = await q.query('SELECT * FROM `hospital_loadingpoint`');
  const op = await q.query('SELECT * FROM `hospital_operating_room`');
  loading = lp.map((r) => ({ id: Number(r.id), x: Number(r.x), y: Number(r.y), z: Number(r.z), hospitalId: Number(r.hospitalID) }));
  operation = op.map((r) => ({ id: Number(r.id), x: Number(r.x), y: Number(r.y), z: Number(r.z), r: Number(r.r), hospitalId: Number(r.hospitalID) }));
  return { loading: loading.length, operation: operation.length };
}
export function setHospitals(l: LoadingPoint[], o: OperationPoint[]): void {
  loading = l;
  operation = o;
}
export function loadingPoints(): readonly LoadingPoint[] {
  return loading;
}
export function operationPoints(): readonly OperationPoint[] {
  return operation;
}

/** respawnCharacter: Krankenhaus nach Nord-Süd-Lage der Todesposition */
export function respawnHospital(y: number): Vec3 & { heading: number } {
  if (y <= 2372.2908) return { x: 298.63123, y: -584.54846, z: 43.260834, heading: 76.75385 };
  if (y <= 5555.8057) return { x: 1817.1394, y: 3677.0713, z: 34.270035, heading: 31.364119 };
  return { x: -255.66638, y: 6322.395, z: 32.4089, heading: 131.19057 };
}
