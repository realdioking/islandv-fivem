import { overlayColorType } from '../../shared/appearance';
import { callRemote, onEvent } from '../core/events';
import { callComponent } from '../core/nui';

/**
 * AUTH-03 – Port von IslandV-Client/module/window/createChar/index.js.
 * UI-Aufrufe (mp.trigger) kommen lokal an, werden auf den eigenen Ped angewendet und – außer in der
 * Schönheitsklinik („operation“) – an den Server gemeldet, der den Wert prüft und speichert.
 */
const ROOM = { x: 402.8664, y: -996.4108 };
let cam: number | null = null;
/** true in der Schönheitsklinik: Server erhält erst beim Abschluss alle Daten (createChar_sendNewData). */
let operation = false;

function setCam(x: number, y: number, z: number, pointAt?: { x: number; y: number; z: number }): void {
  if (cam !== null) DestroyCam(cam, false);
  cam = CreateCamWithParams('DEFAULT_SCRIPTED_CAMERA', x, y, z, 0, 0, 0, 45, false, 2);
  if (pointAt) PointCamAtCoord(cam, pointAt.x, pointAt.y, pointAt.z);
  SetCamActive(cam, true);
  RenderScriptCams(true, false, 0, false, false);
}

function stopCam(): void {
  RenderScriptCams(false, false, 0, false, false);
  if (cam !== null) DestroyCam(cam, false);
  cam = null;
}

const n = (v: unknown) => Number(v);
const i = (v: unknown) => Math.trunc(Number(v));

export function initCreator(): void {
  onEvent('createChar_rightCam', () => callRemote('createChar_rightCam'));
  onEvent('createChar_leftCam', () => callRemote('createChar_leftCam'));
  onEvent('character_setskin', () => callRemote('character_setskin'));
  onEvent('character_setskin_other', (accId: number) => callRemote('character_setskin_other', i(accId)));

  onEvent('createChar_exit', () => {
    stopCam();
    callRemote('createChar_exit');
    operation = false;
  });

  onEvent('createChar_sendNewData', (appearance: string, face: string, parents: string, marks: string, makeup: string, age: string) => {
    stopCam();
    callRemote('createChar_sendNewData', appearance, face, parents, marks, makeup, age);
    operation = false;
  });

  // Kameras: Ganzkörper (Kleidung) und Gesicht
  onEvent('cloth', () => setCam(402.5026, -1000.00001, -99.00404, { x: ROOM.x, y: ROOM.y, z: -98.5 }));
  onEvent('face', () => setCam(402.8664, -997.5515, -98.5, { x: ROOM.x, y: ROOM.y, z: -98.5 }));

  onEvent('createChar_setGender', (value: number) => callComponent('CreateChar', 'setGender', [n(value)]));

  onEvent('createChar_requestGender', () => {
    callRemote('createChar_requestGender');
    setCam(402.8664, -997.5515, -98.5);
  });

  onEvent('createChar_setParents', (m: number, f: number, r: number, s: number) => {
    SetPedHeadBlendData(PlayerPedId(), i(m), i(f), 0, i(m), i(f), 0, n(r), n(s), 0, true);
    if (!operation) callRemote('createChar_setParents', i(m), i(f), n(r), n(s));
  });

  onEvent('createChar_setEye', (eye: number) => {
    SetPedEyeColor(PlayerPedId(), i(eye));
    if (!operation) callRemote('createChar_setEye', i(eye));
  });

  onEvent('createChar_setFace', (id: number, value: number) => {
    SetPedFaceFeature(PlayerPedId(), i(id), n(value));
    if (!operation) callRemote('createChar_setFace', i(id), n(value));
  });

  onEvent('createChar_setHaircolor', (primary: number, secondary: number) => {
    SetPedHairColor(PlayerPedId(), i(primary), i(secondary));
    if (!operation) callRemote('createChar_setHaircolor', i(primary), i(secondary));
  });

  onEvent('createChar_setHeadOverlay', (id: number, index: number, transparency: number, primary: number, secondary: number) => {
    const ped = PlayerPedId();
    SetPedHeadOverlay(ped, i(id), i(index), n(transparency));
    const type = overlayColorType(i(id));
    if (type !== 0) SetPedHeadOverlayColor(ped, i(id), type, i(primary), i(secondary));
    if (!operation) callRemote('createChar_setHeadOverlay', i(id), i(index), n(transparency), i(primary), i(secondary));
  });

  onEvent('createChar_setCloth', (id: number, cloth: number, texture: number) => {
    SetPedComponentVariation(PlayerPedId(), i(id), i(cloth), i(texture) || 0, 2);
    if (!operation) callRemote('createChar_setCloth', i(id), i(cloth), i(texture) || 0);
  });

  onEvent('createChar_complete', () => {
    stopCam();
    callRemote('createChar_complete');
  });

  onEvent('createChar_setLoadedData', (value: string) => {
    callComponent('CreateChar', 'setLoadedData', [String(value)]);
    operation = true;
  });
}
