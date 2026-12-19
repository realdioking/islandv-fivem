import { callRemote, onEvent } from '../core/events';
import { bindKey } from '../core/keys';
import { callComponent, windows } from '../core/nui';
import { localPlayer as player } from '../core/player-state';
import { inCameraRange, nextCheckDelay, type V3 } from './speedcam-check';
import { drownVehicle, isVehicleDrowned } from './vehicle-drown';
import { applySpeedCap } from './balance';

/**
 * VEH-01 Client: module/hud/vehicleGui (Tacho, Tempomat, Datenabfrage), module/vehicle/sync.js (Schäden,
 * Türen, Alarm, Schmutz, Aufsetzen), window/eject. Motor und Klappen kommen als State Bags vom Server.
 */
/** Tacho-Faktor des Bestands (getSpeed() · 4,8) */
const SPEED_FACTOR = 4.8;
const TYRE_INDEX = [0, 1, 4, 5];

/* ---------- Schadenszustand aus den State Bags (entityStreamIn / veh_fix) ---------- */
export function applyVehicleState(veh: number): void {
  const st = Entity(veh).state;
  if (typeof st.health === 'number') SetVehicleEngineHealth(veh, st.health);
  for (let i = 0; i < 4; i++) {
    const d = st[`door${i}`];
    if (d === 0) SetVehicleDoorShut(veh, i, false);
    else if (d === 1) SetVehicleDoorOpen(veh, i, false, false);
    else if (d === 2) SetVehicleDoorBroken(veh, i, true);
    const w = st[`wheel${i}`];
    if (w === 0) SetVehicleTyreFixed(veh, TYRE_INDEX[i]!);
    else if (w === 1) SetVehicleTyreBurst(veh, TYRE_INDEX[i]!, true, 1000);
    const win = st[`window${i}`];
    if (win === 1) RollDownWindow(veh, i);
    else if (win === 0) RollUpWindow(veh, i);
    else if (win === 2) SmashVehicleWindow(veh, i);
    else if (win === 3) FixVehicleWindow(veh, i);
  }
  applyDoorsAndMods(veh);
}

function applyDoorsAndMods(veh: number): void {
  const st = Entity(veh).state;
  if (st.trunkOpen === true) SetVehicleDoorOpen(veh, 5, false, false);
  else if (st.trunkOpen === false) SetVehicleDoorShut(veh, 5, false);
  if (st.hoodOpen === true) SetVehicleDoorOpen(veh, 4, false, false);
  else if (st.hoodOpen === false) SetVehicleDoorShut(veh, 4, false);
  for (let i = 0; i < 4; i++) {
    const down = st[`windowDown${i}`];
    if (down === true) RollDownWindow(veh, i);
    else if (down === false) RollUpWindow(veh, i);
  }
  if (st.bulletproofTyres === true) SetVehicleTyresCanBurst(veh, false);
  const mods = st.mods as [number, number][] | undefined;
  if (Array.isArray(mods)) applyMods(veh, mods);
  // farbige Scheinwerfer nach den Teilen, sonst schaltet der Xenon-Schalter (22) sie wieder ab
  if (typeof st.colorHeadlights === 'number' && st.colorHeadlights > 0) {
    ToggleVehicleMod(veh, 22, true);
    SetVehicleXenonLightsColor(veh, st.colorHeadlights);
  }
  const neon = st.neon as [number, number, number] | false | undefined;
  if (Array.isArray(neon)) SetVehicleNeonLightsColour(veh, neon[0], neon[1], neon[2]);
  for (let i = 0; i < 4; i++) SetVehicleNeonLightEnabled(veh, i, Array.isArray(neon));
}

/**
 * Tuning-Teile (RAGE SetMod): 0–49 GTA-Modtypen (17–22 Schalter wie Turbo/Xenon), dazu die RAGE-Sondertypen
 * 50 Spezial-Aufkleber (Livery), 53 Kennzeichen-Stil, 54 Perleffekt, 55 Scheibentönung. Nicht aufgeführte Typen
 * gehen auf Serie zurück, damit eine verworfene Vorschau verschwindet. Im Spiel prüfen (Zuordnung 50/53/54/55).
 */
