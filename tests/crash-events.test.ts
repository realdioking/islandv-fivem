import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * CRASH 15.12.2026 (src/server/crime/crash-events.ts, evidence-transport.ts): Primetime-Plan, Wrack-Beute, Militärkiste,
 * Asservaten-Transport (leeren/befüllen/vernichten, Anteil je Beweismittelbox). Natives nachgebildet.
 */
const g = globalThis as Record<string, unknown>;
const deleted: number[] = [];
let nextObj = 500;
Object.assign(g, {
  GetConvar: (_n: string, fb: string) => fb,
  GetHashKey: (s: string) => s.length,
  Entity: () => ({ state: { set: () => undefined } }),
  DoesEntityExist: () => true,
  DeleteEntity: (e: number) => deleted.push(e),
});
vi.mock('../src/server/core/world-entities', () => ({ createWorldObject: () => nextObj++ }));
vi.mock('../src/server/core/entity-registry', () => ({ untrackEntity: () => undefined }));
vi.mock('../src/server/core/timers', () => ({ every: () => undefined }));
vi.mock('../src/server/inventory/index', () => ({ openInventory: async () => undefined }));
const sent: { name: string; args: unknown[] }[] = [];
const notes: string[] = [];
const announces: string[] = [];
vi.mock('../src/server/core/notify', () => ({ notify: (_p: unknown, _c: string, _t: string, text: string) => notes.push(text), announceAll: (h: string, t: string) => announces.push(`${h}: ${t}`) }));
const chars: Record<string, unknown>[] = [];
vi.mock('../src/server/character/character', () => ({ characters: { values: () => chars.values() }, characterOf: () => undefined }));
vi.mock('../src/server/core/player', () => ({ isConnected: () => true }));

const C = await import('../src/server/crime/crash-events');
const E = await import('../src/server/crime/evidence-transport');
const settings = await import('../src/server/core/server-settings');
const { setItemCatalog } = await import('../src/server/inventory/catalog');
const { ItemBag } = await import('../src/server/inventory/bag');

const seq = (...v: number[]) => {
  let i = 0;
  return () => v[i++ % v.length]!;
};
const site = (id: number, kind: 'maz' | 'heli' | 'both') => ({ id, kind, name: `Ort ${id}`, pos: { x: id * 1000, y: 0, z: 30 } });

beforeEach(() => {
  C.resetCrash();
  E.resetEvidence();
  settings.resetSettingValues();
  sent.length = 0;
  notes.length = 0;
  announces.length = 0;
  chars.length = 0;
  deleted.length = 0;
  const ids = [730, 731, 10, 11, 17, 32, 33, 34, 35, 38, 195, 258, 259, 260, 261, 268, 271, 1, 2];
  setItemCatalog(ids.map((id) => ({ itemID: id, name: `Item ${id}`, weight: id === 731 ? 5 : id === 1 ? 10 : 1 })));
});

