import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** Fenster per Taste schließen (Port-Ergänzung): gleiche Taste, ESC/Backspace über Window.vue → window_keyClose. */
const handlers = new Map<string, (...a: unknown[]) => unknown>();
const commands = new Map<string, () => void>();
const sent: unknown[][] = [];
const nui: { target?: string; method?: string }[] = [];
const focus: boolean[][] = [];
Object.assign(globalThis, {
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, f),
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, f),
  emit: (n: string, ...a: unknown[]) => handlers.get(n)?.(...a),
  emitNet: (...a: unknown[]) => sent.push(a),
  SendNuiMessage: (m: string) => nui.push(JSON.parse(m)),
  SetNuiFocus: (a: boolean, b: boolean) => focus.push([a, b]),
  RegisterCommand: (n: string, f: () => void) => commands.set(n, f),
  RegisterKeyMapping: () => undefined,
  RegisterNuiCallback: () => undefined,
  PlayerPedId: () => 1,
  IsPedInAnyVehicle: () => false,
  IsEntityInAir: () => false,
  LocalPlayer: { state: {} },
  GetGameTimer: () => 0,
});
const fire = async (n: string, ...a: unknown[]) => {
  handlers.get(n)!(...a);
  await new Promise((r) => setTimeout(r, 0));
};
let W: typeof import('../../src/client/core/nui');

beforeAll(async () => {
  W = await import('../../src/client/core/nui');
  (await import('../../src/client/modules/keybinds')).initKeybinds();
});
beforeEach(() => {
  sent.length = 0;
  nui.length = 0;
  focus.length = 0;
});

describe('Fenster per Taste schließen', () => {
  it('Smartphone/Laptop/Funk: schließen mit Stop-Signal an den Server', async () => {
    for (const [name, stop] of [
      ['Smartphone', 'press_f2_stop'],
      ['Laptop', 'press_f3_stop'],
      ['Funk', 'press_f4_stop'],
    ] as const) {
      W.windows.window = name;
      await fire('window_keyClose', name);
      expect(W.windows.window).toBe('');
      expect(nui.at(-1)).toMatchObject({ target: name, method: 'dismiss' });
      expect(focus.at(-1)).toEqual([false, false]);
      expect(sent.at(-1)).toEqual([stop]);
    }
  });
  it('Inventar und Animationen ohne Server-Signal; fremder Name ändert nichts', async () => {
    W.windows.window = 'Inventory';
    await fire('window_keyClose', 'Smartphone');
    expect(W.windows.window).toBe('Inventory');
    await fire('window_keyClose', 'Inventory');
    expect(W.windows.window).toBe('');
    W.windows.window = 'Animation';
    await fire('window_keyClose', 'Animation');
    expect(W.windows.window).toBe('');
    expect(sent).toHaveLength(0);
  });
  it('Backspace ohne Mauszeiger: Spielfenster direkt, sonst über Window.vue (keyClose)', async () => {
    W.windows.window = 'Laptop';
    commands.get('+iv_close_window')!();
    expect(W.windows.window).toBe('');
    expect(sent.at(-1)).toEqual(['press_f3_stop']);
    W.windows.window = 'Garage';
    commands.get('+iv_close_window')!();
    expect(nui.at(-1)).toMatchObject({ target: 'Windows', method: 'keyClose' });
    W.windows.window = '';
    nui.length = 0;
    commands.get('+iv_close_window')!();
    expect(nui).toHaveLength(0);
  });
  it('gleiche Taste schließt (I/F2)', async () => {
    W.windows.window = 'Inventory';
    commands.get('+iv_inventory')!();
    expect(W.windows.window).toBe('');
    W.windows.window = 'Smartphone';
    commands.get('+iv_phone')!();
    expect(W.windows.window).toBe('');
    expect(sent.at(-1)).toEqual(['press_f2_stop']);
  });
});

describe('Vom Server erzwungene Fenster', () => {
  it('CreateChar ersetzt ein offenes Laptop samt Stop-Signal (Neuerstellung über den Support-Laptop)', async () => {
    if (!handlers.has('window_show')) W.windows.init();
    W.windows.window = 'Laptop';
    await fire('window_show', 'CreateChar');
    expect(W.windows.window).toBe('CreateChar');
    expect(sent).toContainEqual(['press_f3_stop']);
    expect(nui.at(-2)).toMatchObject({ target: 'Laptop', method: 'dismiss' });
    expect(nui.at(-1)).toMatchObject({ target: 'Windows', method: 'show', args: ['CreateChar'] });
  });
  it('andere Fenster werden weiterhin nicht ersetzt; mouse_disable nimmt den Mauszeiger weg', async () => {
    if (!handlers.has('window_show')) W.windows.init();
    W.windows.window = 'Laptop';
    await fire('window_show', 'Atm');
    expect(W.windows.window).toBe('Laptop');
    expect(nui).toHaveLength(0);
    await fire('mouse_disable');
    expect(focus.at(-1)).toEqual([false, false]);
  });
});
