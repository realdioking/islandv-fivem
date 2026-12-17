import { describe, expect, it } from 'vitest';
import {
  postRulesButton,
  postRulebook,
  packRulebook,
  RULES_BUTTON_SECTION,
  RULES_EMBED_COLOR,
  RULES_FOOTER,
  RULES_BUTTON_ID,
  createGateway,
  createRulesHandler,
  loadRulesConfig,
  RULES_DEFAULTS,
  RULES_TEXT,
  rulesConfigured,
  type Interaction,
  type RulesStore,
  type WsLike,
} from '../src/server/auth/discord-rules';
import { discordRoles } from '../src/server/auth/discord-guild';
import { RULES_SECTIONS } from '../src/server/auth/rules-text';

/** RULESROLE 17.12.2026: Button „Akzeptieren“ unter der Regelwerk-Nachricht → Regelwerk-Rolle (Discord nachgebildet) */
const AUTH = { botToken: 'TESTTOKEN', guildId: '987654321098765432', invite: '' };
const RULES = { ...RULES_DEFAULTS };
const USER = '111111111111111111';
const APP = '222222222222222222';

const res = (status: number, body: unknown) => ({ status, json: async () => body }) as unknown as Response;

function memStore(): RulesStore & { set: Set<string> } {
  const set = new Set<string>();
  return { set, add: async (id) => void set.add(id) };
}

function discord(put: () => Response = () => res(204, null), ack: () => Response = () => res(204, null)) {
  const calls: { method: string; path: string; auth?: string; body?: unknown }[] = [];
  const fetch = (async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
    const path = url.replace('https://discord.com/api/v10', '');
    calls.push({ method: init.method, path, auth: init.headers.Authorization, body: init.body ? JSON.parse(init.body) : undefined });
    if (init.method === 'PUT') return put();
    if (init.method === 'POST') return ack();
    return res(200, {});
  }) as unknown as typeof globalThis.fetch;
  return { calls, fetch };
}

const click = (over: Partial<Interaction> = {}): Interaction => ({
  id: '333333333333333333',
  token: 'interaction-token',
  type: 3,
  application_id: APP,
  guild_id: AUTH.guildId,
  message: { id: '666666666666666666' }, // Nachricht unseres Bots – egal welche, erkannt wird der Button
  data: { custom_id: RULES_BUTTON_ID },
  member: { user: { id: USER }, roles: [] },
  ...over,
});

describe('Regelwerk-Button: Konfiguration', () => {
  it('Standard sind die IDs des IslandV-Discords; Rollen aus der Member-Antwort', () => {
    const c = loadRulesConfig((_n, fb) => fb);
    expect(c).toEqual({ channelId: '892457691287527494', messageId: '1583204198680633534', roleId: '1456731947564007458' });
    expect(rulesConfigured(c)).toBe(true);
    expect(rulesConfigured({ ...c, roleId: 'abc' })).toBe(false);
    expect(discordRoles({ roles: ['1456731947564007458', 'x', 5] })).toEqual(['1456731947564007458']);
  });
});

