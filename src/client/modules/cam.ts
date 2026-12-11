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
    // RAGE mp.cameras.new erzeugt die Kamera bereits aktiv. RenderScriptCams muss danach kommen,
    // sonst rendert GTA die Spielkamera (Fehler im Intro: Spieler unter der Map sichtbar).
    introCam = CreateCamWithParams('DEFAULT_SCRIPTED_CAMERA', Number(x), Number(y), Number(z), 0, 0, 0, 30, true, 2);
    PointCamAtCoord(introCam, Number(xx), Number(yy), Number(zz));
    SetCamActive(introCam, true);
    RenderScriptCams(true, false, 0, true, false);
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
