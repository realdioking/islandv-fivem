import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountState } from '../src/server/discord-bot/role-sync';

/** INVITEBUTTON 18.12.2026: Knopf „Einladungen abholen“ (Bot) und Ingame-Hinweis bei geschlossenen DMs */
const state = vi.hoisted(() => ({
  accounts: new Map<string, unknown>(),
  settings: { 'discord.syncLive': true, 'discord.syncSeconds': 60, 'discord.exemptAdminLevel': 6, 'discord.inviteDays': 3 },
  recorded: [] as [string, string, boolean][],
  failLoad: false,
}));
vi.mock('../src/server/discord-bot/sync-db', () => ({
  loadSyncSettings: async () => state.settings,
  loadSyncData: async () => {
    if (state.failLoad) throw new Error('DB weg');
    return { accounts: state.accounts, factions: [], ranks: [] };
  },
  recordInvite: async (_q: unknown, d: string, g: string, ok: boolean) => void state.recorded.push([d, g, ok]),
}));

const { createInviteHandler, INVITE_BUTTON_ID, inviteButtonMessage, inviteTargets, pickupText, PICKUP_COOLDOWN_MS } = await import('../src/server/discord-bot/invite-button');
const { inviteHintText, undeliveredInvites } = await import('../src/server/auth/discord-invite-hint');

const USER = '100000000000000001';
const MAIN = '200000000000000000';
const TEAM = '300000000000000000';
const FRAK = '400000000000000000';
const TARGETS = [
  { kind: 'team' as const, guildId: TEAM },
  { kind: 'faction' as const, guildId: FRAK },
];
const acc = (over: Partial<AccountState> = {}): AccountState => ({ accountId: 7, discordId: USER, adminLevel: 0, extraRoles: new Set(), factions: [], wasTeam: false, ...over });
const click = (over: Record<string, unknown> = {}) => ({ id: 'i1', token: 'tok', type: 3, application_id: 'app', guild_id: MAIN, data: { custom_id: INVITE_BUTTON_ID }, member: { user: { id: USER } }, ...over });

function fakeApi(opts: { members?: string[]; noChannel?: boolean; ackStatus?: number } = {}) {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const invites: string[] = [];
  return {
    calls,
    invites,
    api: {
      call: async (method: string, path: string, body?: unknown) => {
        calls.push({ method, path, body });
        return { status: method === 'POST' ? (opts.ackStatus ?? 204) : 200, body: null };
      },
      member: async (guildId: string) => ((opts.members ?? []).includes(guildId) ? { userId: USER, roles: [] } : null),
      inviteChannel: async (guildId: string) => (opts.noChannel ? null : `ch-${guildId}`),
      createInvite: async (channelId: string) => {
        invites.push(channelId);
        return `https://discord.gg/${channelId}`;
      },
    },
  };
}
const answerOf = (calls: { method: string; body?: unknown }[]) => String((calls.find((c) => c.method === 'PATCH')?.body as { content?: string } | undefined)?.content ?? '');

beforeEach(() => {
  state.accounts = new Map();
  state.recorded = [];
  state.failLoad = false;
});

describe('Wer bekommt welche Einladung', () => {
  it('Team → Team-Discord, Fraktion → Fraktions-Discord, beides → beide, nichts → keine', () => {
    expect(inviteTargets(acc({ adminLevel: 3 }), TARGETS, 6).map((t) => t.kind)).toEqual(['team']);
    expect(inviteTargets(acc({ factions: [{ id: 5, rank: 2 }] }), TARGETS, 6).map((t) => t.kind)).toEqual(['faction']);
    expect(inviteTargets(acc({ adminLevel: 3, factions: [{ id: 5, rank: 2 }] }), TARGETS, 6).map((t) => t.kind)).toEqual(['team', 'faction']);
    expect(inviteTargets(acc(), TARGETS, 6)).toEqual([]);
    expect(inviteTargets(undefined, TARGETS, 6)).toEqual([]);
  });
  it('Fraktionsverwaltung bzw. hoher Adminrang dürfen ohne Fraktion in den Fraktions-Discord (wie der Abgleich)', () => {
    expect(inviteTargets(acc({ adminLevel: 6 }), TARGETS, 6).map((t) => t.kind)).toEqual(['team', 'faction']);
    expect(inviteTargets(acc({ extraRoles: new Set(['frakver']) }), TARGETS, 6).map((t) => t.kind)).toEqual(['team', 'faction']);
  });
});

describe('Antworttext', () => {
  it('ohne Account, ohne Anspruch, mit Link, schon drin, Fehler', () => {
    expect(pickupText(false, [], 3)).toContain('kein IslandV-Account');
    expect(pickupText(true, [], 3)).toContain('weder im Team noch in einer Fraktion');
    const t = pickupText(true, [{ kind: 'team', state: 'link', link: 'https://discord.gg/x' }, { kind: 'faction', state: 'member' }], 3);
    expect(t).toContain('**Team-Discord:** https://discord.gg/x');
    expect(t).toContain('**Fraktions-Discord:** Du bist schon drin.');
    expect(t).toContain('3 Tage gültig');
    expect(pickupText(true, [{ kind: 'team', state: 'link', link: 'l' }], 30)).toContain('7 Tage gültig');
    expect(pickupText(true, [{ kind: 'faction', state: 'failed' }], 3)).toContain('konnte gerade nicht erstellt werden');
  });
});

