import { arg } from '../../shared/validation';
import { attachmentOfItem, componentFor } from '../../shared/weapon-attachments';
import { characterOf, type Character } from '../character/character';
import { logItemUse } from '../core/gamelog';
import { onClient } from '../core/events';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { refreshInventory } from '../inventory';
import { ItemType, type ItemDef } from '../inventory/catalog';
import { InvSlot } from '../inventory/character-inventory';
import { MAX_SLOT_INDEX } from '../inventory/slot-layout';
import { canStartUse } from '../inventory/use/common';
import { registerItemType } from '../inventory/use/registry';
import { canUseOfficerItems } from './officer-items';
import { attachmentLabels, variantOf } from './variants';

/**
 * WAFFEN2 Etappe 4 – Aufsätze (shared/weapon-attachments.ts):
 * - Aufsatz-Item benutzen (ItemType 7) bringt ihn an der Waffe in der Hand an. Gespeichert wird er an der Waffe
 *   (character_weapons.attachments), GTA bekommt die passende Komponente.
 * - Zerlegen einer Waffe mit Aufsätzen ergibt ein Waffen-Item mit Aufsätzen (weapons/variants.ts, packGun).
 * - „Aufsätze entfernen“ im Inventar (inventory_removeAttachments) tauscht so ein Item gegen Basis-Waffe + Aufsatz-Items.
 */
type WeaponInHand = (c: Character) => string | undefined;
let weaponInHand: WeaponInHand = () => undefined;

export function useAttachmentItem(c: Character, item: ItemDef): void {
  const p = c.player;
  if (!canStartUse(c) || !c.inv.hasItem(item.itemID)) return;
  const a = attachmentOfItem(item.itemID);
  if (!a) return;
  if (a.officer && !canUseOfficerItems(c)) {
    notify(p, 'red', 'Inventar', 'Diesen Aufsatz dürfen nur SAPD, FIB, GOV und Army im Dienst benutzen!');
    return;
  }
  const name = weaponInHand(c);
  if (!name || !c.weapons.has(name)) {
    notify(p, 'red', 'Aufsatz', 'Nimm zuerst die Waffe in die Hand, an die der Aufsatz soll!');
    return;
  }
  if (c.weapons.isAdminWeapon(name)) {
    notify(p, 'red', 'Aufsatz', 'An Admin-Waffen können keine Aufsätze angebracht werden!');
    return;
  }
  const label = a.def.label;
  if (!componentFor(name, a.def.kind)) {
    notify(p, 'red', 'Aufsatz', `Diese Waffe nimmt keinen Aufsatz „${label}“ an!`);
    return;
  }
  if (c.weapons.attachments(name).some((id) => attachmentOfItem(id)?.def.kind === a.def.kind)) {
    notify(p, 'red', 'Aufsatz', `An dieser Waffe ist bereits ein Aufsatz „${label}“!`);
    return;
  }
  if (!c.inv.consumeOne(item.itemID)) return;
  logItemUse(c.characterId, item.itemID);
  c.weapons.addAttachment(name, item.itemID);
  notify(p, 'green', 'Aufsatz', `${label} angebracht.`);
}

/** inventory_removeAttachments(slot): Waffen-Item mit Aufsätzen aus der Tasche → Basis-Waffe + Aufsatz-Items */
export async function removeAttachments(p: IvPlayer, c: Character, slot: number): Promise<boolean> {
  const stack = c.inv.items.layout?.at(slot);
  const v = stack ? variantOf(stack.itemId) : undefined;
  if (!stack || !v) {
    void refreshInventory(p);
    return false;
  }
  if (c.itemUse) {
    notify(p, 'red', 'Inventar', 'Du benutzt gerade einen Gegenstand!');
    return false;
  }
  // erst durchrechnen (Gewicht, Slots, Rucksack), dann buchen – nie halb ausgeführt
  const sim = c.inv.simulate();
  sim.takeItem(v.itemId, 1);
  for (const id of [v.base, ...v.att]) {
    if (!sim.canAddItem(id, 1)) {
      notify(p, 'red', 'Inventar', 'Du hast nicht genug Platz für die Waffe und die Aufsätze!');
      return false;
    }
    if (sim.hasInventorySpace(InvSlot.Main, id, 1)) sim.items.add(id, 1);
    else sim.backpackItems.add(id, 1);
  }
  c.inv.items.layout?.setHints(slot, null);
  try {
    c.inv.takeItem(v.itemId, 1);
  } finally {
    c.inv.items.layout?.clearHints();
  }
  for (const id of [v.base, ...v.att]) c.inv.addItemSelfSelect(id, 1);
  notify(p, 'green', 'Inventar', `Aufsätze entfernt: ${attachmentLabels(v.att).join(', ')}`);
  void refreshInventory(p);
  return true;
}

export function registerWeaponAttachments(getWeapon: WeaponInHand): void {
  weaponInHand = getWeapon;
  registerItemType(ItemType.Attachment, (_p, c, item) => useAttachmentItem(c, item));
  onClient('inventory_removeAttachments', [arg.int(0, MAX_SLOT_INDEX)] as const, async (p, slot) => {
    const c = characterOf(p);
    if (c) await removeAttachments(p, c, slot);
  });
}
