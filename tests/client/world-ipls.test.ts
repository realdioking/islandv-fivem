import { beforeAll, describe, expect, it } from 'vitest';
import { IPL_NAME } from '../../src/shared/map-diag';
import { WESTON_ESTATE_CANDIDATES, WESTON_ESTATE_GENERIC, WORLD_IPL_FIXES, WORLD_IPL_SOURCE } from '../../src/shared/world-ipls';

/**
 * Welt-IPLs (13.12.2026, Betreibermeldung „Erdgeschoss des FIB HQ hat auch kein interior“): FIB-Lobby wird beim
 * Clientstart angefordert, die Attrappe entfernt – über core/ipls, damit /mapdiag beides mit Herkunft zeigt.
 * Ob das Interior im Spiel sichtbar ist, lässt sich nur ingame prüfen.
 */
const calls: string[] = [];
Object.assign(globalThis, {
  onNet: () => undefined,
  on: () => undefined,
  emitNet: () => undefined,
  RequestIpl: (n: string) => calls.push(`request:${n}`),
  RemoveIpl: (n: string) => calls.push(`remove:${n}`),
  CreateModelHide: () => undefined,
  ActivateInteriorEntitySet: () => undefined,
  RefreshInterior: () => undefined,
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
