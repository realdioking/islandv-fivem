import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Database } from '../core/db';
import { createLogger, setLogColors } from '../core/logger';
import { applyTimezone } from '../core/timezone';
import { createGateway, createRulesHandler, dbRulesStore, loadRulesConfig, postRulebook, postRulesButton, rulesConfigured, rulesLink, type Interaction } from '../auth/discord-bot-core';
import { discordCheckConfigured, loadDiscordAuthConfig } from '../auth/discord-guild';
import { readCfg } from './cfg';
import { DiscordApi } from './discord-api';
import { createInviteHandler, inviteButtonMessage } from './invite-button';
import { DiscordSync, type SyncGuild } from './sync-runner';

/**
 * Eigenständiger IslandV-Discord-Bot (Betreiber 17.12.2026: „Der Button soll immer funktionieren … die gesamte
 * Bot-Funktion nur über den VPS, weil dieser dauerhaft läuft“). Läuft als systemd-Dienst `islandv-discord-bot`
 * unabhängig vom Spielserver – Neustarts in txAdmin unterbrechen den Regelwerk-Button nicht mehr.
 *
 *   node dist/discord-bot.js               Dienst: Gateway-Verbindung, Klicks auf „Akzeptieren“ → Regelwerk-Rolle
 *   node dist/discord-bot.js post-button   Button-Nachricht (letzter Regelwerk-Abschnitt + Button) posten, dann beenden
 *   node dist/discord-bot.js post-rules    komplettes Regelwerk (auth/rules-text.ts) posten, letzter Abschnitt mit Button
 *   node dist/discord-bot.js post-invite-button   Knopf „Einladungen abholen“ posten (INVITEBUTTON 18.12.2026) in
 *                                          islandv_discord_invite_channel, sonst in den Regelwerk-Channel
 *
 * Konfiguration: dieselben Convars wie der Spielserver, gelesen aus der cfg (Standard `server.cfg` im Arbeitsordner,
 * also ~/fivem/data/server.cfg samt `exec secrets.cfg`; anderer Pfad über die Umgebungsvariable ISLANDV_CFG):
 *   islandv_discord_bot_token, islandv_discord_guild_id, islandv_discord_rules_channel/_message/_role,
 *   islandv_mysql (für den Vermerk in discord_rules_accepted und den Rollen-Abgleich), islandv_timezone,
 *   islandv_discord_team_guild, islandv_discord_fraction_guild (DISCORDSYNC: Team- und Fraktions-Discord).
 *
 * DISCORDSYNC 17.12.2026: Rollen-Abgleich Spiel → Discord (sync-runner.ts) – braucht islandv_mysql und den
 * Server-Members-Intent der Anwendung (Developer Portal → Bot → „Server Members Intent“).
 * Exit-Code 78 = Konfigurationsfehler (Token ungültig, IDs fehlen) – systemd startet dann nicht endlos neu.
 */
const CONFIG_ERROR = 78;
/** Gateway-Intent GUILD_MEMBERS (Beitritte → sofortiger Abgleich); in der Anwendung freigeschaltet */
const GUILD_MEMBERS_INTENT = 1 << 1;
/** Team- und Fraktions-Discord (Standard, per Convar änderbar); leer = nicht abgleichen */
const DISCORD_GUILD_DEFAULTS = { team: '1427314189302763622', faction: '1427318423741796422' } as const;
setLogColors(false); // systemd-Journal: keine FiveM-Farbcodes
const log = createLogger('discord-bot');

function fail(msg: string): never {
  log.error(msg);
  process.exit(CONFIG_ERROR);
}

const command = process.argv[2];
const COMMANDS = ['post-button', 'post-rules', 'post-invite-button'];
if (command !== undefined && !COMMANDS.includes(command)) fail(`Unbekannter Befehl „${command}“ – erlaubt: (ohne), ${COMMANDS.join(', ')}`);

const cfgPath = resolve(process.env.ISLANDV_CFG || 'server.cfg');
const { vars, missing } = readCfg(cfgPath, (p) => readFileSync(p, 'utf8'));
if (missing.includes(cfgPath)) fail(`Konfiguration nicht gefunden: ${cfgPath} (Arbeitsordner ~/fivem/data oder ISLANDV_CFG setzen)`);
for (const m of missing) log.warn(`cfg per exec eingebunden, aber nicht lesbar: ${m}`);
const get = (name: string, fallback: string): string => vars.get(name) ?? fallback;

applyTimezone(get);
const auth = loadDiscordAuthConfig(get);
const rules = loadRulesConfig(get);
if (!discordCheckConfigured(auth)) fail('islandv_discord_bot_token oder islandv_discord_guild_id fehlt/ungültig');
if (!rulesConfigured(rules)) fail('islandv_discord_rules_channel/_message/_role ungültig');

async function postButton(): Promise<never> {
  const r = await postRulesButton(auth, rules).catch((e: unknown) => ({ ok: false as const, detail: (e as Error)?.message ?? 'Netzwerkfehler' }));
  if (r.ok) {
    log.info(`Regelwerk-Button gepostet: ${rulesLink(auth.guildId, { ...rules, messageId: r.messageId })}`);
    process.exit(0);
  }
  log.error(`Regelwerk-Button nicht gepostet: ${r.detail}`);
  process.exit(1);
}

