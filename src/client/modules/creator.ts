import { overlayColorType } from '../../shared/appearance';
import { callRemote, onEvent } from '../core/events';
import { callComponent, windows } from '../core/nui';
import { refreshOwnHair } from './skin';

/**
 * AUTH-03 – Port von IslandV-Client/module/window/createChar/index.js.
 * UI-Aufrufe (mp.trigger) kommen lokal an, werden auf den eigenen Ped angewendet und – außer in der
 * Schönheitsklinik („operation“) – an den Server gemeldet, der den Wert prüft und speichert.
 */
let cam: number | null = null;
/** true in der Schönheitsklinik: Server erhält erst beim Abschluss alle Daten (createChar_sendNewData). */
let operation = false;

/**
 * Phase 3 – Creator-Kamera clientseitig (ROADMAP „Charakter-Creator – Funktion“): vier Bereiche mit weichem Übergang,
 * Zoom per Mausrad, Drehen per Ziehen mit der Maus (dreht den Ped, die Kamera bleibt stehen). Ziel ist ein Knochen
 * des Peds statt fester Raumkoordinaten (Bestand: zwei feste Kameras), so passt es auch bei anderer Größe/Position.
 */
export type CamArea = 'face' | 'upper' | 'body' | 'feet';
export const CAM_AREAS: Record<CamArea, { bone: number; dz: number; dist: number; fov: number }> = {
  face: { bone: 31086, dz: 0.03, dist: 0.75, fov: 40 }, // SKEL_Head
  upper: { bone: 24818, dz: 0, dist: 1.5, fov: 45 }, // SKEL_Spine3
  body: { bone: 11816, dz: 0, dist: 3.0, fov: 45 }, // SKEL_Pelvis
  feet: { bone: 52301, dz: 0.15, dist: 1.3, fov: 45 }, // SKEL_R_Foot
};
export const ZOOM_MIN = 0.6;
export const ZOOM_MAX = 1.6;
const INTERP_MS = 500;
let area: CamArea = 'face';
let zoom = 1;

/** Zoomfaktor nach Mausrad-Schritten (positiv = näher), begrenzt */
export function nextZoom(current: number, steps: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round((current - steps * 0.1) * 100) / 100));
}

function camPose(): { from: [number, number, number]; to: [number, number, number]; fov: number } {
  const a = CAM_AREAS[area];
  const [x, y, z] = GetPedBoneCoords(PlayerPedId(), a.bone, 0, 0, 0) as [number, number, number];
  const to: [number, number, number] = [x, y, z + a.dz];
  // Blickrichtung wie die Bestandskameras (von -Y auf den Ped)
  return { from: [x, y - a.dist * zoom, z + a.dz], to, fov: a.fov };
}

function showArea(next: CamArea, smooth = true): void {
  area = next;
  const pose = camPose();
  const old = cam;
  cam = CreateCamWithParams('DEFAULT_SCRIPTED_CAMERA', pose.from[0], pose.from[1], pose.from[2], 0, 0, 0, pose.fov, false, 2);
  PointCamAtCoord(cam, pose.to[0], pose.to[1], pose.to[2]);
  if (old !== null && smooth) {
    SetCamActiveWithInterp(cam, old, INTERP_MS, 1, 1);
    setTimeout(() => DestroyCam(old, false), INTERP_MS + 100);
  } else {
    if (old !== null) DestroyCam(old, false);
    SetCamActive(cam, true);
  }
  RenderScriptCams(true, false, 0, false, false);
}

function applyZoom(): void {
  if (cam === null) return;
  const pose = camPose();
  SetCamCoord(cam, pose.from[0], pose.from[1], pose.from[2]);
  PointCamAtCoord(cam, pose.to[0], pose.to[1], pose.to[2]);
}

function stopCam(): void {
  RenderScriptCams(false, false, 0, false, false);
  if (cam !== null) DestroyCam(cam, false);
  cam = null;
  zoom = 1;
}

