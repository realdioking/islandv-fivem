import type { Character } from '../character/character';

/**
 * Halloween-Zombiezustand, den Todeslogik, Login und /event teilen (Var.zombie, CH.killedZombie/killedAsZombie).
 * Bestand führte Var.zombie als Namensliste; hier Charakter-IDs (Namen können sich ändern).
 */
export const ZOMBIE_MODEL = 2890614022 | 0;
/** Charaktere, die in diesem Event Zombie wurden (Reconnect stellt den Zustand wieder her, E-05) */
export const zombieIds = new Set<number>();
/** Name für die Ergebnisliste „Tod“ */
export const zombieNames = new Map<number, string>();
export const killedZombie = new Map<number, number>();
export const killedAsZombie = new Map<number, number>();

export function rememberZombie(c: Character): void {
  zombieIds.add(c.characterId);
  zombieNames.set(c.characterId, `${c.firstname} ${c.lastname}`);
}

/** E-07: Zähler für /event result (im Bestand nie erhöht) */
export function countHalloweenKill(victim: Character, killer: Character | undefined): void {
  if (!killer || killer === victim) return;
  if (killer.isZombie && !victim.isZombie) killedAsZombie.set(killer.characterId, (killedAsZombie.get(killer.characterId) ?? 0) + 1);
  else if (!killer.isZombie && victim.isZombie) killedZombie.set(killer.characterId, (killedZombie.get(killer.characterId) ?? 0) + 1);
}

export function resetZombieState(): void {
  zombieIds.clear();
  zombieNames.clear();
  killedZombie.clear();
  killedAsZombie.clear();
}
