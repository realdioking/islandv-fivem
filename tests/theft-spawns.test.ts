import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * THEFTSPAWN 15.12.2026 (src/server/vehicles/theft-spawns.ts): herrenlose Fahrzeuge am Straßenrand, Anzahl pro Tag aus
 * den Einstellungen, Ort vom Client nur nach Anfrage und mit Server-Prüfung, Aufräumen. Natives nachgebildet.
 */
const g = globalThis as Record<string, unknown>;
const ents = new Map<number, { model: number; pos: number[]; h: number }>();
const locked = new Map<number, number>();
let nextEnt = 900;
Object.assign(g, {
  GetConvar: (_n: string, fb: string) => fb,
  GetHashKey: (s: string) => s.length,
  CreateVehicleServerSetter: (model: number, _t: string, x: number, y: number, z: number, h: number) => {
    const e = nextEnt++;
    ents.set(e, { model, pos: [x, y, z], h });
    return e;
  },
  DoesEntityExist: (e: number) => ents.has(e),
  DeleteEntity: (e: number) => ents.delete(e),
  SetVehicleDoorsLocked: (e: number, l: number) => locked.set(e, l),
  SetVehicleNumberPlateText: () => undefined,
});

const marked = new Set<number>();
const stolen = new Set<number>();
vi.mock('../src/server/vehicles/theft', () => ({
  markTheftSpawn: (e: number) => marked.add(e),
  forgetTheftSpawn: (e: number) => marked.delete(e),
  isTheftSpawn: (e: number) => marked.has(e),
  theftOf: (e: number) => (stolen.has(e) ? { kind: 'npc' } : undefined),
}));
const sent: { id: number; name: string; args: unknown[] }[] = [];
const expectations: string[] = [];
type FakeP = { id: number; dimension: number; position: { x: number; y: number; z: number }; c: Record<string, unknown>; triggerEvent: (n: string, ...a: unknown[]) => void; distanceTo: (q: { x: number; y: number }) => number };
const mkP = (id: number, x: number, y: number): FakeP => {
  const p: FakeP = {
    id,
    dimension: 0,
    position: { x, y, z: 30 },
    c: { loaded: true, dead: false, aduty: false },
    triggerEvent: (name, ...args) => sent.push({ id, name, args }),
    distanceTo: (q) => Math.hypot(p.position.x - q.x, p.position.y - q.y),
  };
  return p;
};
let online: FakeP[] = [];
vi.mock('../src/server/core/player', () => ({ players: { all: () => online }, isConnected: () => true }));
vi.mock('../src/server/character/character', () => ({ characterOf: (p: FakeP) => p.c }));
vi.mock('../src/server/core/events', () => ({ expectCallback: (_p: unknown, n: string) => expectations.push(n), onClient: () => undefined }));
vi.mock('../src/server/core/timers', () => ({ every: () => undefined }));

const S = await import('../src/server/vehicles/theft-spawns');
const settings = await import('../src/server/core/server-settings');
const fake = { query: async () => [], execute: async () => ({ affectedRows: 1, insertId: 0 }) } as never;

beforeEach(() => {
  S.resetTheftSpawns();
  settings.resetSettingValues();
  ents.clear();
  marked.clear();
  stolen.clear();
  sent.length = 0;
  expectations.length = 0;
  online = [mkP(1, 0, 0)];
});

