import { callRemote, onEvent } from '../core/events';

/** Port von IslandV-Client/module/cam/index.js und skycam/index.js. */
let introCam: number | null = null;

export function initCam(): void {
  onEvent('cam_setpos', (x: number, y: number, z: number, xx: number, yy: number, zz: number) => {
    const ped = PlayerPedId();
    // Wie im Bestand: Spieler unter die Login-Kamera (z = 0) setzen und einfrieren.
    SetEntityCoords(ped, x, y, 0.0, false, false, false, false);
    FreezeEntityPosition(ped, true);
    if (introCam !== null) DestroyCam(introCam, false);
    introCam = CreateCamWithParams('DEFAULT_SCRIPTED_CAMERA', x, y, z, 0, 0, 0, 30, false, 2);
    PointCamAtCoord(introCam, xx, yy, zz);
    RenderScriptCams(true, false, 0, true, false);
    SetCamActive(introCam, true);
  });

  onEvent('cam_stop', () => {
    FreezeEntityPosition(PlayerPedId(), false);
    RenderScriptCams(false, false, 0, false, false);
    if (introCam !== null) DestroyCam(introCam, false);
    introCam = null;
  });

  onEvent('complete_intro', () => callRemote('complete_intro'));

  onEvent('minimap_set', (state: boolean) => DisplayRadar(Boolean(state)));

  // skycam: switchType 0–3 (1 = drei Stufen hinaus, empfohlen). Erstes Argument (RAGE: Spielerobjekt) entfällt.
  onEvent('moveSkyCamera', (_player: unknown, moveTo: string, switchType: number) => {
    const ped = PlayerPedId();
    if (moveTo === 'up') SwitchOutPlayer(ped, 0, Math.trunc(Number(switchType)) || 0);
    else if (moveTo === 'down') SwitchInPlayer(ped);
  });
}
