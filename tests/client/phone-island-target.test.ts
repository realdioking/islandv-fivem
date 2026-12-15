import { beforeAll, describe, expect, it } from 'vitest';

/**
 * ISLAND3 15.12.2026 – Dynamic Island bei Nachrichten (docs/specs/ISLAND2-dynamic-island.md, Abschnitt ISLAND3):
 * Client modules/phone-island.ts gibt der Island Art (sms/group) und Ziel (Absendernummer / Gruppen-ID) mit, damit ein
 * Klick auf die Island im geöffneten Handy den passenden Chat bzw. die Gruppe öffnet.
 */
type Fn = (...a: unknown[]) => unknown;
const handlers = new Map<string, Fn[]>();
const nui: { target: string; method: string; args: unknown[] }[] = [];
Object.assign(globalThis, {
  onNet: (n: string, f: Fn) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  on: () => undefined,
  emit: (n: string, ...a: unknown[]) => (handlers.get(n) ?? []).forEach((f) => f(...a)),
  emitNet: () => undefined,
  SendNuiMessage: (s: string) => nui.push(JSON.parse(s) as { target: string; method: string; args: unknown[] }),
  GetGameTimer: () => 0,
  setTick: () => 0,
  clearTick: () => undefined,
});
let I: typeof import('../../src/client/modules/phone-island');
const flush = () => new Promise((r) => setTimeout(r, 0));
const fire = async (name: string, ...args: unknown[]) => {
  for (const f of handlers.get(name) ?? []) f(...args);
  await flush();
};
const lastMessage = () => nui.filter((m) => m.target === 'PhoneIsland' && m.method === 'message').at(-1)?.args;

beforeAll(async () => {
  I = await import('../../src/client/modules/phone-island');
  I.initPhoneIsland();
});

describe('Island-Nachricht mit Art und Ziel', () => {
  it('SMS aus einem Chat: Absendernummer als Ziel', async () => {
    await fire('smartphone_insertNewText', 'Max', 'Hallo', 12, 5551234);
    expect(lastMessage()).toEqual(['Max', 'Hallo', 'sms', 5551234]);
  });
  it('Standort-SMS ohne Chat-ID: Ziel bleibt die Nummer', async () => {
    await fire('smartphone_insertNewText', 'Max', 'LOC$$1X2', null, 5551234);
    expect(lastMessage()).toEqual(['Max', 'LOC$$1X2', 'sms', 5551234]);
  });
  it('Systemnachricht (Bank, Lotto …) ohne Nummer: Ziel 0 → nur Chatliste', async () => {
    await fire('smartphone_insertNewText', 'Bank · Hypothek', 'Rate fällig', -1);
    expect(lastMessage()).toEqual(['Bank · Hypothek', 'Rate fällig', 'sms', 0]);
  });
  it('Gruppennachricht: Gruppen-ID als Ziel; Systemzeilen erscheinen nicht', async () => {
    await fire('groups_newMessage', 7, 'Anna', 'Treffen?', '15.12.2026 12:00', false, 'Clique');
    expect(lastMessage()).toEqual(['Clique · Anna', 'Treffen?', 'group', 7]);
    const before = nui.length;
    await fire('groups_newMessage', 7, '', 'Anna ist beigetreten', '15.12.2026 12:00', true, 'Clique');
    expect(nui.length).toBe(before);
  });
  it('messageTarget nimmt nur positive ganze Zahlen', () => {
    expect([I.messageTarget(5), I.messageTarget('42'), I.messageTarget(-1), I.messageTarget(1.5), I.messageTarget(null), I.messageTarget('x')]).toEqual([5, 42, 0, 0, 0, 0]);
  });
});