describe('CRASH Primetime-Plan', () => {
  it('plant je Primetime genau 1 MAZ und 1 Heli (Betreiber 16.12.2026), nur in der Primetime', () => {
    const at19 = new Date(2026, 11, 15, 19, 0).getTime();
    expect(C.inPrime(at19)).toBe(true);
    expect(C.inPrime(new Date(2026, 11, 15, 12, 0).getTime())).toBe(false);
    expect(C.inPrime(new Date(2026, 11, 15, 23, 0).getTime())).toBe(false);
    C.makePlan(at19, () => 0);
    const plan = C.crashState().plan;
    expect(plan.filter((e) => e.kind === 'maz')).toHaveLength(1);
    expect(plan.filter((e) => e.kind === 'heli')).toHaveLength(1);
    const end = new Date(2026, 11, 15, 23, 0).getTime();
    C.makePlan(at19, () => 0.999);
    expect(C.crashState().plan.filter((e) => e.kind === 'maz')).toHaveLength(1);
    expect(C.crashState().plan.every((e) => e.at >= at19 && e.at < end)).toBe(true);
  });

  it('CRASHSPREAD: Arten wechseln sich ab, Abstände ≥ 25 min, MAZ ≥ 2 h, Heli ≥ 1,5 h', () => {
    expect(C.crashOrder(2, 3, () => 0)).toEqual(['heli', 'maz', 'heli', 'maz', 'heli']);
    expect(C.crashOrder(2, 2, () => 0)).toEqual(['maz', 'heli', 'maz', 'heli']);
    expect(C.crashOrder(2, 2, () => 0.9)).toEqual(['heli', 'maz', 'heli', 'maz']);
    const at18 = new Date(2026, 11, 16, 18, 0).getTime();
    for (const r of [0, 0.3, 0.5, 0.999]) {
      let i = 0;
      const seq = [r, r, r, ...Array.from({ length: 10 }, () => [0, 0.999, 0.5][i++ % 3]!)];
      let k = 0;
      C.makePlan(at18, () => seq[k++] ?? 0.5);
      const plan = C.crashState().plan;
      for (let j = 1; j < plan.length; j++) expect(plan[j]!.at - plan[j - 1]!.at).toBeGreaterThanOrEqual(25 * 60_000);
      for (const [kind, min] of [['maz', 120], ['heli', 90]] as const) {
        const t = plan.filter((e) => e.kind === kind).map((e) => e.at);
        for (let j = 1; j < t.length; j++) expect(t[j]! - t[j - 1]!).toBeGreaterThanOrEqual(min * 60_000);
      }
      expect(plan.every((e) => e.at >= at18 && e.at <= new Date(2026, 11, 16, 22, 45).getTime())).toBe(true);
      expect(plan.length).toBe(2); // ab 18:00: 1 MAZ + 1 Heli
    }
    expect(C.earliestOffsets(['heli', 'maz', 'heli', 'maz', 'heli'], { maz: 120, heli: 90 }, 25)).toEqual([0, 25, 90, 145, 180]);
  });

  it('CRASHLATE: Planung in den letzten 15 min der Primetime → kein Absturz mehr', () => {
    const late = new Date(2026, 11, 16, 22, 54, 0).getTime();
    C.makePlan(late, () => 0.5);
    expect(C.crashState().plan).toEqual([]);
    const edge = new Date(2026, 11, 16, 22, 40, 0).getTime();
    C.makePlan(edge, () => 0);
    expect(C.crashState().plan.length).toBe(1);
    expect(C.crashState().plan[0]!.at).toBeLessThanOrEqual(new Date(2026, 11, 16, 22, 45, 0).getTime());
  });
  it('CRASHSPREAD: späte Planung – was nicht mehr passt, entfällt; Abstände bleiben', () => {
    const at21 = new Date(2026, 11, 16, 21, 0).getTime(); // bis 22:45 nur 105 min
    C.makePlan(at21, () => 0.999); // 2 MAZ, 3 Heli gewünscht
    const plan = C.crashState().plan;
    expect(plan.filter((e) => e.kind === 'maz').length).toBeLessThanOrEqual(1);
    expect(plan.filter((e) => e.kind === 'heli').length).toBeLessThanOrEqual(2);
    const heli = plan.filter((e) => e.kind === 'heli').map((e) => e.at);
    if (heli.length === 2) expect(heli[1]! - heli[0]!).toBeGreaterThanOrEqual(90 * 60_000);
    expect(plan.length).toBeGreaterThan(0);
  });

  it('Tick löst geplante Abstürze aus und räumt abgelaufene Wracks', () => {
    C.setCrashSitesForTests([site(1, 'maz'), site(2, 'heli'), site(3, 'both')]);
    const at19 = new Date(2026, 11, 15, 19, 0).getTime();
    C.makePlan(at19, () => 0); // CRASHSPREAD: 1 MAZ + 1 Heli verteilt (19:00, 19:25)
    const due = new Date(2026, 11, 15, 20, 45).getTime();
    C.crashTick(due, () => 0); // alle fällig, gleichzeitig ausgelöst
    expect(C.crashState().plan.length).toBe(0);
    expect(C.crashState().wrecks.size).toBe(2);
    const kinds = [...C.crashState().wrecks.values()].map((w) => w.kind).sort();
    expect(kinds).toEqual(['heli', 'maz']);
    const maz = [...C.crashState().wrecks.values()].find((w) => w.kind === 'maz')!;
    expect(maz.objects).toHaveLength(2); // Wrack + Kiste
    expect(new Set([...C.crashState().wrecks.values()].map((w) => w.site.id)).size).toBe(2);
    const heli = [...C.crashState().wrecks.values()].find((w) => w.kind === 'heli')!;
    expect(heli.big).toBe(true); // Standard 16.12.2026: großes Militärflugzeug-Wrack
    C.crashTick(due + 61 * 60_000, () => 0);
    expect(C.crashState().wrecks.size).toBe(0);
    expect(deleted.length).toBe(3); // MAZ: Wrack + Kiste, Heli: Wrack
  });

  it('meldet allen per Announce nur „abgestürzt“ – ohne Ort/Gebiet', () => {
    C.setCrashSitesForTests([site(1, 'both'), site(2, 'both')]);
    C.spawnWreck('maz', Date.now(), () => 0);
    C.spawnWreck('heli', Date.now(), () => 0);
    expect(announces).toEqual(['Militärflugzeug-Absturz: Ein Militärflugzeug ist abgestürzt!', 'Helikopterabsturz: Ein Helikopter ist abgestürzt!']);
    expect(sent.filter((x) => x.name === 'heat_hint')).toHaveLength(0);
  });

  it('crash.enabled aus: kein automatischer Plan, manuell geht weiter', async () => {
    C.setCrashSitesForTests([site(1, 'both')]);
    await settings.setSetting({ query: async () => [], execute: async () => ({ affectedRows: 1, insertId: 0 }) } as never, 'crash.enabled', 'false', 1);
    C.crashTick(new Date(2026, 11, 15, 19, 0).getTime(), () => 0);
    expect(C.crashState().wrecks.size).toBe(0);
    expect(C.spawnWreck('heli', Date.now(), () => 0)).not.toBeNull();
  });
});

