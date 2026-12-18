import { characterOf } from '../character/character';
import { db, type Queryable } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';

/**
 * INVITEBUTTON 18.12.2026: Ingame-Hinweis, wenn der Discord-Bot eine Einladung in den Team- oder Fraktions-Discord nicht
 * per DM zustellen konnte (DMs geschlossen, `discord_invite.delivered = 0`, höchstens 7 Tage alt). Der Spieler holt sie
 * dann im Haupt-Discord über den Knopf „Einladungen abholen“ ab (discord-bot/invite-button.ts); danach gilt sie als
 * zugestellt und der Hinweis kommt nicht mehr. Ohne Tabelle (V118 fehlt) bleibt es still.
 */
const log = createLogger('discord-invite');
const HINT_MAX_DAYS = 7;

/** Anzahl nicht zugestellter, noch frischer Einladungen für diesen Account */
export async function undeliveredInvites(accountId: number, q: Queryable = db()): Promise<number> {
  const [row] = await q.query<{ n: number }>(
    'SELECT COUNT(*) AS `n` FROM `discord_invite` i JOIN `account` a ON CAST(a.`discordID` AS CHAR) = i.`discord_id` ' +
      'WHERE a.`id` = ? AND a.`discordID` > 0 AND i.`delivered` = 0 AND i.`sent_at` > NOW() - INTERVAL ? DAY',
    [accountId, HINT_MAX_DAYS],
  );
  return Number(row?.n ?? 0);
}

export function inviteHintText(n: number): string {
  const what = n === 1 ? 'eine Einladung in den IslandV-Team- oder Fraktions-Discord' : `${n} Einladungen in den IslandV-Team- und Fraktions-Discord`;
  return `Du hast ${what}, aber deine Discord-DMs sind geschlossen. Hol sie im IslandV-Discord über den Knopf „Einladungen abholen“ ab.`;
}

export function registerDiscordInviteHint(): void {
  hooks.characterSpawned.add('discord-invite-hint', (p) => {
    const c = characterOf(p);
    if (!c) return;
    void undeliveredInvites(c.accountId)
      .then((n) => {
        if (n > 0) notify(p, 'blue', 'Discord-Einladung', inviteHintText(n), 20);
      })
      .catch((e: unknown) => log.debug(`Einladungs-Hinweis übersprungen: ${(e as Error).message}`));
  });
}
