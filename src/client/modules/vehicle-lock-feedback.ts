import { onEvent } from '../core/events';
import { indicatorStates, lockFeedbackPattern } from '../../shared/lock-feedback';

/**
 * Hupe und Lichtsignal beim Auf-/Abschließen (Betreiberwunsch 13.12.2026; Server: vehicles/lock-feedback.ts,
 * Ablauf: shared/lock-feedback.ts). Jeder Client in Reichweite spielt das Signal an seiner gestreamten Kopie ab;
 * ist das Fahrzeug hier nicht gestreamt, passiert nichts.
 *
 * Kein Dauer-Tick: Hupstöße und Lichtphasen laufen über kurze setTimeout-Aufrufe. Nur solange irgendwo Lichter an
 * sind, läuft ein Tick für die Bremsleuchten (SetVehicleBrakeLights wirkt nur für den aktuellen Frame) – er endet mit
 * der letzten Lichtphase (höchstens ~0,7 s).
 *
 * Ursprungszustand: SetVehicleLights(…, 0) gibt die Scheinwerfer an die normale Steuerung zurück (eingeschaltetes
 * Fahrlicht des Fahrers bleibt also an, ausgeschaltetes aus); die Blinker werden auf den vorher gelesenen Stand
 * zurückgesetzt (Warnblinker/Blinker des Fahrers bleiben erhalten). Das Projekt setzt SetVehicleLights sonst
 * nirgends, daher gibt es keinen anderen Skriptzustand, der überschrieben werden könnte.
 */
const HORN_MODE = 'HELDDOWN';
/**
 * Fahrzeuge mit laufendem Signal. LOCKSIG 19.12.2026: Ein neues Signal für dasselbe Fahrzeug bricht das laufende ab
 * (Timer weg, Lichter zurück) und startet sofort – vorher wurde es bis zum Ende ignoriert, schnelles Auf- und wieder
 * Zuschließen zeigte dann kein Abschließsignal.
 */
const running = new Map<number, { timers: ReturnType<typeof setTimeout>[]; indicatorMask: number }>();
/** Fahrzeuge, deren Leuchten gerade an sind (Bremsleuchten pro Frame) */
const lit = new Set<number>();
let brakeTick: number | undefined;

function syncBrakeTick(): void {
  if (lit.size > 0 && brakeTick === undefined) {
    brakeTick = setTick(() => {
      for (const veh of lit) if (DoesEntityExist(veh)) SetVehicleBrakeLights(veh, true);
    });
  } else if (lit.size === 0 && brakeTick !== undefined) {
    clearTick(brakeTick);
    brakeTick = undefined;
  }
}

function lightsOn(veh: number): void {
  if (!DoesEntityExist(veh)) return;
  SetVehicleLights(veh, 2);
  SetVehicleIndicatorLights(veh, 0, true);
  SetVehicleIndicatorLights(veh, 1, true);
  SetVehicleBrakeLights(veh, true);
  lit.add(veh);
  syncBrakeTick();
}

function lightsRestore(veh: number, indicatorMask: number): void {
  lit.delete(veh);
  syncBrakeTick();
  if (!DoesEntityExist(veh)) return;
  SetVehicleLights(veh, 0);
  const [right, left] = indicatorStates(indicatorMask);
  SetVehicleIndicatorLights(veh, 0, right);
  SetVehicleIndicatorLights(veh, 1, left);
}

/** Bricht ein laufendes Signal ab und stellt den Ursprungszustand her; liefert die ursprüngliche Blinker-Maske */
function abort(veh: number): number | null {
  const run = running.get(veh);
  if (!run) return null;
  for (const t of run.timers) clearTimeout(t);
  running.delete(veh);
  if (lit.has(veh)) lightsRestore(veh, run.indicatorMask);
  return run.indicatorMask;
}

/** Spielt das Signal am Fahrzeug ab (ein laufendes wird ersetzt); false, wenn das Fahrzeug nicht existiert */
export function playLockFeedback(veh: number, locked: boolean, horn: boolean): boolean {
  if (!veh || !DoesEntityExist(veh)) return false;
  // Blinker-Stand von vor dem ersten Signal behalten (das laufende hat die Blinker selbst eingeschaltet)
  const indicatorMask = abort(veh) ?? GetVehicleIndicatorLights(veh);
  const pattern = lockFeedbackPattern(locked, horn);
  const timers: ReturnType<typeof setTimeout>[] = [];
  running.set(veh, { timers, indicatorMask });
  for (const [at, ms] of pattern.horns) {
    timers.push(
      setTimeout(() => {
        if (DoesEntityExist(veh)) StartVehicleHorn(veh, ms, HORN_MODE, false);
      }, at),
    );
  }
  for (const [start, end] of pattern.lights) {
    timers.push(setTimeout(() => lightsOn(veh), start));
    timers.push(setTimeout(() => lightsRestore(veh, indicatorMask), end));
  }
  timers.push(setTimeout(() => running.delete(veh), pattern.durationMs));
  return true;
}

export function initVehicleLockFeedback(): void {
  onEvent('veh_lockFeedback', (netId: unknown, locked: unknown, horn: unknown) => {
    const id = Number(netId);
    if (!Number.isInteger(id) || id <= 0 || typeof locked !== 'boolean' || typeof horn !== 'boolean') return;
    if (!NetworkDoesNetworkIdExist(id)) return; // nicht gestreamt → nichts tun
    playLockFeedback(NetToVeh(id), locked, horn);
  });
}