describe('CRASH Beute', () => {
  it('MAZ = Militärkisten, Heli = Langwaffen in den Grenzen der Einstellungen', () => {
    const maz = C.rollWreckLoot('maz', () => 0);
    expect([...maz]).toEqual([[730, 2]]);
    expect(C.rollWreckLoot('maz', () => 0.999).get(730)).toBe(6);
    const heli = C.rollWreckLoot('heli', () => 0.999);
    const n = [...heli.values()].reduce((s, x) => s + x, 0);
    expect(n).toBe(4);
    for (const id of heli.keys()) expect(C.HELI_GUNS.map((e) => e[0])).toContain(id);
  });

  it('Militärkiste enthält Militärware', () => {
    for (const r of [0, 0.3, 0.6, 0.999]) {
      const loot = C.rollCrateLoot(seq(r, 0.5, 0.2));
      expect(loot.size).toBeGreaterThan(0);
      for (const id of loot.keys()) expect(C.MILITARY_LOOT.map((e) => e[0])).toContain(id);
    }
  });

  it('Schweißen am Wrack: MAZ nur Staat im Dienst/Badfrak, Abstand 2D', () => {
    C.setCrashSitesForTests([site(1, 'maz')]);
    const w = C.spawnWreck('maz', Date.now(), () => 0)!;
    const p = { dimension: 0, position: { x: w.target.x + 1, y: w.target.y, z: 500 } } as never;
    expect(C.wreckForTorch(p)).toBe(w);
    const civ = { fractionId: 0, duty: false, aduty: false, itemUse: false } as never;
    expect(C.torchAtWreck(p, civ)).toBe(true);
    expect(notes.at(-1)).toContain('Militärgut');
    const far = { dimension: 0, position: { x: w.target.x + 20, y: w.target.y, z: 30 } } as never;
    expect(C.wreckForTorch(far)).toBeUndefined();
  });
});

describe('MAZWRECK: großes Frachtflugzeug-Wrack (Arena)', () => {
  it('Kiste liegt neben dem Rumpf, dreht mit dem Wrack; altes Wrack wie bisher 9 m', () => {
    const r = (o: { dx: number; dy: number }) => [Math.round(o.dx), Math.round(o.dy)];
    expect(C.MAZ_MODEL).toBe('xs_combined2_dystplane_10');
    // MAZPOS: Standard in der Wrack-Mitte; Lage kommt aus /settings
    expect(r(C.crateOffset(C.MAZ_MODEL, 0))).toEqual([0, 0]);
    expect(C.S.mazSink.get()).toBe(200);
    // Hin- und Rückrechnung (für /absturzadmin kiste) passen zusammen
    for (const h of [0, 37, 90, 211]) {
      const a = (h * Math.PI) / 180;
      const [lx, ly] = C.toLocal(-20 * Math.cos(a) - 3 * Math.sin(a), -20 * Math.sin(a) + 3 * Math.cos(a), h);
      expect([Math.round(lx), Math.round(ly)]).toEqual([-20, 3]);
    }
    expect(r(C.crateOffset('apa_mp_apa_crashed_usaf_01a', 0))).toEqual([9, 0]);
    expect(r(C.crateOffset('apa_mp_apa_crashed_usaf_01a', 90))).toEqual([0, 9]);
  });
});

