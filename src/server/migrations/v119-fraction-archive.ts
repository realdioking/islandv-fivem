import type { Migration } from '../core/migrations';

/**
 * V119 FRAKVERW (Betreiber 17.12.2026: Fraktionen per /settings bzw. ACP anlegen, bearbeiten, „löschen“ – löschen darf
 * aber nicht wirklich löschen). Rein additiv:
 * - `fraction.archived` / `fraction.archivedAt`: archivierte Fraktion (stillgelegt; Geld, Lager, Fahrzeuge, Logs bleiben,
 *   wiederherstellbar). Die Zeile wird nie gelöscht (Fremdschlüssel aus characters, character_vehicles, garages …).
 * - `discord_fraction_map.color`: zuletzt übernommene Rollenfarbe – nur eine im Spiel geänderte Farbe wird auf den
 *   Discord übertragen, von Hand gesetzte Farben vorhandener Rollen bleiben.
 */
const v119: Migration = {
  version: 119,
  name: 'fraction_archive',
  async up(ctx) {
    await ctx.db.execute('ALTER TABLE `fraction` ADD COLUMN IF NOT EXISTS `archived` TINYINT(1) NOT NULL DEFAULT 0');
    await ctx.db.execute('ALTER TABLE `fraction` ADD COLUMN IF NOT EXISTS `archivedAt` DATETIME NULL DEFAULT NULL');
    await ctx.db.execute('ALTER TABLE `discord_fraction_map` ADD COLUMN IF NOT EXISTS `color` INT NULL DEFAULT NULL');
  },
};

export const FRACTION_ARCHIVE_MIGRATIONS: readonly Migration[] = [v119];
