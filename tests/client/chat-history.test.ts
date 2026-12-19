import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * CHATKEYS 19.12.2026: Chat-Verlauf mit Pfeil hoch/runter (bis zurück zur leeren Eingabe) und Markieren im
 * Eingabefeld (Strg+A/C/V). Das Einfügen/Kopieren selbst übernimmt die Oberfläche – ingame zu prüfen.
 */
const handlers = new Map<string, (...a: unknown[]) => unknown>();
const shown: string[] = [];
Object.assign(globalThis, {
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, f),
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, f),
  emit: (n: string, ...a: unknown[]) => handlers.get(n)?.(...a),
  emitNet: () => undefined,
  SendNuiMessage: (m: string) => {
    const msg = JSON.parse(m) as { target?: string; method?: string; args?: unknown[] };
    if (msg.target === 'window' && msg.method === 'setChatInput') shown.push(String(msg.args?.[0]));
  },
  RegisterCommand: () => undefined,
  RegisterKeyMapping: () => undefined,
  GetHashKey: () => 1,
});

let C: typeof import('../../src/client/modules/chat');
/** onEvent ruft den Handler in einer Promise auf – danach einen Takt warten */
const fire = async (n: string, ...a: unknown[]) => {
  handlers.get(n)!(...a);
  await new Promise((r) => setTimeout(r, 0));
};

beforeAll(async () => {
  C = await import('../../src/client/modules/chat');
  C.initChat();
  for (const t of ['/a', '/b', '/c']) await fire('chat_sendText', t);
});
beforeEach(async () => {
  shown.length = 0;
  await fire('chat_opened');
});

describe('CHATKEYS Verlauf', () => {
  it('hoch geht zurück zu älteren Befehlen, runter wieder vor bis zur leeren Eingabe', async () => {
    await fire('chat_historyPrev');
    await fire('chat_historyPrev');
    await fire('chat_historyPrev');
    await fire('chat_historyPrev'); // ältester erreicht – bleibt
    await fire('chat_historyNext');
    await fire('chat_historyNext');
    await fire('chat_historyNext');
    await fire('chat_historyNext'); // schon leer – bleibt leer
    expect(shown).toEqual(['/c', '/b', '/a', '/b', '/c', '', '']);
  });
  it('erneut gesendeter Befehl rückt nach vorn statt doppelt', async () => {
    await fire('chat_sendText', '/a');
    await fire('chat_opened');
    await fire('chat_historyPrev');
    await fire('chat_historyPrev');
    expect(shown).toEqual(['/a', '/c']);
  });
});

describe('CHATKEYS Markieren', () => {
  it('Oberfläche erlaubt Markieren nur in Eingabefeldern', () => {
    const app = readFileSync('ui/src/App.vue', 'utf8');
    expect(app).toMatch(/return tag === 'input' \|\| tag === 'textarea' \|\| node\.isContentEditable === true/);
    expect(app).not.toMatch(/document\.onselectstart = function \(\) \{\s*return false;?\s*\}/);
  });
});
