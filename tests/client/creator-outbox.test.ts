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
