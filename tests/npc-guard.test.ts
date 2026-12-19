import { beforeEach, describe, expect, it, vi } from 'vitest';

/** NPCGUARD 19.12.2026 (src/server/world/npc-guard.ts): Zufalls-NPCs und unerwünschte NPC-Fahrzeuge auf dem Server */
type Ent = { type: 1 | 2; pop: number; pos: number[]; player?: boolean; driver?: number };
const ents = new Map<number, Ent>();
const stolen = new Set<number>();
const handlers = new Map<string, (e: number) => void>();
let cancelled = 0;
const ids = (t: number) => [...ents].filter(([, e]) => e.type === t).map(([id]) => id);
Object.assign(globalThis, {
  DoesEntityExist: (e: number) => ents.has(e),
  GetEntityType: (e: number) => ents.get(e)!.type,
  GetEntityPopulationType: (e: number) => ents.get(e)!.pop,
  GetEntityCoords: (e: number) => ents.get(e)!.pos,
  IsPedAPlayer: (e: number) => !!ents.get(e)!.player,
  GetPedInVehicleSeat: (e: number) => ents.get(e)!.driver ?? 0,
  GetAllPeds: () => ids(1),
  GetAllVehicles: () => ids(2),
  DeleteEntity: (e: number) => ents.delete(e),
  CancelEvent: () => void cancelled++,
  on: (n: string, fn: (e: number) => void) => handlers.set(n, fn),
});
vi.mock('../src/server/vehicles/theft', () => ({ isNpcVehicle: () => true, theftOf: (e: number) => (stolen.has(e) ? {} : undefined) }));
vi.mock('../src/server/core/timers', () => ({ every: () => undefined }));
const G = await import('../src/server/world/npc-guard');
const settings = await import('../src/server/core/server-settings');
const fake = { query: async () => [], execute: async () => ({ affectedRows: 1, insertId: 0 }) } as never;
const CASINO = [890, -30, 78];
const CITY = [200, -900, 30];

beforeEach(() => {
  ents.clear();
  stolen.clear();
  cancelled = 0;
  settings.resetSettingValues();
});

describe('NPCGUARD', () => {
  it('lehnt Zufalls-Peds ab, feste NPCs/Jagdtiere (Typ 7) und Spieler nicht', () => {
    ents.set(1, { type: 1, pop: 5, pos: CITY }).set(2, { type: 1, pop: 7, pos: CITY }).set(3, { type: 1, pop: 5, pos: CITY, player: true });
    G.registerNpcGuard();
    for (const e of [1, 2, 3]) handlers.get('entityCreating')!(e);
    expect(cancelled).toBe(1);
    expect(G.sweepNpcs()).toEqual({ peds: 1, vehicles: 0 });
    expect([...ents.keys()]).toEqual([2, 3]);
  });

  it('NPC-Fahrzeuge: am Casino nie, in der Stadt nur nach Einstellung; Serverfahrzeuge immer erlaubt', async () => {
    ents.set(1, { type: 2, pop: 2, pos: CASINO }).set(2, { type: 2, pop: 2, pos: CITY }).set(3, { type: 2, pop: 7, pos: CASINO });
    expect([1, 2, 3].map(G.rejectEntity)).toEqual([true, false, false]);
    await settings.setSetting(fake, 'world.parkedNpcVehicles', false, 1);
    expect([1, 2, 3].map(G.rejectEntity)).toEqual([true, true, false]);
  });

  it('Aufräumen lässt gestohlene und besetzte Fahrzeuge stehen; Wächter abschaltbar', async () => {
    ents.set(1, { type: 2, pop: 2, pos: CASINO }).set(2, { type: 2, pop: 2, pos: CASINO }).set(3, { type: 2, pop: 2, pos: CASINO, driver: 9 });
    stolen.add(2);
    expect(G.sweepNpcs().vehicles).toBe(1);
    expect([...ents.keys()]).toEqual([2, 3]);
    await settings.setSetting(fake, 'world.npcGuard', false, 1);
    stolen.clear();
    expect(G.sweepNpcs()).toEqual({ peds: 0, vehicles: 0 });
  });
});
