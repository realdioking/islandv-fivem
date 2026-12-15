import { arg } from '../../../shared/validation';
import { characterOf, type Character } from '../../character/character';
import type { IvPlayer } from '../../core/player';
import { onClient } from '../../core/events';
import { refreshInventory } from '../view';
import { registerConsumables } from './consumables';
import { registerFood } from './food';
import { dispatchItemUse } from './registry';
import { pingTooHigh } from '../../core/ping';
import { notify } from '../../core/notify';
import { RESERVED_TEXT, reservationBlocks } from '../reservations';

/**
 * inventory_useItem (InventoryEvent.cs). Die Typen melden sich in ihren Dateien an; Schweißbrenner 66 am Labor
 * hängt sich mit dem Labor-System per interceptItemUse davor.
 */
export { interceptItemUse, registerItemType, registerItemUse } from './registry';

/**
 * Im Fahrzeug benutzbar (Bestand). 12.12.2026: + 65 Dietrich zum Kurzschließen (vehicles/theft.ts fängt die Benutzung
 * im Fahrzeug vollständig ab – Tür/Fesseln laufen dort nie).
 */
const USABLE_IN_VEHICLE = new Set([76, 64, 96, 205, 206, 211, 277, 317, 66, 65]);

export function registerItemUseSystem(): void {
  registerFood();
  registerConsumables();

  onClient('inventory_useItem', [arg.int(0)] as const, async (p, itemId) => {
    if (pingTooHigh(p)) return;
    const c = characterOf(p);
    if (c) await useItemFromPocket(p, c, itemId);
  });
}

/**
 * Benutzen aus der Tasche mit allen Prüfungen des Bestands (inventory_useItem). SLOTINV Phase 2: auch für
 * inventory_useSlot (slot-events.ts). true = Benutzung wurde ausgelöst.
 */
export async function useItemFromPocket(p: IvPlayer, c: Character, itemId: number): Promise<boolean> {
  if (GetVehiclePedIsIn(p.ped, false) !== 0 && !USABLE_IN_VEHICLE.has(itemId)) return false;
  if (c.itemUse || c.cuffed) return false;
  if (c.adminJail || c.cpjail) return false; // Phase 1b: Inventarsperre im Gefängnis
  if (c.inv.getItemAmount(itemId) < 1) return false;
  // ECO2 14.12.2026: für einen laufenden Tausch reservierte Stück nicht benutzen
  if (reservationBlocks(c, itemId, 1)) {
    notify(p, 'red', 'Inventar', RESERVED_TEXT);
    return false;
  }
  await dispatchItemUse(p, c, itemId);
  await refreshInventory(p);
  return true;
}
