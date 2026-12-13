import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Anruf per Klick auf eine Telefonnummer in einer Übersicht (13.12.2026): Client modules/phone.ts dialNumber/phone_dial.
 * Gewählt wird über dieselbe lokale Kette wie in der Telefon-App (smartphone_call → Server), danach die Anrufansicht.
 */
type Fn = (...a: unknown[]) => unknown;
const handlers = new Map<string, Fn[]>();
const remote: { name: string; args: unknown[] }[] = [];
const nui: { target: string; method: string; args: unknown[] }[] = [];
let now = 10_000;
Object.assign(globalThis, {
  onNet: (n: string, f: Fn) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  on: () => undefined,
  // emit (callLocal) wie FiveM: lokale Handler gleichen Namens
  emit: (n: string, ...a: unknown[]) => (handlers.get(n) ?? []).forEach((f) => f(...a)),
  emitNet: (name: string, ...args: unknown[]) => remote.push({ name, args }),
  SendNuiMessage: (s: string) => nui.push(JSON.parse(s) as { target: string; method: string; args: unknown[] }),
  GetGameTimer: () => now,
  setTick: () => 0,
  clearTick: () => undefined,
});
let P: typeof import('../../src/client/modules/phone');
let W: typeof import('../../src/client/core/nui');
const flush = () => new Promise((r) => setTimeout(r, 0));
const fire = async (name: string, ...args: unknown[]) => {
  for (const f of handlers.get(name) ?? []) f(...args);
  await flush();
  await flush();
};
const remoteNames = () => remote.map((r) => r.name);
const shows = () => nui.filter((m) => m.target === 'Smartphone' && m.method === 'show').map((m) => m.args[0]);

beforeAll(async () => {
  P = await import('../../src/client/modules/phone');
  W = await import('../../src/client/core/nui');
  P.initPhone();
});

beforeEach(async () => {
  remote.length = 0;
  nui.length = 0;
  W.windows.window = '';
  W.windows.closeToggle = null;
  await fire('smartphone_destroycall'); // Anrufzustand zurücksetzen
  await fire('smartphone_island', true);
  remote.length = 0;
  nui.length = 0;
});

describe('parseDialNumber', () => {
  it('nur ganze positive Nummern bis 2147483647', () => {
    expect(P.parseDialNumber(5550001)).toBe(5550001);
    expect(P.parseDialNumber(' 123 ')).toBe(123);
    for (const bad of [0, -5, 1.5, '12a', '', null, undefined, '2147483648', {}, '1e5', 'NaN']) expect(P.parseDialNumber(bad)).toBeNull();
  });
});

describe('phone_dial', () => {
  it('Handy offen: wählt wie die Telefon-App und wechselt in die Anrufansicht', async () => {
    W.windows.window = 'Smartphone';
    await fire('phone_dial', 5550002);
    expect(remote).toEqual([{ name: 'smartphone_call', args: [5550002] }]);
    expect(shows()).toEqual(['phoneCall']);
    expect(P.phoneState).toMatchObject({ callRequest: true, outgoing: true, calledNumber: 5550002 });
  });

  it('Tablet offen: Tablet schließen, Handy über press_f2 öffnen, beim Einhängen Anrufansicht', async () => {
    vi.useFakeTimers();
    try {
      W.windows.window = 'Laptop';
      const closed: string[] = [];
      W.windows.closeToggle = (name: string) => {
        closed.push(name);
        W.windows.window = '';
        return true;
      };
      for (const f of handlers.get('phone_dial')!) f('5550003');
      await vi.runAllTimersAsync();
      expect(closed).toEqual(['Laptop']);
      expect(remoteNames()).toEqual(['smartphone_call', 'press_f2']);
      // Smartphone.vue eingehängt → smartphone_requestApps → Anrufansicht
      for (const f of handlers.get('smartphone_requestApps')!) f();
      await vi.runAllTimersAsync();
      expect(shows()).toEqual(['phoneCall']);
      // ein späteres normales Öffnen springt nicht mehr in die Anrufansicht
      nui.length = 0;
      for (const f of handlers.get('smartphone_requestApps')!) f();
      await vi.runAllTimersAsync();
      expect(shows()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ohne Handy (smartphone_island false) bleibt das Tablet offen; der Server lehnt den Anruf ab', async () => {
    await fire('smartphone_island', false);
    W.windows.window = 'Laptop';
    let closed = false;
    W.windows.closeToggle = () => (closed = true);
    await fire('phone_dial', 5550004);
    expect(closed).toBe(false);
    expect(remoteNames()).toEqual(['smartphone_call']);
  });

  it('ungültige Nummer: nichts passiert; laufender Anruf wird nicht überschrieben', async () => {
    await fire('phone_dial', 'abc');
    await fire('phone_dial', 0);
    expect(remote).toHaveLength(0);
    W.windows.window = 'Smartphone';
    await fire('phone_dial', 5550005);
    await fire('phone_dial', 5550006);
    expect(remote).toEqual([{ name: 'smartphone_call', args: [5550005] }]);
    expect(shows()).toEqual(['phoneCall', 'phoneCall']);
  });

  it('abgelehnter Anruf (smartphone_noCall) setzt die Anzeige zurück, eigener Anruf zeigt nicht „Annehmen“', async () => {
    vi.useFakeTimers();
    try {
      W.windows.window = 'Smartphone';
      for (const f of handlers.get('phone_dial')!) f(5550007);
      await vi.advanceTimersByTimeAsync(0);
      for (const f of handlers.get('smartphone_requestCalls')!) f(); // phoneCall.vue eingehängt (NUI-Rundweg)
      await vi.advanceTimersByTimeAsync(130);
      const methods = nui.filter((m) => m.target === 'phoneCall').map((m) => m.method);
      expect(methods).toContain('setCallData');
      expect(methods).not.toContain('setCallRequestData');
      nui.length = 0;
      for (const f of handlers.get('smartphone_noCall')!) f();
      await vi.advanceTimersByTimeAsync(130);
      expect(nui.map((m) => `${m.target}.${m.method}`)).toEqual(['phoneCall.showNumberField']);
      expect(P.phoneState).toMatchObject({ callRequest: false, outgoing: false, callTimer: null });
    } finally {
      vi.useRealTimers();
    }
  });
});
