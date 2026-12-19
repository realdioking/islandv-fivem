import { arg } from '../../shared/validation';
import { onClient } from '../core/events';
import { players, type IvPlayer } from '../core/player';

/**
 * Fahrzeug-Insassen: Sirenenton (Handler/ToggleSiren/ToggleSiren.cs, client vehicle/toggleSiren.js) und gemeinsamer
 * Wegpunkt (RemoteEvent/Players/PlayerCreateWaypoint.cs, client events/playerSetWaypointEvent.js).
 *
 * - toggleSiren (J im Fahrzeug): schaltet den Sirenenton des Fahrzeugs stumm/laut. Bestand: SharedData „sirenMuted“ +
 *   sirenStateChanged an alle; hier State Bag „sirenMuted“ am Fahrzeug (Clients setzen SetVehicleHasMutedSirens,
 *   auch beim Hereinstreamen). Wie im Bestand: jeder Insasse, jedes Fahrzeug.
 * - playerCreateWaypointForVehicle: Wegpunkt an alle anderen Insassen (player_setwaypoint).
 */
const vehicleOf = (p: IvPlayer) => GetVehiclePedIsIn(p.ped, false);

export function toggleSiren(p: IvPlayer): boolean | undefined {
  const veh = vehicleOf(p);
  if (!veh) return undefined;
  const st = Entity(veh).state;
  const muted = st.sirenMuted === undefined || st.sirenMuted === null ? true : !st.sirenMuted;
  st.set('sirenMuted', muted, true);
  return muted;
}

/** SIRENE-E 19.12.2026: E-Stufe „nur Blaulicht“ – nur der Fahrer setzt den Sirenenton seines Fahrzeugs */
export function setSirenMuted(p: IvPlayer, muted: boolean): boolean {
  const veh = vehicleOf(p);
  if (!veh || GetPedInVehicleSeat(veh, -1) !== p.ped) return false;
  Entity(veh).state.set('sirenMuted', muted, true);
  return true;
}

export function shareWaypoint(p: IvPlayer, x: number, y: number): number {
  const veh = vehicleOf(p);
  if (!veh) return 0;
  let n = 0;
  for (const o of players.all()) {
    if (o === p || vehicleOf(o) !== veh) continue;
    o.triggerEvent('player_setwaypoint', x, y);
    n++;
  }
  return n;
}

export function registerVehicleOccupants(): void {
  onClient('toggleSiren', [], (p) => {
    toggleSiren(p);
  });
  onClient('siren_setMuted', [arg.bool()] as const, (p, muted) => {
    setSirenMuted(p, muted);
  });
  onClient('playerCreateWaypointForVehicle', [arg.int(-20000, 20000), arg.int(-20000, 20000)] as const, (p, x, y) => {
    shareWaypoint(p, x, y);
  });
}
