import { arg } from '../../../shared/validation';
import { characterOf } from '../../character/character';
import { onClient } from '../../core/events';
import { refreshInventory } from '../view';
import { registerConsumables } from './consumables';
import { registerFood } from './food';
import { dispatchItemUse } from './registry';
import { pingTooHigh } from '../../core/ping';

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
    if (GetVehiclePedIsIn(p.ped, false) !== 0 && !USABLE_IN_VEHICLE.has(itemId)) return;
    const c = characterOf(p);
    if (!c || c.itemUse || c.cuffed) return;
    if (c.adminJail || c.cpjail) return; // Phase 1b: Inventarsperre im Gefängnis
    if (c.inv.getItemAmount(itemId) < 1) return;
    await dispatchItemUse(p, c, itemId);
    await refreshInventory(p);
  });
}
