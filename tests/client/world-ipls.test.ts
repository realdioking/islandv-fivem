import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { IPL_NAME } from '../../src/shared/map-diag';
import {
  MANSION_GENERIC_IPLS,
  MANSION_IPLS,
  PDM_ENTITY_SETS,
  PDM_IPLS,
  RICHMAN_VILLA_IPLS,
  RICHMAN_VILLA_SETS,
  TONGVA_ESTATE_SETS,
  VINEWOOD_RESIDENCE_SETS,
  VINEWOOD_RESIDENCE_IPLS,
  WESTON_ESTATE_CANDIDATES,
  WESTON_ESTATE_GENERIC,
  WORLD_IPL_FIXES,
  WORLD_IPL_SOURCE,
  JEWELRY_IPLS,
  JEWELRY_REMOVE,
} from '../../src/shared/world-ipls';

/**
 * Welt-IPLs (13.12.2026, Betreibermeldung „Erdgeschoss des FIB HQ hat auch kein interior“): FIB-Lobby wird beim
 * Clientstart angefordert, die Attrappe entfernt – über core/ipls, damit /mapdiag beides mit Herkunft zeigt.
 * Ob das Interior im Spiel sichtbar ist, lässt sich nur ingame prüfen.
 */
const calls: string[] = [];
let interiorAt = 4242;
const validInteriors = new Set([4242, 7170]);
Object.assign(globalThis, {
  onNet: () => undefined,
  on: () => undefined,
  emitNet: () => undefined,
  RequestIpl: (n: string) => calls.push(`request:${n}`),
  RemoveIpl: (n: string) => calls.push(`remove:${n}`),
  CreateModelHide: () => undefined,
  ActivateInteriorEntitySet: (i: number, n: string) => calls.push(`set:${i}:${n}`),
  GetInteriorAtCoords: () => interiorAt,
  IsValidInterior: (i: number) => validInteriors.has(i),
  IsInteriorEntitySetActive: () => true,
  RefreshInterior: (i: number) => calls.push(`refresh:${i}`),
  SetInteriorEntitySetColor: (i: number, n: string, c: number) => calls.push(`color:${i}:${n}:${c}`),
});

let places: typeof import('../../src/client/modules/places');
let ipls: typeof import('../../src/client/core/ipls');
beforeAll(async () => {
  places = await import('../../src/client/modules/places');
  ipls = await import('../../src/client/core/ipls');
});

describe('Welt-IPL-Liste', () => {
  it('enthält die FIB-Lobby: Attrappe weg, Interior an', () => {
    const fib = WORLD_IPL_FIXES.find((f) => f.request.includes('FIBlobby'));
    expect(fib?.remove).toEqual(['FIBlobbyfake']);
  });

  it('nur gültige IPL-Namen, keine Überschneidung anfordern/entfernen, Herkunft passt zum /mapdiag-Format', () => {
    const req = WORLD_IPL_FIXES.flatMap((f) => f.request.map((n) => n.toLowerCase()));
    const rem = WORLD_IPL_FIXES.flatMap((f) => f.remove.map((n) => n.toLowerCase()));
    for (const n of WORLD_IPL_FIXES.flatMap((f) => [...f.request, ...f.remove])) expect(IPL_NAME.test(n)).toBe(true);
    expect(req.filter((n) => rem.includes(n))).toEqual([]);
    expect(WORLD_IPL_SOURCE).toMatch(/^[a-z]{1,16}$/);
  });
});

describe('initPlaces', () => {
  it('entfernt FIBlobbyfake vor dem Anfordern von FIBlobby und protokolliert beides in core/ipls', () => {
    calls.length = 0;
    places.initPlaces();
    const rem = calls.indexOf('remove:FIBlobbyfake');
    const req = calls.indexOf('request:FIBlobby');
    expect(rem).toBeGreaterThanOrEqual(0);
    expect(req).toBeGreaterThan(rem);
    const changes = ipls.iplChanges();
    expect(changes).toContainEqual({ name: 'FIBlobby', action: 'request', source: 'world' });
    expect(changes).toContainEqual({ name: 'FIBlobbyfake', action: 'remove', source: 'world' });
    // bestehende Anforderungen unverändert
    expect(calls).toContain('request:ch_DLC_Arcade');
    expect(calls).toContain('request:canyonrvrdeep');
  });
});

