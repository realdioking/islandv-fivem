import type { Character } from '../character/character';
import type { IvPlayer } from '../core/player';
import type { ItemBag } from './bag';

/**
 * Lager-Anbieter (ADR-017). Ersetzt die Suchketten aus Inventory.getInventory / InventoryEvent.refreshInventory.
 * Jede Lagerart meldet sich mit ihrem System an; bis dahin gibt es nur Tasche und Rucksack.
 *
 * Der Bestand prüft die Lagerarten in fester Reihenfolge, und die meisten Prüfungen hängen davon ab, was vorher
 * gefunden wurde (z. B. Kofferraum nur, wenn weder Fraktionslager noch Lagerhalle …). Deshalb bekommt `find`
 * die bereits gefundenen Lager und entscheidet selbst – die Bedingungen bleiben so beim jeweiligen System.
 * `working` (Verarbeiter) und `labWorking` (eigenes Labor, nur ohne Loot) füllen im JSON dieselben working-Felder.
 */
export type ContainerKey =
  | 'frac'
  | 'camper'
  | 'storage'
  | 'humanLab'
  | 'stateBank'
  | 'trunk'
  | 'working'
  | 'loot'
  | 'labWorking'
  | 'house'
  | 'houseExpansion'
  | 'flecca'
  | 'gloveBox';

/** Reihenfolge der Prüfungen im Bestand (Inventory.cs) */
export const CONTAINER_ORDER: readonly ContainerKey[] = [
  'frac',
  'camper',
  'storage',
  'humanLab',
  'stateBank',
  'trunk',
  'working',
  'loot',
  'labWorking',
  'house',
  'houseExpansion',
  'flecca',
  'gloveBox',
];

/** Inhalt für die Anzeige; `items` als Liste, weil manche Lager keine ItemBag sind (Loot-Pool, Szenario-Lager). */
export interface ContainerView {
  items: readonly [itemId: number, amount: number][];
  /** Höchstgewicht (fracMaxWeight, storageMax, trunkMaxWeight, houseMax …) */
  maxWeight: number;
  /** `type` im JSON (Fraktions-ID, Fahrzeug-ID, Haus-ID …) – letzter gefundener Anbieter setzt ihn, wie im Bestand */
  type?: number;
  /** workingName (Verarbeiter, „Labor“) */
  workingName?: string;
  /** Nur 'storage': 14 Charakterspind, 15 Fraktionsspind, 0 Lagerhalle (BUG-65: Oberfläche riet das aus type 1–10) */
  spind?: number;
  /** Behälter zum Verschieben (fehlt bei reinen Anzeige-Lagern) */
  bag?: ItemBag;
}

export interface ContainerProvider {
  key: ContainerKey;
  /** Bestandsquelle, z. B. „Inventory.cs: Fraktionslager“ */
  source: string;
  find(p: IvPlayer, c: Character, found: ReadonlySet<ContainerKey>): ContainerView | null;
}

const providers = new Map<ContainerKey, ContainerProvider>();

export function registerContainer(provider: ContainerProvider): void {
  if (providers.has(provider.key)) throw new Error(`Lager ${provider.key} ist bereits registriert`);
  providers.set(provider.key, provider);
}

/** Für Tests */
export function clearContainers(): void {
  providers.clear();
}

/** Sucht alle Lager in Bestandsreihenfolge. */
export function findContainers(p: IvPlayer, c: Character): Map<ContainerKey, ContainerView> {
  const found = new Map<ContainerKey, ContainerView>();
  const keys = new Set<ContainerKey>();
  for (const key of CONTAINER_ORDER) {
    const provider = providers.get(key);
    if (!provider) continue;
    const view = provider.find(p, c, keys);
    if (view) {
      found.set(key, view);
      keys.add(key);
    }
  }
  return found;
}
