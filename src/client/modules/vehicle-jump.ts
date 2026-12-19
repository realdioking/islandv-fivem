import { callLocal, onEvent } from '../core/events';
import { delay } from '../core/util';

/**
 * JUMPVEH 19.12.2026: Fahrzeug über einen Jumppoint versetzen (Server: world/vehicle-jump.ts). Läuft beim Fahrer, weil
 * ihm das Fahrzeug gehört. Das Fahrzeug bleibt eingefroren, bis die Kollision am Ziel geladen ist – sonst fiele es
 * durch den Boden. Motor, Insassen und Schäden bleiben unverändert.
 */
const FADE_MS = 250;
const COLLISION_TIMEOUT_MS = 5000;

const notify = (text: string) => callLocal('notification_send', JSON.stringify({ color: 'red', header: 'Jumppoint', text, time: 5000 }));

let busy = false;

export async function jumpWithVehicle(netId: number, x: number, y: number, z: number, heading: number | null): Promise<boolean> {
  const ped = PlayerPedId();
  const veh = GetVehiclePedIsIn(ped, false);
  if (busy || !veh || NetworkGetNetworkIdFromEntity(veh) !== netId || GetPedInVehicleSeat(veh, -1) !== ped) return false;
  // Ein Anhänger bliebe zurück oder würde quer durch die Karte gezogen
  if (IsVehicleAttachedToTrailer(veh)) {
    notify('Häng zuerst den Anhänger ab.');
    return false;
  }
  busy = true;
  try {
    DoScreenFadeOut(FADE_MS);
    await delay(FADE_MS);
    if (!DoesEntityExist(veh) || GetVehiclePedIsIn(PlayerPedId(), false) !== veh) return false;
    const r = heading ?? GetEntityHeading(veh);
    SetEntityVelocity(veh, 0, 0, 0);
    FreezeEntityPosition(veh, true);
    RequestCollisionAtCoord(x, y, z);
    SetEntityCoordsNoOffset(veh, x, y, z, false, false, false);
    SetEntityRotation(veh, 0, 0, r, 2, true);
    const until = GetGameTimer() + COLLISION_TIMEOUT_MS;
    while (DoesEntityExist(veh) && !HasCollisionLoadedAroundEntity(veh) && GetGameTimer() < until) {
      RequestCollisionAtCoord(x, y, z);
      await delay(50);
    }
    if (DoesEntityExist(veh)) SetVehicleOnGroundProperly(veh);
    SetGameplayCamRelativeHeading(0);
    return true;
  } finally {
    if (DoesEntityExist(veh)) FreezeEntityPosition(veh, false);
    DoScreenFadeIn(FADE_MS);
    busy = false;
  }
}

export function initVehicleJump(): void {
  onEvent('iv:jump:vehicle', (netId: number, x: number, y: number, z: number, heading: number | null) =>
    jumpWithVehicle(Number(netId), Number(x), Number(y), Number(z), typeof heading === 'number' ? heading : null),
  );
}
