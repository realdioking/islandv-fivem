import type { Migration } from '../core/migrations';

/**
 * V059 (13.12.2026): Index für die Gesucht-Liste (laptop/wanted.ts).
 *
 * Die Liste summiert offene Akteneinträge je Person (GROUP BY character_id) und verknüpft jeden Eintrag über
 * (category, paragraph) mit `crime_paragraph`. Mit (character_id, category, paragraph) liest MariaDB das nur aus dem
 * Index (keine Tabellenzugriffe). Derselbe Index dient dem gezielten Archivieren/Löschen einzelner Paragraphen
 * (akte-archive.ts: WHERE character_id = ? AND category = ? AND paragraph = ?).
 * Der vorhandene Index `character_id` (Fremdschlüssel) bleibt unverändert. Rein additiv, keine Daten geändert.
 */
const v059: Migration = {
  version: 59,
  name: 'wanted-index',
  async up(ctx) {
    await ctx.db.execute('CREATE INDEX IF NOT EXISTS `idx_crime_char_cat_par` ON `character_crime` (`character_id`, `category`, `paragraph`)');
  },
};

export const WANTED_INDEX_MIGRATIONS: readonly Migration[] = [v059];
