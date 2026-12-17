import type { Migration } from '../core/migrations';

/**
 * V121 ADMINLEITER (Betreiber 17.12.2026: „Gamedesigner soll kein Adminrang sein sondern Zusatzrang wie frakver,
 * teamver …“; neue Ränge an beliebiger Stelle einfügen, darüber rückt alles eine Stufe hoch, Rechte wandern mit).
 *
 * - `admin_rank.position`: Stufe in der Rangleiter (1 = niedrigster). Grundränge 2–8 → Stufe 1–7; eigene Ränge aus V120
 *   (falls schon angelegt) ordnet admin/ranks.ts beim Laden direkt über dem Grundrang ihres Levels ein.
 * - Grundrang 1 „Gamedesigner“ wird archiviert (ID 1 = Rechte-Schwelle „alle Teamränge + Gamedesigner“).
 * - Accounts mit Adminlevel 1 bekommen die Zusatzrolle `gamedesign` und Level 0. Vorher Sicherung in
 *   `mig121_gamedesign_backup` (id, adminLevel). Rechte mit Mindestrang 1 bleiben „ab Team“ – Gamedesigner behalten sie.
 * - `admin_right_min_rank.min_rank` sind ab jetzt Rang-IDs; die bisherigen Werte 1–8 sind bereits die IDs der
 *   Grundränge, daher keine Umrechnung.
 */
const v121: Migration = {
  version: 121,
  name: 'admin_ladder',
  async up(ctx) {
    await ctx.db.execute('ALTER TABLE `admin_rank` ADD COLUMN IF NOT EXISTS `position` INT NULL DEFAULT NULL');
    await ctx.db.execute("UPDATE `admin_rank` SET `archived` = 1, `position` = NULL WHERE `id` = 1");
    // Grundränge 2–8 → Stufe 1–7. Eigene Ränge aus V120 (falls schon angelegt) setzt loadAdminRanks beim Start dicht
    // über den Grundrang ihres Levels (admin/ranks.ts normalizePositions).
    await ctx.db.execute('UPDATE `admin_rank` SET `position` = `id` - 1 WHERE `builtin` = 1 AND `id` BETWEEN 2 AND 8');
    await ctx.db.execute('CREATE TABLE IF NOT EXISTS `mig121_gamedesign_backup` (`id` INT NOT NULL PRIMARY KEY, `adminLevel` INT NOT NULL, `saved_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB');
    await ctx.db.execute('INSERT IGNORE INTO `mig121_gamedesign_backup` (`id`, `adminLevel`) SELECT `id`, `adminLevel` FROM `account` WHERE `adminLevel` = 1');
    await ctx.db.execute("INSERT IGNORE INTO `account_roles` (`account_id`, `role`) SELECT `id`, 'gamedesign' FROM `account` WHERE `adminLevel` = 1");
    await ctx.db.execute('UPDATE `account` SET `adminLevel` = 0, `adminRankId` = NULL WHERE `adminLevel` = 1');
  },
};

export const ADMIN_LADDER_MIGRATIONS: readonly Migration[] = [v121];
