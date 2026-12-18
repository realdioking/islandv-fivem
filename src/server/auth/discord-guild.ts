import { createLogger } from '../core/logger';

/**
 * Discord-Pflicht (Betreiberentscheidung 13.12.2026, „First-Connect + Discord“): Prüfung, ob ein Discord-Nutzer
 * Mitglied des IslandV-Discord-Servers ist – per Bot über die Discord-REST-API
 * (GET /guilds/{guild}/members/{user}, Header `Authorization: Bot <token>`).
 *
 * Konfiguration (Convars):
 *   islandv_discord_bot_token  – Bot-Token, NUR in secrets.cfg. Wird nie geloggt und verlässt dieses Modul nur im
 *                                Authorization-Header der Anfrage an discord.com.
 *   islandv_discord_guild_id   – ID des IslandV-Discord-Servers (Snowflake)
 *   islandv_discord_invite     – optional: Einladungslink für die Abweisungsmeldung
 *
 * Ergebnis „Mitglied“/„kein Mitglied“ wird kurz zwischengespeichert (Reconnect-Schleifen, Doppelklick); Fehler nicht.
 * Gleichzeitige Anfragen für denselben Nutzer teilen sich einen Request. Zeitlimit per AbortController.
 */
const log = createLogger('auth:discord');

const API = 'https://discord.com/api/v10';
const SNOWFLAKE = /^\d{17,20}$/;
/** Discord-Epoche (2015-01-01T00:00:00Z) für die Zeit im Snowflake */
const DISCORD_EPOCH_MS = 1_420_070_400_000;
/** Discord-Fehlercodes (JSON `code`) bei 404 */
const UNKNOWN_GUILD = 10004;
const UNKNOWN_MEMBER = 10007;
const UNKNOWN_USER = 10013;

export interface DiscordAuthConfig {
  botToken: string;
  guildId: string;
  invite: string;
}

export function loadDiscordAuthConfig(get: (name: string, fallback: string) => string = GetConvar): DiscordAuthConfig {
  return {
    botToken: get('islandv_discord_bot_token', '').trim(),
    guildId: get('islandv_discord_guild_id', '').trim(),
    invite: get('islandv_discord_invite', '').trim(),
  };
}

/** DISCORDSYNC: Team- und Fraktions-Discord (Standard, per Convar änderbar); leer/ungültig = nicht verwaltet */
export const DISCORD_GUILD_DEFAULTS = { team: '1427314189302763622', faction: '1427318423741796422' } as const;
export const DISCORD_GUILD_CONVARS = { team: 'islandv_discord_team_guild', faction: 'islandv_discord_fraction_guild' } as const;

/** ID des Team- bzw. Fraktions-Discords oder null */
export function discordExtraGuild(kind: 'team' | 'faction', get: (name: string, fallback: string) => string = GetConvar): string | null {
  const id = get(DISCORD_GUILD_CONVARS[kind], DISCORD_GUILD_DEFAULTS[kind]).trim();
  return SNOWFLAKE.test(id) ? id : null;
}

/** Bot-Prüfung möglich? (Token gesetzt, Guild-ID gültig) */
export const discordCheckConfigured = (cfg: DiscordAuthConfig): boolean => cfg.botToken !== '' && SNOWFLAKE.test(cfg.guildId);

export type MemberCheck =
  | { status: 'member'; name: string; /** RULESROLE 17.12.2026: Rollen-IDs des Mitglieds */ roles?: readonly string[] }
  | { status: 'notMember' }
  | { status: 'error'; detail: string }
  | { status: 'unconfigured' };

/** Erstellzeit eines Discord-Accounts aus der ID (Snowflake: Millisekunden seit Discord-Epoche in Bits 22–63) */
export function discordAccountCreatedAt(id: string): Date | null {
  if (!SNOWFLAKE.test(id)) return null;
  return new Date(Number(BigInt(id) >> 22n) + DISCORD_EPOCH_MS);
}

/** RULESROLE 17.12.2026: Rollen-IDs aus der Member-Antwort (nur gültige Snowflakes) */
export function discordRoles(body: unknown): string[] {
  const roles = (body as { roles?: unknown } | null)?.roles;
  return Array.isArray(roles) ? roles.filter((r): r is string => typeof r === 'string' && SNOWFLAKE.test(r)) : [];
}

/** Anzeigename aus der Member-Antwort: global_name (Anzeigename), sonst username */
export function discordDisplayName(body: unknown): string {
  const user = (body as { user?: { global_name?: unknown; username?: unknown } } | null)?.user;
  const global = typeof user?.global_name === 'string' ? user.global_name.trim() : '';
  if (global) return global;
  return typeof user?.username === 'string' ? user.username.trim() : '';
}

export interface GuildCheckerOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  cacheMs?: number;
  now?: () => number;
}

export interface GuildChecker {
  check(userId: string): Promise<MemberCheck>;
  clearCache(): void;
  /** RULESROLE 17.12.2026: Zwischenspeicher eines Nutzers verwerfen (Rolle gerade vergeben) */
  forget(userId: string): void;
}

const MAX_CACHE = 2000;