describe('Klick auf „Einladungen abholen“', () => {
  it('fremde Knöpfe, andere Server und unvollständige Klicks werden ignoriert (keine Antwort)', async () => {
    const f = fakeApi();
    const h = createInviteHandler({ api: f.api, db: {} as never, mainGuildId: MAIN, targets: TARGETS });
    expect(await h(click({ data: { custom_id: 'islandv_rules_accept' } }) as never)).toBe('ignored');
    expect(await h(click({ guild_id: TEAM }) as never)).toBe('ignored');
    expect(await h(click({ member: { user: { id: 'abc' } } }) as never)).toBe('ignored');
    expect(await h(click({ token: undefined }) as never)).toBe('ignored');
    expect(f.calls).toEqual([]);
  });

  it('antwortet sofort privat und legt nur fehlende Einladungen an; abgeholte gelten als zugestellt', async () => {
    state.accounts.set(USER, acc({ adminLevel: 3, factions: [{ id: 5, rank: 1 }] }));
    const f = fakeApi({ members: [FRAK] });
    const h = createInviteHandler({ api: f.api, db: {} as never, mainGuildId: MAIN, targets: TARGETS });
    expect(await h(click() as never)).toBe('answered');
    expect(f.calls[0]).toEqual({ method: 'POST', path: '/interactions/i1/tok/callback', body: { type: 5, data: { flags: 64 } } });
    expect(f.invites).toEqual([`ch-${TEAM}`]);
    expect(state.recorded).toEqual([[USER, TEAM, true]]);
    const text = answerOf(f.calls);
    expect(text).toContain(`https://discord.gg/ch-${TEAM}`);
    expect(text).toContain('Fraktions-Discord:** Du bist schon drin.');
    expect(f.calls.find((c) => c.method === 'PATCH')?.path).toBe('/webhooks/app/tok/messages/@original');
  });

  it('höchstens einmal je Minute – danach wieder möglich', async () => {
    state.accounts.set(USER, acc({ adminLevel: 3 }));
    let t = 1_000_000;
    const f = fakeApi();
    const h = createInviteHandler({ api: f.api, db: {} as never, mainGuildId: MAIN, targets: TARGETS, now: () => t });
    expect(await h(click() as never)).toBe('answered');
    t += 10_000;
    expect(await h(click() as never)).toBe('cooldown');
    expect(f.invites).toHaveLength(1);
    t += PICKUP_COOLDOWN_MS;
    expect(await h(click() as never)).toBe('answered');
    expect(f.invites).toHaveLength(2);
  });

  it('ohne verknüpften Account und ohne Anspruch keine Einladung', async () => {
    const f = fakeApi();
    const h = createInviteHandler({ api: f.api, db: {} as never, mainGuildId: MAIN, targets: TARGETS });
    await h(click() as never);
    expect(answerOf(f.calls)).toContain('kein IslandV-Account');
    state.accounts.set(USER, acc());
    const g = fakeApi();
    await createInviteHandler({ api: g.api, db: {} as never, mainGuildId: MAIN, targets: TARGETS })(click() as never);
    expect(answerOf(g.calls)).toContain('weder im Team');
    expect(f.invites.length + g.invites.length).toBe(0);
  });

  it('kein Kanal für Einladungen → Hinweis statt Link, nichts vermerkt', async () => {
    state.accounts.set(USER, acc({ adminLevel: 3 }));
    const f = fakeApi({ noChannel: true });
    await createInviteHandler({ api: f.api, db: {} as never, mainGuildId: MAIN, targets: TARGETS })(click() as never);
    expect(answerOf(f.calls)).toContain('konnte gerade nicht erstellt werden');
    expect(state.recorded).toEqual([]);
  });

  it('Klick nicht bestätigt → nichts weiter; Spielstand nicht lesbar → Fehlertext und kein Warte-Minute', async () => {
    state.accounts.set(USER, acc({ adminLevel: 3 }));
    const f = fakeApi({ ackStatus: 500 });
    expect(await createInviteHandler({ api: f.api, db: {} as never, mainGuildId: MAIN, targets: TARGETS })(click() as never)).toBe('failed');
    expect(f.invites).toEqual([]);
    state.failLoad = true;
    const g = fakeApi();
    const h = createInviteHandler({ api: g.api, db: {} as never, mainGuildId: MAIN, targets: TARGETS });
    expect(await h(click() as never)).toBe('failed');
    expect(answerOf(g.calls)).toContain('nicht geklappt');
    state.failLoad = false;
    expect(await h(click() as never)).toBe('answered');
  });

  it('Knopf-Nachricht trägt die feste Kennung', () => {
    const m = inviteButtonMessage() as { components: { components: { custom_id: string; label: string }[] }[] };
    expect(m.components[0]!.components[0]).toMatchObject({ custom_id: INVITE_BUTTON_ID, label: 'Einladungen abholen' });
  });
});

describe('Ingame-Hinweis', () => {
  it('zählt nur nicht zugestellte, frische Einladungen des Accounts', async () => {
    const seen: unknown[][] = [];
    const q = { query: async (sql: string, p: unknown[]) => (seen.push([sql, p]), [{ n: 2 }]), execute: async () => ({ affectedRows: 0 }) };
    expect(await undeliveredInvites(7, q as never)).toBe(2);
    expect(String(seen[0]![0])).toContain('`delivered` = 0');
    expect(seen[0]![1]).toEqual([7, 7]);
  });
  it('Text für eine und mehrere Einladungen', () => {
    expect(inviteHintText(1)).toContain('eine Einladung');
    expect(inviteHintText(2)).toContain('2 Einladungen');
    expect(inviteHintText(1)).toContain('„Einladungen abholen“');
  });
});
