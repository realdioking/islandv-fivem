import { callRemote, onEvent } from '../core/events';

/**
 * ECO-06 Nebenjobs – Port von module/job/job.js.
 * Bestand: Client wählte den nächsten Punkt zufällig aus der Liste und meldete nur „Punkt erreicht“ – der Server
 * prüfte keinen Ort (SEC-74). Jetzt schickt der Server genau einen Punkt (job_start / job_next mit [x,y,z]) und prüft
 * die Entfernung selbst. Checkpoint Typ 1, Radius 4, blau; Auslösung in 2 m, im Fahrzeug erst unter 10 km/h
 * (RAGE getSpeed() * 4.8 – Bestand, unverändert übernommen).
 */
let point: [number, number, number] | null = null;
let marker = 0;
let tick = 0;
let waiting = false;
/** Audit 12.12.2026: Zeitpunkt der letzten Meldung – ohne Serverantwort nach 3 s Punkt wiederherstellen (wie cpjail.ts) */
let waitingSince = 0;
const SERVER_TIMEOUT_MS = 3000;
/** Nach Ablehnung erst wieder auslösen, wenn der Punkt verlassen wurde */
let mustLeave = false;

function clearMarker(): void {
  if (marker) DeleteCheckpoint(marker);
  marker = 0;
}

function show(p: unknown, leave = false): void {
  clearMarker();
  waiting = false;
  mustLeave = leave;
  if (!Array.isArray(p) || p.length < 3) return;
  point = [Number(p[0]), Number(p[1]), Number(p[2])];
  SetNewWaypoint(point[0], point[1]);
  marker = CreateCheckpoint(1, point[0], point[1], point[2] - 1, 0, 0, 0, 4, 0, 0, 255, 30, 0);
  if (!tick) tick = setTick(frame);
}

function stop(): void {
  clearMarker();
  point = null;
  waiting = false;
  if (tick) clearTick(tick);
  tick = 0;
}

function frame(): void {
  if (!point) return;
  if (waiting && GetGameTimer() - waitingSince > SERVER_TIMEOUT_MS) {
    // Audit 12.12.2026: Server antwortete nicht – Checkpoint wieder anzeigen und erneut auslösen lassen
    waiting = false;
    if (!marker) marker = CreateCheckpoint(1, point[0], point[1], point[2] - 1, 0, 0, 0, 4, 0, 0, 255, 30, 0);
  }
  if (waiting) return;
  const ped = PlayerPedId();
  const [x, y, z] = GetEntityCoords(ped, true) as number[];
  const d = Math.hypot(x! - point[0], y! - point[1], z! - point[2]);
  if (mustLeave) {
    if (d > 4) mustLeave = false;
    return;
  }
  if (d > 2) return;
  const veh = GetVehiclePedIsIn(ped, false);
  if (veh && GetEntitySpeed(veh) * 4.8 > 10) return;
  waiting = true;
  waitingSince = GetGameTimer();
  clearMarker();
  callRemote('job_checkPoint');
}

export function initJobs(): void {
  onEvent('job_start', (p: unknown) => show(p));
  onEvent('job_next', (p: unknown) => show(p));
  onEvent('job_stop', () => stop());
  // Server lehnte ab (z. B. falsches Fahrzeug): Punkt bleibt, erneut versuchen nach Verlassen
  onEvent('job_retry', (p: unknown) => show(p, true));
}