async function postRules(): Promise<never> {
  const r = await postRulebook(auth, rules).catch((e: unknown) => ({ ok: false as const, detail: (e as Error)?.message ?? 'Netzwerkfehler', messageIds: [] as string[] }));
  for (const id of r.messageIds) log.info(`Regelwerk-Nachricht gepostet: ${id}`);
  if (r.ok) {
    log.info(`Regelwerk komplett gepostet (${r.messageIds.length} Nachrichten). Link-Ziel für islandv_discord_rules_message: ${r.messageIds[0]}`);
    process.exit(0);
  }
  log.error(`Regelwerk nicht vollständig gepostet: ${r.detail}`);
  process.exit(1);
}

async function postInviteButton(): Promise<never> {
  const channelId = get('islandv_discord_invite_channel', rules.channelId).trim();
  if (!/^\d{17,20}$/.test(channelId)) fail('islandv_discord_invite_channel ungültig');
  const r = await new DiscordApi(auth.botToken).call<{ id?: string }>('POST', `/channels/${channelId}/messages`, inviteButtonMessage()).catch((e: unknown) => ({ status: 0, body: { message: (e as Error)?.message } }));
  if (r.status >= 200 && r.status < 300) {
    log.info(`Knopf „Einladungen abholen“ gepostet: https://discord.com/channels/${auth.guildId}/${channelId}/${String((r.body as { id?: unknown } | null)?.id ?? '')}`);
    process.exit(0);
  }
  log.error(`Knopf „Einladungen abholen“ nicht gepostet: HTTP ${r.status}`);
  process.exit(1);
}

/** Team-/Fraktions-Discord aus den Convars (leer/ungültig = nicht verwaltet) */
function extraGuilds(warn: boolean): SyncGuild[] {
  const out: SyncGuild[] = [];
  for (const [kind, name] of [['team', 'islandv_discord_team_guild'], ['faction', 'islandv_discord_fraction_guild']] as const) {
    const id = get(name, DISCORD_GUILD_DEFAULTS[kind]).trim();
    if (/^\d{17,20}$/.test(id)) out.push({ kind, guildId: id });
    else if (warn) log.warn(`${name} nicht gesetzt – ${kind === 'team' ? 'Team' : 'Fraktions'}-Discord wird nicht abgeglichen`);
  }
  return out;
}

function run(): void {
  if (typeof (globalThis as { WebSocket?: unknown }).WebSocket !== 'function') {
    fail(`Kein WebSocket in Node ${process.version} – Node 22 oder neuer nötig`);
  }
  const url = get('islandv_mysql', '').trim();
  const database = url ? Database.connect(url, 'bot') : null;
  if (!database) log.warn('islandv_mysql nicht gesetzt – Annahmen werden nur als Rolle vermerkt, nicht in discord_rules_accepted');
  const handle = createRulesHandler(auth, rules, { store: database ? dbRulesStore(() => database) : undefined });

  const extra = extraGuilds(true);
  const syncGuilds: SyncGuild[] = [{ kind: 'main', guildId: auth.guildId }, ...extra];
  const api = new DiscordApi(auth.botToken);
  const sync = database ? new DiscordSync(api, database, syncGuilds) : null;
  const pickup = database
    ? createInviteHandler({ api, db: database, mainGuildId: auth.guildId, targets: extra.map((g) => ({ kind: g.kind as 'team' | 'faction', guildId: g.guildId })) })
    : null;
  if (!sync) log.warn('Rollen-Abgleich aus: islandv_mysql fehlt');

  let stopping = false;
  const shutdown = (code: number) => {
    if (stopping) return;
    stopping = true;
    sync?.stop();
    gateway.stop();
    void (database?.close() ?? Promise.resolve())
      .catch(() => undefined)
      .finally(() => process.exit(code));
  };
  const gateway = createGateway(auth.botToken, {
    onDispatch(type, data) {
      if (type === 'READY') log.info('Discord-Gateway verbunden – Regelwerk-Button aktiv');
      if (type === 'GUILD_MEMBER_ADD') sync?.memberJoined(String((data as { guild_id?: unknown } | null)?.guild_id ?? ''));
      if (type === 'RESUMED') log.info('Discord-Gateway: Sitzung fortgesetzt');
      if (type === 'INTERACTION_CREATE') {
        void handle(data as Interaction).catch((e: unknown) => log.error('Regelwerk-Klick fehlgeschlagen', e));
        void pickup?.(data as Interaction).catch((e: unknown) => log.error('Einladungen-Klick fehlgeschlagen', e));
      }
    },
    intents: GUILD_MEMBERS_INTENT,
    onFatal: () => shutdown(CONFIG_ERROR),
  });
  process.on('SIGTERM', () => shutdown(0));
  process.on('SIGINT', () => shutdown(0));
  log.info('IslandV-Discord-Bot startet');
  void gateway.start();
  sync?.start();
}

if (command === 'post-button') void postButton();
else if (command === 'post-rules') void postRules();
else if (command === 'post-invite-button') void postInviteButton();
else run();
