import type { Migration } from '../core/migrations';

/**
 * V100 AKTEKLAERUNG (Betreiberentscheidung 15.12.2026, docs/specs/AKTEFALL-akten-faelle.md) – „Akte in Klärung“
 * (vorher „Fallüberprüfung“) befristet und begrenzt; Bußgeldmails gezielt je Akteneintrag.
 *
 * 1. `character_crime_case.review_until`: Ende der Klärung. Eine Klärung gilt nur, solange `review = 1` UND
 *    `review_until > NOW()` – danach ist der Fall ohne Tick wieder normal offen (Prüfung in jeder Abfrage,
 *    akte-cases.ts clarifyActiveSql/notInReviewSql). Die Dauer wird beim Setzen aus `akte.clarifyHours` festgeschrieben.
 * 2. `character_crime_case.review_count`: wie oft der Fall schon in Klärung gesetzt wurde (Grenze `akte.clarifyMaxTimes`).
 * 3. `character_emails.crime_id`: Akteneintrag, zu dem eine Bußgeldmail gehört (NULL = alte Mails, Blitzer, Erlass-Mails).
 *    Damit bezahlen Mail und Strafzettel-Schalter genau den richtigen Eintrag statt „irgendeinen“ gleichen Paragraphen.
 *
 * Bestand: Fälle, die schon als Fallüberprüfung markiert sind (V099), bekommen als Ende `review_at` + 72 Stunden
 * (Standard der neuen Einstellung) und zählen als einmal gesetzt; jemals markierte (inzwischen aufgehobene) Fälle zählen
 * ebenfalls einmal. Es wird nichts gelöscht; geändert werden nur die neuen, bis dahin leeren Spalten – trotzdem
 * `backupFirst` (Bestandszeilen werden angefasst). Wiederholbar: addColumnIfMissing, Nachtrag nur bei `review_until IS NULL`
 * bzw. `review_count = 0`.
 */
export const CLARIFY_DEFAULT_HOURS = 72;

const v100: Migration = {
  version: 100,
  name: 'akte_clarify',
  backupFirst: true,
  async up(ctx) {
    if (await ctx.tableExists('character_crime_case')) {
      await ctx.addColumnIfMissing('character_crime_case', 'review_until', "DATETIME NULL DEFAULT NULL COMMENT 'Akte in Klärung: gilt bis (danach wieder offen)'");
      await ctx.addColumnIfMissing('character_crime_case', 'review_count', "TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Akte in Klärung: wie oft gesetzt (Grenze akte.clarifyMaxTimes)'");
      const until = await ctx.db.execute(
        'UPDATE `character_crime_case` SET `review_until` = DATE_ADD(COALESCE(`review_at`, NOW()), INTERVAL ? HOUR) WHERE `review` = 1 AND `review_until` IS NULL',
        [CLARIFY_DEFAULT_HOURS],
      );
      const count = await ctx.db.execute('UPDATE `character_crime_case` SET `review_count` = 1 WHERE `review_count` = 0 AND (`review` = 1 OR `review_at` IS NOT NULL)');
      ctx.log(`Akte in Klärung: ${until.affectedRows} laufende Klärungen befristet, ${count.affectedRows} Fälle als einmal gesetzt gezählt`);
    } else {
      ctx.log('character_crime_case fehlt (V099) – Klärungsspalten übersprungen');
    }
    if (await ctx.tableExists('character_emails')) {
      await ctx.addColumnIfMissing('character_emails', 'crime_id', "INT UNSIGNED NULL DEFAULT NULL COMMENT 'AKTEKLAERUNG: Akteneintrag (character_crime.id) der Bußgeldmail'");
    }
  },
};

export const AKTE_CLARIFY_MIGRATIONS: readonly Migration[] = [v100];
