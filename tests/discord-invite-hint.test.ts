import { describe, expect, it } from 'vitest';
import { inviteHintText, openInvites } from '../src/server/auth/discord-invite-hint';
import { inviteDue, UNDELIVERED_RETRY_MS } from '../src/server/discord-bot/sync-db';

/** INVITEHINT 18.12.2026: Ingame-Hinweis „DMs zulassen“ bei nicht zugestellter Einladung, Wiederholung nach 1 Std. */
const GUILDS = { team: '300000000000000000', faction: '400000000000000000' };
const fakeDb = (guildIds: string[]) => {
  const seen: { sql: string; params: unknown[] }[] = [];
  return { seen, q: { query: async (sql: string, params: unknown[]) => (seen.push({ sql, params }), guildIds.map((g) => ({ guild_id: g }))), execute: async () => ({ affectedRows: 0 }) } };
};

describe('Offene Einladungen', () => {
  it('nur nicht zugestellte und frische Einladungen des Accounts', async () => {
    const d = fakeDb([GUILDS.team]);
    expect(await openInvites(7, GUILDS, d.q as never)).toEqual(['team']);
    expect(d.seen[0]!.sql).toContain('`delivered` = 0');
    expect(d.seen[0]!.sql).toContain('INTERVAL ? DAY');
    expect(d.seen[0]!.params).toEqual([7, 7]);
  });
  it('Team und Fraktion; fremde oder nicht konfigurierte Discords zählen nicht', async () => {
    expect(await openInvites(7, GUILDS, fakeDb([GUILDS.faction, GUILDS.team, '999999999999999999']).q as never)).toEqual(['team', 'faction']);
    expect(await openInvites(7, { team: null, faction: GUILDS.faction }, fakeDb([GUILDS.team]).q as never)).toEqual([]);
    expect(await openInvites(7, GUILDS, fakeDb([]).q as never)).toEqual([]);
  });
  it('Hinweistext nennt den Discord und dass DMs zugelassen werden müssen', () => {
    expect(inviteHintText(['team'])).toContain('den Team-Discord');
    expect(inviteHintText(['faction'])).toContain('den Fraktions-Discord');
    expect(inviteHintText(['team', 'faction'])).toContain('den Team- und den Fraktions-Discord');
    expect(inviteHintText(['team'])).toContain('Direktnachrichten');
  });
});

describe('Wann lädt der Bot erneut ein', () => {
  const now = 10 * 86_400_000;
  it('noch nie eingeladen → sofort', () => expect(inviteDue(undefined, 3, now)).toBe(true));
  it('DM kam an → erst nach inviteDays', () => {
    expect(inviteDue({ at: now - 2 * 86_400_000, delivered: true }, 3, now)).toBe(false);
    expect(inviteDue({ at: now - 3 * 86_400_000, delivered: true }, 3, now)).toBe(true);
  });
  it('DM kam nicht an → nach einer Stunde erneut', () => {
    expect(inviteDue({ at: now - UNDELIVERED_RETRY_MS + 1000, delivered: false }, 3, now)).toBe(false);
    expect(inviteDue({ at: now - UNDELIVERED_RETRY_MS, delivered: false }, 3, now)).toBe(true);
  });
});