const n = (v: unknown) => Number(v);
const i = (v: unknown) => Math.trunc(Number(v));

/**
 * Weniger Netzlast (Betreiberwunsch 12.12.2026): Schieberegler lösen beim Ziehen dutzende Events pro Sekunde aus.
 * Angezeigt wird sofort lokal; an den Server geht je Feld nur der letzte Wert, sobald 250 ms Ruhe sind – und vor
 * Abschluss/Abbruch alles Offene (flush), damit der Server den Endstand hat.
 */
export function createCoalescer(send: (event: string, ...args: unknown[]) => void, delayMs = 250) {
  const pending = new Map<string, [string, unknown[]]>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const items = [...pending.values()];
    pending.clear();
    for (const [event, args] of items) send(event, ...args);
  };
  const queue = (key: string, event: string, ...args: unknown[]) => {
    pending.delete(key);
    pending.set(key, [event, args]);
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, delayMs);
  };
  return { queue, flush, size: () => pending.size };
}
const outbox = createCoalescer((event, ...args) => callRemote(event, ...args));
/**
 * Phase 4: Im Creator-Fenster (Ersterstellung/Neuerstellung) bleiben Änderungen lokal und gehen beim Abschluss als
 * ein Paket an den Server (createChar_package, je Feld der letzte Wert). Friseur nutzt weiter die Outbox.
 */
const draft = new Map<string, [string, unknown[]]>();
const send = (key: string, event: string, ...args: unknown[]) => {
  if (windows.window === 'CreateChar') {
    draft.delete(key);
    draft.set(key, [event, args]);
  } else outbox.queue(key, event, ...args);
};
/** Paket der lokalen Änderungen (für Tests exportiert); leert den Entwurf */
export function takeDraftPackage(): string | null {
  if (!draft.size) return null;
  const json = JSON.stringify([...draft.values()]);
  draft.clear();
  return json;
}
/** Offene Creator-Änderungen sofort senden (Friseur vor Bezahlen/Abbrechen) */
export const flushCreatorOutbox = () => outbox.flush();

/** 64 Haar- und 64 Makeup-Farben als [r, g, b] (GTA-Indizes 0–63, wie die Regler der alten Oberfläche) */
export function creatorPalettes(): string {
  const read = (fn: (i: number) => [number, number, number]) => Array.from({ length: 64 }, (_, i) => fn(i));
  return JSON.stringify({ hair: read(GetPedHairRgbColor), makeup: read(GetPedMakeupRgbColor) });
}

