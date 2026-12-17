import type { Migration } from '../core/migrations';

/**
 * V118 DISCORDSYNC (Betreiber 17.12.2026): Discord-Rollen folgen dem Spiel (Bot-Dienst, discord-bot/sync-runner.ts).
 * Rein additiv (drei neue Tabellen).
 *
 * - `discord_team_history`: Account war (mindestens einmal) Teammitglied – Grundlage der Rolle „Ehrenmitglied“, wenn er
 *   es nicht mehr ist. Eingetragen, sobald der Bot ihn als Team sieht (Ingame-Rang oder Team-Rolle im Haupt-Discord).
 * - `discord_invite`: zuletzt verschickte Einladung je Discord-Nutzer und Discord (Team-/Fraktions-Discord), damit der Bot
 *   nicht bei jedem Abgleich erneut einlädt.
 * - `discord_fraction_map`: Bereich einer Fraktion auf dem Fraktions-Discord (Rolle, Leader-Rolle, Kategorie). Über die
 *   IDs folgt der Discord einer Umbenennung der Fraktion; eine gelöschte Fraktion wird archiviert.
 */
const v118: Migration = {
  version: 118,
  name: 'discord_sync',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`discord_team_history\` (
      \`account_id\` INT NOT NULL,
      \`first_seen\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`last_seen\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`account_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='DISCORDSYNC: war Teammitglied (Ehrenmitglied)'`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`discord_invite\` (
      \`discord_id\` VARCHAR(20) NOT NULL,
      \`guild_id\` VARCHAR(20) NOT NULL,
      \`sent_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`delivered\` TINYINT(1) NOT NULL DEFAULT 0,
      PRIMARY KEY (\`discord_id\`, \`guild_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='DISCORDSYNC: verschickte Einladungen'`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`discord_fraction_map\` (
      \`fraction_id\` INT NOT NULL,
      \`guild_id\` VARCHAR(20) NOT NULL,
      \`role_id\` VARCHAR(20) NOT NULL,
      \`leader_role_id\` VARCHAR(20) NULL DEFAULT NULL,
      \`category_id\` VARCHAR(20) NULL DEFAULT NULL,
      \`name\` VARCHAR(64) NOT NULL,
      \`archived\` TINYINT(1) NOT NULL DEFAULT 0,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`fraction_id\`, \`guild_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='DISCORDSYNC: Fraktionsbereich im Fraktions-Discord'`);
  },
};

export const DISCORD_SYNC_MIGRATIONS: readonly Migration[] = [v118];
