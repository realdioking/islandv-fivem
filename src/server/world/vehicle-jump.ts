import { characters } from '../character/character';
import { players, type IvPlayer, type Vec3 } from '../core/player';
import { distance3 } from '../../shared/math';

/**
 * JUMPVEH 19.12.2026 (Betreiber: „jumppoints auch mit fahrzeug nutzen … wenn man im fahrzeug am jumppoint E drückt“):
 * Versetzt ein Fahrzeug samt Insassen. Erlaubt nur an Jumppoints mit `jumppoint.vehicle` = 1 (places.ts, elevator.ts).
 *
 * Der Server prüft Fahrer, Schloss, Flag und freie Ausfahrt; das Versetzen selbst macht der Client des Fahrers (ihm
 * gehört das Fahrzeug): einfrieren, versetzen, auf die Kollision des Ziels warten, aufsetzen (client/modules/vehicle-jump.ts).
 */
/** Das Fahrzeug ist breiter als eine Person, daher mehr Spielraum als die 1,5 m zu Fuß */
export const VEHICLE_JUMP_RANGE = 4;
/** Steht ein anderes Fahrzeug so nah am Ziel, ist die Ausfahrt blockiert */
const EXIT_CLEARANCE = 4;

export const FOOT_ONLY = 'Hier kommst du nur zu Fuß durch.';

/** Fahrzeug, in dem der Spieler sitzt (0 = zu Fuß) */
export const vehicleOf = (p: IvPlayer): number => GetVehiclePedIsIn(p.ped, false);

function exitBlocked(p: IvPlayer, veh: number, to: Vec3): boolean {
  return (GetAllVehicles() as number[]).some((v) => {
    if (v === veh || !DoesEntityExist(v) || GetEntityRoutingBucket(v) !== p.dimension) return false;
    const [x = 0, y = 0, z = 0] = GetEntityCoords(v) as number[];
    return distance3({ x, y, z }, to) < EXIT_CLEARANCE;
  });
}

/** Fahrzeug mit allen Insassen nach `to` versetzen; liefert eine Fehlermeldung oder null */
export function jumpVehicle(p: IvPlayer, veh: number, to: Vec3, heading: number | null): string | null {
  if (GetPedInVehicleSeat(veh, -1) !== p.ped) return 'Das kann nur der Fahrer.';
  if (exitBlocked(p, veh, to)) return 'Die andere Seite ist durch ein Fahrzeug blockiert.';
  for (const o of players.all()) {
    if (vehicleOf(o) !== veh) continue;
    o.markServerMove(); // Anti-Cheat, Rennen, Schmuggel: vom Server veranlasst
    if (o.accountId !== null) characters.get(o.accountId)?.exitHouseAndJumppoint();
  }
  p.triggerEvent('iv:jump:vehicle', NetworkGetNetworkIdFromEntity(veh), to.x, to.y, to.z, heading);
  return null;
}
