import { afterEach, describe, expect, it, vi } from 'vitest';
(globalThis as Record<string, unknown>).GetConvar = (_n: string, d: string) => d;
const { pmaApi, setPmaApi } = await import('../src/server/voice/pma');

/** 15.12.2026: pma-voice-Anbindung über lokale Events statt Exporte (VPS: „No such export“ unter node_version 22) */
describe('pma-voice Brücke (lokale Events)', () => {
  const g = globalThis as Record<string, unknown>;
  afterEach(() => {
    delete g.GetResourceState;
    delete g.emit;
    setPmaApi(undefined);
  });

  it('ohne gestartetes pma-voice: null', () => {
    setPmaApi(undefined);
    g.GetResourceState = () => 'stopped';
    expect(pmaApi()).toBeNull();
  });

  it('sendet setPlayerRadio/setPlayerCall/addChannelCheck als lokale Events mit reinen Zahlen', () => {
    setPmaApi(undefined);
    const emit = vi.fn();
    g.GetResourceState = () => 'started';
    g.emit = emit;
    const api = pmaApi()!;
    api.setPlayerRadio(3, 202);
    api.setPlayerCall(3, 99);
    api.addChannelCheck(202, () => true);
    expect(emit.mock.calls).toEqual([
      ['islandv:pma:setPlayerRadio', 3, 202],
      ['islandv:pma:setPlayerCall', 3, 99],
      ['islandv:pma:addChannelCheck', 202],
    ]);
  });
});