function applyMods(veh: number, mods: [number, number][]): void {
  const m = new Map(mods);
  SetVehicleModKit(veh, 0);
  for (let type = 0; type < 50; type++) {
    const value = m.get(type) ?? -1;
    if (type >= 17 && type <= 22) ToggleVehicleMod(veh, type, value >= 0);
    else if (value < 0) RemoveVehicleMod(veh, type);
    else SetVehicleMod(veh, type, value, false);
  }
  if (m.has(50)) SetVehicleLivery(veh, m.get(50)!);
  if (m.has(53)) SetVehicleNumberPlateTextIndex(veh, Math.max(0, m.get(53)!));
  if (m.has(54)) {
    const [, wheel] = GetVehicleExtraColours(veh);
    SetVehicleExtraColours(veh, Math.max(0, m.get(54)!), wheel);
  }
  if (m.has(55)) SetVehicleWindowTint(veh, Math.max(0, m.get(55)!));
}

/* ---------- Tacho, Tempomat, Datenabfrage ---------- */
let vehTimer: ReturnType<typeof setInterval> | null = null;
let vehMaxSpeed = 0;
let speedometer = 0;
/** 0 = aus, 1 = Tempomat aktiv, 2 = pausiert (S/Leertaste gedrückt) */
let cruise = 0;
let wasActive = false;
let lastSpeedSent = -1;
let lastSpeedSentAt = 0;
/**
 * Gesamtprüfung 13.12.2026 (Performance-Fund 10): Tachowert an die NUI nur bei Änderung des gerundeten Werts und
 * höchstens alle 100 ms (10 Hz). Vorher bei Beschleunigung fast jeden Frame (bis 60 SendNUIMessage/s). Ein
 * zurückgehaltener Wert wird im ersten Frame nach Ablauf der 100 ms nachgereicht (lastSpeedSent bleibt bis dahin alt),
 * die Anzeige endet also immer auf dem aktuellen Wert.
 */
export const SPEED_NUI_MIN_INTERVAL_MS = 100;
export function shouldSendSpeed(rounded: number, last: number, lastAt: number, now: number): boolean {
  return rounded !== last && now - lastAt >= SPEED_NUI_MIN_INTERVAL_MS;
}

function driverVehicle(): number {
  const ped = PlayerPedId();
  const veh = GetVehiclePedIsIn(ped, false);
  return veh && GetPedInVehicleSeat(veh, -1) === ped ? veh : 0;
}

function damageReport(veh: number): number[] {
  const doors = [0, 1, 2, 3].map((i) => (IsVehicleDoorDamaged(veh, i) ? 2 : 0));
  const windows = [0, 1, 2, 3].map((i) => (IsVehicleWindowIntact(veh, i) ? 3 : 2));
  return [...doors, ...windows];
}

function startVehTimer(): void {
  if (vehTimer) clearInterval(vehTimer);
  vehTimer = setInterval(() => {
    const veh = GetVehiclePedIsIn(PlayerPedId(), false);
    if (!veh) return;
    callRemote('vehicleGui_requestVehicleData');
    const drv = driverVehicle();
    if (!drv) return;
    const speed = GetEntitySpeed(drv) * SPEED_FACTOR;
    // Bestand: km/Tacho/Motor vom Client – der Server misst selbst (SEC-41) und nimmt nur die Tür-/Fensterschäden
    if (speed >= 0.3) callRemote('vehicle_drivenKilometers', speed / 3600, speed, GetVehicleEngineHealth(drv), ...damageReport(drv));
  }, 2500);
}

function stopVehTimer(): void {
  if (vehTimer) clearInterval(vehTimer);
  vehTimer = null;
  cruise = 0;
  wasActive = false;
}

