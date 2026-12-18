import { createLogger } from '../core/logger';
import type { GuildMember, GuildRole } from './role-sync';

/**
 * DISCORDSYNC 17.12.2026: schlanker REST-Client des Bot-Dienstes (nur discord.com, Bot-Token im Header).
 * Ratenlimits: bei HTTP 429 wird die vorgegebene Wartezeit (retry_after) abgewartet und bis zu dreimal neu versucht;
 * vor jedem Aufruf eine kleine Pause, damit ein großer Abgleich nicht in Discords Grenzen läuft.
 */
const log = createLogger('discord-bot');
const API = 'https://discord.com/api/v10';

export interface ApiResult<T = unknown> {
  status: number;
  body: T | null;
}

export interface DiscordApiOptions {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Pause zwischen zwei Aufrufen (ms) */
  spacingMs?: number;
}

export class DiscordApi {
  private readonly doFetch: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly spacing: number;

  constructor(
    private readonly token: string,
    opts: DiscordApiOptions = {},
  ) {
    this.doFetch = opts.fetch ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.spacing = opts.spacingMs ?? 250;
  }

  async call<T = unknown>(method: string, path: string, body?: unknown, reason?: string): Promise<ApiResult<T>> {
    for (let attempt = 1; ; attempt++) {
      if (this.spacing > 0) await this.sleep(this.spacing);
      const headers: Record<string, string> = { Authorization: `Bot ${this.token}`, 'User-Agent': 'DiscordBot (IslandV-FiveM, 1.0)' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (reason) headers['X-Audit-Log-Reason'] = encodeURIComponent(reason);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10_000);
      let res: Response;
      try {
        res = await this.doFetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl.signal });
      } catch (e) {
        if (attempt >= 3) throw e;
        await this.sleep(1000 * attempt);
        continue;
      } finally {
        clearTimeout(timer);
      }
      const parsed = res.status === 204 ? null : ((await res.json().catch(() => null)) as T | null);
      if (res.status === 429 && attempt < 3) {
        const wait = Number((parsed as { retry_after?: unknown } | null)?.retry_after);
        await this.sleep(Number.isFinite(wait) && wait > 0 ? Math.min(wait * 1000, 30_000) : 2000);
        continue;
      }
      if (res.status >= 500 && attempt < 3) {
        await this.sleep(1000 * attempt);
        continue;
      }
      return { status: res.status, body: parsed };
    }
  }

  private async ok<T>(method: string, path: string, what: string, body?: unknown, reason?: string): Promise<T> {
    const r = await this.call<T>(method, path, body, reason);
    if (r.status >= 300) throw new Error(`${what}: HTTP ${r.status}${(r.body as { message?: unknown } | null)?.message ? ` (${String((r.body as { message: unknown }).message)})` : ''}`);
    return r.body as T;
  }

  me(): Promise<{ id: string; username: string }> {
    return this.ok('GET', '/users/@me', 'Bot-Profil');
  }

  guilds(): Promise<{ id: string; name: string }[]> {
    return this.ok('GET', '/users/@me/guilds', 'Discord-Server');
  }

  guild(guildId: string): Promise<{ id: string; name: string; owner_id: string; system_channel_id: string | null }> {
    return this.ok('GET', `/guilds/${guildId}`, 'Discord-Server');
  }

  async roles(guildId: string): Promise<GuildRole[]> {
    const raw = await this.ok<{ id: string; name: string; position: number; managed: boolean }[]>('GET', `/guilds/${guildId}/roles`, 'Rollen');
    return raw.map((r) => ({ id: r.id, name: r.name, position: r.position, managed: r.managed }));
  }

  /** Alle Mitglieder (seitenweise je 1000; braucht den Server-Members-Intent der Anwendung) */
  async members(guildId: string): Promise<GuildMember[]> {
    const out: GuildMember[] = [];
    let after = '0';
    for (;;) {
      const page = await this.ok<{ user: { id: string; bot?: boolean }; roles: string[] }[]>('GET', `/guilds/${guildId}/members?limit=1000&after=${after}`, 'Mitgliederliste');
      for (const m of page) out.push({ userId: m.user.id, roles: m.roles, bot: Boolean(m.user.bot) });
      if (page.length < 1000) return out;
      after = page[page.length - 1]!.user.id;
    }
  }

  async member(guildId: string, userId: string): Promise<GuildMember | null> {
    const r = await this.call<{ user: { id: string; bot?: boolean }; roles: string[] }>('GET', `/guilds/${guildId}/members/${userId}`);
    if (r.status === 404) return null;
    if (r.status >= 300 || !r.body) throw new Error(`Mitglied: HTTP ${r.status}`);
    return { userId: r.body.user.id, roles: r.body.roles, bot: Boolean(r.body.user.bot) };
  }

  addRole(guildId: string, userId: string, roleId: string, reason: string): Promise<unknown> {
    return this.ok('PUT', `/guilds/${guildId}/members/${userId}/roles/${roleId}`, 'Rolle vergeben', undefined, reason);
  }

  removeRole(guildId: string, userId: string, roleId: string, reason: string): Promise<unknown> {
    return this.ok('DELETE', `/guilds/${guildId}/members/${userId}/roles/${roleId}`, 'Rolle entziehen', undefined, reason);
  }

  kick(guildId: string, userId: string, reason: string): Promise<unknown> {
    return this.ok('DELETE', `/guilds/${guildId}/members/${userId}`, 'Kick', undefined, reason);
  }

  createRole(guildId: string, name: string, reason: string, extra: Record<string, unknown> = {}): Promise<{ id: string; name: string; position: number }> {
    return this.ok('POST', `/guilds/${guildId}/roles`, `Rolle „${name}“ anlegen`, { name, mentionable: false, hoist: false, ...extra }, reason);
  }

  editRole(guildId: string, roleId: string, patch: Record<string, unknown>, reason: string): Promise<unknown> {
    return this.ok('PATCH', `/guilds/${guildId}/roles/${roleId}`, 'Rolle ändern', patch, reason);
  }

  // Bewusst kein deleteRole: der Bot löscht nie Rollen (Sicherheit, ADR-045)

  setRolePositions(guildId: string, positions: { id: string; position: number }[], reason: string): Promise<unknown> {
    return this.ok('PATCH', `/guilds/${guildId}/roles`, 'Rollen sortieren', positions, reason);
  }

  channels(guildId: string): Promise<{ id: string; name: string; type: number; parent_id: string | null; position: number; permission_overwrites?: unknown[] }[]> {
    return this.ok('GET', `/guilds/${guildId}/channels`, 'Kanäle');
  }

  createChannel(guildId: string, body: Record<string, unknown>, reason: string): Promise<{ id: string; name: string }> {
    return this.ok('POST', `/guilds/${guildId}/channels`, 'Kanal anlegen', body, reason);
  }

  editChannel(channelId: string, patch: Record<string, unknown>, reason: string): Promise<unknown> {
    return this.ok('PATCH', `/channels/${channelId}`, 'Kanal ändern', patch, reason);
  }

  /** Kanal für Einladungslinks: Systemkanal des Discords, sonst der oberste Textkanal (null = keiner) */
  async inviteChannel(guildId: string): Promise<string | null> {
    const guild = await this.guild(guildId);
    if (guild.system_channel_id) return guild.system_channel_id;
    return (await this.channels(guildId)).filter((c) => c.type === 0).sort((a, b) => a.position - b.position)[0]?.id ?? null;
  }

  /** Einmal-Einladung (eine Nutzung, Gültigkeit in Sekunden) */
  async createInvite(channelId: string, maxAgeS: number, reason: string): Promise<string> {
    const r = await this.ok<{ code: string }>('POST', `/channels/${channelId}/invites`, 'Einladung', { max_age: maxAgeS, max_uses: 1, unique: true, temporary: false }, reason);
    return `https://discord.gg/${r.code}`;
  }

  /** Privatnachricht; false, wenn der Nutzer DMs von Server-Mitgliedern abgeschaltet hat */
  async dm(userId: string, content: string): Promise<boolean> {
    const ch = await this.call<{ id: string }>('POST', '/users/@me/channels', { recipient_id: userId });
    if (ch.status >= 300 || !ch.body) return false;
    const r = await this.call('POST', `/channels/${ch.body.id}/messages`, { content, allowed_mentions: { parse: [] } });
    if (r.status >= 300) log.warn(`DM an ${userId} nicht zugestellt (HTTP ${r.status})`);
    return r.status < 300;
  }
}
