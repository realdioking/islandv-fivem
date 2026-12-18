import type { Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import type { Interaction } from '../auth/discord-bot-core';
import { entitled, type AccountState, type GuildKind } from './role-sync';
import { loadSyncData, loadSyncSettings, recordInvite } from './sync-db';

/**
 * INVITEBUTTON 18.12.2026 (Betreiber: „wie können wir das anders lösen wenn jemand keine DMs erhält?“): Knopf
 * „Einladungen abholen“ im Haupt-Discord. Wer klickt, bekommt eine nur für ihn sichtbare Antwort mit persönlichen
 * Einmal-Einladungen für Team- und/oder Fraktions-Discord – nur, wenn er laut Spiel dorthin gehört (gleiche Regel wie
 * der Rollen-Abgleich, role-sync.ts `entitled`) und noch nicht drin ist. Ergänzt die DM-Einladungen des Abgleichs
 * (sync-runner.ts), die bei geschlossenen DMs nicht ankommen; abgeholte Einladungen gelten als zugestellt
 * (`discord_invite.delivered = 1`), damit der Ingame-Hinweis (auth/discord-invite-hint.ts) verschwindet.
 *
 * Ablauf je Klick wie beim Regelwerk-Knopf: sofort „Antwort folgt, nur für dich“ (Discord verlangt eine Antwort in 3 s),
 * dann Spielstand lesen, Einladungen anlegen, Ergebnis in die Antwort schreiben. Ein Nutzer kann höchstens einmal je
 * Minute abholen (sonst ließen sich beliebig viele Einladungen erzeugen).
 */
const log = createLogger('discord-invite');
export const INVITE_BUTTON_ID = 'islandv_invite_pickup';
const INTERACTION_COMPONENT = 3;
const DEFERRED_MESSAGE = 5;
const EPHEMERAL = 64;
const SNOWFLAKE = /^\d{17,20}$/;
export const PICKUP_COOLDOWN_MS = 60_000;

/** Was der Knopf braucht (DiscordApi erfüllt das; Tests ersetzen es) */
export interface InviteApi {
  call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }>;
  member(guildId: string, userId: string): Promise<unknown | null>;
  inviteChannel(guildId: string): Promise<string | null>;
  createInvite(channelId: string, maxAgeS: number, reason: string): Promise<string>;
}

export interface InviteTarget {
  kind: Exclude<GuildKind, 'main'>;
  guildId: string;
}

const LABEL: Record<InviteTarget['kind'], string> = { team: 'Team-Discord', faction: 'Fraktions-Discord' };

/** Wohin darf/soll der Account eingeladen werden? (reine Regel, ohne Discord) */
export function inviteTargets(a: AccountState | undefined, targets: readonly InviteTarget[], exemptAdminLevel: number): InviteTarget[] {
  if (!a) return [];
  return targets.filter((t) => entitled(t.kind, a, { exemptAdminLevel }) !== 'none');
}

export type PickupLine = { kind: InviteTarget['kind']; state: 'link'; link: string } | { kind: InviteTarget['kind']; state: 'member' | 'failed' };

/** Antworttext an den Klickenden */
export function pickupText(linked: boolean, lines: readonly PickupLine[], inviteDays: number): string {
  if (!linked) return 'Mit deinem Discord ist noch kein IslandV-Account verknüpft. Verbinde dich einmal mit dem Spielserver – danach kannst du hier deine Einladungen abholen.';
  if (lines.length === 0) return 'Du bist im Spiel gerade weder im Team noch in einer Fraktion – es gibt keine Einladung für dich. Sobald sich das ändert, kannst du sie hier abholen.';
  const days = Math.min(Math.max(1, inviteDays), 7);
  const out = lines.map((l) =>
    l.state === 'link'
      ? `**${LABEL[l.kind]}:** ${l.link}`
      : l.state === 'member'
        ? `**${LABEL[l.kind]}:** Du bist schon drin.`
        : `**${LABEL[l.kind]}:** Einladung konnte gerade nicht erstellt werden – bitte gleich noch einmal versuchen oder ein Teammitglied fragen.`,
  );
  if (lines.some((l) => l.state === 'link')) out.push(`Jeder Link ist einmal nutzbar und ${days} Tag${days === 1 ? '' : 'e'} gültig. Deine Rollen bekommst du nach dem Beitritt automatisch.`);
  return out.join('\n');
}

export interface InviteHandlerOptions {
  api: InviteApi;
  db: Queryable;
  mainGuildId: string;
  targets: readonly InviteTarget[];
  now?: () => number;
}

export type PickupResult = 'ignored' | 'cooldown' | 'answered' | 'failed';