describe('Regelwerk-Button: Klick', () => {
  it('bestätigt sofort (nur für den Nutzer sichtbar), vergibt die Rolle, verwirft den Zwischenspeicher, antwortet', async () => {
    const d = discord();
    const store = memStore();
    const forgotten: string[] = [];
    const handle = createRulesHandler(AUTH, RULES, { fetch: d.fetch, store, forget: (id) => forgotten.push(id) });
    expect(await handle(click())).toBe('granted');
    expect(d.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /interactions/333333333333333333/interaction-token/callback',
      `PUT /guilds/${AUTH.guildId}/members/${USER}/roles/${RULES.roleId}`,
      `PATCH /webhooks/${APP}/interaction-token/messages/@original`,
    ]);
    expect(d.calls[0]!.body).toEqual({ type: 5, data: { flags: 64 } });
    expect(d.calls[0]!.auth).toBeUndefined(); // Interaktions-Antworten ohne Bot-Token
    expect(d.calls[1]!.auth).toBe('Bot TESTTOKEN');
    expect(d.calls[2]!.body).toEqual({ content: RULES_TEXT.granted });
    expect(forgotten).toEqual([USER]);
    expect(store.set.has(USER)).toBe(true);
  });

  it('Rolle schon da → kein PUT, Hinweis; fehlende Rechte → Fehlermeldung an den Nutzer', async () => {
    const d = discord();
    expect(await createRulesHandler(AUTH, RULES, { fetch: d.fetch, store: memStore(), forget: () => undefined })(click({ member: { user: { id: USER }, roles: [RULES.roleId] } }))).toBe('already');
    expect(d.calls.some((c) => c.method === 'PUT')).toBe(false);
    expect(d.calls.at(-1)!.body).toEqual({ content: RULES_TEXT.already });
    const denied = discord(() => res(403, { code: 50013 }));
    const store = memStore();
    expect(await createRulesHandler(AUTH, RULES, { fetch: denied.fetch, store, forget: () => undefined })(click())).toBe('failed');
    expect(denied.calls.at(-1)!.body).toEqual({ content: RULES_TEXT.failed });
    expect(store.set.size).toBe(0);
  });

  it('Klick nicht bestätigt (Discord zeigt „fehlgeschlagen“) → keine Rolle, nicht als angenommen vermerkt', async () => {
    const d = discord(undefined, () => res(500, null));
    const store = memStore();
    expect(await createRulesHandler(AUTH, RULES, { fetch: d.fetch, store, sleep: async () => undefined })(click())).toBe('failed');
    expect(d.calls.map((c) => c.method)).toEqual(['POST']);
    expect(store.set.size).toBe(0);
  });

  it('vorübergehende Störung (429, 5xx, Netz) → bis zu drei Versuche; danach „fehlgeschlagen“ ohne Vermerk', async () => {
    let n = 0;
    const waits: number[] = [];
    const flaky = discord(() => (++n === 1 ? res(429, { retry_after: 0.5 }) : n === 2 ? res(502, null) : res(204, null)));
    const store = memStore();
    const handle = createRulesHandler(AUTH, RULES, { fetch: flaky.fetch, store, sleep: async (ms) => void waits.push(ms) });
    expect(await handle(click())).toBe('granted');
    expect(flaky.calls.filter((c) => c.method === 'PUT')).toHaveLength(3);
    expect(waits).toEqual([500, 2000]);
    expect(store.set.has(USER)).toBe(true);
    const down = discord(() => res(503, null));
    const store2 = memStore();
    expect(await createRulesHandler(AUTH, RULES, { fetch: down.fetch, store: store2, sleep: async () => undefined })(click())).toBe('failed');
    expect(down.calls.filter((c) => c.method === 'PUT')).toHaveLength(3);
    expect(down.calls.at(-1)!.body).toEqual({ content: RULES_TEXT.failed });
    expect(store2.set.size).toBe(0);
  });

  it('andere Nachricht, anderer Discord, kein Button-Klick, fehlende Felder → ignoriert, keine Anfrage', async () => {
    const d = discord();
    const handle = createRulesHandler(AUTH, RULES, { fetch: d.fetch, store: memStore(), forget: () => undefined });
    for (const i of [
      click({ data: { custom_id: 'anderer_button' } }),
      click({ data: null }),
      click({ guild_id: '555555555555555555' }),
      click({ type: 2 }),
      click({ token: undefined }),
      click({ member: { user: { id: 'abc' } } }),
      click({ member: null }),
    ]) {
      expect(await handle(i)).toBe('ignored');
    }
    expect(d.calls).toHaveLength(0);
  });
});

