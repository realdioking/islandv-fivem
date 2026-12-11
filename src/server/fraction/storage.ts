import { db } from '../core/db';
import { PersistentBag } from '../inventory/bag';

/**
 * Fraktionslager (FractionHandler.items / addItem / saveInventory) als PersistentBag (ADR-017).
 * Wird beim ersten Zugriff geladen; das Fraktionssystem (FRA) übernimmt dieselben Lager, statt eigene zu bauen.
 */
const storages = new Map<number, Promise<PersistentBag>>();

export function fractionStorage(fractionId: number): Promise<PersistentBag> {
  let s = storages.get(fractionId);
  if (!s) {
    s = (async () => {
      const bag = new PersistentBag('fraction', fractionId);
      await bag.loadFrom(db());
      return bag;
    })();
    s.catch(() => storages.delete(fractionId));
    storages.set(fractionId, s);
  }
  return s;
}

/** FractionHandler.addItem */
export async function addFractionItem(fractionId: number, itemId: number, amount: number): Promise<void> {
  (await fractionStorage(fractionId)).add(itemId, amount);
}

/** Für Tests */
export function clearFractionStorages(): void {
  storages.clear();
}