export function initCreator(): void {
  // Drehen direkt am eigenen Ped (Bestand: Umweg über den Server je Klick). Die Server-Handler bleiben für alte Clients.
  const turn = (deg: number) => {
    const ped = PlayerPedId();
    SetEntityHeading(ped, (GetEntityHeading(ped) + deg + 360) % 360);
  };
  onEvent('createChar_rightCam', () => turn(15));
  onEvent('createChar_leftCam', () => turn(-15));
  onEvent('character_setskin', () => {
    outbox.flush();
    callRemote('character_setskin');
  });
  onEvent('character_setskin_other', (accId: number) => callRemote('character_setskin_other', i(accId)));

  onEvent('createChar_exit', () => {
    stopCam();
    outbox.flush();
    callRemote('createChar_exit');
    operation = false;
  });

  onEvent('createChar_sendNewData', (appearance: string, face: string, parents: string, marks: string, makeup: string, age: string) => {
    stopCam();
    callRemote('createChar_sendNewData', appearance, face, parents, marks, makeup, age);
    operation = false;
  });

  // Kameras: Bestand-Events (Kleidung = Ganzkörper, sonst Gesicht) und neue Bereiche/Zoom/Drehen
  onEvent('cloth', () => showArea('body'));
  onEvent('face', () => showArea('face'));
  onEvent('createChar_camArea', (name: string) => {
    if (name in CAM_AREAS) showArea(name as CamArea);
  });
  onEvent('createChar_camZoom', (steps: number) => {
    const z = nextZoom(zoom, Math.sign(n(steps)));
    if (z === zoom) return;
    zoom = z;
    applyZoom();
  });
  onEvent('createChar_camRotate', (dx: number) => {
    const d = Math.max(-90, Math.min(90, n(dx) * 0.35));
    if (Number.isFinite(d) && d !== 0) turn(d);
  });

  onEvent('createChar_setGender', (value: number) => callComponent('CreateChar', 'setGender', [n(value)]));
  // Phase 4 – neue Creator-Oberfläche: Farbpaletten (Haar/Makeup) aus dem Spiel statt Nummern, Elternporträts laden
  onEvent('createChar_requestPalettes', () => {
    RequestStreamedTextureDict('char_creator_portraits', true);
    const palettes = creatorPalettes();
    callComponent('CreateChar', 'setPalettes', [palettes], true);
    callComponent('Barber', 'setPalettes', [palettes], true);
  });

  onEvent('createChar_requestGender', () => {
    draft.clear(); // neues Creator-Fenster: alter Entwurf gilt nicht mehr
    callRemote('createChar_requestGender');
    zoom = 1;
    showArea('face', false);
  });

  onEvent('createChar_setParents', (m: number, f: number, r: number, s: number) => {
    SetPedHeadBlendData(PlayerPedId(), i(m), i(f), 0, i(m), i(f), 0, n(r), n(s), 0, true);
    if (!operation) send('parents', 'createChar_setParents', i(m), i(f), n(r), n(s));
  });

  onEvent('createChar_setEye', (eye: number) => {
    SetPedEyeColor(PlayerPedId(), i(eye));
    if (!operation) send('eye', 'createChar_setEye', i(eye));
  });

  onEvent('createChar_setFace', (id: number, value: number) => {
    SetPedFaceFeature(PlayerPedId(), i(id), n(value));
    if (!operation) send(`face:${i(id)}`, 'createChar_setFace', i(id), n(value));
  });

  onEvent('createChar_setHaircolor', (primary: number, secondary: number) => {
    SetPedHairColor(PlayerPedId(), i(primary), i(secondary));
    if (!operation) send('haircolor', 'createChar_setHaircolor', i(primary), i(secondary));
  });

  onEvent('createChar_setHeadOverlay', (id: number, index: number, transparency: number, primary: number, secondary: number) => {
    const ped = PlayerPedId();
    SetPedHeadOverlay(ped, i(id), i(index), n(transparency));
    const type = overlayColorType(i(id));
    if (type !== 0) SetPedHeadOverlayColor(ped, i(id), type, i(primary), i(secondary));
    if (!operation) send(`overlay:${i(id)}`, 'createChar_setHeadOverlay', i(id), i(index), n(transparency), i(primary), i(secondary));
  });

  onEvent('createChar_setCloth', (id: number, cloth: number, texture: number) => {
    SetPedComponentVariation(PlayerPedId(), i(id), i(cloth), i(texture) || 0, 2);
    if (i(id) === 2) refreshOwnHair(i(cloth));
    if (!operation) send(`cloth:${i(id)}`, 'createChar_setCloth', i(id), i(cloth), i(texture) || 0);
  });

  onEvent('createChar_complete', () => {
    stopCam();
    outbox.flush();
    const pkg = takeDraftPackage();
    if (pkg) callRemote('createChar_package', pkg);
    callRemote('createChar_complete');
  });

  // Charakter neu erstellen (Team): voller Creator mit aktuellem Aussehen als Startwert, Änderungen gehen wie bei
  // der Ersterstellung sofort an den Server (kein operation-Modus)
  onEvent('createChar_setRecreateData', (value: string) => callComponent('CreateChar', 'setRecreateData', [String(value)]));

  onEvent('createChar_setLoadedData', (value: string) => {
    callComponent('CreateChar', 'setLoadedData', [String(value)]);
    operation = true;
  });
}
