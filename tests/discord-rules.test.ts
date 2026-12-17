import { describe, expect, it } from 'vitest';
import { createRulesSync, emojiMatches, emojiPath, loadRulesConfig, RULES_DEFAULTS, rulesConfigured, type RulesStore } from '../src/server/auth/discord-rules';
import { discordRoles } from '../src/server/auth/discord-guild';

/** RULESROLE 17.12.2026: Regelwerk-Reaktion im Discord → Regelwerk-Rolle (nur REST, nachgebildet) */
const AUTH = { botToken: 'TESTTOKEN', guildId: '987654321098765432', invite: '' };
const RULES = { ...RULES_DEFAULTS, emoji: '' };
const U = (n: number) => String(100000000000000000n + BigInt(n));

const res = (status: number, body: unknown) => ({ status, json: async () => body }) as unknown as Response;

function memStore(initial: string[] = []): RulesStore & { set: Set<string> } {
  const set = new Set(initial);
  return { set, load: async () => new Set(set), add: async (id) => void set.add(id) };
}

function fakeDiscord(users: { id: string; bot?: boolean }[], opts: { put?: (id: string) => Response; emojis?: { id: string | null; name: string }[] } = {}) {
  const calls: { method: string; url: string; auth: string }[] = [];
  const fetch = (async (url: string, init: { method: string; headers: Record<string, string> }) => {
    calls.push({ method: init.method, url, auth: init.headers.Authorization! });
    const path = url.replace('https://discord.com/api/v10', '');
    if (init.method === 'PUT') return opts.put ? opts.put(path.split('/')[4]!) : res(204, null);
    if (path.includes('/reactions/')) {
      const after = BigInt(new URL(url).searchParams.get('after') ?? '0');
      const page = users.filter((u) => BigInt(u.id) > after).slice(0, 100);
      return res(200, page);
    }
    return res(200, { id: RULES.messageId, reactions: (opts.emojis ?? [{ id: null, name: '✅' }]).map((emoji) => ({ emoji, count: 1 })) });
  }) as unknown as typeof globalThis.fetch;
  return { calls, fetch };
}

describe('Regelwerk-Rolle: Konfiguration', () => {
  it('Standard sind die IDs des IslandV-Discords; Convars überschreiben', () => {
    const c = loadRulesConfig((_n, fb) => fb);
    expect(c).toEqual({ channelId: '892457691287527494', messageId: '1456737836740116512', roleId: '1456731947564007458', emoji: '' });
    expect(rulesConfigured(c)).toBe(true);
    expect(rulesConfigured({ ...c, roleId: 'abc' })).toBe(false);
  });
  it('Emoji-Pfad und Auswahl', () => {
    expect(emojiPath({ id: null, name: '✅' })).toBe(encodeURIComponent('✅'));
    expect(emojiPath({ id: '123456789012345678', name: 'ok' })).toBe(encodeURIComponent('ok:123456789012345678'));
    expect(emojiMatches({ id: null, name: '✅' }, '')).toBe(true);
    expect(emojiMatches({ id: null, name: '❌' }, '✅')).toBe(false);
    expect(emojiMatches({ id: '123456789012345678', name: 'ok' }, '<:ok:123456789012345678>')).toBe(true);
  });
  it('Rollen aus der Member-Antwort', () => {
    expect(discordRoles({ roles: ['1456731947564007458', 'x', 5] })).toEqual(['1456731947564007458']);
    expect(discordRoles(null)).toEqual([]);
  });
});

