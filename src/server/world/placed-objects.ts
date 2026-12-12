import type { Character } from '../character/character';
import { command } from '../chat/registry';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { createWorldObject } from '../core/world-entities';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { registerItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { can, defineRights } from '../core/rights';
import { STATE_AND_MEDIC_FRACTIONS } from '../../shared/fractions';

const R = defineRights('Welt', {
  remobj: { label: '/remobj – platzierte Objekte in der Nähe entfernen', minRank: 6 },
});

/**
 * Platzierbare Objekte (Handler/Elements/PlacedElementsHandler.cs, Var.placedObjects): Absperrung 95, Pilon 236,
 * Licht 237, Nagelband 239 (ItemTools.cs:938/1391-1450). Abbauen mit E in 2 m durch dieselbe Fraktion
 * (PressEEvent.cs:169), Gegenstand zurück. /remobj (Admin ab 6) entfernt alles in 5 m (ChatEvent.cs:2091).
 *
 * Abweichungen (BUG-139): /remobj löschte im Bestand jeweils das Objekt *vor* dem gefundenen (`i - 1`, bei i = 0
 * Ausnahme) – jetzt das gefundene. Abbauen meldete den Erfolg auch, wenn das Löschen scheiterte – jetzt erst danach.
 * Wie im Bestand: Objekte leben bis zum Neustart; das Nagelband ist nur ein Objekt (keine Reifenwirkung im Bestand).
 */
interface Spec {
  model: number;
  /** Drehung um 180° (Licht, Nagelband) */
  turn: boolean;
  /** Höhe über der Spielerposition vor dem Bestands-Abzug von 1 m */
  lift: number;
  /** null = jeder darf aufstellen (Nagelband) */
  fractions: ReadonlySet<number> | null;
  text: string;
}
const STATE_AND_MEDIC = new Set(STATE_AND_MEDIC_FRACTIONS);
export const PLACEABLES: Record<number, Spec> = {
  95: { model: 682373179, turn: false, lift: 0, fractions: STATE_AND_MEDIC, text: 'Du hast eine Absperrung platziert!' },
  236: { model: 1245865676, turn: false, lift: 0, fractions: STATE_AND_MEDIC, text: 'Du hast einen Pilon platziert!' },
  237: { model: 145818549, turn: true, lift: 0, fractions: STATE_AND_MEDIC, text: 'Du hast ein Licht platziert!' },
  239: { model: 1276148988, turn: true, lift: 0.01, fractions: null, text: 'Du hast ein Nagelband platziert!' },
};
const MIN_RANK = 2;
const PICKUP_RANGE = 2;
const ADMIN_RANGE = 5;

export interface Placed extends Vec3 {
  entity: number;
  ownerCharacterId: number;
  fractionId: number;
  itemId: number;
}
const placed: Placed[] = [];
export const placedObjects = (): readonly Placed[] => placed;
export function clearPlacedObjects(): void {
  placed.length = 0;
}

function deleteEntity(e: number): void {
  if (e && DoesEntityExist(e)) DeleteEntity(e);
}

export function usePlaceable(p: IvPlayer, c: Character, itemId: number): boolean {
  const spec = PLACEABLES[itemId];
  if (!spec) return false;
  if (spec.fractions && !(spec.fractions.has(c.fractionId) && c.fracRank >= MIN_RANK)) return false;
  if (!canStartUse(c)) return false;
  startTimedUse(c, itemId, {
    dict: 'amb@medic@standing@kneel@base',
    anim: 'base',
    flag: 49,
    ms: 5000,
    freeze: true,
    done: () => {
      c.itemUse = false;
      p.triggerEvent('progress_visible', false);
      if (!c.inv.consumeOne(itemId)) return;
      const at = p.position;
      const pos = { x: at.x, y: at.y, z: at.z + spec.lift - 1 };
      const entity = createWorldObject(spec.model, pos, (p.heading + (spec.turn ? 180 : 0)) % 360);
      placed.push({ ...pos, entity, ownerCharacterId: c.characterId, fractionId: c.fractionId, itemId });
      notify(p, 'green', 'Gegenstand', spec.text);
    },
  });
  return true;
}

/** PressE: alle eigenen Fraktionsobjekte in 2 m abbauen */
export function pickUpPlaced(p: IvPlayer, c: Character): boolean {
  let any = false;
  for (let i = placed.length - 1; i >= 0; i--) {
    const o = placed[i]!;
    if (p.distanceTo(o) > PICKUP_RANGE || o.fractionId !== c.fractionId) continue;
    deleteEntity(o.entity);
    placed.splice(i, 1);
    c.inv.addItem(o.itemId, 1);
    notify(p, 'green', 'Gegenstand', 'Du hast den Gegenstand abgebaut!');
    any = true;
  }
  return any;
}

/** /remobj */
export function removePlacedNear(p: IvPlayer): number {
  let n = 0;
  for (let i = placed.length - 1; i >= 0; i--) {
    const o = placed[i]!;
    if (p.distanceTo(o) > ADMIN_RANGE) continue;
    deleteEntity(o.entity);
    placed.splice(i, 1);
    n++;
  }
  return n;
}

export function registerPlacedObjects(): void {
  for (const id of Object.keys(PLACEABLES).map(Number)) registerItemUse(id, (p, c) => void usePlaceable(p, c, id));
  onPressE('placedObjects', pickUpPlaced);
  command('/remobj', ({ p }) => {
    if (!can(p, R.remobj)) return;
    removePlacedNear(p);
  });
}
