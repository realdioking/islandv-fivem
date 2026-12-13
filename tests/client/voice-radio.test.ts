import { beforeAll, describe, expect, it } from 'vitest';

/** Funk-PTT ohne Warten auf die Server-Sprecherliste (13.12.2026) */
Object.assign(globalThis, {
  onNet: () => undefined,
  on: () => undefined,
  setTick: () => 0,
  clearTick: () => undefined,
  RegisterCommand: () => undefined,
  RegisterKeyMapping: () => undefined,
  AddStateBagChangeHandler: () => undefined,
  LocalPlayer: { state: {} },
});
let V: typeof import('../../src/client/modules/voice');
beforeAll(async () => {
  V = await import('../../src/client/modules/voice');
});

describe('Funk senden (lokaler Zustand)', () => {
  it('PTT gedrückt oder Dauerbetrieb im Kanal → senden, sofort und ohne Serverliste', () => {
    expect(V.sendingOnRadio({ funkKanal: 5, funkPressPushToTalk: true })).toBe(true);
    expect(V.sendingOnRadio({ funkKanal: 5, funkStayOnline: true })).toBe(true);
  });
  it('losgelassen, ohne Kanal oder tot → nicht senden (auch wenn die Serverliste noch nachhinkt)', () => {
    expect(V.sendingOnRadio({ funkKanal: 5, funkPressPushToTalk: false, funkStayOnline: false })).toBe(false);
    expect(V.sendingOnRadio({ funkKanal: -1, funkPressPushToTalk: true })).toBe(false);
    expect(V.sendingOnRadio({ funkPressPushToTalk: true })).toBe(false);
    expect(V.sendingOnRadio({ funkKanal: 5, funkStayOnline: true, dead: true })).toBe(false);
  });
  it('Kanal 0 zählt wie auf dem Server als Kanal', () => {
    expect(V.sendingOnRadio({ funkKanal: 0, funkPressPushToTalk: true })).toBe(true);
  });
});