export function createGuildChecker(cfg: DiscordAuthConfig, opts: GuildCheckerOptions = {}): GuildChecker {
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 5000;
  const cacheMs = opts.cacheMs ?? 60_000;
  const now = opts.now ?? Date.now;
  const cache = new Map<string, { result: MemberCheck; until: number }>();
  const inflight = new Map<string, Promise<MemberCheck>>();

  async function request(userId: string): Promise<MemberCheck> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await doFetch(`${API}/guilds/${cfg.guildId}/members/${userId}`, {
        method: 'GET',
        headers: { Authorization: `Bot ${cfg.botToken}`, 'User-Agent': 'DiscordBot (IslandV-FiveM, 1.0)' },
        signal: ctrl.signal,
      });
      if (res.status === 200) {
        const body = (await res.json().catch(() => null)) as unknown;
        return { status: 'member', name: discordDisplayName(body), roles: discordRoles(body) };
      }
      if (res.status === 404) {
        const body = (await res.json().catch(() => null)) as { code?: unknown } | null;
        const code = Number(body?.code);
        if (code === UNKNOWN_MEMBER || code === UNKNOWN_USER) return { status: 'notMember' };
        if (code === UNKNOWN_GUILD) return { status: 'error', detail: 'Discord-Server unbekannt (Guild-ID falsch oder Bot nicht auf dem Server)' };
        return { status: 'error', detail: `HTTP 404 (Code ${Number.isFinite(code) ? code : '?'})` };
      }
      if (res.status === 401) return { status: 'error', detail: 'HTTP 401 – Bot-Token ungültig' };
      if (res.status === 403) return { status: 'error', detail: 'HTTP 403 – Bot hat keinen Zugriff auf den Discord-Server' };
      if (res.status === 429) return { status: 'error', detail: 'HTTP 429 – Ratenlimit von Discord' };
      return { status: 'error', detail: `HTTP ${res.status}` };
    } catch (e) {
      const aborted = ctrl.signal.aborted;
      return { status: 'error', detail: aborted ? `Zeitüberschreitung nach ${timeoutMs} ms` : `Netzwerkfehler (${(e as Error)?.name ?? 'Error'})` };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async check(userId) {
      if (!discordCheckConfigured(cfg)) return { status: 'unconfigured' };
      if (!SNOWFLAKE.test(userId)) return { status: 'notMember' };
      const hit = cache.get(userId);
      if (hit && hit.until > now()) return hit.result;
      const running = inflight.get(userId);
      if (running) return running;
      const job = request(userId)
        .then((result) => {
          if (result.status === 'error') {
            log.warn(`Discord-Mitgliedsprüfung fehlgeschlagen: ${result.detail}`);
          } else {
            if (cache.size >= MAX_CACHE) {
              const t = now();
              for (const [k, v] of cache) if (v.until <= t) cache.delete(k);
              if (cache.size >= MAX_CACHE) cache.clear();
            }
            cache.set(userId, { result, until: now() + cacheMs });
          }
          return result;
        })
        .finally(() => inflight.delete(userId));
      inflight.set(userId, job);
      return job;
    },
    clearCache: () => cache.clear(),
    forget: (userId) => void cache.delete(userId),
  };
}

let checker: GuildChecker | null = null;
let config: DiscordAuthConfig | null = null;

export function discordAuthConfig(): DiscordAuthConfig {
  config ??= loadDiscordAuthConfig();
  return config;
}
export function guildChecker(): GuildChecker {
  checker ??= createGuildChecker(discordAuthConfig());
  return checker;
}
/** Für Tests: eigene Konfiguration bzw. eigenen Prüfer einsetzen (null = beim nächsten Zugriff neu aus Convars) */
export function setDiscordAuth(cfg: DiscordAuthConfig | null, c: GuildChecker | null = null): void {
  config = cfg;
  checker = c;
}

/**
 * Beim Start: fehlende Konfiguration deutlich melden (ohne Werte auszugeben).
 * Festlegung 13.12.2026: Testserver → Mitgliedsprüfung übersprungen; live → neue Accounts werden abgewiesen.
 */
export function announceDiscordAuth(testServer: boolean, cfg: DiscordAuthConfig = discordAuthConfig()): void {
  if (discordCheckConfigured(cfg)) {
    log.info('Discord-Mitgliedsprüfung aktiv');
    return;
  }
  const missing = [cfg.botToken ? null : 'islandv_discord_bot_token', SNOWFLAKE.test(cfg.guildId) ? null : 'islandv_discord_guild_id'].filter(Boolean).join(', ');
  if (testServer) {
    log.warn(`DISCORD-PRÜFUNG NICHT EINGERICHTET (${missing} fehlt/ungültig): Testserver – Mitgliedsprüfung bei der Account-Erstellung wird ÜBERSPRUNGEN.`);
  } else {
    log.warn(`DISCORD-PRÜFUNG NICHT EINGERICHTET (${missing} fehlt/ungültig): Neue Accounts werden ABGEWIESEN, bis Token und Guild-ID in secrets.cfg/server.cfg stehen.`);
  }
}
