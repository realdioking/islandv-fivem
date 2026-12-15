import type { Character } from '../character/character';
import type { IvPlayer } from '../core/player';
import { registerContainer } from './containers';
import { Inv, registerInventorySlot, type ReleaseResult } from './slots';

/**
 * CRASH 15.12.2026: Beute-Bereich des Inventars (Panel 16, bisher nur „Labor Loot“) für mehrere Systeme. Jede Quelle
 * meldet sich hier an (Labor-Loot nach Aufbruch, Flugzeug-/Heliwrack …). Die erste Quelle, die am Spieler etwas findet,
 * füllt den Bereich und gibt beim Herausnehmen ab. Nur herausnehmen, nie hineinlegen (wie bisher beim Labor).
 */
export interface LootSource {
  name: string;
  /** Beute am Spieler: Anzeige-Titel, Inhalt, Kennung (type) */
  find(p: IvPlayer, c: Character): { title: string; items: Map<number, number>; type: number } | null;
}

const sources: LootSource[] = [];

export function registerLootSource(source: LootSource): void {
  if (sources.some((s) => s.name === source.name)) throw new Error(`Loot-Quelle ${source.name} ist bereits registriert`);
  sources.push(source);
}

export function lootAt(p: IvPlayer, c: Character): ReturnType<LootSource['find']> {
  for (const s of sources) {
    const r = s.find(p, c);
    if (r) return r;
  }
  return null;
}

/** Herausnehmen aus der Beute am Spieler (gleiche Regeln wie bisher am Labor) */
export function takeLoot(p: IvPlayer, c: Character, itemId: number, amount: number): ReleaseResult {
  const loot = lootAt(p, c);
  if (!loot) return 'abort';
  const have = loot.items.get(itemId) ?? 0;
  if (have < amount) return 'fail';
  if (have - amount <= 0) loot.items.delete(itemId);
  else loot.items.set(itemId, have - amount);
  return 'ok';
}

export function registerLootContainer(): void {
  registerContainer({
    key: 'loot',
    source: 'Inventory.cs: Labor-Loot; CRASH 15.12.2026: Wracks',
    find(p, c) {
      const loot = lootAt(p, c);
      if (!loot) return null;
      return { items: [...loot.items.entries()].filter(([, a]) => a > 0), maxWeight: 0, type: loot.type, workingName: loot.title };
    },
  });
  registerInventorySlot({
    code: Inv.LabLoot,
    name: 'Beute',
    release: ({ p, c, itemId, amount }) => takeLoot(p, c, itemId, amount),
  });
}

/** Für Tests */
export function clearLootSources(): void {
  sources.length = 0;
}
