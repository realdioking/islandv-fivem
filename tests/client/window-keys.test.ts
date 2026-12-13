import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** Fenster per Taste schließen (Port-Ergänzung): gleiche Taste, ESC/Backspace über Window.vue → window_keyClose. */
const handlers = new Map<string, (...a: unknown[]) => unknown>();
const commands = new Map<string, () => void>();
const sent: unknown[][] = [];
const nui: { target?: string; method?: string }[] = [];
const focus: boolean[][] = [];
const keep: boolean[] = [];
let clock = 100000;
/** Gesamtprüfung 13.12.2026: NUI-Rückruf der Oberfläche (mp.trigger) */
let nuiCallback: ((d: unknown, cb: (r: unknown) => void) => void) | null = null;
let paused = false;
Object.assign(globalThis, {
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, f),
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, f),
  emit: (n: string, ...a: unknown[]) => handlers.get(n)?.(...a),
  emitNet: (...a: unknown[]) => sent.push(a),
  SendNuiMessage: (m: string) => nui.push(JSON.parse(m)),
  SetNuiFocus: (a: boolean, b: boolean) => focus.push([a, b]),
  SetNuiFocusKeepInput: (k: boolean) => keep.push(k),
  setTick: () => undefined,
  RegisterCommand: (n: string, f: () => void) => commands.set(n, f),
  RegisterKeyMapping: () => undefined,
  RegisterNuiCallback: (_n: string, f: (d: unknown, cb: (r: unknown) => void) => void) => (nuiCallback = f),
  PlayerPedId: () => 1,
  IsPedInAnyVehicle: () => false,
  IsEntityInAir: () => false,
  LocalPlayer: { state: {} },
  GetGameTimer: () => clock,
  IsPauseMenuActive: () => paused,
});
const fire = async (n: string, ...a: unknown[]) => {
  handlers.get(n)!(...a);
  await new Promise((r) => setTimeout(r, 0));
};
let W: typeof import('../../src/client/core/nui');

beforeAll(async () => {
  W = await import('../../src/client/core/nui');
  W.windows.init();
  (await import('../../src/client/modules/keybinds')).initKeybinds();
});
beforeEach(() => {
  sent.length = 0;
  nui.length = 0;
  focus.length = 0;
  keep.length = 0;
  clock += 10000;
});

describe('GTA-Pausenmenü (12.12.2026)', () => {
  it('im Pausenmenü wirkt keine Taste (z. B. Handy öffnen)', async () => {
    await new Promise((r) => setTimeout(r, 550));
    W.windows.window = '';
    paused = true;
    commands.get('+iv_phone')!();
    expect(JSON.stringify(sent)).not.toContain('"press_f2"');
    paused = false;
    clock += 5000;
    commands.get('+iv_phone')!();
    expect(JSON.stringify(sent)).toContain('"press_f2"');
    await new Promise((r) => setTimeout(r, 550));
  });
  it('Oberfläche wird im Pausenmenü ausgeblendet und danach wieder gezeigt', async () => {
    paused = true;
    await new Promise((r) => setTimeout(r, W.PAUSE_CHECK_MS * 2 + 20));
    expect(nui.some((m) => (m as { type?: string; visible?: boolean }).type === 'visibility' && (m as { visible?: boolean }).visible === false)).toBe(true);
    nui.length = 0;
    paused = false;
    await new Promise((r) => setTimeout(r, W.PAUSE_CHECK_MS * 2 + 20));
    expect(nui.some((m) => (m as { type?: string; visible?: boolean }).type === 'visibility' && (m as { visible?: boolean }).visible === true)).toBe(true);
  });
});

