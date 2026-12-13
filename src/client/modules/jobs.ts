import { callRemote, onEvent } from '../core/events';

/**
 * ECO-06 Nebenjobs – Port von module/job/job.js.
 * Bestand: Client wählte den nächsten Punkt zufällig aus der Liste und meldete nur „Punkt erreicht“ – der Server
 * prüfte keinen Ort (SEC-74). Jetzt schickt der Server genau einen Punkt (job_start / job_next mit [x,y,z]) und prüft
 * die Entfernung selbst. Checkpoint Typ 1, Radius 4, blau; Auslösung in 2 m, im Fahrzeug erst unter 10 km/h
 * (RAGE getSpeed() * 4.8 – Bestand, unverändert übernommen).
 *
 * 12.12.2026 Routenjobs (Trucker/Lieferfahrer/Busfahrer): Der Punkt darf einen 4. Wert tragen – den Radius, den der
 * Server prüft (Truck/Bus größer). Checkpoint in diesem Radius, Auslösung bei der Hälfte (mind. 2 m). Ohne 4. Wert
 * exakt wie bisher (Radius 4, Auslösung 2 m). „job_trailer“: Anhänger ankuppeln, sobald der Spieler am Steuer sitzt.
 */
let point: [number, number, number] | null = null;
let radius = 4;
let marker = 0;
let tick = 0;
let waiting = false;
/**
 * Audit 12.12.2026: ohne Serverantwort Punkt wiederherstellen (wie cpjail.ts). Prüfung 12.12.2026: Die Arbeitszeit am
 * Punkt (Server: progress_value mit Sekunden, z. B. 10 s Abladen) ist länger als 3 s – bisher erschien der Marker
 * mitten im Abladen wieder und der Punkt wurde mehrfach gemeldet. Jetzt verlängert progress_value die Frist auf
 * Arbeitszeit + Puffer; Ende kommt mit job_next/job_retry.
 */
let waitUntil = 0;
const SERVER_TIMEOUT_MS = 3000;
/** Nach Ablehnung erst wieder auslösen, wenn der Punkt verlassen wurde */
let mustLeave = false;

function createMarker(pt: [number, number, number]): number {
  return CreateCheckpoint(1, pt[0], pt[1], pt[2] - 1, 0, 0, 0, radius, 0, 0, 255, 30, 0);
}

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
  const r = Number(p[3]);
  radius = Number.isFinite(r) && r > 0 ? Math.min(r, 20) : 4;
  SetNewWaypoint(point[0], point[1]);
  marker = createMarker(point);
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
  if (waiting && GetGameTimer() > waitUntil) {
    // Audit 12.12.2026: Server antwortete nicht – Checkpoint wieder anzeigen und erneut auslösen lassen
    waiting = false;
    if (!marker) marker = createMarker(point);
  }
  if (waiting) return;
  const ped = PlayerPedId();
  const [x, y, z] = GetEntityCoords(ped, true) as number[];
  const d = Math.hypot(x! - point[0], y! - point[1], z! - point[2]);
  if (mustLeave) {
    if (d > radius) mustLeave = false;
    return;
  }
  if (d > Math.max(2, radius / 2)) return;
  const veh = GetVehiclePedIsIn(ped, false);
  if (veh && GetEntitySpeed(veh) * 4.8 > 10) return;
  waiting = true;
  waitUntil = GetGameTimer() + SERVER_TIMEOUT_MS;
  clearMarker();
  callRemote('job_checkPoint');
}

/** Trucker: Anhänger ankuppeln (höchstens 60 s versuchen; sonst rückwärts heranfahren – GTA kuppelt dann selbst) */
let trailerTimer: ReturnType<typeof setInterval> | null = null;
function attachTrailer(vehNet: unknown, trailerNet: unknown): void {
  if (trailerTimer) clearInterval(trailerTimer);
  const started = GetGameTimer();
  trailerTimer = setInterval(() => {
    const done = () => {
      if (trailerTimer) clearInterval(trailerTimer);
      trailerTimer = null;
    };
    if (GetGameTimer() - started > 60_000) return done();
    const vn = Number(vehNet);
    const tn = Number(trailerNet);
    if (!NetworkDoesNetworkIdExist(vn) || !NetworkDoesNetworkIdExist(tn)) return;
    const veh = NetToVeh(vn);
    const trailer = NetToVeh(tn);
    if (!veh || !trailer) return;
    if (IsVehicleAttachedToTrailer(veh)) return done();
    if (GetPedInVehicleSeat(veh, -1) !== PlayerPedId()) return;
    if (!NetworkHasControlOfEntity(trailer)) {
      NetworkRequestControlOfEntity(trailer);
      return;
    }
    AttachVehicleToTrailer(veh, trailer, 1.1);
  }, 500);
}

export function initJobs(): void {
  onEvent('job_start', (p: unknown) => show(p));
  onEvent('job_next', (p: unknown) => show(p));
  onEvent('job_stop', () => {
    stop();
    if (trailerTimer) clearInterval(trailerTimer);
    trailerTimer = null;
  });
  onEvent('job_trailer', (vehNet: unknown, trailerNet: unknown) => attachTrailer(vehNet, trailerNet));
  // Server hat den Punkt angenommen und startet die Arbeitszeit (Sekunden): Frist bis dahin + Puffer verlängern
  onEvent('progress_value', (seconds: unknown) => {
    const s = Number(seconds);
    if (waiting && Number.isFinite(s) && s > 0) waitUntil = Math.max(waitUntil, GetGameTimer() + s * 1000 + SERVER_TIMEOUT_MS);
  });
  // Server lehnte ab (z. B. falsches Fahrzeug): Punkt bleibt, erneut versuchen nach Verlassen
  onEvent('job_retry', (p: unknown) => show(p, true));
}
