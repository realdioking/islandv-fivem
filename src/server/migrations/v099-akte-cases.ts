import type { Migration } from '../core/migrations';
import type { Queryable } from '../core/db';

/**
 * V099 AKTEFALL (Betreiberwunsch 15.12.2026, docs/specs/AKTEFALL-akten-faelle.md) – Fälle als Unterkategorie der Akte.
 *
 * 1. Neue Tabelle `character_crime_case`: Fall je Person mit Pflicht-Titel (Begründung, max. 80 Zeichen), Ersteller
 *    (Charakter-ID, Name/Codename, Dienstnummer), Fraktion, Zeit, letzte Änderung, Fallüberprüfung (wer/wann/warum,
 *    zuletzt aufgehoben von/wann) und weiches Löschen (`deleted_at`/`deleted_by` – Fallzeile bleibt erhalten, damit
 *    archivierte Einträge ihren Fall-Titel behalten).
 * 2. `character_crime.case_id` (NULL = „Ohne Fall“) + Index; `character_crime_archive.case_id` (Fall bleibt beim
 *    Archivieren sichtbar).
 * 3. Altbestand: Je Person mit Akteneinträgen ohne Fall wird GENAU EIN Fall „Altbestand (vor Einführung der Fälle)“
 *    angelegt (legacy = 1, Ersteller „System (Übernahme)“) und ihre bisherigen Einträge werden ihm zugeordnet.
 *    Begründung: Im Bestand gibt es keine Gruppenkennung je Vergabe – eine Rekonstruktion über „Vergeben von“ + Uhrzeit
 *    wäre geraten und könnte Einträge falsch zusammenfassen. Ein Altbestand-Fall je Person ist eindeutig, verliert nichts
 *    und kann wie jeder Fall umbenannt oder als Fallüberprüfung markiert werden. Es wird nichts gelöscht; geändert wird
 *    nur die neue, bis dahin leere Spalte `case_id` – trotzdem `backupFirst` (Bestandszeilen werden angefasst).
 * Wiederholbar: IF NOT EXISTS / addColumnIfMissing; der Altbestand-Schritt greift nur auf Einträge mit `case_id IS NULL`
 * und legt keinen zweiten Altbestand-Fall für dieselbe Person an.
 */
export const LEGACY_CASE_TITLE = 'Altbestand (vor Einführung der Fälle)';
export const LEGACY_CASE_CREATOR = 'System (Übernahme)';

export const CASE_TABLE_SQL = `CREATE TABLE IF NOT EXISTS \`character_crime_case\` (
  \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  \`character_id\` INT UNSIGNED NOT NULL COMMENT 'Person, deren Akte den Fall enthält',
  \`title\` VARCHAR(80) NOT NULL COMMENT 'Pflicht-Begründung/Titel, z. B. Raubüberfall Juwelier',
  \`legacy\` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = Altbestand aus V099',
  \`creator_character_id\` INT UNSIGNED NULL DEFAULT NULL,
  \`creator_name\` VARCHAR(128) NOT NULL DEFAULT '' COMMENT 'Rang + Name bzw. Codename (wie Vergeben von)',
  \`creator_service_number\` VARCHAR(32) NOT NULL DEFAULT '',
  \`fraction_id\` INT NULL DEFAULT NULL,
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` DATETIME NULL DEFAULT NULL,
  \`updated_by\` VARCHAR(128) NOT NULL DEFAULT '',
  \`review\` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = Fallüberprüfung: zählt nicht zu Haft/Einsatzkosten',
  \`review_by_character_id\` INT UNSIGNED NULL DEFAULT NULL,
  \`review_by_name\` VARCHAR(128) NOT NULL DEFAULT '',
  \`review_reason\` VARCHAR(120) NOT NULL DEFAULT '',
  \`review_at\` DATETIME NULL DEFAULT NULL,
  \`review_cleared_by\` VARCHAR(128) NOT NULL DEFAULT '',
  \`review_cleared_at\` DATETIME NULL DEFAULT NULL,
  \`deleted_at\` DATETIME NULL DEFAULT NULL,
  \`deleted_by\` VARCHAR(128) NOT NULL DEFAULT '',
  PRIMARY KEY (\`id\`),
  KEY \`idx_case_character\` (\`character_id\`, \`deleted_at\`),
  KEY \`idx_case_review\` (\`review\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`;

/** Altbestand: je Person ein Fall, Einträge ohne Fall zuordnen. Liefert die Zahl der zugeordneten Einträge. */
export async function migrateLegacyCrimes(q: Queryable): Promise<{ cases: number; crimes: number }> {
  const ins = await q.execute(
    'INSERT INTO `character_crime_case` (`character_id`, `title`, `legacy`, `creator_character_id`, `creator_name`, `fraction_id`, `created_at`) ' +
      'SELECT cc.`character_id`, ?, 1, NULL, ?, NULL, NOW() FROM `character_crime` cc ' +
      'WHERE cc.`case_id` IS NULL AND NOT EXISTS (SELECT 1 FROM `character_crime_case` lk WHERE lk.`character_id` = cc.`character_id` AND lk.`legacy` = 1) ' +
      'GROUP BY cc.`character_id`',
    [LEGACY_CASE_TITLE, LEGACY_CASE_CREATOR],
  );
  const upd = await q.execute(
    'UPDATE `character_crime` cc JOIN `character_crime_case` lk ON lk.`character_id` = cc.`character_id` AND lk.`legacy` = 1 AND lk.`deleted_at` IS NULL ' +
      'SET cc.`case_id` = lk.`id` WHERE cc.`case_id` IS NULL',
  );
  return { cases: ins.affectedRows, crimes: upd.affectedRows };
}

const v099: Migration = {
  version: 99,
  name: 'akte_cases',
  backupFirst: true,
  async up(ctx) {
    await ctx.db.execute(CASE_TABLE_SQL);
    if (!(await ctx.tableExists('character_crime'))) {
      ctx.log('character_crime fehlt – case_id und Altbestand übersprungen');
      return;
    }
    await ctx.addColumnIfMissing('character_crime', 'case_id', "INT UNSIGNED NULL DEFAULT NULL COMMENT 'AKTEFALL: Fall (character_crime_case.id), NULL = ohne Fall'");
    await ctx.db.execute('CREATE INDEX IF NOT EXISTS `idx_crime_case` ON `character_crime` (`case_id`)');
    if (await ctx.tableExists('character_crime_archive')) {
      await ctx.addColumnIfMissing('character_crime_archive', 'case_id', "INT UNSIGNED NULL DEFAULT NULL COMMENT 'AKTEFALL: Fall des archivierten Eintrags'");
    }
    const r = await migrateLegacyCrimes(ctx.db);
    ctx.log(`Altbestand: ${r.cases} Fälle angelegt, ${r.crimes} Akteneinträge zugeordnet`);
  },
};

export const AKTE_CASE_MIGRATIONS: readonly Migration[] = [v099];
