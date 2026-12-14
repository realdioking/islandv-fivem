import type { Migration } from '../core/migrations';

/** Name des Index auf character_emails (auch in tests/migrations.test.ts geprüft) */
export const EMAIL_INDEX = 'idx_emails_char_read';

/**
 * V077 (Gesamtprüfung 13.12.2026, Performance-Fund 1): Index für character_emails.
 *
 * Das Basisschema (islandv_rageNEW.sql) hat auf character_emails nur den PRIMARY KEY. Alle Abfragen filtern aber nach
 * `character_id`: Ungelesen-Zähler (character/states.ts, WHERE character_id IN (…) AND `read` = 0 GROUP BY character_id),
 * E-Mail-Liste (laptop/email.ts, ORDER BY date), offene Bußgelder (email.ts: fine > 0 AND paid = 0), Begleichen nach
 * Paragraph (laptop/akte.ts, world/service-points.ts). Ohne Index war jede dieser Abfragen ein Volltabellen-Scan, und
 * die UPDATEs sperrten unter InnoDB/REPEATABLE READ alle gelesenen Zeilen (gleichzeitige insertMail warteten).
 * (character_id, read) deckt den Zähler vollständig aus dem Index ab; alle anderen Abfragen nutzen das Präfix
 * character_id (je Charakter nur wenige Zeilen). Rein additiv, wiederholbar, keine Daten geändert.
 */
const v077: Migration = {
  version: 77,
  name: 'email_index',
  async up(ctx) {
    if (!(await ctx.tableExists('character_emails'))) {
      ctx.log('character_emails fehlt – Index übersprungen');
      return;
    }
    await ctx.db.execute(`CREATE INDEX IF NOT EXISTS \`${EMAIL_INDEX}\` ON \`character_emails\` (\`character_id\`, \`read\`)`);
  },
};

export const EMAIL_INDEX_MIGRATIONS: readonly Migration[] = [v077];
