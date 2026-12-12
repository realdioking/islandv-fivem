import { callRemote, onEvent } from '../core/events';
import { delay } from '../core/util';

/**
 * Fahrzeug-Insassen (client vehicle/toggleSiren.js, events/playerSetWaypointEvent.js):
 * - Sirenenton: State Bag „sirenMuted“ am Fahrzeug → SetVehicleHasMutedSirens (auch nach dem Hereinstreamen).
 * - Wegpunkt: RAGE meldete einen selbst gesetzten Wegpunkt über das eingebaute Event playerCreateWaypoint; FiveM hat
 *   keines – geprüft wird nur im Fahrzeug, einmal pro Sekunde. Ein von Mitfahrenden empfangener Wegpunkt wird nicht
 *   zurückgeschickt.
 */
let last = '';
const key = (x: number, y: number) => `${Math.trunc(x)}:${Math.trunc(y)}`;

/** Wegpunkt vom Server (player_setwaypoint) – merkt ihn, damit er nicht zurückgemeldet wird */
export function markWaypoint(x: number, y: number): void {
  last = key(x, y);
}

/** Ein Durchlauf der Wegpunkt-Prüfung; liefert die gemeldeten Koordinaten oder null */
export function checkWaypoint(): [number, number] | null {
  if (!GetVehiclePedIsIn(PlayerPedId(), false) || !IsWaypointActive()) {
    if (!IsWaypointActive()) last = '';
    return null;
  }
  const [x, y] = GetBlipInfoIdCoord(GetFirstBlipInfoId(8));
  const k = key(x ?? 0, y ?? 0);
  if (k === last) return null;
  last = k;
  const pos: [number, number] = [Math.trunc(x ?? 0), Math.trunc(y ?? 0)];
  callRemote('playerCreateWaypointForVehicle', pos[0], pos[1]);
  return pos;
}

async function applySiren(bagName: string, muted: unknown): Promise<void> {
  for (let i = 0; i < 20; i++) {
    const veh = GetEntityFromStateBagName(bagName);
    if (veh && DoesEntityExist(veh)) {
      SetVehicleHasMutedSirens(veh, muted === true);
      return;
    }
    await delay(250);
  }
}

export function initVehicleOccupants(): void {
  AddStateBagChangeHandler('sirenMuted', '', (bagName: string, _key: string, value: unknown) => {
    void applySiren(bagName, value);
  });
  onEvent('player_setwaypoint', (x: number, y: number) => markWaypoint(Number(x), Number(y)));
  setInterval(checkWaypoint, 1000);
}