describe('Regelwerk-Button: Nachricht posten', () => {
  it('postet Text + grünen Button „Akzeptieren“ mit fester Kennung, ohne Erwähnungen; Fehler verständlich', async () => {
    const sent: { url: string; body: any; auth: string }[] = [];
    const ok = (async (url: string, init: { headers: Record<string, string>; body: string }) => {
      sent.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization! });
      return res(200, { id: '777777777777777777' });
    }) as unknown as typeof fetch;
    expect(await postRulesButton(AUTH, RULES, ok)).toEqual({ ok: true, messageId: '777777777777777777' });
    expect(sent[0]!.url).toBe(`https://discord.com/api/v10/channels/${RULES.channelId}/messages`);
    expect(sent[0]!.auth).toBe('Bot TESTTOKEN');
    expect(sent[0]!.body.allowed_mentions).toEqual({ parse: [] });
    expect(sent[0]!.body.embeds).toEqual([{ title: RULES_BUTTON_SECTION.title, description: RULES_BUTTON_SECTION.text, color: RULES_EMBED_COLOR, footer: { text: RULES_FOOTER } }]);
    expect(sent[0]!.body.components[0].components[0]).toMatchObject({ type: 2, style: 3, label: 'Akzeptieren', custom_id: RULES_BUTTON_ID });
    const denied = (async () => res(403, {})) as unknown as typeof fetch;
    const r = await postRulesButton(AUTH, RULES, denied);
    expect(r).toMatchObject({ ok: false });
    expect((r as { detail: string }).detail).toContain('Nachrichten senden');
  });
});

describe('Regelwerk: komplett posten (Embeds)', () => {
  it('Text: Discord-Grenzen eingehalten, Regeln 8.1–8.3 des Betreibers enthalten', () => {
    const packed = packRulebook(RULES_SECTIONS);
    for (const msg of packed) {
      expect(msg.length).toBeLessThanOrEqual(10);
      expect(msg.reduce((n, e) => n + e.title.length + e.description.length + (e.footer?.text.length ?? 0), 0)).toBeLessThanOrEqual(6000);
      for (const e of msg) {
        expect(e.title.length).toBeLessThanOrEqual(256);
        expect(e.description.length).toBeLessThanOrEqual(4096);
      }
    }
    expect(packed.flat()).toHaveLength(RULES_SECTIONS.length);
    expect(packed.flat().filter((e) => e.footer)).toHaveLength(1);
    expect(packed.at(-1)!.at(-1)!.footer).toEqual({ text: RULES_FOOTER });
    const all = RULES_SECTIONS.map((x) => x.text).join('\n');
    expect(all).toContain('**8.1.** Doppelaccounts sind verboten.');
    expect(all).toContain('**8.2.** Das Serverteam kann jederzeit Regeln ergänzen oder anpassen.');
    expect(all).toContain('**8.3.** Wer gegen die Regeln verstößt, muss mit Verwarnungen, Mutes, Kicks oder permanentem Bann rechnen.');
  });

  it('postet alle Nachrichten der Reihe nach, nur die letzte mit Button; Ratenlimit einmal abgewartet', async () => {
    const bodies: any[] = [];
    let first = true;
    const f = (async (_url: string, init: { body: string }) => {
      if (first) {
        first = false;
        return res(429, { retry_after: 0.3 });
      }
      bodies.push(JSON.parse(init.body));
      return res(200, { id: String(800000000000000000 + bodies.length) });
    }) as unknown as typeof fetch;
    const waits: number[] = [];
    const r = await postRulebook(AUTH, RULES, RULES_SECTIONS, f, async (ms) => void waits.push(ms));
    const n = packRulebook(RULES_SECTIONS).length;
    expect(r.ok).toBe(true);
    expect(r.messageIds).toHaveLength(n);
    expect(bodies.map((b) => Boolean(b.components))).toEqual([...Array(n - 1).fill(false), true]);
    expect(bodies.at(-1).components[0].components[0].custom_id).toBe(RULES_BUTTON_ID);
    expect(waits[0]).toBe(300);
  });
});

