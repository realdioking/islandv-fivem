import { characterOf } from '../character/character';
import { db, type Queryable } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { discordExtraGuild } from './discord-guild';

/**
 * INVITEHINT 18.12.2026 (Betreiber: „der spieler soll ingame einfach nur als notify erhalten das er eine offene einladung
 * für Team oder Fraktion hat und er DMs zulassen muss“): Konnte der Discord-Bot eine Einladung in den Team- oder
 * Fraktions-Discord nicht per DM zustellen (`discord_invite.delivered = 0`, höchstens 7 Tage alt), bekommt der Spieler
 * beim Spawn einen Hinweis. Der Bot versucht nicht zugestellte Einladungen nach einer Stunde erneut
 * (discord-bot/sync-db.ts `inviteDue`); kommt die DM an, verschwindet der Hinweis. Ohne Tabelle (V118) bleibt es still.
 */
const log = createLogger('discord-invite');
const HINT_MAX_DAYS = 7;

export type InviteKind = 'team' | 'faction';

/** Offene (nicht zugestellte, frische) Einladungen des Accounts, nach Discord */
export async function openInvites(accountId: number, guilds: { team: string | null; faction: string | null }, q: Queryable = db()): Promise<InviteKind[]> {
  const rows = await q.query<{ guild_id: string }>(
    'SELECT i.`guild_id` FROM `discord_invite` i JOIN `account` a ON CAST(a.`discordID` AS CHAR) = i.`discord_id` ' +
      'WHERE a.`id` = ? AND a.`discordID` > 0 AND i.`delivered` = 0 AND i.`sent_at` > NOW() - INTERVAL ? DAY',
    [accountId, HINT_MAX_DAYS],
  );
  const ids = new Set(rows.map((r) => String(r.guild_id)));
  return (['team', 'faction'] as const).filter((k) => guilds[k] !== null && ids.has(guilds[k]!));
}

export function inviteHintText(kinds: readonly InviteKind[]): string {
  const what = kinds.length === 2 ? 'den Team- und den Fraktions-Discord' : kinds[0] === 'team' ? 'den Team-Discord' : 'den Fraktions-Discord';
  return `Du hast eine offene Einladung für ${what}, aber der Bot kann dir keine Privatnachricht schicken. Erlaube in Discord Direktnachrichten von Server-Mitgliedern (IslandV-Server → Privatsphäre-Einstellungen) – die Einladung kommt dann innerhalb einer Stunde.`;
}

export function registerDiscordInviteHint(): void {
  const guilds = { team: discordExtraGuild('team'), faction: discordExtraGuild('faction') };
  hooks.characterSpawned.add('discord-invite-hint', (p) => {
    const c = characterOf(p);
    if (!c) return;
    void openInvites(c.accountId, guilds)
      .then((kinds) => {
        if (kinds.length) notify(p, 'blue', 'Discord-Einladung', inviteHintText(kinds), 20);
      })
      .catch((e: unknown) => log.debug(`Einladungs-Hinweis übersprungen: ${(e as Error).message}`));
  });
}
