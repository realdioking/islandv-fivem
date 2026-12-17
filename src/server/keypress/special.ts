import { playAnimation, stopAnimationInstant } from '../character/animation';
import { characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import { logItemUse } from '../core/gamelog';
import { notify } from '../core/notify';
import { pingTooHigh } from '../core/ping';
import { isConnected, type IvPlayer } from '../core/player';
import { arg } from '../../shared/validation';
import { itemDef } from '../inventory/catalog';
import { QUICK_SLOTS, quickSlot } from '../inventory/slot-config';
import { useSlot } from '../inventory/slot-events';
import { Inv } from '../inventory/slots';

/**
 * Schnelltasten `,` (Erste Hilfe) und `.` (Weste) – RemoteEvent/Keypress/PressSpecialEvent.cs.
 * In Paintball und Fraktionskampf ohne Item (wie im Bestand), sonst wird ein Item aus Taschen oder Rucksack verbraucht.
 *
 * Abweichungen (BUG-130):
 * - Der Bestand verbrauchte den Erste-Hilfe-Kasten im Dienst doppelt (beim Start und am Ende); außerhalb des Dienstes
 *   wählte er Item 365 (existiert nicht) – die Heilung lief dann ohne Verbrauch, wenn nur Kasten 1 im Rucksack lag.
 *   Bei der Weste genauso: im Dienst ohne Dienstweste 201 gab es die Weste umsonst. Jetzt wird genau ein vorhandenes
 *   Item verbraucht (bevorzugt die Dienst- bzw. Zivilvariante, sonst die andere), und zwar erst bei Erfolg.
 * - Nicht tot oder gefesselt (der Bestand heilte auch Tote auf 100).
 */
const FIRST_AID = [1, 365] as const;
const VESTS = [201, 10] as const;

function pickItem(c: Character, preferred: number, other: number): number | undefined {
  for (const id of [preferred, other]) if (c.inv.hasItem(id) || c.inv.hasBackpackItem(id)) return id;
  return undefined;
}
function consume(c: Character, id: number, slot?: number): boolean {
  if (c.inv.hasItem(id)) {
    // SLOTINV Phase 4: aus dem Schnelltasten-Slot, über den benutzt wurde
    const layout = slot === undefined ? null : c.inv.items.layout;
    layout?.setHints(slot!, null);
    try {
      c.inv.consumeOne(id);
    } finally {
      layout?.clearHints();
    }
  }
  else if (c.inv.hasBackpackItem(id)) c.inv.takeBackpackItem(id, 1);
  else return false;
  logItemUse(c.characterId, id);
  return true;
}

/**
 * `fromSlot` (SLOTINV Phase 4): genau dieses Item aus diesem Tasche-Slot (Schnelltaste); ohne: wie im Bestand
 * Dienst-/Zivilvariante aus Tasche oder Rucksack.
 */
function quickUse(c: Character, kind: 'heal' | 'vest', fromSlot?: { slot: number; itemId: number }): void {
  if (c.itemUse || c.dead || c.cuffed || c.policeCuffed) return;
  const free = c.inPaintball || c.fracFight;
  const [duty, civil] = kind === 'heal' ? [FIRST_AID[0], FIRST_AID[1]] : [VESTS[0], VESTS[1]];
  const item = free
    ? undefined
    : fromSlot
      ? c.inv.hasItem(fromSlot.itemId)
        ? fromSlot.itemId
        : undefined
      : pickItem(c, c.duty ? duty : civil, c.duty ? civil : duty);
  if (!free && item === undefined) return;
  const p = c.player;
  c.task += 1;
  const task = c.task;
  c.itemUse = true;
  const ms = kind === 'heal' ? 3000 : 5000;
  if (kind === 'heal') playAnimation(c, 'amb@medic@standing@tendtodead@idle_a', 'idle_a', { flag: 9, duration: ms, freeze: true });
  else playAnimation(c, 'anim@heists@narcotics@funding@gang_idle', 'gang_chatting_idle01', { flag: 1, duration: -1, freeze: true });
  p.triggerEvent('progress_visible', true);
  p.triggerEvent('progress_value', ms / 1000);
  setTimeout(() => {
    if (!isConnected(p)) return;
    const ok = c.task === task && !c.dead && (item === undefined || consume(c, item, fromSlot?.slot));
    if (ok && kind === 'heal') {
      p.setHealth(100);
      c.health = 100;
    } else if (ok) {
      p.armor = 100;
      c.armor = 100;
    }
    if (kind === 'vest') {
      c.itemUse = false;
      stopAnimationInstant(c);
      p.triggerEvent('progress_visible', false);
    }
  }, ms);
}

/** Tastenbeschriftung der Schnelltasten-Slots (wie SlotGrid.vue) */
export const HOTBAR_KEYS = ['.', ',', '-'] as const;

/**
 * SLOTINV Phase 4 (15.12.2026) – Schnelltasten `.` `,` `-` = Tasche-Slots 5–7 (HOTROW 17.12.2026: Reihe 2 bei 4 Spalten,
 * vorher 1–3; Spec §6). `index` bleibt die Taste (0–2), der Slot ist quickSlot(index). Ersetzt press_dot/press_comma.
 * - Weste (10/201) bzw. Erste-Hilfe-Kasten (1/365) im Slot: bestehende quickUse-Logik (Animation, Fortschritt),
 *   verbraucht genau dieses Item aus diesem Slot.
 * - Anderes Item: wie Benutzen aus dem Slot (useSlot → useItemFromPocket, alle Prüfungen); nicht benutzbar → Meldung.
 * - Leerer Slot: Taste `.`/`,` wie bisher (Weste bzw. Verband aus Tasche oder Rucksack, in Paintball/Fraktionskampf ohne
 *   Item) – so geht keine bestehende Funktion verloren; Taste `-` meldet „nicht belegt“.
 */
export async function pressHotbar(p: IvPlayer, c: Character, index: number): Promise<void> {
  if (index < 0 || index >= QUICK_SLOTS) return;
  if (c.itemUse || c.dead || c.cuffed || c.policeCuffed || c.adminJail || c.cpjail) return;
  const legacy = index === 0 ? 'vest' : index === 1 ? 'heal' : null;
  // Paintball/Fraktionskampf: Weste und Verband ohne Item wie im Bestand
  if (legacy && (c.inPaintball || c.fracFight)) return quickUse(c, legacy);
  const slot = quickSlot(index);
  const stack = c.inv.items.layout?.at(slot);
  if (!stack) {
    if (legacy) return quickUse(c, legacy);
    notify(p, 'grey', 'Schnelltaste', `Taste „${HOTBAR_KEYS[index]}“ ist nicht belegt – zieh ein Item auf das Feld im Inventar.`, 4);
    return;
  }
  if ((VESTS as readonly number[]).includes(stack.itemId)) return quickUse(c, 'vest', { slot, itemId: stack.itemId });
  if ((FIRST_AID as readonly number[]).includes(stack.itemId)) return quickUse(c, 'heal', { slot, itemId: stack.itemId });
  const def = itemDef(stack.itemId);
  if (!def?.usable) {
    notify(p, 'grey', 'Schnelltaste', `${def?.name ?? 'Dieses Item'} kann nicht benutzt werden.`, 4);
    return;
  }
  await useSlot(p, c, Inv.Pocket, slot);
}

export function registerQuickKeys(): void {
  onClient('press_hotbar', [arg.int(0, QUICK_SLOTS - 1)] as const, async (p, index) => {
    if (pingTooHigh(p)) return;
    const c = characterOf(p);
    if (c) await pressHotbar(p, c, index);
  });
}

export { quickUse as quickUseForTests };