export function createInviteHandler(o: InviteHandlerOptions): (i: Interaction) => Promise<PickupResult> {
  const now = o.now ?? Date.now;
  const lastPickup = new Map<string, number>();

  return async (i) => {
    const userId = String(i.member?.user?.id ?? '');
    if (
      i.type !== INTERACTION_COMPONENT ||
      i.data?.custom_id !== INVITE_BUTTON_ID ||
      String(i.guild_id ?? '') !== o.mainGuildId ||
      !SNOWFLAKE.test(userId) ||
      typeof i.id !== 'string' ||
      typeof i.token !== 'string' ||
      typeof i.application_id !== 'string'
    ) {
      return 'ignored';
    }
    const ack = await o.api.call('POST', `/interactions/${i.id}/${i.token}/callback`, { type: DEFERRED_MESSAGE, data: { flags: EPHEMERAL } }).catch(() => null);
    if (!ack || ack.status >= 300) {
      log.warn(`Einladungen abholen: Klick nicht bestätigt (HTTP ${ack?.status ?? 'Netzwerk'})`);
      return 'failed';
    }
    const answer = async (content: string) => {
      const r = await o.api.call('PATCH', `/webhooks/${i.application_id as string}/${i.token as string}/messages/@original`, { content, allowed_mentions: { parse: [] } }).catch(() => null);
      if (!r || r.status >= 300) log.warn(`Einladungen abholen: Antwort nicht gesendet (HTTP ${r?.status ?? 'Netzwerk'})`);
    };

    const t = now();
    const last = lastPickup.get(userId);
    if (last !== undefined && t - last < PICKUP_COOLDOWN_MS) {
      await answer('Du hast gerade erst Einladungen abgeholt – bitte warte eine Minute.');
      return 'cooldown';
    }
    lastPickup.set(userId, t);
    for (const [id, ts] of lastPickup) if (t - ts >= PICKUP_COOLDOWN_MS) lastPickup.delete(id);

    try {
      const [settings, data] = await Promise.all([loadSyncSettings(o.db), loadSyncData(o.db)]);
      const account = data.accounts.get(userId);
      const lines: PickupLine[] = [];
      const maxAge = Math.min(Math.max(1, settings['discord.inviteDays']), 7) * 86_400;
      for (const target of inviteTargets(account, o.targets, settings['discord.exemptAdminLevel'])) {
        try {
          if (await o.api.member(target.guildId, userId)) {
            lines.push({ kind: target.kind, state: 'member' });
            continue;
          }
          const channelId = await o.api.inviteChannel(target.guildId);
          if (!channelId) throw new Error('kein Textkanal für Einladungen');
          const link = await o.api.createInvite(channelId, maxAge, `IslandV: Einladung abgeholt (Account ${account!.accountId})`);
          await recordInvite(o.db, userId, target.guildId, true).catch((e: unknown) => log.warn(`Abgeholte Einladung nicht vermerkt: ${(e as Error).message}`));
          lines.push({ kind: target.kind, state: 'link', link });
          log.info(`${target.kind}: Einladung von Account ${account!.accountId} über den Knopf abgeholt`);
        } catch (e) {
          lines.push({ kind: target.kind, state: 'failed' });
          log.warn(`${target.kind}: Einladung für Discord-Nutzer ${userId} nicht erstellt: ${(e as Error).message}`);
        }
      }
      await answer(pickupText(Boolean(account), lines, settings['discord.inviteDays']));
      return 'answered';
    } catch (e) {
      log.error('Einladungen abholen: Spielstand nicht geladen', e);
      lastPickup.delete(userId);
      await answer('Das hat gerade nicht geklappt – bitte versuche es gleich noch einmal.');
      return 'failed';
    }
  };
}

/** Nachricht mit dem Knopf (einmalig posten: node dist/discord-bot.js post-invite-button) */
export function inviteButtonMessage(): Record<string, unknown> {
  return {
    embeds: [
      {
        title: 'Einladungen für Team- und Fraktions-Discord',
        description:
          'Du bist im Spiel im Team oder in einer Fraktion, hast aber keine Einladung per Privatnachricht bekommen (zum Beispiel, weil deine DMs geschlossen sind)?\n\n' +
          'Klicke auf **„Einladungen abholen“**. Du bekommst deine persönlichen Links in einer Antwort, die nur du siehst.',
        color: 0x4f99c3,
        footer: { text: 'IslandV Roleplay • Einladungen gelten nur für dich und sind einmal nutzbar' },
      },
    ],
    components: [{ type: 1, components: [{ type: 2, style: 1, label: 'Einladungen abholen', emoji: { name: '📨' }, custom_id: INVITE_BUTTON_ID }] }],
    allowed_mentions: { parse: [] },
  };
}
