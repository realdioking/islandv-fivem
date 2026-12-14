import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * CMDSUI (14.12.2026) – /befehle-Fenster auf dem Client: befehle_open öffnet CommandHelp (oder aktualisiert es),
 * befehle_use schließt es und öffnet den Chat mit dem Befehl ohne Platzhalter; Einbindung der Oberfläche.
 */
const handlers = new Map<string, (...a: unknown[]) => unknown>();
const nui: { target?: string; method?: string; args?: unknown[] }[] = [];
const local: unknown[][] = [];
Object.assign(globalThis, {
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, f),
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, f),
  emit: (...a: unknown[]) => local.push(a),
  emitNet: () => undefined,
  SendNuiMessage: (m: string) => nui.push(JSON.parse(m)),
});

let M: typeof import('../../src/client/modules/command-help');
let W: typeof import('../../src/client/core/nui');
let C: typeof import('../../src/shared/command-help');

beforeAll(async () => {
  W = await import('../../src/client/core/nui');
  M = await import('../../src/client/modules/command-help');
  C = await import('../../src/shared/command-help');
  M.initCommandHelp();
});
beforeEach(() => {
  nui.length = 0;
  local.length = 0;
  W.windows.window = '';
});

describe('CMDSUI – Chat-Übernahme', () => {
  it('Befehl samt festen Unterbefehlen, ohne Platzhalter und Alternativen', () => {
    expect(C.chatPrefix('/aduty')).toBe('/aduty');
    expect(C.chatPrefix('/kick <Vorname> <Nachname> <Grund>')).toBe('/kick ');
    expect(C.chatPrefix('/kalender löschen <ID>')).toBe('/kalender löschen ');
    expect(C.chatPrefix('/turnier start <fisch|anzahl|jagd> <Minuten> [Titel]')).toBe('/turnier start ');
    expect(C.chatPrefix('/ev create|open|close')).toBe('/ev ');
    expect(C.chatPrefix('/boomboxsender list|add|remove …')).toBe('/boomboxsender ');
    expect(C.chatPrefix('/befehle [Suchwort]')).toBe('/befehle ');
  });
  it('verwirft ungültige Eingaben', () => {
    expect(C.chatPrefix(5)).toBeNull();
    expect(C.chatPrefix('')).toBeNull();
    expect(C.chatPrefix('kick')).toBeNull();
    expect(C.chatPrefix(`/a ${'x'.repeat(200)}`)).toBeNull();
    expect(C.chatPrefix('/a\nb')).toBe('/a b');
  });
});

describe('CMDSUI – Client-Ereignisse', () => {
  const json = JSON.stringify({ filter: '', sections: [], total: 0, truncated: false });
  const fire = async (n: string, ...a: unknown[]) => {
    handlers.get(n)!(...a);
    await new Promise((r) => setTimeout(r, 0));
  };

  it('befehle_open öffnet das Fenster nur ohne anderes Fenster, sonst aktualisiert es CommandHelp', async () => {
    await fire('befehle_open', json);
    expect(local).toEqual([['window_show', 'CommandHelp', json]]);
    local.length = 0;
    W.windows.window = 'Inventory';
    await fire('befehle_open', json);
    expect(local).toEqual([]);
    expect(nui).toEqual([]);
    W.windows.window = 'CommandHelp';
    await fire('befehle_open', json);
    expect(nui).toEqual([expect.objectContaining({ target: 'CommandHelp', method: 'setData', args: [json] })]);
  });

  it('befehle_open verwirft Nicht-Text und übergroße Daten', async () => {
    await fire('befehle_open', 42);
    await fire('befehle_open', 'x'.repeat(C.COMMAND_HELP_JSON_MAX + 1));
    expect(local).toEqual([]);
  });

  it('befehle_use schließt das Fenster und öffnet den Chat mit dem Befehl', async () => {
    W.windows.window = 'CommandHelp';
    await fire('befehle_use', '/kick <Vorname> <Nachname> <Grund>');
    expect(W.windows.window).toBe('');
    expect(nui).toEqual([
      expect.objectContaining({ target: 'CommandHelp', method: 'dismiss' }),
      expect.objectContaining({ target: 'Hud', method: 'show', args: ['Chat', '/kick '] }),
    ]);
  });

  it('befehle_use ohne offenes Fenster oder mit ungültiger Syntax tut nichts', async () => {
    await fire('befehle_use', '/kick');
    W.windows.window = 'CommandHelp';
    await fire('befehle_use', 'kein Befehl');
    expect(nui).toEqual([]);
    expect(W.windows.window).toBe('CommandHelp');
  });
});

describe('CMDSUI – Oberfläche', () => {
  it('CommandHelp ist eingebunden, schließt per ESC (close) und meldet Klicks als befehle_use', () => {
    const win = readFileSync('ui/src/components/window/Window.vue', 'utf8');
    expect(win).toContain('import CommandHelp from "./CommandHelp"');
    expect(win).toMatch(/components: \{[\s\S]*\bCommandHelp\b[\s\S]*\}/);
    const vue = readFileSync('ui/src/components/window/CommandHelp.vue', 'utf8');
    expect(vue).toContain('name: "CommandHelp"');
    expect(vue).toContain('mp.trigger("befehle_use", entry.u)');
    expect(vue).toMatch(/close: function \(\) \{\s*mp\.trigger\("mouse_set", false\)\s*this\.dismiss\(\)/);
    expect(vue).toContain('setData: function (json)');
    // Alt-Design (Bestandspalette → gen-Datei) und Neu-Design (body.theme-new)
    expect(vue).toContain('src="../../style/theme/gen/components/window/CommandHelp.css"');
    expect(vue).toContain('body.theme-new .ch_bg');
  });
  it('HUD-Chat übernimmt den übergebenen Text als Eingabe', () => {
    const chat = readFileSync('ui/src/components/hud/Chat.vue', 'utf8');
    expect(chat).toContain('text: typeof this.data === "string" ? this.data.slice(0, 120) : ""');
  });
});