describe('THEFTSPAWN – herrenlose Fahrzeuge am Straßenrand', () => {
  it('Abstand zwischen zwei Fahrzeugen: Tag / Anzahl, gestreut ±50 %; 0 = aus', () => {
    expect(S.spawnGapMs(30, () => 0.5)).toBe(48 * 60_000);
    expect(S.spawnGapMs(30, () => 0)).toBe(24 * 60_000);
    expect(S.spawnGapMs(0)).toBe(86_400_000);
  });
  it('Klasse nach Gewichten; Modell aus der Klasse; alle Gewichte 0 → kein Modell', async () => {
    expect(S.pickClass(() => 0)).toBe(1);
    expect(S.pickClass(() => 0.99)).toBe(4);
    expect(S.SPAWN_MODELS[1]).toContain(S.pickModel(() => 0));
    for (const k of ['Compact', 'Mid', 'Upper', 'Luxury']) await settings.setSetting(fake, `theft.spawnShare${k}`, 0, 1);
    expect(S.pickModel()).toBeNull();
  });
  it('Anfrage an einen Spieler; Antwort nur erwartet und im erlaubten Abstand → Fahrzeug abgeschlossen und markiert', () => {
    S.spawnTick(1_000_000, () => 0.5);
    expect(sent.at(-1)).toMatchObject({ id: 1, name: 'theft:findRoadside', args: [150, 400] });
    expect(expectations).toContain('theft_roadside');
    // zu nah (Server-Position, nicht Client-Wert)
    expect(S.handleRoadside(online[0] as never, 20, 0, 30, 90)).toBe(false);
    // ohne offene Anfrage
    expect(S.handleRoadside(online[0] as never, 250, 0, 30, 90)).toBe(false);
    S.resetTheftSpawns();
    S.spawnTick(2_000_000, () => 0.5);
    expect(S.handleRoadside(online[0] as never, 250, 0, 30, 90)).toBe(true);
    const [ent] = [...ents.keys()];
    expect(locked.get(ent!)).toBe(2);
    expect(marked.has(ent!)).toBe(true);
    expect(S.theftSpawnState().spawned).toBe(1);
  });
  it('Tageslimit aus /settings; danach keine Anfrage mehr; neuer Tag zählt neu', async () => {
    await settings.setSetting(fake, 'theft.spawnsPerDay', 1, 1);
    const day = new Date(2026, 11, 15, 12).getTime();
    S.spawnTick(day, () => 0.5);
    S.handleRoadside(online[0] as never, 250, 0, 30, 0);
    sent.length = 0;
    S.spawnTick(day + 86_000_000 / 2, () => 0.5);
    expect(sent).toHaveLength(0);
    S.spawnTick(day + 86_400_000, () => 0.5);
    expect(sent.at(-1)?.name).toBe('theft:findRoadside');
  });
  it('Mindestabstand zwischen zwei abgestellten Fahrzeugen', () => {
    S.spawnTick(1_000_000, () => 0.5);
    expect(S.handleRoadside(online[0] as never, 250, 0, 30, 0)).toBe(true);
    S.spawnTick(1_000_000 + 86_400_000, () => 0.5);
    expect(S.handleRoadside(online[0] as never, 270, 0, 30, 0)).toBe(false);
  });
  it('Aufräumen: unberührt nach Ablauf ohne Spieler in der Nähe weg; gestohlen → theft.ts übernimmt', () => {
    S.spawnTick(1_000_000, () => 0.5);
    S.handleRoadside(online[0] as never, 250, 0, 30, 0, 1_000_000);
    const [ent] = [...ents.keys()];
    online = [mkP(1, 260, 0)]; // steht daneben → bleibt
    S.cleanupSpawns(1_000_000 + 7 * 3_600_000);
    expect(ents.has(ent!)).toBe(true);
    online = [mkP(1, 5000, 0)];
    S.cleanupSpawns(1_000_000 + 7 * 3_600_000);
    expect(ents.has(ent!)).toBe(false);
    expect(marked.has(ent!)).toBe(false);
    // gestohlen: Spawn-Liste gibt es ab, Fahrzeug bleibt (theft.ts räumt auf)
    S.spawnTick(1_000_000 + 86_400_000, () => 0.5);
    S.handleRoadside(online[0] as never, 5250, 0, 30, 0, 1_000_000);
    const e2 = [...ents.keys()].at(-1)!;
    stolen.add(e2);
    online = [mkP(1, 0, 0)];
    S.cleanupSpawns(1_000_000 + 7 * 3_600_000);
    expect(ents.has(e2)).toBe(true);
    expect(S.theftSpawnState().active).toBe(0);
  });
  it('kein Spieler in Dimension 0 → keine Anfrage', () => {
    online[0]!.dimension = 5;
    S.spawnTick(1_000_000, () => 0.5);
    expect(sent).toHaveLength(0);
  });
});