describe('Laufen mit Handy/Tablet/Funk (12.12.2026)', () => {
  it('Spieleingaben bleiben bei Handy, Tablet, Funk aktiv – nicht bei anderen Fenstern und nicht beim Tippen', () => {
    expect(W.walkInputAllowed('Smartphone', true, false)).toBe(true);
    expect(W.walkInputAllowed('Laptop', true, false)).toBe(true);
    expect(W.walkInputAllowed('Funk', true, false)).toBe(true);
    expect(W.walkInputAllowed('Inventory', true, false)).toBe(false);
    expect(W.walkInputAllowed('Smartphone', true, true)).toBe(false);
    expect(W.walkInputAllowed('Smartphone', false, false)).toBe(false);
  });
  it('Textfeld-Fokus schaltet die Spieleingaben ab und wieder an; Schließen beendet das Laufen', async () => {
    W.windows.window = 'Smartphone';
    W.setCursor(true);
    expect(keep.at(-1)).toBe(true);
    expect(W.walkingWithWindow()).toBe(true);
    await fire('ui_textFocus', true);
    expect(keep.at(-1)).toBe(false);
    await fire('ui_textFocus', false);
    expect(keep.at(-1)).toBe(true);
    await fire('window_keyClose', 'Smartphone');
    expect(keep.at(-1)).toBe(false);
    expect(W.walkingWithWindow()).toBe(false);
  });
  it('derselbe Tastendruck öffnet das gerade per Oberfläche geschlossene Handy nicht sofort wieder', async () => {
    W.windows.window = 'Smartphone';
    await fire('window_keyClose', 'Smartphone');
    await new Promise((r) => setTimeout(r, 550)); // Tasten-Cooldown aus vorherigen Tests abwarten
    clock += 100; // gleicher Tastendruck
    commands.get('+iv_phone')!();
    expect(JSON.stringify(sent)).not.toContain('"press_f2"');
    await new Promise((r) => setTimeout(r, 550));
    clock += 1000;
    commands.get('+iv_phone')!();
    expect(JSON.stringify(sent)).toContain('"press_f2"');
    W.windows.window = '';
    await new Promise((r) => setTimeout(r, 550)); // Cooldown nicht in die folgenden Tests tragen
  });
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

describe('Gesamtprüfung 13.12.2026: Maus nach dem Schließen durch den Server', () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const open = async (name: string) => {
    W.windows.window = '';
    await fire('window_show', name);
    await fire('mouse_set', true);
  };
  it('vom Server geschlossen, kein Folgefenster → Maus und NUI-Fokus frei', async () => {
    await open('Garage');
    await fire('window_close');
    expect(W.windows.window).toBe('');
    await wait(W.CLOSE_CURSOR_GRACE_MS + 50);
    expect(W.cursorShown()).toBe(false);
    expect(focus.at(-1)).toEqual([false, false]);
  });
  it('window_close → window_show (mit oder ohne mouse_set) → Maus bleibt', async () => {
    await open('Garage');
    await fire('window_close');
    await fire('window_show', 'Shop');
    await fire('mouse_set', true);
    await wait(W.CLOSE_CURSOR_GRACE_MS + 50);
    expect(W.cursorShown()).toBe(true);
    await open('Garage');
    await fire('window_close');
    await fire('window_show', 'NativeUI');
    await wait(W.CLOSE_CURSOR_GRACE_MS + 50);
    expect(W.cursorShown()).toBe(true);
  });
  it('Schließen durch die Oberfläche selbst bleibt beim bisherigen Verhalten', async () => {
    await open('Garage');
    nuiCallback!({ name: 'window_close', args: ['Garage'] }, () => undefined);
    await wait(W.CLOSE_CURSOR_GRACE_MS + 50);
    expect(W.windows.window).toBe('');
    expect(W.cursorShown()).toBe(true);
    await fire('mouse_set', false);
  });
  it('F6 nutzt den echten Mauszustand: erster Druck nach einem Fenster mit Maus blendet sie aus', async () => {
    await open('Garage');
    W.windows.mouse = false; // F6 wurde nie gedrückt
    await fire('ui_toggleCursor');
    expect(W.cursorShown()).toBe(false);
    await fire('window_close');
  });
});