function cruiseAllowed(): boolean {
  player.clearAFK();
  if (player.seat !== -1) return false;
  if (player.dead || player.cuffed || player.working || player.chat) return false;
  return windows.window === '' && driverVehicle() !== 0;
}

function pauseCruise(): void {
  if (!cruiseAllowed() || cruise !== 1) return;
  callComponent('VehicleGui', 'setSpeedLock', [false], true);
  cruise = 2;
  wasActive = false;
}
function resumeCruise(): void {
  if (!cruiseAllowed() || cruise !== 2) return;
  callComponent('VehicleGui', 'setSpeedLock', [true], true);
  cruise = 1;
  wasActive = true;
}

/* ---------- Ein-/Aussteigen (Client-Sicht) ---------- */
let lastVeh = 0;
function seatOf(veh: number, ped: number): number {
  for (let s = -1; s < GetVehicleMaxNumberOfPassengers(veh); s++) if (GetPedInVehicleSeat(veh, s) === ped) return s;
  return -3;
}

function vehicleWatch(): void {
  const ped = PlayerPedId();
  const veh = GetVehiclePedIsIn(ped, false);
  if (veh !== lastVeh) {
    if (veh) {
      player.inVehicle = true;
      player.seat = seatOf(veh, ped);
      if (player.seat === -1) {
        vehMaxSpeed = GetVehicleModelMaxSpeed(GetEntityModel(veh));
        speedometer = vehMaxSpeed;
      }
    } else {
      player.inVehicle = false;
      player.seat = -3;
    }
    lastVeh = veh;
  } else if (veh) player.seat = seatOf(veh, ped);
  if (!veh && GetVehiclePedIsTryingToEnter(ped) !== 0 && !entering) {
    entering = true;
    callRemote('vehicle_enterCheck');
    setTimeout(() => (entering = false), 5000);
  }
}
let entering = false;

/* ---------- Aufsetzen, Schmutz, Zustand neuer Fahrzeuge ---------- */
const known = new Set<number>();
function streamWatch(): void {
  const pool = GetGamePool('CVehicle') as number[];
  const now = new Set(pool);
  for (const v of known) if (!now.has(v)) known.delete(v);
  const me = GetEntityCoords(PlayerPedId(), false);
  for (const v of pool) {
    if (GetVehicleDirtLevel(v) !== 0) SetVehicleDirtLevel(v, 0);
    // DROWN 16.12.2026: auch ohne Fahrer versunkene Fahrzeuge – nur der simulierende Client (Netzwerk-Besitzer)
    if (NetworkGetEntityOwner(v) === PlayerId() && isVehicleDrowned(v)) drownVehicle(v);
    if (known.has(v)) continue;
    known.add(v);
    applyVehicleState(v);
    // sync.js: leere Fahrzeuge aufsetzen (Boote nie, Heli/Flugzeug nur wenn man darunter steht)
    setTimeout(() => {
      if (!DoesEntityExist(v) || !IsVehicleSeatFree(v, -1) || !IsVehicleSeatFree(v, 0) || !IsVehicleSeatFree(v, 1) || !IsVehicleSeatFree(v, 2)) return;
      const type = Entity(v).state.vehicleType as number | undefined;
      if (type == null || type === 2) return;
      if ((type === 3 || type === 4) && me[2]! >= GetEntityCoords(v, false)[2]!) return;
      SetVehicleOnGroundProperly(v);
    }, 1000);
  }
}

/**
 * Gesamtprüfung 13.12.2026 (Perf., Fund 5): State Bags, nach deren Änderung Türen/Fenster/Teile neu gesetzt werden.
 * Vorher ein Handler auf ALLE Schlüssel aller Bags (leerer Schlüssel- und Bag-Filter) – lief auch für jede Funk-,
 * Voice- und Spieler-Änderung im Umkreis. Jetzt je Schlüssel ein Handler, Verhalten gleich.
 */
export const DOOR_MOD_KEYS = ['trunkOpen', 'hoodOpen', 'mods', 'colorHeadlights', 'bulletproofTyres', 'neon', 'windowDown0', 'windowDown1', 'windowDown2', 'windowDown3'] as const;

