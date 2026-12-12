import { callRemote, onEvent } from '../core/events';
import { delay } from '../core/util';

/**
 * Helikamera (IslandV-Client/helicam/index.js). G öffnet/schließt (Server prüft Fraktion 2/3/7 + Helikopter),
 * Maus dreht, Mausrad/Zoom-Tasten zoomen, Rechtsklick wechselt Nacht-/Wärmebild, Leertaste fokussiert ein Fahrzeug
 * bzw. einen Spieler (erneut: lösen), Q scannt (10 s; Bestand: S), E schaltet den Suchscheinwerfer (wird synchronisiert).
 *
 * Unterschiede zum Bestand (technisch): Spotlight-Sync alle 100 ms statt jedes zweite Frame (Server-Rate-Limit, der
 * Empfänger zeigt den Schein ohnehin 150 ms lang); Scan auf Q (Steuerung 44/85, Betreiberwunsch 12.12.2026), weil der
 * Pilot jetzt mit W/A/S/D und Numpad weiterfliegen kann (Bestand: alle Steuerungen gesperrt, Scan auf S);
 * E über die Tastenbelegung in keybinds.ts (helicamActive()).
 */
const FOV_MAX = 80.0;
const FOV_MIN = 10.0;
const ZOOM_SPEED = 2.0;
const SPEED_LR = 3.0;
const SPEED_UD = 3.0;
const TOGGLE_VISION = 25;
const TOGGLE_LOCK_ON = 22;
/** Q: INPUT_COVER (44), im Fahrzeug zusätzlich INPUT_VEH_RADIO_WHEEL (85) */
const SCAN_KEYS = [44, 85];
/**
 * Flugsteuerung, die für den Piloten in der Helikamera frei bleibt (Betreiberwunsch 12.12.2026):
 * W/S Schub (87/88), A/D Gieren (89/90), Numpad 4/6 Rollen (107–109), Numpad 8/5 Nicken (110–112),
 * dazu die allgemeinen Fahrzeug-Achsen (71/72 Gas/Bremse, 59–64 Lenken/Neigen).
 */
const FLY_CONTROLS = [87, 88, 89, 90, 107, 108, 109, 110, 111, 112, 71, 72, 59, 60, 61, 62, 63, 64];
const scanPressed = () => SCAN_KEYS.some((k) => IsDisabledControlJustPressed(0, k) || IsDisabledControlJustPressed(2, k));
const SCAN_DURATION_MS = 10_000;
const SPOTLIGHT_SYNC_MS = 100;
/**
 * Suchscheinwerfer (Betreiberwunsch 12.12.2026, Bestand: feste Werte 55/10/1/9/2): Reichweite fest 150, der Kegel wird mit der Entfernung enger, sodass der Lichtfleck am Ziel etwa gleich groß bleibt (Radius SPOT_SPOT_M).
 */
const SPOT_SPOT_M = 2.5;
export const SPOT_DISTANCE = 150;
/** Fixierung löst sich jenseits dieser Entfernung (Betreiberwunsch 12.12.2026): Fahrzeuge (und Spieler in Fahrzeugen) 150 m, Spieler zu Fuß 50 m */
export const LOCK_RANGE = { vehicle: 150, player: 50 } as const;
export const lockLost = (dist: number, type: keyof typeof LOCK_RANGE, inVehicle = false) =>
  dist > LOCK_RANGE[type === 'player' && inVehicle ? 'vehicle' : type];
export function spotParams(len: number): { distance: number; brightness: number; hardness: number; radius: number; falloff: number } {
  const l = Math.max(1, len);
  const angle = (Math.atan(SPOT_SPOT_M / l) * 180) / Math.PI;
  return { distance: SPOT_DISTANCE, brightness: 8, hardness: 4, radius: Math.min(9, Math.max(0.6, angle)), falloff: 1 };
}

type Target = { type: 'vehicle' | 'player'; entity: number; serverId?: number };
type Scanned = { unknown: true } | { firstname: string; lastname: string; birthDate: string } | { displayName: string; plate: string };

let active = false;
let fov = (FOV_MAX + FOV_MIN) * 0.5;
let visionState = 0;
let scaleform = 0;
let cam = 0;
let locked: Target | null = null;
let scanned: Scanned | null = null;
let scanInProgress = false;
let scanStart = 0;
let spotlightOn = false;
let lastSpotlightSync = 0;
let remoteSpotlight: { x: number; y: number; z: number; dx: number; dy: number; dz: number; len: number; ts: number } | null = null;
let releaseCooldownFrames = 0;
let tick = 0;

export const helicamActive = () => active;
export const helicamLocked = () => active && locked !== null;