describe('Kandidaten Weston-Anwesen (/mapdiag weston)', () => {
  it('sind seit der Ingame-Bestätigung (13.12.2026) Standard-Fix, nie entfernt, mit gültigen, eindeutigen Namen', () => {
    const requested = WORLD_IPL_FIXES.flatMap((f) => f.request.map((n) => n.toLowerCase()));
    const removed = WORLD_IPL_FIXES.flatMap((f) => f.remove.map((n) => n.toLowerCase()));
    const names = WESTON_ESTATE_CANDIDATES.map((n) => n.toLowerCase());
    expect(names.filter((n) => !requested.includes(n))).toEqual([]);
    expect(names.filter((n) => removed.includes(n))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
    for (const n of [...WESTON_ESTATE_CANDIDATES, WESTON_ESTATE_GENERIC]) expect(IPL_NAME.test(n)).toBe(true);
    expect(names).not.toContain(WESTON_ESTATE_GENERIC);
  });

  it('an lädt nur inaktive Kandidaten, aus entfernt nur die selbst geladenen', async () => {
    const active = new Set(['hei_ch1_roads_mansion']);
    Object.assign(globalThis, { IsIplActive: (n: string) => active.has(n) });
    const diag = await import('../../src/client/modules/map-diag');
    calls.length = 0;
    diag.toggleWestonCandidates(true);
    expect(calls).toHaveLength(WESTON_ESTATE_CANDIDATES.length - 1);
    expect(calls).not.toContain('request:hei_ch1_roads_mansion');
    expect(calls[0]).toBe('request:hei_ch1_09_mansion_shared');
    expect(ipls.iplChanges()).toContainEqual({ name: 'hei_ch1_09_mansion_shared', action: 'request', source: 'mapdiag' });
    calls.length = 0;
    diag.toggleWestonCandidates(false);
    expect(calls).toHaveLength(WESTON_ESTATE_CANDIDATES.length - 1);
    expect(calls.every((c) => c.startsWith('remove:'))).toBe(true);
    expect(calls).not.toContain('remove:hei_ch1_roads_mansion');
    calls.length = 0;
    diag.toggleWestonCandidates(false);
    expect(calls).toEqual([]);
  });
});

/**
 * 14.12.2026 (Betreibermeldungen „Premium Deluxe Motorsport interior wird nicht geladen“ und „A Safehouse in the Hills
 * … bei den anderen fällt man durch die map“): Listen 1:1 aus bob74_ipl (dlc_mansions/mansion1.lua, mansion2.lua,
 * gtav/simeon.lua, gta_mpsum2/simeonfix.lua), Anwendung beim Start inkl. Interior-Entity-Sets. Ingame offen.
 */
describe('Anwesen „A Safehouse in the Hills“ und PDM', () => {
  afterEach(() => {
    vi.useRealTimers();
    interiorAt = 4242;
  });

  it('Listen entsprechen bob74_ipl (Reihenfolge, Anzahl) und sind je Liste dublettenfrei und gültig', () => {
    expect(VINEWOOD_RESIDENCE_IPLS).toHaveLength(14);
    expect(RICHMAN_VILLA_IPLS).toHaveLength(15);
    expect(VINEWOOD_RESIDENCE_IPLS[0]).toBe('m25_2_ch2_04_mansion_interior_a');
    expect(RICHMAN_VILLA_IPLS.slice(0, 2)).toEqual(['hei_ch1_06e_mansion_shared', 'hei_ch1_06f_mansion_shared']);
    expect(PDM_IPLS).toEqual(['shr_int', 'reh_simeonfix']);
    expect(PDM_ENTITY_SETS.sets).toEqual(['csr_beforeMission']);
    expect(PDM_ENTITY_SETS.fallbackId).toBe(7170);
    for (const list of [VINEWOOD_RESIDENCE_IPLS, RICHMAN_VILLA_IPLS, WESTON_ESTATE_CANDIDATES, PDM_IPLS, MANSION_GENERIC_IPLS]) {
      const lower = list.map((n) => n.toLowerCase());
      expect(new Set(lower).size).toBe(lower.length);
      for (const n of list) expect(IPL_NAME.test(n)).toBe(true);
    }
    // kein Rolltor-Set (Bestand wollte keines; Betreiberentscheidung offen)
    expect(PDM_ENTITY_SETS.sets.some((s) => s.startsWith('shutter_'))).toBe(false);
  });

  it('MANSION_IPLS = alle drei Anwesen ohne Dubletten, ohne generische Versionen', () => {
    const all = new Set([...VINEWOOD_RESIDENCE_IPLS, ...RICHMAN_VILLA_IPLS, ...WESTON_ESTATE_CANDIDATES]);
    expect(new Set(MANSION_IPLS)).toEqual(all);
    expect(MANSION_IPLS).toHaveLength(all.size);
    for (const gen of MANSION_GENERIC_IPLS) expect(MANSION_IPLS).not.toContain(gen);
  });

  it('alle Anwesen und PDM sind Standard-Fixes; generische Versionen werden weder angefordert noch entfernt', () => {
    const requested = WORLD_IPL_FIXES.flatMap((f) => f.request);
    const removed = WORLD_IPL_FIXES.flatMap((f) => f.remove);
    for (const n of [...MANSION_IPLS, ...PDM_IPLS]) expect(requested).toContain(n);
    for (const gen of MANSION_GENERIC_IPLS) {
      expect(requested).not.toContain(gen);
      expect(removed).not.toContain(gen);
    }
    expect(WORLD_IPL_FIXES.filter((f) => f.entitySets).map((f) => f.entitySets)).toEqual([
      TONGVA_ESTATE_SETS,
      VINEWOOD_RESIDENCE_SETS,
      RICHMAN_VILLA_SETS,
      PDM_ENTITY_SETS,
    ]);
  });

  it('applyWorldIplFixes: Entfernen vor Anfordern, jede IPL genau einmal, Entity-Sets nach shr_int mit Refresh', () => {
    calls.length = 0;
    places.applyWorldIplFixes();
    const reqs = calls.filter((c) => c.startsWith('request:'));
    expect(new Set(reqs).size).toBe(reqs.length);
    expect(reqs.filter((c) => c === 'request:hei_ch1_roads_mansion')).toHaveLength(1);
    for (const fix of WORLD_IPL_FIXES) {
      for (const r of fix.remove) {
        for (const q of fix.request) expect(calls.indexOf(`remove:${r}`)).toBeLessThan(calls.indexOf(`request:${q}`));
      }
    }
    const set = calls.indexOf('set:4242:csr_beforeMission');
    expect(set).toBeGreaterThan(calls.indexOf('request:shr_int'));
    expect(calls.lastIndexOf('refresh:4242')).toBeGreaterThan(set); // MANSIONINT: mehrere Interiors (Test: alle 4242) → letzter Refresh
    expect(ipls.entitySetChanges()).toContainEqual({ interior: 4242, name: 'csr_beforeMission', source: 'world' });
    expect(ipls.iplChanges()).toContainEqual({ name: 'apa_ch2_04_mansion_shared', action: 'request', source: 'world' });
  });

  it('Anwesen-Einrichtung (MANSIONINT) entspricht bob74 LoadDefault: Stil cali, Wallpaper deco, Tönung cream, IDs der Quelle', () => {
    expect([VINEWOOD_RESIDENCE_SETS.fallbackId, RICHMAN_VILLA_SETS.fallbackId, TONGVA_ESTATE_SETS.fallbackId]).toEqual([304385, 302593, 303617]);
    for (const c of [VINEWOOD_RESIDENCE_SETS, RICHMAN_VILLA_SETS, TONGVA_ESTATE_SETS]) {
      expect(c.sets).toEqual(['set_style_cali', 'set_elev_cali', 'set_art_coastal', 'set_trophy_planter', 'set_shelving_planter', 'set_wallpaper_deco', 'set_style_cali_tint', 'set_ai_tablets_03', 'set_pet_cat', 'set_pet_dog']);
      expect(c.colors).toEqual([['set_style_cali_tint', 0]]);
    }
  });

  it('applyEntitySets: Farbe nach dem Aktivieren, vor RefreshInterior', async () => {
    interiorAt = 4242;
    calls.length = 0;
    expect(await places.applyEntitySets(VINEWOOD_RESIDENCE_SETS, 'world')).toBe(4242);
    const color = calls.indexOf('color:4242:set_style_cali_tint:0');
    expect(color).toBeGreaterThan(calls.indexOf('set:4242:set_style_cali_tint'));
    expect(calls.indexOf('refresh:4242')).toBeGreaterThan(color);
    expect(calls.filter((c) => c.startsWith('refresh:'))).toHaveLength(1);
  });

  it('applyEntitySets: ohne Interior am Punkt → Ersatz-ID der Quelle nach begrenzten Versuchen', async () => {
    vi.useFakeTimers();
    interiorAt = 0;
    calls.length = 0;
    const p = places.applyEntitySets(PDM_ENTITY_SETS, 'world');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await p).toBe(7170);
    expect(calls).toEqual(['set:7170:csr_beforeMission', 'refresh:7170']);
  });

  it('applyEntitySets: weder Punkt noch Ersatz-ID gültig → nichts aktiviert, in /mapdiag als Interior 0 sichtbar', async () => {
    vi.useFakeTimers();
    interiorAt = 0;
    calls.length = 0;
    const p = places.applyEntitySets({ point: [0, 0, 0], sets: ['test_set'] }, 'world');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await p).toBe(0);
    expect(calls).toEqual([]);
    expect(ipls.entitySetChanges()).toContainEqual({ interior: 0, name: 'test_set', source: 'world' });
    // späterer Erfolg ersetzt den Fehlvermerk
    interiorAt = 4242;
    expect(await places.applyEntitySets({ point: [0, 0, 0], sets: ['test_set'] }, 'world')).toBe(4242);
    expect(ipls.entitySetChanges()).not.toContainEqual({ interior: 0, name: 'test_set', source: 'world' });
  });

  it('/mapdiag mansions|pdm schalten nur inaktive IPLs und entfernen nur selbst geladene', async () => {
    const active = new Set(['shr_int']);
    Object.assign(globalThis, { IsIplActive: (n: string) => active.has(n) });
    const diag = await import('../../src/client/modules/map-diag');
    calls.length = 0;
    diag.toggleCandidates('pdm', true);
    expect(calls).toEqual(['request:reh_simeonfix']);
    calls.length = 0;
    diag.toggleCandidates('pdm', false);
    expect(calls).toEqual(['remove:reh_simeonfix']);
    calls.length = 0;
    diag.toggleCandidates('mansions', true);
    expect(calls).toHaveLength(MANSION_IPLS.length);
    calls.length = 0;
    diag.toggleCandidates('mansions', false);
    expect(calls).toHaveLength(MANSION_IPLS.length);
    expect(calls.every((c) => c.startsWith('remove:'))).toBe(true);
    expect(Object.keys(diag.MAPDIAG_TOGGLE_GROUPS).sort()).toEqual(['mansions', 'pdm', 'weston']);
  });
});

describe('Juwelier (JUWELIER 16.12.2026)', () => {
  it('Vangelico: Attrappe raus, Interior und Fassade rein, gültige IPL-Namen', () => {
    const fix = WORLD_IPL_FIXES.find((f) => f.label.includes('Vangelico'))!;
    expect(fix).toMatchObject({ remove: ['jewel2fake', 'bh1_16_refurb'], request: ['post_hiest_unload'] });
    for (const n of [...JEWELRY_IPLS, ...JEWELRY_REMOVE]) expect(n).toMatch(IPL_NAME);
  });
});