describe('Regelwerk-Button: Gateway', () => {
  function setup() {
    const timers: { fn: () => void; ms: number; id: number }[] = [];
    let nextId = 1;
    const sockets: (WsLike & { sent: unknown[]; url: string; closed?: number })[] = [];
    const events: [string, unknown][] = [];
    const gw = createGateway('TESTTOKEN', {
      fetch: (async () => res(200, { url: 'wss://gateway.discord.gg' })) as unknown as typeof fetch,
      ws: (url) => {
        const s = {
          url,
          sent: [] as unknown[],
          send(data: string) {
            s.sent.push(JSON.parse(data));
          },
          close(code?: number) {
            (s as { closed?: number }).closed = code ?? 1000;
          },
          onopen: null,
          onmessage: null,
          onclose: null,
          onerror: null,
        } as WsLike & { sent: unknown[]; url: string; closed?: number };
        sockets.push(s);
        return s;
      },
      setTimer: (fn, ms) => {
        const id = nextId++;
        timers.push({ fn, ms, id });
        return id;
      },
      clearTimer: (id) => {
        const i = timers.findIndex((t) => t.id === id);
        if (i >= 0) timers.splice(i, 1);
      },
      random: () => 0.5,
      onDispatch: (t, d) => events.push([t, d]),
    });
    const recv = (s: WsLike, pkt: unknown) => s.onmessage!({ data: JSON.stringify(pkt) });
    const fire = () => timers.splice(0, 1)[0]!.fn();
    return { gw, sockets, events, timers, recv, fire };
  }

  it('HELLO → IDENTIFY (Intents 0), Heartbeat im Takt, Dispatches weitergereicht', async () => {
    const t = setup();
    await t.gw.start();
    const s = t.sockets[0]!;
    expect(s.url).toBe('wss://gateway.discord.gg/?v=10&encoding=json');
    t.recv(s, { op: 10, d: { heartbeat_interval: 40_000 } });
    expect(s.sent[0]).toMatchObject({ op: 2, d: { token: 'TESTTOKEN', intents: 0 } });
    expect(t.timers[0]!.ms).toBe(20_000); // erster Heartbeat mit Zufallsversatz
    t.recv(s, { op: 0, t: 'READY', s: 1, d: { session_id: 'sess', resume_gateway_url: 'wss://resume.discord.gg', user: { id: APP } } });
    expect(t.gw.connected).toBe(true);
    t.fire();
    expect(s.sent[1]).toEqual({ op: 1, d: 1 });
    t.recv(s, { op: 11 });
    t.recv(s, { op: 0, t: 'INTERACTION_CREATE', s: 2, d: { id: 'x' } });
    expect(t.events.map((e) => e[0])).toEqual(['READY', 'INTERACTION_CREATE']);
  });

  it('fehlende Heartbeat-Antwort → neu verbinden und Sitzung fortsetzen (RESUME)', async () => {
    const t = setup();
    await t.gw.start();
    const s = t.sockets[0]!;
    t.recv(s, { op: 10, d: { heartbeat_interval: 40_000 } });
    t.recv(s, { op: 0, t: 'READY', s: 5, d: { session_id: 'sess', resume_gateway_url: 'wss://resume.discord.gg', user: { id: APP } } });
    t.fire(); // Heartbeat gesendet, keine Antwort
    t.fire(); // nächster Takt: keine Antwort → trennen
    expect(s.closed).toBe(4000);
    expect(t.gw.connected).toBe(false);
    t.fire(); // Wartezeit vor dem neuen Versuch
    await new Promise((r) => setTimeout(r, 0));
    const s2 = t.sockets[1]!;
    expect(s2.url).toBe('wss://resume.discord.gg/?v=10&encoding=json');
    t.recv(s2, { op: 10, d: { heartbeat_interval: 40_000 } });
    expect(s2.sent[0]).toEqual({ op: 6, d: { token: 'TESTTOKEN', session_id: 'sess', seq: 5 } });
  });

  it('ungültiger Token (Code 4004) → kein neuer Versuch; stop() trennt', async () => {
    const t = setup();
    await t.gw.start();
    t.sockets[0]!.onclose!({ code: 4004 });
    expect(t.timers).toHaveLength(0);
    const t2 = setup();
    await t2.gw.start();
    t2.gw.stop();
    expect(t2.sockets[0]!.closed).toBe(1000);
  });
});
