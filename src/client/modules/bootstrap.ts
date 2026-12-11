import { callRemote, onEvent } from '../core/events';
import { delay, loadModel } from '../core/util';

/**
 * Ersatz für den RAGE-Verbindungsablauf: Unter FiveM spawnt keine Ressource den Spieler automatisch
 * (basic-gamemode/spawnmanager werden nicht genutzt). Der Client erzeugt den Ped am Login-Ort,
 * beendet den Ladebildschirm und meldet sich beim Server, sobald auch die Oberfläche geladen ist.
 * Der Server antwortet mit dem bisherigen PlayerConnected-Ablauf (window_show Login, cam_setpos, …).
 */
const MODEL_MALE = 1885233650;
const LOGIN_POS = { x: -1603.9207, y: -1047.5209, z: 12.994145, heading: -40.27279 };

let nuiReady = false;
let spawned = false;
let reported = false;

function report(): void {
  if (reported || !nuiReady || !spawned) return;
  reported = true;
  callRemote('iv:auth:clientReady');
}

async function spawn(): Promise<void> {
  while (!NetworkIsSessionStarted()) await delay(100);
  if (await loadModel(MODEL_MALE)) {
    SetPlayerModel(PlayerId(), MODEL_MALE);
    SetModelAsNoLongerNeeded(MODEL_MALE);
  }
  NetworkResurrectLocalPlayer(LOGIN_POS.x, LOGIN_POS.y, LOGIN_POS.z, LOGIN_POS.heading, 0, false);
  const ped = PlayerPedId();
  SetEntityCoords(ped, LOGIN_POS.x, LOGIN_POS.y, LOGIN_POS.z, false, false, false, false);
  FreezeEntityPosition(ped, true);
  ShutdownLoadingScreen();
  ShutdownLoadingScreenNui();
  spawned = true;
  report();
}

export function initBootstrap(): void {
  onEvent('iv:nui:ready', () => {
    nuiReady = true;
    report();
  });
  void spawn();
}
