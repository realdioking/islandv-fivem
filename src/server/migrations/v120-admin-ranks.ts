import type { Migration } from '../core/migrations';

/**
 * V120 ADMINRANG (Betreiber 17.12.2026: Adminränge per /settings bzw. ACP anlegen/bearbeiten, „falls da mal einer
 * erstellt werden sollte auch da eine neue Rolle in Team und Main Discord“; löschen darf nicht funktionieren). Additiv:
 * - `admin_rank`: Grundränge 1–8 (builtin, id = Stufe) und eigene Ränge (ab id 9) mit Name, Rechte-Stufe 1–7, Farbe.
 *   Die Rechte hängen weiter nur an der Stufe (account.adminLevel) – kein bestehendes Recht ändert sich.
 * - `account.adminRankId`: eigener Rang (NULL = Grundrang der Stufe).
 * - `discord_rank_map`: Discord-Rolle je Rang und Discord – Umbenennung/Farbe folgen, nichts wird gelöscht.
 */
const v120: Migration = {
  version: 120,
  name: 'admin_ranks',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`admin_rank\` (
      \`id\` INT NOT NULL AUTO_INCREMENT,
      \`name\` VARCHAR(40) NOT NULL,
      \`level\` TINYINT NOT NULL,
      \`color\` INT NULL DEFAULT NULL,
      \`builtin\` TINYINT(1) NOT NULL DEFAULT 0,
      \`archived\` TINYINT(1) NOT NULL DEFAULT 0,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uniq_name\` (\`name\`)
    ) ENGINE=InnoDB AUTO_INCREMENT=9 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='ADMINRANG: Adminränge (Grund + eigene)'`);
    const builtin: [number, string][] = [
      [1, 'Gamedesigner'], // wie die Discord-Rolle (bisher ingame „Gamedesign“)
      [2, 'Einreisebeamter'],
      [3, 'Supporter'],
      [4, 'Moderator'],
      [5, 'Administrator'],
      [6, 'Superadministrator'],
      [7, 'Manager'],
      [8, 'Projektleiter'],
    ];
    for (const [id, name] of builtin)
      await ctx.db.execute('INSERT IGNORE INTO `admin_rank` (`id`, `name`, `level`, `builtin`) VALUES (?, ?, ?, 1)', [id, name, id]);
    await ctx.db.execute('ALTER TABLE `admin_rank` AUTO_INCREMENT = 9');
    await ctx.db.execute('ALTER TABLE `account` ADD COLUMN IF NOT EXISTS `adminRankId` INT NULL DEFAULT NULL');
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`discord_rank_map\` (
      \`rank_id\` INT NOT NULL,
      \`guild_id\` VARCHAR(20) NOT NULL,
      \`role_id\` VARCHAR(20) NOT NULL,
      \`name\` VARCHAR(40) NOT NULL,
      \`color\` INT NULL DEFAULT NULL,
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`rank_id\`, \`guild_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='ADMINRANG: Discord-Rolle je Adminrang'`);
  },
};

export const ADMIN_RANK_MIGRATIONS: readonly Migration[] = [v120];
