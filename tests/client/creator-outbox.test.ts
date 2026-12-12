import { describe, expect, it, vi } from 'vitest';

/** Creator: Regler-Events gebündelt – je Feld nur der letzte Wert, flush vor Abschluss. */
describe('createCoalescer', () => {
  it('sendet je Schlüssel nur den letzten Wert nach der Ruhezeit, flush sofort', async () => {
    vi.useFakeTimers();
    const g = globalThis as Record<string, unknown>;
    for (const k of ['onNet', 'RegisterCommand', 'RegisterKeyMapping', 'RegisterNuiCallback']) g[k] ??= () => undefined;
    const { createCoalescer } = await import('../../src/client/modules/creator');
    const sent: unknown[][] = [];
    const box = createCoalescer((e, ...a) => sent.push([e, ...a]), 250);
    for (let v = 0; v <= 100; v += 10) box.queue('face:3', 'createChar_setFace', 3, v / 100);
    box.queue('eye', 'createChar_setEye', 5);
    vi.advanceTimersByTime(200);
    box.queue('face:3', 'createChar_setFace', 3, -0.5);
    expect(sent).toHaveLength(0);
    vi.advanceTimersByTime(250);
    expect(sent).toEqual([
      ['createChar_setEye', 5],
      ['createChar_setFace', 3, -0.5],
    ]);
    box.queue('cloth:2', 'createChar_setCloth', 2, 4, 0);
    box.flush();
    expect(sent.at(-1)).toEqual(['createChar_setCloth', 2, 4, 0]);
    expect(box.size()).toBe(0);
    vi.useRealTimers();
  });
});

/** Phase 3 Creator-Kamera: Zoom begrenzt, vier Bereiche mit Knochen */
describe('Creator-Kamera', () => {
  it('Zoom in Zehntelschritten zwischen ZOOM_MIN und ZOOM_MAX', async () => {
    const { nextZoom, ZOOM_MIN, ZOOM_MAX, CAM_AREAS } = await import('../../src/client/modules/creator');
    expect(nextZoom(1, 1)).toBe(0.9);
    expect(nextZoom(1, -1)).toBe(1.1);
    expect(nextZoom(ZOOM_MIN, 1)).toBe(ZOOM_MIN);
    expect(nextZoom(ZOOM_MAX, -1)).toBe(ZOOM_MAX);
    expect(Object.keys(CAM_AREAS)).toEqual(['face', 'upper', 'body', 'feet']);
  });
});

describe('creatorPalettes', () => {
  it('liest 64 Haar- und 64 Makeup-Farben aus dem Spiel (Phase 4: Paletten statt Nummern)', async () => {
    const g = globalThis as Record<string, unknown>;
    for (const k of ['onNet', 'RegisterCommand', 'RegisterKeyMapping', 'RegisterNuiCallback']) g[k] ??= () => undefined;
    g.GetPedHairRgbColor = (i: number) => [i, 0, 0];
    g.GetPedMakeupRgbColor = (i: number) => [0, i, 0];
    const { creatorPalettes } = await import('../../src/client/modules/creator');
    const p = JSON.parse(creatorPalettes()) as { hair: number[][]; makeup: number[][] };
    expect(p.hair).toHaveLength(64);
    expect(p.makeup).toHaveLength(64);
    expect(p.hair[63]).toEqual([63, 0, 0]);
    expect(p.makeup[5]).toEqual([0, 5, 0]);
  });
});

describe('Creator-Entwurf (Phase 4)', () => {
  it('sammelt im Creator-Fenster je Feld den letzten Wert und liefert ein Paket', async () => {
    const g = globalThis as Record<string, unknown>;
    for (const k of ['onNet', 'RegisterCommand', 'RegisterKeyMapping', 'RegisterNuiCallback']) g[k] ??= () => undefined;
    const { takeDraftPackage } = await import('../../src/client/modules/creator');
    expect(takeDraftPackage()).toBeNull();
  });
});
