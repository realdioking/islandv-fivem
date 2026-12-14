import type { Migration } from '../core/migrations';

/** Spalten der IslaPic-Tabellen für hochgeladene Bilder (auch in tests/upload.test.ts geprüft) */
export const UPLOAD_SOCIAL_COLUMNS: readonly (readonly [table: string, column: string, definition: string, index: string])[] = [
  ['social_posts', 'upload_id', "INT UNSIGNED NULL DEFAULT NULL COMMENT 'uploaded_image.id – eigenes Foto statt Bild aus der Auswahl'", 'idx_social_posts_upload'],
  ['social_profiles', 'avatar_upload_id', "INT UNSIGNED NULL DEFAULT NULL COMMENT 'uploaded_image.id – eigenes Profilbild'", 'idx_social_profiles_avatar_upload'],
];

/**
 * V095 UPLOAD (Betreiberwunsch 14.12.2026 „Bilder vom PC hochladen“, docs/specs/UPLOAD-bilder.md).
 *
 * - uploaded_image: Metadaten je hochgeladenem Bild. Die Datei selbst liegt im Upload-Ordner unter
 *   `<token>.<endung>` (uploads/uploads.ts). Token 32 Zeichen base64url, Kollation ascii_bin (Groß-/Kleinschreibung
 *   zählt – sonst würden „ähnliche“ Tokens dasselbe Bild treffen). Gelöscht wird weich (deleted_at/deleted_by,
 *   0 = automatisches Aufräumen), die Datei wird dabei entfernt. `format` zusätzlich zur Vorgabe: der Content-Type der
 *   Auslieferung kommt aus diesem gespeicherten, serverseitig erkannten Format (nie aus Client-Angaben).
 * - social_posts.upload_id / social_profiles.avatar_upload_id: Verweis auf das eigene Foto (NULL = feste Auswahl wie
 *   bisher). Mit Index für das Aufräumen („wird das Bild noch verwendet?“).
 * Rein additiv und wiederholbar (IF NOT EXISTS / addColumnIfMissing), Bestandsdaten unverändert, kein Backup nötig.
 */
const v095: Migration = {
  version: 95,
  name: 'uploaded_image',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`uploaded_image\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`token\` CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'zufällig (crypto), Teil der URL und des Dateinamens',
      \`character_id\` INT NOT NULL,
      \`account_id\` INT NOT NULL,
      \`purpose\` VARCHAR(32) NOT NULL COMMENT 'z. B. social_post, social_avatar',
      \`format\` ENUM('jpeg','png','webp') NOT NULL,
      \`bytes\` INT UNSIGNED NOT NULL,
      \`width\` SMALLINT UNSIGNED NOT NULL,
      \`height\` SMALLINT UNSIGNED NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`deleted_at\` DATETIME NULL DEFAULT NULL,
      \`deleted_by\` INT NULL DEFAULT NULL COMMENT 'Account des Teammitglieds; 0 = automatisch (unbenutzt)',
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_uploaded_image_token\` (\`token\`),
      KEY \`idx_uploaded_image_character\` (\`character_id\`, \`created_at\`),
      KEY \`idx_uploaded_image_cleanup\` (\`deleted_at\`, \`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    for (const [table, column, definition, index] of UPLOAD_SOCIAL_COLUMNS) {
      if (!(await ctx.tableExists(table))) {
        ctx.log(`${table} fehlt – Spalte ${column} übersprungen`);
        continue;
      }
      await ctx.addColumnIfMissing(table, column, definition);
      await ctx.db.execute(`CREATE INDEX IF NOT EXISTS \`${index}\` ON \`${table}\` (\`${column}\`)`);
    }
  },
};

export const UPLOAD_MIGRATIONS: readonly Migration[] = [v095];
