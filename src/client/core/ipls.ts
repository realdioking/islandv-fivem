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