function drawText(text: string, x: number, y: number, scale: number, alpha = 185): void {
  SetTextFont(0);
  SetTextScale(0.0, scale);
  SetTextColour(255, 255, 255, alpha);
  SetTextOutline();
  SetTextCentre(true);
  BeginTextCommandDisplayText('STRING');
  AddTextComponentSubstringPlayerName(text);
  EndTextCommandDisplayText(x, y);
}

function close(): void {
  if (!active) return;
  ClearTimecycleModifier();
  ClearExtraTimecycleModifier();
  RenderScriptCams(false, false, 0, true, false);
  if (scaleform) {
    SetScaleformMovieAsNoLongerNeeded(scaleform);
    scaleform = 0;
  }
  if (cam) {
    DestroyCam(cam, false);
    cam = 0;
  }
  active = false;
  SetSeethrough(false);
  SetNightvision(false);
  visionState = 0;
  locked = null;
  scanned = null;
  scanInProgress = false;
  spotlightOn = false;
  releaseCooldownFrames = 0;
  if (tick) {
    clearTick(tick);
    tick = 0;
  }
}

/** Nur Fokus lösen – Kamera bleibt */
function clearLockOnly(): void {
  // Kamera vom Ziel lösen und die aktuelle Blickrichtung behalten (fehlte: Kamera blieb am Ziel hängen)
  if (cam) {
    const [rx, , rz] = GetCamRot(cam, 2);
    StopCamPointing(cam);
    SetCamRot(cam, rx!, 0, rz!, 2);
  }
  locked = null;
  scanned = null;
  scanInProgress = false;
  spotlightOn = false;
  releaseCooldownFrames = 4;
}

function changeVision(): void {
  if (visionState === 0) {
    SetNightvision(true);
    visionState = 1;
  } else if (visionState === 1) {
    SetNightvision(true);
    SetSeethrough(true);
    visionState = 2;
  } else {
    SetSeethrough(false);
    SetNightvision(false);
    visionState = 0;
  }
}

function camDirection(): [number, number, number] {
  const [rx, , rz] = GetCamRot(cam, 2);
  const x = (rx! * Math.PI) / 180;
  const z = (rz! * Math.PI) / 180;
  const num = Math.abs(Math.cos(x));
  return [-Math.sin(z) * num, Math.cos(z) * num, Math.sin(x)];
}

/** pointingAt: Raycast 100 m in Blickrichtung, Fahrzeuge und Spieler */
function pointingAt(): Target | null {
  const [px, py, pz] = GetCamCoord(cam);
  const [dx, dy, dz] = camDirection();
  const ped = PlayerPedId();
  const veh = GetVehiclePedIsIn(ped, false);
  const ray = StartExpensiveSynchronousShapeTestLosProbe(px!, py!, pz!, px! + dx * 100, py! + dy * 100, pz! + dz * 100, 2 | 4 | 8, veh || ped, 7);
  const [, hit, , , ent] = GetShapeTestResult(ray);
  if (!hit || !ent || ent === veh) return null;
  const type = GetEntityType(ent);
  if (type === 2) return { type: 'vehicle', entity: ent };
  if (type === 1 && IsPedAPlayer(ent) && ent !== ped) {
    const [ex, ey, ez] = GetEntityCoords(ent, false);
    if (lockLost(Math.hypot(ex! - px!, ey! - py!, ez! - pz!), 'player', IsPedInAnyVehicle(ent, false))) return null; // gleich wieder gelöst → gar nicht erst fixieren
    return { type: 'player', entity: ent, serverId: GetPlayerServerId(NetworkGetPlayerIndexFromPed(ent)) };
  }
  return null;
}

function drawProgressBar(progress: number): void {
  const x = 0.35;
  const y = 0.88;
  const w = 0.3;
  const h = 0.04;
  DrawRect(x + w / 2, y + h / 2, w, h, 0, 0, 0, 180);
  DrawRect(x + (w * progress) / 2, y + h / 2, w * progress, h, 255, 200, 0, 220);
  drawText(`Scan... ${Math.min(100, Math.floor(progress * 100))}%`, 0.5, 0.86, 0.4, 255);
}

function drawSpotlight(): void {
  if (!locked) return;
  const [px, py, pz] = GetCamCoord(cam);
  const [tx, ty, tz] = GetEntityCoords(locked.entity, false);
  let dx = tx! - px!;
  let dy = ty! - py!;
  let dz = tz! - pz!;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len < 0.01) return;
  dx /= len;
  dy /= len;
  dz /= len;
  const sp = spotParams(len);
  DrawSpotLight(px!, py!, pz!, dx, dy, dz, 255, 255, 255, sp.distance, sp.brightness, sp.hardness, sp.radius, sp.falloff);
  const now = GetGameTimer();
  if (now - lastSpotlightSync >= SPOTLIGHT_SYNC_MS) {
    lastSpotlightSync = now;
    callRemote('helicamSpotlightSync', px, py, pz, dx, dy, dz, len);
  }
}

