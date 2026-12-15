/**
 * Zentrale Stelle für IPL-Änderungen des Ports (13.12.2026, Betreibermeldung „unsichtbarer Berg, man fällt durch“).
 * Jeder RequestIpl/RemoveIpl des Ports läuft hierüber, damit /mapdiag vollständig zeigen kann, welche IPLs der Port
 * angefordert oder entfernt hat (mit Herkunft) und ob sie laut Spiel tatsächlich aktiv sind (IsIplActive).
 * Verhalten unverändert: die Natives werden genauso aufgerufen wie vorher direkt in den Modulen.
 */
export type IplAction = 'request' | 'remove';

export interface IplChange {
  name: string;
  action: IplAction;
  /** Modul/Zweck, z. B. "login", "places", "housing", "mapdiag" */
  source: string;
}

/** Letzte Änderung je IPL (Name in Kleinbuchstaben als Schlüssel; Einträge wachsen nur mit verschiedenen IPL-Namen). */
const changes = new Map<string, IplChange>();

export function requestIpl(name: string, source: string): void {
  RequestIpl(name);
  changes.set(name.toLowerCase(), { name, action: 'request', source });
}

export function removeIpl(name: string, source: string): void {
  RemoveIpl(name);
  changes.set(name.toLowerCase(), { name, action: 'remove', source });
}

/** Alle IPL-Änderungen des Ports in dieser Sitzung (Kopie). */
export function iplChanges(): IplChange[] {
  return [...changes.values()];
}

/** 14.12.2026 (PDM): vom Port aktivierte Interior-Entity-Sets, damit /mapdiag sie mit Zustand zeigen kann. */
export interface EntitySetChange {
  interior: number;
  name: string;
  source: string;
}

const setChanges = new Map<string, EntitySetChange>();

/** Entity-Sets in einem Interior aktivieren und danach einmal RefreshInterior (wie bisher direkt in den Modulen). */
export function activateEntitySets(interior: number, sets: readonly string[], source: string, colors: readonly (readonly [string, number])[] = []): void {
  for (const name of sets) {
    setChanges.delete(`0:${name.toLowerCase()}`);
    ActivateInteriorEntitySet(interior, name);
    setChanges.set(`${interior}:${name.toLowerCase()}`, { interior, name, source });
  }
  // MANSIONINT 16.12.2026: Tönung je Set (bob74: SetInteriorEntitySetColor nach dem Aktivieren, vor RefreshInterior)
  for (const [name, color] of colors) SetInteriorEntitySetColor(interior, name, color);
  RefreshInterior(interior);
}

/** Interior für Entity-Sets nicht gefunden → als Interior 0 vermerken (in /mapdiag als Befund sichtbar). */
export function recordMissingInterior(sets: readonly string[], source: string): void {
  for (const name of sets) setChanges.set(`0:${name.toLowerCase()}`, { interior: 0, name, source });
}

/** Alle vom Port über activateEntitySets aktivierten Entity-Sets dieser Sitzung (Kopie). */
export function entitySetChanges(): EntitySetChange[] {
  return [...setChanges.values()];
}
