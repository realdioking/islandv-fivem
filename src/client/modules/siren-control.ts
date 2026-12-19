import { callRemote } from '../core/events';

/**
 * SIRENE-E 19.12.2026 (Betreiber): „es soll wieder auf E laufen, wenn das blaulicht und sirene an ist und man nochmal E
 * drückt soll sirene ausgehen aber blaulicht an bleiben und wenn man dann erst nochmal E drückt geht es aus“.
 *
 * Fahrer eines Einsatzfahrzeugs (Fahrzeugklasse 18), E kurz tippen:
 *   aus → Blaulicht + Sirene → nur Blaulicht (Sirene stumm) → aus
 * E gedrückt halten (ab HOLD_MS) hupt wie bisher. Die Spiel-eigene E-Umschaltung (Steuerung 86) ist dafür im
 * Einsatzfahrzeug gesperrt. Blaulicht: SetVehicleSiren (vom Fahrer synchronisiert); Sirenenton: State Bag
 * „sirenMuted“ über den Server (siren_setMuted, vehicles/occupants.ts) – alle Clients setzen SetVehicleHasMutedSirens.
 * J schaltet den Ton weiterhin zusätzlich um. Tick nur, solange man Fahrer eines Einsatzfahrzeugs ist.
 */
export const EMERGENCY_CLASS = 18;
export const HORN_CONTROL = 86;
export const HOLD_MS = 300;

export type SirenStep = { lights: boolean; muted: boolean };

/** nächster Zustand beim kurzen Tippen auf E */
export function nextSirenStep(lights: boolean, muted: boolean): SirenStep {
  if (!lights) return { lights: true, muted: false };
  if (!muted) return { lights: true, muted: true };
  return { lights: false, muted: false };
}

let tick: number | null = null;
let pressedAt = 0;
let horn = false;

function driverEmergencyVehicle(): number {
  const ped = PlayerPedId();
  const veh = GetVehiclePedIsIn(ped, false);
  if (!veh || GetPedInVehicleSeat(veh, -1) !== ped || GetVehicleClass(veh) !== EMERGENCY_CLASS) return 0;
  return veh;
}

function frame(): void {
  const veh = driverEmergencyVehicle();
  if (!veh) return stopTick();
  DisableControlAction(0, HORN_CONTROL, true);
  if (IsDisabledControlJustPressed(0, HORN_CONTROL)) {
    pressedAt = GetGameTimer();
    horn = false;
  }
  if (pressedAt && IsDisabledControlPressed(0, HORN_CONTROL) && GetGameTimer() - pressedAt >= HOLD_MS) {
    horn = true;
    StartVehicleHorn(veh, 100, GetHashKey('HELDDOWN'), false);
  }
  if (pressedAt && IsDisabledControlJustReleased(0, HORN_CONTROL)) {
    if (!horn) {
      const muted = Entity(veh).state.sirenMuted === true;
      const next = nextSirenStep(IsVehicleSirenOn(veh), muted);
      SetVehicleSiren(veh, next.lights);
      SetVehicleHasMutedSirens(veh, next.muted);
      if (next.muted !== muted) callRemote('siren_setMuted', next.muted);
    }
    pressedAt = 0;
    horn = false;
  }
}

function stopTick(): void {
  if (tick !== null) clearTick(tick);
  tick = null;
  pressedAt = 0;
  horn = false;
}

export function initSirenControl(): void {
  setInterval(() => {
    if (tick === null && driverEmergencyVehicle()) tick = setTick(frame);
  }, 500);
}