describe('Regelwerk-Rolle: Abgleich', () => {
  it('liest alle Seiten, vergibt die Rolle an neue Nutzer (ohne Bots), merkt sie und fragt sie nicht erneut an', async () => {
    const users = Array.from({ length: 150 }, (_, i) => ({ id: U(i + 1), bot: i === 0 }));
    const d = fakeDiscord(users);
    const store = memStore([U(2)]);
    const s = createRulesSync(AUTH, RULES, { fetch: d.fetch, store });
    const r = await s.run();
    expect(r).toMatchObject({ ok: true, reacted: 149 });
    expect(r.granted).toHaveLength(148); // 150 − Bot − bereits vermerkt
    expect(d.calls.filter((c) => c.method === 'GET' && c.url.includes('/reactions/'))).toHaveLength(2);
    const put = d.calls.find((c) => c.method === 'PUT')!;
    expect(put.url).toBe(`https://discord.com/api/v10/guilds/${AUTH.guildId}/members/${U(3)}/roles/${RULES.roleId}`);
    expect(put.auth).toBe('Bot TESTTOKEN');
    expect(store.set.size).toBe(149);
    d.calls.length = 0;
    expect((await s.run()).granted).toEqual([]);
    expect(d.calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });

  it('nur die eingestellte Reaktion zählt', async () => {
    const d = fakeDiscord([{ id: U(1) }], { emojis: [{ id: null, name: '❌' }] });
    const s = createRulesSync(AUTH, { ...RULES, emoji: '✅' }, { fetch: d.fetch, store: memStore() });
    expect(await s.run()).toMatchObject({ ok: true, reacted: 0, granted: [] });
  });

  it('Ratenlimit/fehlende Rechte brechen die Runde ab (Rest später); Nutzer hat Server verlassen → übersprungen', async () => {
    const limited = fakeDiscord([{ id: U(1) }, { id: U(2) }], { put: (id) => (id === U(2) ? res(429, { retry_after: 2 }) : res(204, null)) });
    const r1 = await createRulesSync(AUTH, RULES, { fetch: limited.fetch, store: memStore() }).run();
    expect(r1).toMatchObject({ ok: false, granted: [U(1)] });
    expect(r1.detail).toContain('Ratenlimit');
    const denied = fakeDiscord([{ id: U(1) }], { put: () => res(403, {}) });
    expect((await createRulesSync(AUTH, RULES, { fetch: denied.fetch, store: memStore() }).run()).detail).toContain('Rollen verwalten');
    const left = fakeDiscord([{ id: U(1) }, { id: U(2) }], { put: (id) => (id === U(1) ? res(404, { code: 10007 }) : res(204, null)) });
    const store = memStore();
    expect((await createRulesSync(AUTH, RULES, { fetch: left.fetch, store }).run()).granted).toEqual([U(2)]);
    expect(store.set.has(U(1))).toBe(false);
  });

  it('ohne Bot-Konfiguration nichts; Token nie in der Fehlermeldung', async () => {
    const d = fakeDiscord([{ id: U(1) }]);
    expect((await createRulesSync({ ...AUTH, botToken: '' }, RULES, { fetch: d.fetch, store: memStore() }).run()).detail).toBe('nicht eingerichtet');
    expect(d.calls).toHaveLength(0);
    const broken = createRulesSync(AUTH, RULES, { fetch: (async () => res(401, {})) as unknown as typeof fetch, store: memStore() });
    const r = await broken.run();
    expect(r.detail).toContain('401');
    expect(r.detail).not.toContain('TESTTOKEN');
  });

  it('Account-Erstellung: gerade vergebene Rolle zählt 5 Minuten, ältere Annahmen nicht (Team hat sie weggenommen)', async () => {
    let t = 1_000_000;
    const d = fakeDiscord([{ id: U(1) }]);
    const s = createRulesSync(AUTH, RULES, { fetch: d.fetch, store: memStore([U(9)]), now: () => t });
    expect(await s.grantedRecently(U(1))).toBe(true); // Sofort-Runde vergibt
    expect(await s.grantedRecently(U(9))).toBe(false); // schon früher vermerkt, Rolle fehlt jetzt
    t += 5 * 60_000;
    expect(await s.grantedRecently(U(1))).toBe(false);
    // Sofort-Runden gedrosselt: die letzte Runde lief gerade → innerhalb von 10 s keine weitere Anfrage
    const before = d.calls.length;
    await s.grantedRecently(U(2));
    expect(d.calls.length).toBe(before);
    t += 10_000;
    await s.grantedRecently(U(3));
    expect(d.calls.length).toBeGreaterThan(before);
  });
});
