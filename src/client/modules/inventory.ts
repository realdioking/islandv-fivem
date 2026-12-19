import { callRemote, onEvent } from '../core/events';
import { callComponent, windows } from '../core/nui';

/**
 * ECO-03 Client – Portierung von IslandV-Client/module/window/inventory/index.js.
 * Inventory.vue meldet Aktionen per mp.trigger; sie gehen unverändert an den Server, der alles prüft.
 * Daten gehen als Argument an die Komponente statt per String-Verkettung (ein Hochkomma in Item-Namen
 * brach im Bestand das Skript).
 */
const FORWARD: readonly [local: string, remote: string][] = [
  ['inventory_useItem', 'inventory_useItem'],
  ['inventory_dropgun', 'inventory_dropgun'],
  ['inventory_showPerso', 'inventory_showPerso'],
  ['inventory_giveItem', 'inventory_giveItem'],
  ['inventory_showLicense', 'inventory_showLicense'],
  ['inventory_removeGuns', 'inventory_removeGuns'],
  ['inventory_dropItem', 'inventory_dropItems'],
  ['inventory_dropItem_other', 'inventory_dropItem_other'],
  ['inventory_moveItem', 'inventory_moveItem'],
  // SLOTINV Phase 2 (15.12.2026): Slot-Events für die Raster-Oberfläche (Server prüft alles, inventory/slot-events.ts)
  ['inventory_moveSlot', 'inventory_moveSlot'],
  ['inventory_dropSlot', 'inventory_dropSlot'],
  ['inventory_useSlot', 'inventory_useSlot'],
  ['inventory_packgun', 'inventory_packgun'],
  // WAFFEN2 19.12.2026: Aufsätze vom Waffen-Item entfernen (weapons/attachments.ts)
  ['inventory_removeAttachments', 'inventory_removeAttachments'],
  ['inventory_open_keymenu', 'inventory_open_keymenu'],
  ['inventory_open_clothMenu', 'inventory_open_clothMenu'],
];

export function initInventory(): void {
  for (const [local, remote] of FORWARD) onEvent(local, (...args: unknown[]) => callRemote(remote, ...args));

  onEvent('inventory_setData', (data: string) => {
    if (windows.window === 'Inventory') callComponent('Inventory', 'setData', [String(data)]);
  });

  onEvent('inventory_showKeys', () => {
    if (windows.window !== 'Inventory') return;
    callRemote('inventory_packgun');
    callComponent('Inventory', 'dismiss');
  });
}
