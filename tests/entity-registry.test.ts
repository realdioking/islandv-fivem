import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MonitorDeps } from '../src/server/core/monitoring';

/** Entity-Zähler (13.12.2026): Registry je System, Abmeldung über entityRemoved/prune, Anzeige und Warnung im Monitoring. */
const events = new Map<string, (...a: unknown[]) => unknown>();
const g = globalThis as Record<string, unknown>;
let nextHandle = 100;
const created: { fn: string; args: unknown[] }[] = [];
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => events.set(n, f),
  onNet: () => undefined,
  emitNet: () => undefined,
  GetConvar: (_n: string, fb: string) => fb,
  CreateObjectNoOffset: (...args: unknown[]) => (created.push({ fn: 'obj', args }), nextHandle++),
  CreatePed: (...args: unknown[]) => (created.push({ fn: 'ped', args }), nextHandle++),
  SetEntityHeading: () => undefined,
  FreezeEntityPosition: () => undefined,
  SetEntityOrphanMode: () => undefined,
  Entity: () => ({ state: { set: () => undefined } }),
});

const R = await import('../src/server/core/entity-registry');
const W = await import('../src/server/core/world-entities');
const M = await import('../src/server/core/monitoring');

beforeEach(() => R.resetEntityRegistryForTests());

describe('Entity-Registry', () => {
  it('zählt je Art und System, sortiert nach Anzahl; Handle 0 (fehlgeschlagen) zählt nicht', () => {
    R.trackEntity(1, 'vehicle', 'Mietwagen');
    R.trackEntity(2, 'vehicle', 'Mietwagen');
    R.trackEntity(3, 'ped', 'Garagen');
    R.trackEntity(4, 'object', 'Spuren');
    expect(R.trackEntity(0, 'vehicle', 'Mietwagen')).toBe(0);
    const c = R.entityCounts();
    expect(c.total).toBe(4);
    expect(c.byKind).toEqual({ vehicle: 2, object: 1, ped: 1 });
    expect(c.bySystem[0]).toEqual({ system: 'Mietwagen', kind: 'vehicle', count: 2 });
    expect(R.entityTotalsText(c)).toBe('Fahrzeuge 2, Objekte 1, Peds 1 (gesamt 4)');
    expect(R.entityTopSystemsText(c, 2)).toBe('Mietwagen (Fahrzeuge) 2, Garagen (Peds) 1 … (+1 weitere)');
  });

  it('Abmeldung: untrack, entityRemoved-Ereignis und prune (verschwundene Entities)', () => {
    R.registerEntityRegistry();
    for (const h of [1, 2, 3, 4]) R.trackEntity(h, 'object', 'Test');
    R.untrackEntity(1);
    events.get('entityRemoved')!(2);
    expect(R.entityCounts().total).toBe(2);
    expect(R.pruneEntities((h) => h !== 3)).toBe(1);
    expect(R.entityCounts().total).toBe(1);
  });

  it('wiederverwendeter Handle: neuere Anmeldung gilt', () => {
    R.trackEntity(7, 'vehicle', 'Alt');
    R.trackEntity(7, 'object', 'Neu');
    expect(R.entityCounts().bySystem).toEqual([{ system: 'Neu', kind: 'object', count: 1 }]);
  });

  it('createWorldObject/createWorldPed melden sich mit Systemname an (Standard: ohne Zuordnung)', () => {
    const o = W.createWorldObject(5, { x: 0, y: 0, z: 0 }, 0, 'Event-Objekte');
    W.createWorldPed(6, { x: 0, y: 0, z: 0 }, 0);
    const c = R.entityCounts();
    expect(c.byKind).toEqual({ vehicle: 0, object: 1, ped: 1 });
    expect(c.bySystem.map((s) => s.system).sort()).toEqual(['Event-Objekte', 'ohne Zuordnung']);
    R.untrackEntity(o);
    expect(R.entityCounts().byKind.object).toBe(0);
  });
});

describe('Monitoring: Entities', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 13, 12, 0, 0));
  });
  afterEach(() => {
    M.stopMonitoring();
    vi.useRealTimers();
  });

  function deps(entityWarn: number) {
    const alerts: string[] = [];
    const warns: string[] = [];
    const d: MonitorDeps = {
      now: () => Date.now(),
      playerCount: () => 3,
      dbPing: async () => undefined,
      memory: () => ({ rss: 0, heapUsed: 0 }),
      entities: () => R.entityCounts(),
      thresholds: () => ({ dbWarnMs: 500, lagWarnMs: 200, errorSpike: 20, entityWarn, cooldownMs: 15 * 60_000, alerts: true }),
      alert: (title, text) => alerts.push(`${title}|${text}`),
      logInfo: () => undefined,
      logWarn: (m) => warns.push(m),
    };
    return { d, alerts, warns };
  }

  it('Snapshot, /monitor-Text und Warnung mit Entwarnung ab der Schwelle', async () => {
    for (let i = 1; i <= 3; i++) R.trackEntity(i, 'vehicle', 'Mietwagen');
    R.trackEntity(10, 'ped', 'Garagen');
    const { d, alerts, warns } = deps(3);
    const m = new M.ServerMonitor(d);
    const s = await m.collect();
    expect(s.entities).toEqual({ total: 4, vehicles: 3, objects: 0, peds: 1 });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toContain('Warnung: Viele Server-Entities');
    expect(alerts[0]).toContain('Mietwagen (Fahrzeuge) 3');
    expect(warns[0]).toContain('4 Entities (Schwelle 3)');
    const text = m.statusText();
    expect(text).toContain('Entities 4 (Fz 3, Obj 0, Peds 1)');
    expect(text).toContain('je System: Mietwagen (Fahrzeuge) 3, Garagen (Peds) 1');
    R.untrackEntity(1);
    R.untrackEntity(2);
    await m.collect();
    expect(alerts[1]).toContain('Entwarnung: Viele Server-Entities');
  });

  it('ohne Entity-Quelle (ältere Deps) bleibt alles wie bisher', async () => {
    const { d, alerts } = deps(1);
    delete d.entities;
    const m = new M.ServerMonitor(d);
    const s = await m.collect();
    expect(s.entities).toBeUndefined();
    expect(alerts).toHaveLength(0);
    expect(m.statusText()).not.toContain('Entities');
  });
});
