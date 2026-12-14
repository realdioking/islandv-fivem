import type { Migration } from '../core/migrations';

/** Name des Index auf social_posts (auch in tests/migrations.test.ts geprüft) */
export const SOCIAL_FEED_INDEX = 'idx_social_posts_author_feed';

/**
 * V084 (Gesamtprüfung 13.12.2026, Performance Runde 2, Fund 10): Index für den IslaPic-Feed „Folge ich“.
 *
 * Der Feed (laptop/social.ts listPosts) filtert nach Autor (eigene + Gefolgte), `deleted_at IS NULL` und sortiert nach
 * `id` absteigend mit LIMIT. Bisher gab es nur idx_social_posts_feed (deleted_at, id) – rückwärts gelesen und je Beitrag
 * gegen social_follows geprüft; folgte jemand nur inaktiven Konten, lief der Scan bis zum Tabellenanfang.
 * (character_id, deleted_at, id) liefert je Autor einen Bereich in id-Reihenfolge; auch die Profilansicht
 * (character_id = ? … ORDER BY id DESC) und die Beitragszählung je Profil nutzen ihn. Spalten aus V074 (alle vorhanden).
 * Rein additiv, wiederholbar (IF NOT EXISTS), keine Daten geändert, kein Backup nötig.
 */
const v084: Migration = {
  version: 84,
  name: 'social_feed_index',
  async up(ctx) {
    if (!(await ctx.tableExists('social_posts'))) {
      ctx.log('social_posts fehlt – Index übersprungen');
      return;
    }
    await ctx.db.execute(`CREATE INDEX IF NOT EXISTS \`${SOCIAL_FEED_INDEX}\` ON \`social_posts\` (\`character_id\`, \`deleted_at\`, \`id\`)`);
  },
};

export const SOCIAL_FEED_INDEX_MIGRATIONS: readonly Migration[] = [v084];