describe('CRASH Asservaten-Transport', () => {
  const truck = (maxWeight = 100) => ({ id: 7, maxWeight, trunk: new ItemBag() }) as never as { id: number; maxWeight: number; trunk: InstanceType<typeof ItemBag> };

  it('leeren: Kammer → Bestand, Boxen in den LKW', () => {
    const storage = new ItemBag();
    storage.add(1, 6); // 60 kg
    storage.add(2, 5); // 5 kg
    const v = truck();
    const boxes = E.emptyStorage(storage, v as never);
    expect(boxes).toBe(3); // 65 kg / 25 kg
    expect(v.trunk.amount(731)).toBe(3);
    expect(storage.list()).toEqual([]);
    expect(E.evidenceState().boxesOut()).toBe(3);
    expect(E.emptyStorage(new ItemBag(), truck() as never)).toBe(0);
  });

  it('leeren nur so viel, wie in den Kofferraum passt (Inhalt + Boxen)', () => {
    const storage = new ItemBag();
    storage.add(2, 20); // 20 × 1 kg
    const v = truck(10); // 10 kg frei, eine Box 5 kg → 5 kg Inhalt
    expect(E.emptyStorage(storage, v as never)).toBe(1);
    expect(storage.amount(2)).toBe(15);
    expect(E.evidenceState().pool.get(2)).toBe(5);
    expect(v.trunk.weight()).toBeLessThanOrEqual(10);
    const big = new ItemBag();
    big.add(1, 20); // 10 kg je Stück passen nicht mehr
    expect(E.emptyStorage(big, truck(10) as never)).toBe(0);
    expect(big.amount(1)).toBe(20);
  });

  it('befüllen bis zur Lagergröße, Rest bleibt im LKW', () => {
    const storage = new ItemBag();
    const v = truck();
    v.trunk.add(1, 5); // 50 kg
    v.trunk.add(2, 3);
    const [stored, left] = E.fillStorage(storage, 32, v as never);
    expect(storage.amount(1)).toBe(3);
    expect(storage.amount(2)).toBe(2);
    expect(stored).toBe(5);
    expect(left).toBe(3);
  });

  it('Box-Anteile: Summe = Bestand, letzte Box nimmt alles', () => {
    E.setEvidenceForTests([[1, 10], [2, 3]], 3);
    const a = E.takeBoxShare(() => 0.99);
    const b = E.takeBoxShare(() => 0.99);
    const c = E.takeBoxShare(() => 0.99);
    const sum = (id: number) => (a.get(id) ?? 0) + (b.get(id) ?? 0) + (c.get(id) ?? 0);
    expect(sum(1)).toBe(10);
    expect(sum(2)).toBe(3);
    expect(E.evidenceState().boxesOut()).toBe(0);
    expect(E.takeBoxShare().size).toBe(0);
  });

  it('Abgabe Humane Labs: Inhalt ins Humane-Labs-Lager, beim Szenario einmal abholen', () => {
    E.setEvidenceForTests([[1, 10], [2, 4]], 2);
    const v = truck();
    v.trunk.add(731, 2);
    expect(E.deliverBoxes(v as never)).toBe(2);
    expect(v.trunk.amount(731)).toBe(0);
    expect(E.evidenceState().pool.size).toBe(0);
    expect([...E.evidenceState().humane]).toEqual([[1, 10], [2, 4]]);
    expect([...E.takeHumaneStock()]).toEqual([[1, 10], [2, 4]]);
    expect(E.takeHumaneStock().size).toBe(0);
  });

  it('LKW-Aktion je Punkt: Kammer leeren/einlagern, Humane nur mit Boxen', () => {
    const v = truck();
    expect(E.actionFor('fib', v as never)).toBe('empty');
    v.trunk.add(1, 1);
    expect(E.actionFor('army', v as never)).toBe('fill');
    expect(E.actionFor('humane', v as never)).toBeNull();
    v.trunk.add(731, 1);
    expect(E.actionFor('sapd', v as never)).toBeNull();
    expect(E.actionFor('humane', v as never)).toBe('deliver');
    expect(E.AGENCY_IDS).toEqual([2, 3, 7]);
  });
});
