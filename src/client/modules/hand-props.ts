import { callRemote, onEvent } from '../core/events';
import { localPlayer } from '../core/player-state';
import { loadModel } from '../core/util';
import { HAND_PROP_CHECK_MS, HAND_PROPS, handPropRemoveReason, isHandPropKind, type HandPropKind } from '../../shared/hand-props';

/**
 * Handy/Tablet in der Hand beim Öffnen (Betreiberwunsch 13.12.2026, Tabelle in shared/hand-props.ts).
 *
 * Ablauf: Der Server spielt beim Öffnen die Animation (iv:anim:play) und schickt danach `iv:handprop:show` mit der Art.
 * Der Client erzeugt das Objekt vernetzt (OneSync überträgt es samt Anhängung an alle anderen), hängt es an den
 * Hand-Knochen und meldet die Netz-ID an den Server (`iv:handprop:created`), damit der Server es beim Verlassen des
 * Spielers löschen kann. Entfernt wird es
 * - beim Schließen (Server: `iv:handprop:hide` aus press_f2_stop / press_f3_stop),
 * - sofort, wenn der Server eine andere Animation startet oder Animationen stoppt (Client:StopAnim*),
 * - durch die Überwachung (nur solange ein Objekt in der Hand ist, alle HAND_PROP_CHECK_MS): Tod, Fesseln, Ragdoll,
 *   Einsteigen, Ped-Wechsel, Animation abgebrochen,
 * - beim Stoppen der Ressource.
 *
 * Eigener Platz neben attachment.ts (Angel): beide Systeme sollen sich nicht gegenseitig das Objekt löschen. Gleiches
 * Generationsmuster wie dort gegen Races während loadModel (Schließen während des Ladens → kein Objekt mehr erzeugen).
 */
interface Held {
  kind: HandPropKind;
  obj: number;
  ped: number;
  since: number;
}

let held: Held | null = null;
let generation = 0;
let watch: ReturnType<typeof setInterval> | null = null;

/** Für Tests: aktuell gehaltene Art (null = nichts in der Hand) */
export function heldHandProp(): HandPropKind | null {
  return held?.kind ?? null;
}

function stopWatch(): void {
  if (watch !== null) clearInterval(watch);
  watch = null;
}

/** Objekt entfernen (auch während eines laufenden Ladevorgangs: der veraltete Aufruf erzeugt dann nichts mehr). */
export function removeHandProp(): void {
  generation++;
  stopWatch();
  const h = held;
  held = null;
  if (!h) return;
  if (h.obj && DoesEntityExist(h.obj)) {
    DetachEntity(h.obj, true, false);
    DeleteObject(h.obj);
  }
  callRemote('iv:handprop:removed');
}

function check(): void {
  const h = held;
  if (!h) {
    stopWatch();
    return;
  }
  const ped = PlayerPedId();
  const def = HAND_PROPS[h.kind];
  const reason = handPropRemoveReason({
    samePed: ped === h.ped,
    objectExists: DoesEntityExist(h.obj),
    dead: localPlayer.dead || IsEntityDead(ped),
    cuffed: localPlayer.cuffed || IsPedCuffed(ped),
    ragdoll: IsPedRagdoll(ped),
    inVehicle: IsPedInAnyVehicle(ped, true),
    playingAnim: IsEntityPlayingAnim(ped, def.animDict, def.animName, 3),
    sinceAttach: GetGameTimer() - h.since,
  });
  if (reason) removeHandProp();
}

/** Objekt der Art `kind` in die Hand nehmen (ersetzt ein vorhandenes). */
export async function showHandProp(kind: unknown): Promise<void> {
  if (!isHandPropKind(kind)) return;
  removeHandProp();
  const gen = generation;
  const def = HAND_PROPS[kind];
  const ped = PlayerPedId();
  if (localPlayer.dead || localPlayer.cuffed || IsEntityDead(ped) || IsPedInAnyVehicle(ped, true)) return;
  const hash = GetHashKey(def.model);
  if (!(await loadModel(hash, 5000))) return;
  if (gen !== generation || PlayerPedId() !== ped) {
    SetModelAsNoLongerNeeded(hash);
    return;
  }
  const [x, y, z] = GetEntityCoords(ped, true) as number[];
  const obj = CreateObject(hash, x!, y!, z! + 0.2, true, true, false);
  SetModelAsNoLongerNeeded(hash);
  if (!obj) return;
  SetEntityCollision(obj, false, false);
  const [ox, oy, oz] = def.offset;
  const [rx, ry, rz] = def.rotation;
  AttachEntityToEntity(obj, ped, GetPedBoneIndex(ped, def.bone), ox, oy, oz, rx, ry, rz, true, true, false, false, 2, true);
  held = { kind, obj, ped, since: GetGameTimer() };
  const netId = NetworkGetEntityIsNetworked(obj) ? ObjToNet(obj) : 0;
  if (netId) callRemote('iv:handprop:created', kind, netId);
  watch = setInterval(check, HAND_PROP_CHECK_MS);
}

export function initHandProps(): void {
  onEvent('iv:handprop:show', (kind: unknown) => showHandProp(kind));
  onEvent('iv:handprop:hide', () => removeHandProp());
  // Eine andere Animation ersetzt die Öffnungsanimation → Objekt sofort weg (nicht erst bei der nächsten Prüfung)
  onEvent('iv:anim:play', (dict: unknown, name: unknown) => {
    if (!held) return;
    const def = HAND_PROPS[held.kind];
    if (dict !== def.animDict || name !== def.animName) removeHandProp();
  });
  onEvent('Client:StopAnim', () => removeHandProp());
  onEvent('Client:StopAnimInstant', () => removeHandProp());
  onEvent('Client:StopAnimSmooth', () => removeHandProp());
  on('onResourceStop', (res: string) => {
    if (res === GetCurrentResourceName()) removeHandProp();
  });
}
