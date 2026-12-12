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
/** Offene Creator-Änderungen sofort senden (Friseur vor Bezahlen/Abbrechen) */
export const flushCreatorOutbox = () => outbox.flush();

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
    if (!operation) outbox.queue('parents', 'createChar_setParents', i(m), i(f), n(r), n(s));
  });

  onEvent('createChar_setEye', (eye: number) => {
    SetPedEyeColor(PlayerPedId(), i(eye));
    if (!operation) outbox.queue('eye', 'createChar_setEye', i(eye));
  });

  onEvent('createChar_setFace', (id: number, value: number) => {
    SetPedFaceFeature(PlayerPedId(), i(id), n(value));
    if (!operation) outbox.queue(`face:${i(id)}`, 'createChar_setFace', i(id), n(value));
  });

  onEvent('createChar_setHaircolor', (primary: number, secondary: number) => {
    SetPedHairColor(PlayerPedId(), i(primary), i(secondary));
    if (!operation) outbox.queue('haircolor', 'createChar_setHaircolor', i(primary), i(secondary));
  });

  onEvent('createChar_setHeadOverlay', (id: number, index: number, transparency: number, primary: number, secondary: number) => {
    const ped = PlayerPedId();
    SetPedHeadOverlay(ped, i(id), i(index), n(transparency));
    const type = overlayColorType(i(id));
    if (type !== 0) SetPedHeadOverlayColor(ped, i(id), type, i(primary), i(secondary));
    if (!operation) outbox.queue(`overlay:${i(id)}`, 'createChar_setHeadOverlay', i(id), i(index), n(transparency), i(primary), i(secondary));
  });

  onEvent('createChar_setCloth', (id: number, cloth: number, texture: number) => {
    SetPedComponentVariation(PlayerPedId(), i(id), i(cloth), i(texture) || 0, 2);
    if (!operation) outbox.queue(`cloth:${i(id)}`, 'createChar_setCloth', i(id), i(cloth), i(texture) || 0);
  });

  onEvent('createChar_complete', () => {
    stopCam();
    outbox.flush();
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
