import { beforeAll, describe, expect, it } from 'vitest';

/** UI-01 NativeUI-Brücke (Client) mit nachgebildeten FiveM-Client-Globals. */
const handlers = new Map<string, (...a: unknown[]) => unknown>();
const sent: unknown[][] = [];
const nui: unknown[] = [];
Object.assign(globalThis, {
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, f),
  emitNet: (...a: unknown[]) => sent.push(a),
  SendNuiMessage: (m: string) => nui.push(JSON.parse(m)),
});
const fire = async (n: string, ...a: unknown[]) => {
  handlers.get(n)!(...a);
  await new Promise((r) => setTimeout(r, 0));
};

beforeAll(async () => (await import('../../src/client/modules/nativeui')).initNativeUi());

describe('NativeUI-Brücke (UI-01)', () => {
  it('reicht Menüdaten unverändert an NativeUI.setData (auch mit Hochkomma)', async () => {
    await fire('nativeUI_sendData', `{"title":"Dealer's Shop"}`);
    expect(nui.at(-1)).toMatchObject({ type: 'call', target: 'NativeUI', method: 'setData', args: [`{"title":"Dealer's Shop"}`] });
  });
  it('Präfix-Befehle gehen mit Daten an ihr Event, alle anderen als Eventname', async () => {
    sent.length = 0;
    await fire('nativeUI_command', 'fraction_buy_item|5|2');
    await fire('nativeUI_command', 'dealer_sell_item|7');
    await fire('nativeUI_command', 'garage_open');
    await fire('nativeUI_command', '');
    await fire('nativeUI_command_extra', 'garage_takeOut', 12);
    expect(sent).toEqual([['fraction_buy_item', '5|2'], ['dealer_sell_item', '7'], ['garage_open'], ['garage_takeOut', 12]]);
  });
});

/* ---------- Tastatursteuerung (Betreibermeldung 13.12.2026) ---------- */
type Frame = () => void;
const ticks = new Map<number, Frame>();
let nextTick = 1;
let clock = 1000;
let paused = false;
const disabled = new Set<number>();
const held = new Set<number>();
const just = new Set<number>();
Object.assign(globalThis, {
  setTick: (f: Frame) => {
    ticks.set(nextTick, f);
    return nextTick++;
  },
  clearTick: (id: number) => ticks.delete(id),
  GetGameTimer: () => clock,
  IsPauseMenuActive: () => paused,
  DisableControlAction: (_g: number, c: number) => disabled.add(c),
  IsDisabledControlJustPressed: (_g: number, c: number) => just.has(c),
  IsDisabledControlPressed: (_g: number, c: number) => held.has(c) || just.has(c),
  SetNuiFocus: () => undefined,
  SetNuiFocusKeepInput: () => undefined,
});
const calls = () => nui.filter((m) => (m as { type?: string }).type === 'call').map((m) => `${(m as { target: string }).target}.${(m as { method: string }).method}`);
const runFrame = () => {
  disabled.clear();
  for (const f of [...ticks.values()]) f();
  just.clear();
};

describe('NativeUI-Tastatursteuerung', () => {
  it('Tastenwiederholung: sofort, nach Verzögerung, dann im Intervall; Loslassen setzt zurück', async () => {
    const { repeatFires, REPEAT_DELAY_MS, REPEAT_INTERVAL_MS } = await import('../../src/client/modules/nativeui');
    const s = { next: 0 };
    expect(repeatFires(s, true, true, 0)).toBe(true);
    expect(repeatFires(s, false, true, REPEAT_DELAY_MS - 1)).toBe(false);
    expect(repeatFires(s, false, true, REPEAT_DELAY_MS)).toBe(true);
    expect(repeatFires(s, false, true, REPEAT_DELAY_MS + REPEAT_INTERVAL_MS - 1)).toBe(false);
    expect(repeatFires(s, false, true, REPEAT_DELAY_MS + REPEAT_INTERVAL_MS)).toBe(true);
    expect(repeatFires(s, false, false, 10_000)).toBe(false);
    expect(s.next).toBe(0);
    expect(repeatFires(s, false, true, 20_000)).toBe(false);
  });

  it('Pfeile, Enter und ESC steuern das offene Menü ohne Mauszeiger; Tick nur solange offen', async () => {
    const N = await import('../../src/client/modules/nativeui');
    const { windows } = await import('../../src/client/core/nui');
    windows.window = 'NativeUI';
    await fire('window_show', 'NativeUI');
    expect(ticks.size).toBe(1);
    nui.length = 0;

    just.add(N.CONTROL_DOWN);
    runFrame();
    expect(calls()).toEqual(['NativeUI.down']);
    // Pfeile/Enter/ESC/Handy/Pausenmenü sind gesperrt, solange das Menü offen ist
    for (const c of [27, 172, 173, 174, 175, 199, 200, 201]) expect(disabled.has(c)).toBe(true);

    // Halten: nach der Verzögerung wiederholt
    held.add(N.CONTROL_DOWN);
    clock += N.REPEAT_DELAY_MS;
    runFrame();
    clock += N.REPEAT_INTERVAL_MS;
    runFrame();
    held.clear();
    expect(calls().filter((c) => c === 'NativeUI.down')).toHaveLength(3);

    nui.length = 0;
    just.add(N.CONTROL_UP);
    runFrame();
    just.add(N.CONTROL_ACCEPT);
    runFrame();
    just.add(N.CONTROL_ESC);
    runFrame();
    expect(calls()).toEqual(['NativeUI.up', 'NativeUI.sendCommand', 'Windows.keyClose']);

    // Links/rechts: gesperrt, aber ohne Menüaktion (keine Listen-Items im Datenmodell)
    nui.length = 0;
    just.add(174);
    just.add(175);
    runFrame();
    expect(calls()).toEqual([]);

    // Pausenmenü aktiv → keine Menütaste
    paused = true;
    just.add(N.CONTROL_DOWN);
    runFrame();
    paused = false;
    expect(calls()).toEqual([]);

    // Menü geschlossen → Tick beendet sich, nichts mehr gesperrt
    windows.window = '';
    runFrame();
    expect(ticks.size).toBe(0);
    runFrame();
    expect(disabled.size).toBe(0);
  });

  it('mit Mauszeiger (NUI-Fokus) übernimmt NativeUI.vue – der Client löst nichts doppelt aus', async () => {
    const N = await import('../../src/client/modules/nativeui');
    const { windows, setCursor } = await import('../../src/client/core/nui');
    windows.window = 'NativeUI';
    await fire('window_show', 'NativeUI');
    setCursor(true);
    nui.length = 0;
    just.add(N.CONTROL_DOWN);
    just.add(N.CONTROL_ACCEPT);
    runFrame();
    expect(calls()).toEqual([]);
    expect(disabled.size).toBe(0);
    setCursor(false);
    windows.window = '';
    runFrame();
    expect(ticks.size).toBe(0);
  });

  it('anderes Fenster offen → window_show NativeUI startet höchstens einen Frame', async () => {
    const { windows } = await import('../../src/client/core/nui');
    windows.window = 'Inventory';
    await fire('window_show', 'NativeUI');
    runFrame();
    expect(ticks.size).toBe(0);
    expect(disabled.size).toBe(0);
    windows.window = '';
    expect((await import('../../src/client/modules/nativeui')).nativeMenuOpen()).toBe(false);
  });
});
