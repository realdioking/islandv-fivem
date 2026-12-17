import type { Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import type { DiscordApi } from './discord-api';
import {
  CREATE_IF_MISSING,
  describePlan,
  factionLeaderRoleNames,
  isTeam,
  kicksAllowed,
  removalsAllowed,
  planGuild,
  norm,
  roleIndex,
  type FactionInfo,
  type RankInfo,
  type GuildKind,
  type GuildPlan,
  type GuildRole,
} from './role-sync';
import { lastInvites, loadSyncData, loadSyncSettings, recordInvite, recordTeam, type SyncSettings } from './sync-db';

/**
 * DISCORDSYNC 17.12.2026: Abgleich Spiel → Discord im Bot-Dienst. Läuft alle `discord.syncSeconds` (Standard 60 s) und
 * kurz nach jedem Beitritt in einen der Discords (GUILD_MEMBER_ADD). Planung in role-sync.ts.
 *
 * Probelauf (`discord.syncLive` aus, Standard – Betreiber: „Erst Probelauf“): nichts wird geändert, der Bot schreibt nur
 * ins Journal, was er tun würde – und nur, wenn sich der Plan seit dem letzten Durchlauf geändert hat. Scharf: Rollen
 * vergeben/entziehen, fehlende Rollen anlegen, Fraktionsbereiche pflegen, kicken (mit Sicherung gegen Massen-Kicks),
 * Einladungen per DM (höchstens alle `discord.inviteDays` Tage je Nutzer und Discord).
 */
const log = createLogger('discord-sync');

export interface SyncGuild {
  kind: GuildKind;
  guildId: string;
}

const AUDIT = 'IslandV: Abgleich mit dem Spiel';
const VIEW = 0x400n;
const CONNECT = 0x100000n;
const SEND = 0x800n;

/** Bereich einer Fraktion auf dem Fraktions-Discord (nur scharf): Rolle, Leader-Rolle, private Kategorie */
interface FactionMapRow {
  fraction_id: number;
  role_id: string;
  leader_role_id: string | null;
  category_id: string | null;
  name: string;
  archived: number;
  /** V119: zuletzt übernommene Farbe (null = Rolle übernommen, Farbe nie vom Spiel gesetzt) */
  color?: number | null;
}

export class DiscordSync {
  private running = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private lastDescribed = new Map<string, string>();
  private botId = '';

  constructor(
    private readonly api: DiscordApi,
    private readonly db: Queryable,
    private readonly guilds: readonly SyncGuild[],
  ) {}

  start(): void {
    void this.api
      .me()
      .then((me) => {
        this.botId = me.id;
      })
      .catch((e: unknown) => log.warn(`Bot-Profil nicht geladen: ${(e as Error).message}`))
      .finally(() => this.schedule(5_000));
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Jemand ist einem der Discords beigetreten → bald abgleichen (Rollen sofort statt erst im nächsten Takt) */
  memberJoined(guildId: string): void {
    if (this.guilds.some((g) => g.guildId === guildId)) this.schedule(3_000);
  }

  private schedule(ms: number): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.runOnce().then((next) => this.schedule(next * 1000));
    }, ms);
  }

  /** Ein Durchlauf; liefert die Sekunden bis zum nächsten */
  async runOnce(): Promise<number> {
    if (this.running) return 10;
    this.running = true;
    let settings: SyncSettings | null = null;
    try {
      settings = await loadSyncSettings(this.db);
      const data = await loadSyncData(this.db);
      await recordTeam(
        this.db,
        [...data.accounts.values()].filter(isTeam).map((a) => a.accountId),
      ).catch((e: unknown) => log.warn(`Team-Historie nicht gespeichert: ${(e as Error).message}`));
      for (const g of this.guilds) {
        try {
          await this.syncGuild(g, data.accounts, data.factions, settings, data.ranks);
        } catch (e) {
          log.warn(`Abgleich ${g.kind}-Discord fehlgeschlagen: ${(e as Error).message}`);
        }
      }
    } catch (e) {
      log.error('Discord-Abgleich: Spielstand nicht geladen – dieser Durchlauf entfällt', e);
    } finally {
      this.running = false;
    }
    return Math.min(Math.max(settings?.['discord.syncSeconds'] ?? 60, 15), 3600);
  }

  private async syncGuild(g: SyncGuild, accounts: Parameters<typeof planGuild>[3], factions: FactionInfo[], s: SyncSettings, ranks: RankInfo[]): Promise<void> {
    const live = s['discord.syncLive'];
    const guild = await this.api.guild(g.guildId);
    let roles = await this.api.roles(g.guildId);

    if (live) roles = await this.ensureRoles(g, roles, factions, ranks);

    const members = await this.api.members(g.guildId);
    const plan = planGuild(g.kind, roles, members, accounts, factions, { exemptAdminLevel: s['discord.exemptAdminLevel'], ranks, ownerId: guild.owner_id, botId: this.botId });
    if (plan.seenTeam.length) await recordTeam(this.db, plan.seenTeam).catch(() => undefined);
    const linked = members.length - plan.unlinked;

    if (!live) {
      const text = describePlan(plan).join('\n');
      if (text !== this.lastDescribed.get(g.guildId)) {
        this.lastDescribed.set(g.guildId, text);
        if (text) log.info(`PROBELAUF ${g.kind}-Discord „${guild.name}“ – würde ändern:\n${text}`);
        else log.info(`PROBELAUF ${g.kind}-Discord „${guild.name}“: alles stimmt mit dem Spiel überein`);
      }
      return;
    }
    await this.apply(g, guild.name, plan, linked, s);
  }

  /** Fehlende Rollen anlegen (Haupt-/Team-Discord: Einreisebeamter, Eventverwaltung) bzw. Fraktionsbereiche pflegen */
  private async ensureRoles(g: SyncGuild, roles: GuildRole[], factions: FactionInfo[], ranks: RankInfo[]): Promise<GuildRole[]> {
    const index = roleIndex(roles);
    let changed = false;
    if (g.kind !== 'faction') {
      changed = await this.ensureRankRoles(g, roles, ranks);
      for (const name of CREATE_IF_MISSING) {
        if (index.has(name.toLowerCase())) continue;
        await this.api.createRole(g.guildId, name, `${AUDIT} – Rolle fehlte`);
        log.info(`${g.kind}-Discord: Rolle „${name}“ angelegt`);
        changed = true;
      }
    } else {
      changed = await this.ensureFactionAreas(g.guildId, roles, factions);
    }
    return changed ? this.api.roles(g.guildId) : roles;
  }

  /**
   * ADMINRANG 17.12.2026: Rolle je Adminrang im Haupt- und Team-Discord (Betreiber: neuer Rang → „neue Rolle in Team und
   * Main Discord“). Vorhandene Rollen gleichen Namens werden übernommen; fehlende angelegt (eigene Ränge mit ihrer Farbe).
   * `discord_rank_map` merkt Rolle, Name und Farbe: Umbenennung und im Spiel geänderte Farbe folgen, von Hand gesetzte
   * Farben übernommener Rollen bleiben. Archivierte Ränge: nichts anlegen (die Rolle entzieht der Abgleich). Nie löschen.
   */
  private async ensureRankRoles(g: SyncGuild, roles: GuildRole[], ranks: RankInfo[]): Promise<boolean> {
    let rows: { rank_id: number; role_id: string; name: string; color: number | null }[];
    try {
      rows = await this.db.query('SELECT \`rank_id\`, \`role_id\`, \`name\`, \`color\` FROM \`discord_rank_map\` WHERE \`guild_id\` = ?', [g.guildId]);
    } catch {
      rows = []; // V120 noch nicht ausgeführt – dann nur anlegen, nichts merken
      if (ranks.some((r) => !r.builtin)) return false;
    }
    const map = new Map(rows.map((x) => [Number(x.rank_id), x]));
    const byId = new Set(roles.map((x) => x.id));
    const index = roleIndex(roles);
    let changed = false;
    for (const rank of ranks) {
      if (rank.archived) continue;
      const row = map.get(rank.id);
      let roleId = row && byId.has(row.role_id) ? row.role_id : index.get(norm(rank.name));
      const color = rank.color ?? 0;
      if (!roleId) {
        roleId = (await this.api.createRole(g.guildId, rank.name, `${AUDIT} – Adminrang`, color ? { color } : {})).id;
        log.info(`${g.kind}-Discord: Rolle „${rank.name}“ angelegt (Adminrang)`);
        changed = true;
      } else if (row) {
        const patch: Record<string, unknown> = {};
        if (row.name !== rank.name) patch.name = rank.name;
        if (row.color !== null && Number(row.color) !== color && color > 0) patch.color = color;
        if (Object.keys(patch).length) {
          await this.api.editRole(g.guildId, roleId, patch, `${AUDIT} – Adminrang geändert`);
          log.info(`${g.kind}-Discord: Rolle „${row.name}“ angepasst (${Object.keys(patch).join(', ')})`);
          changed = true;
        }
      }
      if (!row || row.role_id !== roleId || row.name !== rank.name || (row.color ?? 0) !== color || row.color === null) {
        await this.db
          .execute(
            'INSERT INTO \`discord_rank_map\` (\`rank_id\`, \`guild_id\`, \`role_id\`, \`name\`, \`color\`) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE \`role_id\` = VALUES(\`role_id\`), \`name\` = VALUES(\`name\`), \`color\` = VALUES(\`color\`)',
            [rank.id, g.guildId, roleId, rank.name, color],
          )
          .catch((e: unknown) => log.warn(`Rang-Zuordnung nicht gespeichert: ${(e as Error).message}`));
      }
    }
    return changed;
  }

  /**
   * Fraktionsbereiche (Betreiber 17.12.2026: „jede Fraktion hat ihren eigenen Bereich“; Fraktionen anlegen/bearbeiten
   * wirkt auf den Discord): je Fraktion eine Rolle mit ihrem Namen und eine private Kategorie „💬 | <Name>“
   * (#informationen, #chat, 🔊 Talk) – im Stil der vorhandenen Kategorien. Vorhandene Rollen/Kategorien gleichen Namens
   * werden übernommen (ein Zusatz in eckigen Klammern zählt nicht, z. B. „[NOCH NICHT!]“) und NICHT umbenannt.
   * Umbenannt wird nur, wenn die Fraktion selbst umbenannt wurde (gespeicherter Name ≠ Name in der Datenbank).
   * Leader bekommen die allgemeine Rolle „Leader“ (gibt es auf dem Fraktions-Discord); eigene Leader-Rollen je Fraktion
   * werden genutzt, wenn jemand sie anlegt, aber nicht vom Bot erzeugt.
   * Der Bot löscht nie Rollen oder Kanäle (Sicherheit) – fehlt eine Fraktion, nur ein Hinweis.
   */
  private async ensureFactionAreas(guildId: string, roles: GuildRole[], factions: FactionInfo[]): Promise<boolean> {
    let rows: FactionMapRow[];
    const select = (cols: string) => this.db.query<FactionMapRow & Record<string, unknown>>(`SELECT ${cols} FROM \`discord_fraction_map\` WHERE \`guild_id\` = ?`, [guildId]);
    const base = '`fraction_id`, `role_id`, `leader_role_id`, `category_id`, `name`, `archived`';
    let hasColor = true;
    try {
      rows = await select(`${base}, \`color\``).catch(async (e: { code?: string }) => {
        if (e?.code !== 'ER_BAD_FIELD_ERROR') throw e;
        hasColor = false; // V119 noch nicht ausgeführt
        return select(base);
      });
    } catch {
      return false; // V118 noch nicht ausgeführt
    }
    const map = new Map(rows.map((r) => [Number(r.fraction_id), r]));
    const byId = new Map(roles.map((r) => [r.id, r]));
    const index = roleIndex(roles);
    const channels = await this.api.channels(guildId);
    const categories = channels.filter((c) => c.type === 4);
    const categoryName = (name: string) => `💬 | ${name}`;
    const findCategory = (name: string) => categories.find((c) => norm(c.name) === norm(categoryName(name)) || norm(c.name) === norm(name))?.id;
    let changed = false;

    for (const f of factions) {
      const row = map.get(f.id);
      // FRAKVERW: archiviert → nichts anlegen; Bereich nur als archiviert merken (Rollen/Kanäle bleiben, Rollen entzieht der Abgleich)
      if (f.archived) {
        if (row && Number(row.archived) !== 1) {
          await this.db.execute('UPDATE `discord_fraction_map` SET `archived` = 1 WHERE `fraction_id` = ? AND `guild_id` = ?', [f.id, guildId]);
          log.info(`Fraktions-Discord: Fraktion „${f.name}“ archiviert – Rolle wird allen entzogen, Rolle und Kanäle bleiben`);
        }
        continue;
      }
      const renamed = Boolean(row && row.name !== f.name);
      let roleId = row && byId.has(row.role_id) ? row.role_id : index.get(norm(f.name));
      const leaderId = row?.leader_role_id && byId.has(row.leader_role_id) ? row.leader_role_id : factionLeaderRoleNames(f.name).map((n) => index.get(norm(n))).find(Boolean);
      if (!roleId) {
        roleId = (await this.api.createRole(guildId, f.name, `${AUDIT} – Fraktion ${f.id}`, f.color ? { color: f.color } : {})).id;
        log.info(`Fraktions-Discord: Rolle „${f.name}“ angelegt`);
        changed = true;
      } else if (renamed) {
        await this.api.editRole(guildId, roleId, { name: f.name }, `${AUDIT} – Fraktion umbenannt`);
        log.info(`Fraktions-Discord: Rolle „${row!.name}“ → „${f.name}“ (Fraktion umbenannt)`);
        changed = true;
      }
      // Farbe: nur übertragen, wenn sie im Spiel geändert wurde (gemerkte Farbe ≠ aktuelle) – von Hand gesetzte bleiben
      const color = f.color ?? 0;
      const created = !row || !byId.has(row.role_id);
      const colorChanged = hasColor && row && row.color !== null && row.color !== undefined && Number(row.color) !== color && color > 0;
      if (colorChanged && !created) {
        await this.api.editRole(guildId, roleId, { color }, `${AUDIT} – Fraktionsfarbe geändert`);
        log.info(`Fraktions-Discord: Farbe der Rolle „${f.name}“ geändert`);
        changed = true;
      }
      let categoryId = row?.category_id && categories.some((c) => c.id === row.category_id) ? row.category_id : findCategory(f.name);
      if (!categoryId) {
        categoryId = await this.createFactionCategory(guildId, categoryName(f.name), roleId, leaderId);
        changed = true;
      } else if (renamed) {
        await this.api.editChannel(categoryId, { name: categoryName(f.name) }, `${AUDIT} – Fraktion umbenannt`);
      }
      const colorStale = hasColor && (row?.color === null || row?.color === undefined || Number(row.color) !== color);
      if (!row || renamed || colorStale || Number(row.archived) === 1 || row.role_id !== roleId || row.category_id !== categoryId || (row.leader_role_id ?? null) !== (leaderId ?? null)) {
        const cols = hasColor ? ', `color`' : '';
        await this.db.execute(
          `INSERT INTO \`discord_fraction_map\` (\`fraction_id\`, \`guild_id\`, \`role_id\`, \`leader_role_id\`, \`category_id\`, \`name\`, \`archived\`${cols}) VALUES (?, ?, ?, ?, ?, ?, 0${hasColor ? ', ?' : ''}) ` +
            `ON DUPLICATE KEY UPDATE \`role_id\` = VALUES(\`role_id\`), \`leader_role_id\` = VALUES(\`leader_role_id\`), \`category_id\` = VALUES(\`category_id\`), \`name\` = VALUES(\`name\`), \`archived\` = 0${hasColor ? ', \`color\` = VALUES(\`color\`)' : ''}`,
          hasColor ? [f.id, guildId, roleId, leaderId ?? null, categoryId ?? null, f.name, color] : [f.id, guildId, roleId, leaderId ?? null, categoryId ?? null, f.name],
        );
      }
    }

    // SICHERHEIT (Betreiber 17.12.2026: „löschen … sollte nicht funktionieren“, „das gesamte System soll sicher sein“):
    // Fehlt eine Fraktion in der Datenbank, die einen Bereich hat, wird NICHTS gelöscht oder archiviert – das kann auch ein
    // Lesefehler sein. Rollen und Kanäle löscht der Bot nie; nur ein Hinweis im Journal (einmal je Fraktion).
    const alive = new Set(factions.map((f) => f.id));
    for (const row of rows) {
      if (alive.has(Number(row.fraction_id)) || Number(row.archived) === 1) continue;
      const key = `${guildId}:gone:${row.fraction_id}`;
      if (this.lastDescribed.has(key)) continue;
      this.lastDescribed.set(key, '1');
      log.warn(`Fraktions-Discord: Fraktion „${row.name}“ (${row.fraction_id}) fehlt in der Datenbank – Bereich bleibt unverändert (nichts gelöscht)`);
    }
    return changed;
  }

  /** Private Kategorie: nur die Fraktion (und wer Administrator-Recht hat) sieht sie; Leitungskanal nur mit eigener Leader-Rolle */
  private async createFactionCategory(guildId: string, name: string, roleId: string, leaderId: string | undefined): Promise<string> {
    const member = (VIEW | SEND | CONNECT).toString();
    const reason = `${AUDIT} – Fraktionsbereich`;
    const cat = await this.api.createChannel(
      guildId,
      { name, type: 4, permission_overwrites: [{ id: guildId, type: 0, allow: '0', deny: VIEW.toString() }, { id: roleId, type: 0, allow: member, deny: '0' }] },
      reason,
    );
    await this.api.createChannel(guildId, { name: 'informationen', type: 0, parent_id: cat.id }, reason);
    await this.api.createChannel(guildId, { name: 'chat', type: 0, parent_id: cat.id }, reason);
    await this.api.createChannel(guildId, { name: 'Talk', type: 2, parent_id: cat.id }, reason);
    if (leaderId) {
      await this.api.createChannel(
        guildId,
        {
          name: 'leitung',
          type: 0,
          parent_id: cat.id,
          permission_overwrites: [
            { id: guildId, type: 0, allow: '0', deny: VIEW.toString() },
            { id: roleId, type: 0, allow: '0', deny: VIEW.toString() },
            { id: leaderId, type: 0, allow: member, deny: '0' },
          ],
        },
        reason,
      );
    }
    log.info(`Fraktions-Discord: Bereich „${name}“ angelegt`);
    return cat.id;
  }

  private async apply(g: SyncGuild, guildName: string, plan: GuildPlan, linked: number, s: SyncSettings): Promise<void> {
    // Sicherung gegen massenhaften Rollen-Entzug (z. B. Adminränge versehentlich zurückgesetzt): dann nur vergeben
    const mayRemove = removalsAllowed(plan, linked);
    if (!mayRemove) log.warn(`${g.kind}-Discord: ${plan.changes.filter((c) => c.remove.length).length} Mitgliedern würden auf einmal Rollen entzogen (${linked} verknüpft) – zur Sicherheit KEIN Entzug. Spielstand prüfen.`);
    for (const c of plan.changes) {
      if (!mayRemove) c.remove = [];
      for (const r of c.add) await this.api.addRole(g.guildId, c.userId, r.id, AUDIT).then(() => log.info(`${g.kind}: Account ${c.accountId} +${r.name}`), (e: Error) => log.warn(`${g.kind}: +${r.name} für ${c.userId} fehlgeschlagen: ${e.message}`));
      for (const r of c.remove) await this.api.removeRole(g.guildId, c.userId, r.id, AUDIT).then(() => log.info(`${g.kind}: Account ${c.accountId} -${r.name}`), (e: Error) => log.warn(`${g.kind}: -${r.name} für ${c.userId} fehlgeschlagen: ${e.message}`));
    }
    if (plan.kicks.length && !kicksAllowed(plan, linked)) {
      log.warn(`${g.kind}-Discord: ${plan.kicks.length} Kicks auf einmal geplant (${linked} verknüpfte Mitglieder) – zur Sicherheit KEINE Kicks. Spielstand prüfen.`);
    } else {
      for (const k of plan.kicks) {
        await this.api.dm(k.userId, `Du wurdest vom ${g.kind === 'team' ? 'IslandV-Team-Discord' : 'IslandV-Fraktions-Discord'} „${guildName}“ entfernt: ${k.reason}.`).catch(() => false);
        await this.api.kick(g.guildId, k.userId, `${AUDIT} – ${k.reason}`).then(() => log.info(`${g.kind}: Account ${k.accountId} gekickt (${k.reason})`), (e: Error) => log.warn(`${g.kind}: Kick ${k.userId} fehlgeschlagen: ${e.message}`));
      }
    }
    if (plan.invites.length) await this.invite(g, guildName, plan, s);
    if (plan.missingRoles.length) {
      const text = plan.missingRoles.join(', ');
      if (this.lastDescribed.get(`${g.guildId}:missing`) !== text) {
        this.lastDescribed.set(`${g.guildId}:missing`, text);
        log.warn(`${g.kind}-Discord: Rollen fehlen und werden nicht vergeben: ${text}`);
      }
    }
  }

  private async invite(g: SyncGuild, guildName: string, plan: GuildPlan, s: SyncSettings): Promise<void> {
    const last = await lastInvites(this.db, g.guildId);
    const cooldown = Math.max(1, s['discord.inviteDays']) * 86_400_000;
    const due = plan.invites.filter((i) => Date.now() - (last.get(i.discordId) ?? 0) >= cooldown);
    if (due.length === 0) return;
    const guild = await this.api.guild(g.guildId);
    let channelId = guild.system_channel_id;
    if (!channelId) channelId = (await this.api.channels(g.guildId)).filter((c) => c.type === 0).sort((a, b) => a.position - b.position)[0]?.id ?? null;
    if (!channelId) {
      log.warn(`${g.kind}-Discord: kein Textkanal für Einladungen`);
      return;
    }
    const maxAge = Math.min(Math.max(1, s['discord.inviteDays']), 7) * 86_400;
    for (const i of due) {
      try {
        const link = await this.api.createInvite(channelId, maxAge, `${AUDIT} – Einladung Account ${i.accountId}`);
        const what = g.kind === 'team' ? 'den IslandV-Team-Discord' : 'den IslandV-Fraktions-Discord';
        const ok = await this.api.dm(i.discordId, `Hallo! Du bist jetzt ${g.kind === 'team' ? 'im IslandV-Team' : 'in einer IslandV-Fraktion'} und wurdest auf ${what} „${guildName}“ eingeladen:\n${link}\nDer Link ist einmal nutzbar. Deine Rollen bekommst du nach dem Beitritt automatisch.`);
        await recordInvite(this.db, i.discordId, g.guildId, ok);
        log.info(`${g.kind}: Einladung an Account ${i.accountId} ${ok ? 'per DM verschickt' : 'NICHT zugestellt (DMs geschlossen)'}`);
      } catch (e) {
        log.warn(`${g.kind}: Einladung für Account ${i.accountId} fehlgeschlagen: ${(e as Error).message}`);
      }
    }
  }
}
