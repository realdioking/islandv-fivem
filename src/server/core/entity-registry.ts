/**
 * Zentrale Zählung der vom Server erzeugten Entities je System (13.12.2026, Betreiberwunsch Monitoring).
 *
 * Jede Erzeugungsstelle (CreateVehicleServerSetter, createWorldObject/createWorldPed, CreateObjectNoOffset) meldet ihr
 * Entity mit Art und Systemname an. Abmeldung ohne Änderungen an den vielen Löschstellen:
 * - FiveM-Ereignis `entityRemoved` (OneSync meldet jedes entfernte Entity, auch nach DeleteEntity),
 * - zusätzlich räumt prune() beim Monitoring-Intervall (alle 60 s) Einträge ab, deren Entity nicht mehr existiert
 *   (Sicherheitsnetz, falls ein Ereignis fehlt). Kein eigener Tick.
 * Ein wiederverwendeter Handle überschreibt den alten Eintrag (neuere Anmeldung gilt).
 */
export type EntityKind = 'vehicle' | 'object' | 'ped';

export const ENTITY_KIND_LABEL: Record<EntityKind, string> = { vehicle: 'Fahrzeuge', object: 'Objekte', ped: 'Peds' };

interface Entry {
  kind: EntityKind;
  system: string;
}

export interface EntitySystemCount {
  system: string;
  kind: EntityKind;
  count: number;
}

export interface EntityCounts {
  total: number;
  byKind: Record<EntityKind, number>;
  /** absteigend nach Anzahl */
  bySystem: EntitySystemCount[];
}

const entries = new Map<number, Entry>();

/** Entity anmelden; gibt den Handle zurück (für `return trackEntity(CreateX(...), …)`). Handle 0 = nicht erzeugt. */
export function trackEntity<T extends number>(handle: T, kind: EntityKind, system: string): T {
  if (handle) entries.set(handle, { kind, system });
  return handle;
}

/** Entity abmelden (z. B. vor DeleteEntity oder aus entityRemoved). */
export function untrackEntity(handle: number): void {
  entries.delete(handle);
}

/** Einträge entfernen, deren Entity nicht mehr existiert; gibt die Anzahl der entfernten Einträge zurück. */
export function pruneEntities(exists: (handle: number) => boolean): number {
  let removed = 0;
  for (const handle of [...entries.keys()]) {
    if (exists(handle)) continue;
    entries.delete(handle);
    removed++;
  }
  return removed;
}

export function entityCounts(): EntityCounts {
  const byKind: Record<EntityKind, number> = { vehicle: 0, object: 0, ped: 0 };
  const bySys = new Map<string, EntitySystemCount>();
  for (const e of entries.values()) {
    byKind[e.kind]++;
    const k = `${e.kind}|${e.system}`;
    const cur = bySys.get(k);
    if (cur) cur.count++;
    else bySys.set(k, { system: e.system, kind: e.kind, count: 1 });
  }
  const bySystem = [...bySys.values()].sort((a, b) => b.count - a.count || a.system.localeCompare(b.system));
  return { total: entries.size, byKind, bySystem };
}

/** Kurztext „Fahrzeuge 12, Objekte 40, Peds 25 (gesamt 77)“ */
export function entityTotalsText(c: EntityCounts): string {
  return `${(Object.keys(ENTITY_KIND_LABEL) as EntityKind[]).map((k) => `${ENTITY_KIND_LABEL[k]} ${c.byKind[k]}`).join(', ')} (gesamt ${c.total})`;
}

/** Größte Systeme als Text, z. B. „Garage (Peds) 14, Mietwagen (Fahrzeuge) 9“ */
export function entityTopSystemsText(c: EntityCounts, limit = 8): string {
  if (c.bySystem.length === 0) return 'keine';
  const top = c.bySystem.slice(0, limit).map((s) => `${s.system} (${ENTITY_KIND_LABEL[s.kind]}) ${s.count}`);
  const rest = c.bySystem.length - limit;
  return rest > 0 ? `${top.join(', ')} … (+${rest} weitere)` : top.join(', ');
}

let registered = false;

/** Abmeldung über das OneSync-Ereignis entityRemoved (einmalig; aus registerMonitoring aufgerufen). */
export function registerEntityRegistry(): void {
  if (registered) return;
  registered = true;
  on('entityRemoved', (entity: number) => untrackEntity(entity));
}

export function resetEntityRegistryForTests(): void {
  entries.clear();
}