/**
 * Gesamtprüfung 13.12.2026 (Perf., Fund 6): Motor-State-Bag des aktuellen Fahrzeugs zwischengespeichert. Vorher las
 * der Frame-Tick Entity(veh).state.engine in jedem Frame (Proxy + GetStateBagValue + msgpack). Gelesen wird jetzt beim
 * Einsteigen bzw. Fahrzeugwechsel; danach hält der Change-Handler auf „engine“ den Wert aktuell.
 */
let engineVeh = 0;
let engineBag = '';
let engineState: unknown;
function currentEngine(veh: number): unknown {
  if (veh !== engineVeh) {
    engineVeh = veh;
    engineBag = NetworkGetEntityIsNetworked(veh) ? `entity:${NetworkGetNetworkIdFromEntity(veh)}` : '';
    engineState = Entity(veh).state.engine;
  }
  // nicht vernetztes Fahrzeug (kein Server-Fahrzeug): wie bisher direkt lesen
  return engineBag ? engineState : Entity(veh).state.engine;
}

export function initVehicles(): void {
  AddStateBagChangeHandler('engine', '', (bagName: string, _key: string, value: unknown) => {
    if (bagName === engineBag) engineState = value;
  });
  // Motor durchsetzen: der Server führt den Zustand im State Bag „engine“
  setTick(() => {
    const ped = PlayerPedId();
    const veh = GetVehiclePedIsIn(ped, false);
    if (!veh) {
      engineVeh = 0;
      engineBag = '';
      return;
    }
    const engine = currentEngine(veh);
    if (GetPedInVehicleSeat(veh, -1) === ped) {
      // DROWN 16.12.2026: ertrunkenes Landfahrzeug – Motor nicht mehr erzwingen (hob GTAs Zustand jede Frame auf)
      if (isVehicleDrowned(veh)) drownVehicle(veh);
      else if (engine === false) {
        SetVehicleEngineOn(veh, false, true, true);
        SetVehicleUndriveable(veh, true);
      } else if (engine === true) {
        SetVehicleUndriveable(veh, false);
        if (!GetIsVehicleEngineRunning(veh)) SetVehicleEngineOn(veh, true, true, false);
      }
    }
    const speed = GetEntitySpeed(veh) * SPEED_FACTOR;
    const rounded = Math.round(speed);
    const nowMs = GetGameTimer();
    if (shouldSendSpeed(rounded, lastSpeedSent, lastSpeedSentAt, nowMs)) {
      lastSpeedSent = rounded;
      lastSpeedSentAt = nowMs;
      callComponent('VehicleGui', 'setSpeed', [speed], true);
    }
    if (player.seat === -1 && cruise === 1 && speed <= speedometer * SPEED_FACTOR + 1) {
      SetControlNormal(0, 32, 1);
      SetControlNormal(0, 71, 1);
    }
    if (HasEntityCollidedWithAnything(veh) || IsEntityInAir(veh)) cruise = 0;
    else if (wasActive) cruise = 1;
  });
  setInterval(vehicleWatch, 250);
  setInterval(streamWatch, 1000);

  const onDoorOrMod = (bagName: string): void => {
    if (!bagName.startsWith('entity:')) return;
    const netId = Number(bagName.slice(7));
    setTimeout(() => {
      if (!NetworkDoesNetworkIdExist(netId)) return;
      const veh = NetToVeh(netId);
      if (veh && DoesEntityExist(veh)) applyDoorsAndMods(veh);
    }, 0);
  };
  for (const key of DOOR_MOD_KEYS) AddStateBagChangeHandler(key, '', (bagName: string) => onDoorOrMod(bagName));

  onEvent('vehicleGui_requestVehicleData', () => callRemote('vehicleGui_requestVehicleData'));
  onEvent('vehicleGui_setVehicleData', (data: string) => callComponent('VehicleGui', 'responseVehicleData', [String(data)], true));
  onEvent('vehicleGui_changeDoor', (status: boolean) => callComponent('VehicleGui', 'setDoor', [Boolean(status)], true));
  onEvent('vehicleGui_changeMotor', (status: boolean) => callComponent('VehicleGui', 'setMotor', [Boolean(status)], true));
  onEvent('vehicleGui_enterVehicle', startVehTimer);
  onEvent('vehicleGui_exitVehicle', stopVehTimer);
  onEvent('vehicleGui_setMaxSpeed', (value: number) => (speedometer = Math.trunc(Number(value)) || 0));

  // speedcapclient.js: Höchstgeschwindigkeit je Modell (km/h laut Tacho-Faktor), 0 hebt auf
  // HANDLING2 19.12.2026: reach = Speedcap aus dem Balancing (Motor wird bei Bedarf angehoben), bonus = Chip-Tuning
  onEvent('setVehicleSpeedCap', (kmh: number, reach?: boolean, bonus?: number) => {
    const veh = GetVehiclePedIsIn(PlayerPedId(), true); // auch nach dem Aussteigen (Aufheben)
    if (veh) applySpeedCap(veh, Number(kmh), reach === true, Number(bonus) || 0, SPEED_FACTOR);
  });
  // Bestand veh.Repair(): Karosserie und Motor ganz instand, danach die Zustände aus den State Bags
  onEvent('veh_fix', (netId: number) => {
    const veh = NetToVeh(Number(netId));
    if (!veh) return;
    SetVehicleFixed(veh);
    SetVehicleDeformationFixed(veh);
    applyVehicleState(veh);
  });
  onEvent('veh_startAlarm', (netId: number) => {
    const veh = NetToVeh(Number(netId));
    if (!veh) return;
    SetVehicleAlarm(veh, true);
    StartVehicleAlarm(veh);
  });
  onEvent('veh_stopAlarm', (netId: number) => {
    const veh = NetToVeh(Number(netId));
    if (veh) SetVehicleAlarm(veh, false);
  });
  // ChatEvent (Admin): alle Fahrzeuge in der Nähe gestaffelt sprengen
  onEvent('vehicle_explosion', () => {
    const me = GetEntityCoords(PlayerPedId(), false);
    let i = 0;
    for (const v of GetGamePool('CVehicle') as number[]) {
      const p = GetEntityCoords(v, false);
      if (Math.hypot(p[0]! - me[0]!, p[1]! - me[1]!, p[2]! - me[2]!) > 100) continue;
      i++;
      setTimeout(() => AddExplosion(p[0]!, p[1]!, p[2]! - 2, 4, 0, true, true, 1), i * 125);
    }
  });

  // VEH-02 Garagenfenster (window/garage/index.js)
  onEvent('garage_responseGarageData', (data: string) => {
    if (windows.window === 'Garage') callComponent('Garage', 'responseData', [String(data)], true);
  });
  onEvent('garage_requestGarageData', (garageID: number, windowData: string) => callRemote('garage_requestGarageData', Number(garageID), String(windowData)));
  onEvent('garage_parkVehicle', (garageID: number, vehID: number) => callRemote('garage_parkVehicle', Number(garageID), Number(vehID)));
  onEvent('garage_getVehicle', (garageID: number, vehID: number) => callRemote('garage_getVehicle', Number(garageID), Number(vehID)));

  // VEH-03 Autohaus (window/vehicleshop/index.js): Kamera auf das Vorschaufahrzeug, Eingaben an den Server
  let dealerCam = 0;
  const removeDealerCam = () => {
    RenderScriptCams(false, false, 0, false, false);
    if (dealerCam) DestroyCam(dealerCam, false);
    dealerCam = 0;
  };
  onEvent('carshop_setCam', (x: number, y: number, z: number, xx: number, yy: number, zz: number) => {
    removeDealerCam();
    dealerCam = CreateCamWithParams('DEFAULT_SCRIPTED_CAMERA', x, y, z, 0, 0, 0, 30, false, 0);
    PointCamAtCoord(dealerCam, xx, yy, zz);
    SetCamActive(dealerCam, true);
    RenderScriptCams(true, false, 0, false, false);
  });
  onEvent('carshop_removeCam', removeDealerCam);
  onEvent('carshop_close', (shopID: number) => {
    removeDealerCam();
    callRemote('carshop_close', Number(shopID));
  });
  for (const name of ['carshop_buycar', 'carshop_buycarFraction', 'carshop_buycarBusiness'] as const)
    onEvent(name, (shopID: number, vehicleID: number) => callRemote(name, Number(shopID), Number(vehicleID)));
  // 13.12.2026 Kredite: finanzierter Kauf (Anzahlung %, Laufzeit Paydays) – Server prüft und rechnet
  onEvent('carshop_buycarFinanced', (shopID: number, vehicleID: number, downPercent: number, term: number) =>
    callRemote('carshop_buycarFinanced', Number(shopID), Number(vehicleID), Number(downPercent), Number(term)));
  for (const name of ['carshop_right', 'carshop_left'] as const) onEvent(name, (shopID: number, model: string) => callRemote(name, Number(shopID), String(model)));
  onEvent('carshop_tryVeh', (vehicleID: number) => {
    const id = Number.parseInt(String(vehicleID), 10);
    if (!Number.isNaN(id)) callRemote('carshop_tryVeh', id);
  });
  // carshop_destroy: im Bestand ohne Empfänger; hier zusätzlich Kamera sicher entfernen
  onEvent('carshop_destroy', removeDealerCam);

  // VEH-04 Tuning, Neon, Scheinwerfer, Lackierung, Kennzeichen (window/tuning, neonWindow, colorHeadlights, carpainting, carplates)
  for (const name of [
    'tuning_showPart', 'tuning_removeParts', 'tuning_addParts', 'tuning_requestPart',
    'neon_show', 'neon_set', 'neon_reset',
    'coloredHeadlights_show', 'coloredHeadlights_reset', 'coloredHeadlights_set',
    'paintVeh_setColor', 'paintVeh_close', 'paintVeh_setPaint',
    'carplates_checkPlate', 'carplates_sendPlateRequest', 'carplates_changePlate',
  ] as const) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  onEvent('tuning_setPart', (parts: string) => callComponent('Tuning', 'showPartMenu', [String(parts)], true));
  onEvent('tuning_close', () => callComponent('Tuning', 'close', [], true));
  onEvent('carplates_setPlateChecked', () => callComponent('Carplates', 'setPlateChecked', [], true));
  onEvent('carplates_setPlate', (plate: string) => callComponent('Carplates', 'setPlate', [String(plate)], true));
  // VEH-06 Blitzer (vehicle/speedCamera.js). Bestand nutzte setInterval statt setTimeout: Sperre und Blitz-Ende
  // liefen danach endlos weiter (BUG-59). Hier einmalig nach 6 s bzw. 1 s.
  let speedCams: { x: number; y: number; z: number; distance: number; kmh: number }[] = [];
  let camCooldown = false;
  onEvent('speedCamera_setCameraData', (data: unknown) => {
    const list = typeof data === 'string' ? JSON.parse(data) : data;
    if (Array.isArray(list)) speedCams = list;
  });
  onEvent('speedCamera_setFlash', () => {
    StartScreenEffect('DefaultFlash', 1000, false);
    TransitionToBlurred(250);
    setTimeout(() => {
      TransitionFromBlurred(250);
      StopScreenEffect('DefaultFlash');
    }, 1000);
  });
  // Gesamtprüfung 13.12.2026 (Perf., Fund 7): Abstand in JS statt Native je Blitzer; Takt 250 ms, bei schneller Fahrt
  // weiter 100 ms; gewertet wird die seit dem letzten Takt gefahrene Strecke (speedcam-check.ts) – kein Überspringen
  let lastCamPos: V3 | null = null;
  const camCheck = (): number => {
    if (camCooldown || speedCams.length === 0) {
      lastCamPos = null;
      return nextCheckDelay(0);
    }
    const ped = PlayerPedId();
    const veh = GetVehiclePedIsIn(ped, false);
    if (!veh) {
      lastCamPos = null;
      return nextCheckDelay(0);
    }
    const [x, y, z] = GetEntityCoords(ped, true);
    const cur: V3 = [x!, y!, z!];
    const prev = lastCamPos;
    lastCamPos = cur;
    const ms = GetEntitySpeed(veh);
    for (const cam of speedCams) {
      if (!inCameraRange(prev, cur, cam)) continue;
      const speed = ms * 4.8;
      if (cam.kmh + 15 > speed) continue;
      camCooldown = true;
      lastCamPos = null;
      callRemote('speedCamera_sendShot', cam.kmh, speed, IsPedOnAnyBike(ped));
      setTimeout(() => (camCooldown = false), 6000);
      break;
    }
    return nextCheckDelay(ms);
  };
  const scheduleCamCheck = (delay: number): void => {
    setTimeout(() => {
      let next = nextCheckDelay(0);
      try {
        next = camCheck();
      } finally {
        scheduleCamCheck(next);
      }
    }, delay);
  };
  scheduleCamCheck(nextCheckDelay(0));

  // VEH-05 Schlüssel (window/keySystem): Empfänger ist die Person aus dem Interaktionsmenü
  onEvent('keySystem_giveKey', (windowID: number, keyID: number) => callRemote('keySystem_giveKey', player.interactionID, Number(windowID), Number(keyID)));
  onEvent('keySystem_dropKey', (windowID: number, keyID: number) => callRemote('keySystem_dropKey', Number(windowID), Number(keyID)));
  // window/payment: Annehmen/Ablehnen des Kostenvoranschlags (der Server prüft Auftrag und Person)
  onEvent('payment_trigger', (cmd: string) => callRemote(String(cmd)));
  onEvent('payment_trigger_extra', (cmd: string, val: number) => callRemote(String(cmd), Number(val)));

  // Rauswerfen-Fenster: Sitzplan nach Fahrzeuggröße (Bestand schickte immer den Pkw-Plan)
  onEvent('eject_player', (place: number) => callRemote('eject_player', Number(place)));
  onEvent('eject_requestVehType', () => {
    const veh = GetVehiclePedIsIn(PlayerPedId(), false);
    const seats = veh ? GetVehicleMaxNumberOfPassengers(veh) : 3;
    callComponent('Eject', 'setType', [seats <= 3 ? 0 : seats <= 5 ? 1 : 2], true);
  });

  bindKey('cruise', 'Tempomat', 'U', () => {
    if (!cruiseAllowed()) return;
    const veh = driverVehicle();
    if (cruise === 0) {
      const max = Math.trunc(vehMaxSpeed * SPEED_FACTOR);
      const current = GetEntitySpeed(veh) * SPEED_FACTOR;
      callComponent('VehicleGui', 'setSpeedLock', [true], true);
      callComponent('VehicleGui', 'setVehMaxSpeed', [max, current], true);
      speedometer = GetEntitySpeed(veh);
      cruise = 1;
      wasActive = true;
    } else {
      callComponent('VehicleGui', 'setSpeedLock', [false], true);
      cruise = 0;
      wasActive = false;
    }
  });
  bindKey('cruise_brake', 'Tempomat pausieren (Bremse)', 'S', pauseCruise, resumeCruise);
  bindKey('cruise_handbrake', 'Tempomat pausieren (Handbremse)', 'SPACE', pauseCruise, resumeCruise);
  bindKey('cruise_up', 'Tempomat +10', 'PAGEUP', () => cruiseAllowed() && cruise === 1 && callComponent('VehicleGui', 'setSpeedLimit', [10], true));
  bindKey('cruise_down', 'Tempomat −10', 'PAGEDOWN', () => cruiseAllowed() && cruise === 1 && callComponent('VehicleGui', 'setSpeedLimit', [-10], true));
}
