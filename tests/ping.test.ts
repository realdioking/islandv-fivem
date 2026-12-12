import { describe, expect, it, vi } from 'vitest';

/** BUG-08: Ping-Grenze bleibt, aber mit gedrosselter Meldung statt stillem Abbruch. */
let ping = 50;
const sent: unknown[][] = [];
Object.assign(globalThis as Record<string, unknown>, {
  GetPlayerPing: () => ping,
  emitNet: (...a: unknown[]) => sent.push(a),
});

describe('pingTooHigh', () => {
  it('blockiert über der Grenze und meldet höchstens alle 10 s', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 12, 10, 0, 0));
    const { pingTooHigh } = await import('../src/server/core/ping');
    const p = { src: '1', id: 1, triggerEvent: (...a: unknown[]) => sent.push(a) } as unknown as import('../src/server/core/player').IvPlayer;
    expect(pingTooHigh(p)).toBe(false);
    ping = 300;
    expect(pingTooHigh(p)).toBe(true);
    expect(pingTooHigh(p)).toBe(true);
    const notes = sent.filter((a) => JSON.stringify(a).includes('Verbindung'));
    expect(notes.length).toBe(1);
    vi.setSystemTime(new Date(2026, 11, 12, 10, 0, 11));
    pingTooHigh(p);
    expect(sent.filter((a) => JSON.stringify(a).includes('Verbindung')).length).toBe(2);
    // eigene Grenze (Inventar-Verschieben 399)
    expect(pingTooHigh(p, 399)).toBe(false);
    vi.useRealTimers();
  });
});