function finishScan(): void {
  if (!locked) return;
  if (locked.type === 'vehicle') {
    const v = locked.entity;
    let displayName = '—';
    const state = Entity(v).state.displayName as string | undefined;
    if (state) displayName = state;
    else displayName = GetLabelText(GetDisplayNameFromVehicleModel(GetEntityModel(v))) || '—';
    scanned = { displayName, plate: GetVehicleNumberPlateText(v) || '' };
  } else if (locked.serverId !== undefined) {
    callRemote('helicamRequestCharacterData', locked.serverId);
  }
}

function frame(): void {
  const ped = PlayerPedId();
  const veh = GetVehiclePedIsIn(ped, false);
  if (!veh || GetEntityHealth(ped) <= 0) {
    close();
    return;
  }
  if (cam && IsCamActive(cam) && IsCamRendering(cam)) {
    DisableAllControlActions(2);
    EnableControlAction(2, TOGGLE_LOCK_ON, true);
    EnableControlAction(0, TOGGLE_LOCK_ON, true);
    if (GetPedInVehicleSeat(veh, -1) === ped) {
      for (const k of FLY_CONTROLS) {
        EnableControlAction(0, k, true);
        EnableControlAction(2, k, true);
      }
    }
    const x = (GetDisabledControlNormal(7, 1) || GetDisabledControlNormal(2, 1)) * SPEED_LR;
    const y = (GetDisabledControlNormal(7, 2) || GetDisabledControlNormal(2, 2)) * SPEED_UD;
    const zoomIn = (GetDisabledControlNormal(2, 40) || GetDisabledControlNormal(2, 15) || GetDisabledControlNormal(0, 15)) * ZOOM_SPEED;
    const zoomOut = (GetDisabledControlNormal(2, 41) || GetDisabledControlNormal(2, 14) || GetDisabledControlNormal(0, 14) || GetDisabledControlNormal(2, 50)) * ZOOM_SPEED;
    const [rx, , rz] = GetCamRot(cam, 2);
    SetCamRot(cam, rx! - y, 0, rz! - x, 2);
    if (zoomIn > 0) SetCamFov(cam, Math.max(FOV_MIN, GetCamFov(cam) - zoomIn));
    else if (zoomOut > 0) SetCamFov(cam, Math.min(FOV_MAX, GetCamFov(cam) + zoomOut));
  }
  const currentFov = cam && IsCamActive(cam) ? GetCamFov(cam) : fov;
  if (IsDisabledControlJustPressed(2, TOGGLE_VISION)) {
    PlaySoundFrontend(-1, 'SELECT', 'HUD_FRONTEND_DEFAULT_SOUNDSET', false);
    changeVision();
  }
  const lockPressed = IsDisabledControlJustPressed(0, TOGGLE_LOCK_ON) || IsDisabledControlJustPressed(2, TOGGLE_LOCK_ON) || IsControlJustPressed(0, TOGGLE_LOCK_ON);

  if (locked) {
    const [lcx, lcy, lcz] = GetCamCoord(cam);
    const [ltx, lty, ltz] = DoesEntityExist(locked.entity) ? GetEntityCoords(locked.entity, false) : [0, 0, 0];
    if (!DoesEntityExist(locked.entity) || lockLost(
        Math.hypot(ltx! - lcx!, lty! - lcy!, ltz! - lcz!),
        locked.type,
        locked.type === 'player' && IsPedInAnyVehicle(locked.entity, false),
      )) {
      clearLockOnly();
    } else {
      PointCamAtEntity(cam, locked.entity, 0, 0, 0, true);
      if (!scanInProgress && scanPressed()) {
        scanInProgress = true;
        scanStart = GetGameTimer();
        scanned = null;
      } else if (scanInProgress) {
        if (lockPressed) {
          scanInProgress = false;
          scanStart = 0;
        } else {
          const progress = Math.min(1, (GetGameTimer() - scanStart) / SCAN_DURATION_MS);
          drawProgressBar(progress);
          if (progress >= 1) {
            scanInProgress = false;
            finishScan();
          }
        }
      }
      if (locked && locked.type === 'vehicle') {
        let kmh = Math.round(GetEntitySpeed(locked.entity) * 4.8);
        if (!Number.isFinite(kmh) || kmh < 0 || kmh > 999) kmh = 0;
        if (!scanInProgress && scanned && 'displayName' in scanned) {
          drawText(String(scanned.displayName ?? '—'), 0.5, 0.86, 0.5);
          drawText(String(scanned.plate ?? '—'), 0.5, 0.89, 0.5);
        }
        drawText(`${kmh} km/h`, 0.5, 0.92, 0.5);
      }
      if (locked && !scanInProgress && scanned && locked.type === 'player' && !('displayName' in scanned)) {
        const text = 'unknown' in scanned ? 'Unknown' : `${scanned.firstname} ${scanned.lastname}\nGeb.: ${scanned.birthDate || '—'}`;
        drawText(text, 0.5, 0.9, 0.55);
      }
      if (locked && lockPressed && !scanInProgress) {
        PlaySoundFrontend(-1, 'SELECT', 'HUD_FRONTEND_DEFAULT_SOUNDSET', false);
        clearLockOnly();
      }
    }
  } else {
    if (releaseCooldownFrames > 0) releaseCooldownFrames--;
    const detected = pointingAt();
    if (detected && lockPressed && releaseCooldownFrames === 0) {
      PlaySoundFrontend(-1, 'SELECT', 'HUD_FRONTEND_DEFAULT_SOUNDSET', false);
      locked = detected;
      scanned = null;
      scanInProgress = false;
    }
  }
  if (spotlightOn) drawSpotlight();
  const [, , vz] = GetEntityCoords(veh, false);
  BeginScaleformMovieMethod(scaleform, 'SET_ALT_FOV_HEADING');
  ScaleformMovieMethodAddParamFloat(vz!);
  ScaleformMovieMethodAddParamFloat(currentFov);
  ScaleformMovieMethodAddParamFloat(GetCamRot(cam, 2)[2]!);
  EndScaleformMovieMethod();
  DrawScaleformMovieFullscreen(scaleform, 255, 255, 255, 255, 0);
}

