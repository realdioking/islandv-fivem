import { onEvent } from '../core/events';
import { loadModel } from '../core/util';

/**
 * Port von module/attachment/index.js (Angel-Prop). RAGE gab die Bone-ID direkt an attachTo; in FiveM wird sie mit
 * GetPedBoneIndex aufgelöst. Bestand erzeugte das Objekt nur lokal (für andere unsichtbar) und überschrieb bei
 * erneutem Hinzufügen die Variable (altes Objekt blieb liegen, B16) – jetzt vernetzt und vorher aufgeräumt.
 */
let object = 0;
/**
 * 13.12.2026 – Generationszähler gegen Races während loadModel: Jeder add()/remove() erhöht ihn. Kam während des Ladens ein
 * remove (Angel weggelegt) oder ein zweites add, ist der Aufruf veraltet und erzeugt kein Objekt mehr (sonst hing ein Prop
 * dauerhaft an der Hand bzw. zwei übereinander).
 */
let generation = 0;

function remove(): void {
  generation++;
  if (object && DoesEntityExist(object)) DeleteObject(object);
  object = 0;
}

async function add(bone: number, model: number, offset: number[], rotation: number[]): Promise<void> {
  remove();
  const gen = generation;
  const hash = Number(model) >>> 0;
  if (!(await loadModel(hash, 5000))) return;
  if (gen !== generation) {
    SetModelAsNoLongerNeeded(hash);
    return;
  }
  const ped = PlayerPedId();
  const [x, y, z] = GetEntityCoords(ped, true) as number[];
  const obj = CreateObject(hash, x!, y!, z!, true, true, false);
  SetModelAsNoLongerNeeded(hash);
  object = obj;
  const o = (offset ?? []).map(Number);
  const r = (rotation ?? []).map(Number);
  AttachEntityToEntity(obj, ped, GetPedBoneIndex(ped, Number(bone)), o[0] ?? 0, o[1] ?? 0, o[2] ?? 0, r[0] ?? 0, r[1] ?? 0, r[2] ?? 0, true, false, false, false, 2, true);
}

export function initAttachment(): void {
  onEvent('attatchment_add', (bone: number, model: number, offset: number[], rotation: number[]) => add(bone, model, offset, rotation));
  onEvent('attatchment_remove', () => remove());
}
