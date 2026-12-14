import type { Migration } from '../core/migrations';

/** Neue Spalten der IslaPic-Tabellen (auch in tests/islapic-accounts.test.ts geprüft) */
export const ISLAACC_COLUMNS: readonly (readonly [table: string, column: string, definition: string])[] = [
  ['social_profiles', 'owner_type', "ENUM('character','faction','business') NOT NULL DEFAULT 'character' COMMENT 'ISLAACC: Profil eines Charakters oder Organisationskonto'"],
  ['social_profiles', 'owner_id', "INT NULL DEFAULT NULL COMMENT 'ISLAACC: fraction.id bzw. business.id (NULL bei Charakterprofilen)'"],
  ['social_profiles', 'org_key', "VARCHAR(24) NULL DEFAULT NULL COMMENT 'ISLAACC: faction:<id> / business:<id> solange das Konto besteht (UNIQUE = eine Anlage je Organisation)'"],
  ['social_profiles', 'deleted_at', "DATETIME NULL DEFAULT NULL COMMENT 'ISLAACC: Organisationskonto aufgelöst (Organisation existiert nicht mehr)'"],
  ['social_posts', 'actor_character_id', "INT NULL DEFAULT NULL COMMENT 'ISLAACC: echter Charakter hinter einem Beitrag eines Organisationskontos'"],
  ['social_comments', 'actor_character_id', "INT NULL DEFAULT NULL COMMENT 'ISLAACC: echter Charakter hinter einem Kommentar eines Organisationskontos'"],
];

/** Indizes (Name, Tabelle, Spalten) */
export const ISLAACC_INDEXES: readonly (readonly [name: string, table: string, columns: string, unique: boolean])[] = [
  ['uq_social_profiles_org', 'social_profiles', '`org_key`', true],
  ['idx_social_profiles_owner', 'social_profiles', '`owner_type`, `owner_id`', false],
  ['idx_social_profiles_name', 'social_profiles', '`display_name`', false],
];

/**
 * V096 ISLAACC (Betreiberwunsch 14.12.2026, docs/specs/ISLAACC-islapic-konten.md): IslaPic-Profilsuche und
 * Organisationskonten (Fraktionen/Gangs/Unternehmen).
 *
 * Entscheidung „Spalten an social_profiles statt eigener Tabelle“: Alle IslaPic-Tabellen (Beiträge, Kommentare, Likes,
 * Follows, Meldungen) verweisen über `character_id` auf das Profil. Ein Organisationskonto ist ein normales Profil mit
 * NEGATIVER Profil-ID (Charakter-IDs sind immer positiv, die Spalten sind vorzeichenbehaftet) – so funktionieren Feed,
 * Profil, Likes, Kommentare, Folgen, Sperren und Meldungen ohne zweite Datenstruktur. `owner_type`/`owner_id` nennen
 * die Organisation, `org_key` (UNIQUE, NULL nach Auflösung) macht die automatische Anlage idempotent.
 *
 * - social_profiles: owner_type, owner_id, org_key, deleted_at (+ Indizes; Index auf display_name für die Suche –
 *   Präfixsuche nutzt ihn, der Handle hat schon uq_social_handle).
 * - social_posts/social_comments.actor_character_id: echter Charakter hinter Inhalten eines Organisationskontos (Audit).
 * - social_reports.target_id: INT UNSIGNED → BIGINT (verlustfreie Erweiterung), damit Meldungen gegen Profile mit
 *   negativer ID gespeichert werden können. Alle vorhandenen Werte bleiben unverändert.
 * - social_account_access: an Mitglieder vergebener Zugriff auf ein Organisationskonto.
 * - social_account_log: wer hat wann als Organisationskonto was getan (Beitrag, Kommentar, Like, Folgen, Profil,
 *   Kontowechsel, Zugriffsvergabe).
 * Additiv bzw. verlustfrei erweiternd, wiederholbar (IF NOT EXISTS / addColumnIfMissing), kein Bestandswert geändert,
 * kein Backup nötig.
 */
const v096: Migration = {
  version: 96,
  name: 'islapic_accounts',
  async up(ctx) {
    for (const [table, column, definition] of ISLAACC_COLUMNS) {
      if (!(await ctx.tableExists(table))) {
        ctx.log(`${table} fehlt – Spalte ${column} übersprungen`);
        continue;
      }
      await ctx.addColumnIfMissing(table, column, definition);
    }
    if (await ctx.tableExists('social_profiles')) {
      for (const [name, table, columns, unique] of ISLAACC_INDEXES) {
        await ctx.db.execute(`CREATE ${unique ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS \`${name}\` ON \`${table}\` (${columns})`);
      }
    }
    if (await ctx.tableExists('social_reports')) {
      await ctx.db.execute("ALTER TABLE `social_reports` MODIFY `target_id` BIGINT NOT NULL COMMENT 'Beitrags-/Kommentar-ID bzw. Profil-ID (negativ = Organisationskonto)'");
    }
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`social_account_access\` (
      \`profile_id\` INT NOT NULL COMMENT 'social_profiles.character_id des Organisationskontos (negativ)',
      \`character_id\` INT NOT NULL COMMENT 'Mitglied mit Zugriff',
      \`granted_by\` INT NOT NULL COMMENT 'Charakter-ID der vergebenden Leitung',
      \`granted_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`profile_id\`, \`character_id\`),
      KEY \`idx_social_account_access_char\` (\`character_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`social_account_log\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`profile_id\` INT NOT NULL COMMENT 'Organisationskonto',
      \`character_id\` INT NOT NULL COMMENT 'handelnder echter Charakter',
      \`account_id\` INT NOT NULL,
      \`action\` VARCHAR(24) NOT NULL,
      \`target\` VARCHAR(128) NOT NULL DEFAULT '',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_social_account_log_profile\` (\`profile_id\`, \`id\`),
      KEY \`idx_social_account_log_char\` (\`character_id\`, \`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const ISLAACC_MIGRATIONS: readonly Migration[] = [v096];