let opening = false;
async function open(): Promise<void> {
  if (opening || active) return; // Audit 12.12.2026: doppeltes G startete zwei Kameras
  const ped = PlayerPedId();
  const heli = GetVehiclePedIsIn(ped, false);
  if (!heli) return;
  opening = true;
  try {
    await openCam(heli);
  } finally {
    opening = false;
  }
}

async function openCam(heli: number): Promise<void> {
  SetTimecycleModifier('heliGunCam');
  SetTimecycleModifierStrength(0.3);
  scaleform = RequestScaleformMovie('HELI_CAM');
  const started = GetGameTimer();
  while (!HasScaleformMovieLoaded(scaleform)) {
    if (GetGameTimer() - started > 5000) {
      ClearTimecycleModifier();
      return;
    }
    await delay(0);
  }
  cam = CreateCam('DEFAULT_SCRIPTED_FLY_CAMERA', true);
  SetCamRot(cam, 0.0, 0.0, GetEntityHeading(heli), 2);
  SetCamFov(cam, fov);
  RenderScriptCams(true, false, 0, true, false);
  AttachCamToEntity(cam, heli, 0.0, 0.0, -1.5, true);
  BeginScaleformMovieMethod(scaleform, 'SET_CAM_LOGO');
  ScaleformMovieMethodAddParamInt(1);
  EndScaleformMovieMethod();
  active = true;
  tick = setTick(frame);
}

/** E in der Helikamera: Suchscheinwerfer (nur mit Fokus) */
export function helicamToggleSpotlight(): void {
  if (!active || !locked) return;
  spotlightOn = !spotlightOn;
  if (!spotlightOn) remoteSpotlight = null;
}

export function initHelicam(): void {
  onEvent('enablehelicam', () => {
    if (active) close();
    else void open();
  });
  onEvent('helicamCharacterData', (firstname: string, lastname: string, birthDate: string, masked: boolean) => {
    scanned = masked ? { unknown: true } : { firstname: firstname || '', lastname: lastname || '', birthDate: birthDate || '' };
  });
  onEvent('helicamSpotlightAt', (x: number, y: number, z: number, dx: number, dy: number, dz: number, len: number) => {
    remoteSpotlight = { x, y, z, dx, dy, dz, len: Number(len) || 100, ts: GetGameTimer() };
  });
  setTick(() => {
    if (!remoteSpotlight || GetGameTimer() - remoteSpotlight.ts >= 150) return;
    const s = remoteSpotlight;
    const sp = spotParams(s.len);
    DrawSpotLight(s.x, s.y, s.z, s.dx, s.dy, s.dz, 255, 255, 255, sp.distance, sp.brightness, sp.hardness, sp.radius, sp.falloff);
  });
}
