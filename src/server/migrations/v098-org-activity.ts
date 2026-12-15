import type { Migration } from '../core/migrations';

/**
 * V098 ORGACT (Betreiberwunsch 14.12.2026, docs/specs/ORGACT-aktivitaet-protokoll.md) – „Aktivität“ (Online-Zeit als
 * Mitglied) und „Protokoll“ für Gangs (Darknet-App) und Unternehmen (Unternehmens-App).
 * Rein additiv, wiederholbar (IF NOT EXISTS / addColumnIfMissing), keine Bestandsdaten geändert (kein Backup nötig).
 *
 * 1. faction_service_log.owner_type (TINYINT, Standard 0): 0 = Fraktion (alle Bestandszeilen), 1 = Unternehmen. Bei 1
 *    steht in `faction_id` die business.id. Entscheidung „Spalte statt eigener Tabelle“: Schreiben (logService/
 *    logBusinessAction), Anzeige (serviceLogPage), Kürzen der Texte und der tägliche Aufräumjob (30 Tage, nur mit
 *    Sicherung) bleiben EIN Code-Pfad – eine zweite Tabelle hätte jede dieser Funktionen verdoppelt. Neuer Index
 *    (owner_type, faction_id, character_id, created_at) für die Anzeige je Mitglied; der alte Index bleibt (Bestand).
 * 2. org_activity_session: ein Abschnitt je Mitgliedschaft und Login (Beginn/Ende), Organisation = Gang (owner_type
 *    'fraction', owner_id = fraction.id) bzw. Unternehmen ('business', business.id). Eigene Tabelle statt duty_session,
 *    weil duty_session Dienst, Spezialdienst, Rang und AFK-Sekunden erfasst, nach Fraktions-ID ausgewertet wird
 *    (Mindeststunden, Erfolge, Aufbewahrung) und Business-IDs mit Fraktions-IDs kollidieren würden.
 *    `last_seen` wird für alle offenen Abschnitte gemeinsam alle 5 Minuten mit EINER Abfrage fortgeschrieben (kein Tick
 *    je Spieler) – beim Start werden offene Abschnitte eines Absturzes mit diesem Wert geschlossen.
 */
export const ORGACT_LOG_COLUMN = [
  'faction_service_log',
  'owner_type',
  "TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'ORGACT: 0 = Fraktion (faction_id = fraction.id), 1 = Unternehmen (faction_id = business.id)'",
] as const;

const v098: Migration = {
  version: 98,
  name: 'org_activity',
  async up(ctx) {
    const [table, column, definition] = ORGACT_LOG_COLUMN;
    if (await ctx.tableExists(table)) {
      await ctx.addColumnIfMissing(table, column, definition);
      await ctx.db.execute('CREATE INDEX IF NOT EXISTS `idx_service_log_owner` ON `faction_service_log` (`owner_type`, `faction_id`, `character_id`, `created_at`)');
    } else ctx.log('faction_service_log fehlt (V094 nicht gelaufen) – owner_type übersprungen');
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`org_activity_session\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`owner_type\` ENUM('fraction','business') NOT NULL COMMENT 'Gang (fraction) oder Unternehmen (business)',
      \`owner_id\` INT NOT NULL COMMENT 'fraction.id bzw. business.id',
      \`character_id\` INT NOT NULL,
      \`started_at\` DATETIME NOT NULL,
      \`last_seen\` DATETIME NOT NULL COMMENT 'gemeinsamer Herzschlag (5 min) – Ende nach Absturz',
      \`ended_at\` DATETIME NULL DEFAULT NULL,
      \`end_reason\` VARCHAR(16) NULL DEFAULT NULL COMMENT 'leave, switch, left_org, shutdown, restart',
      PRIMARY KEY (\`id\`),
      KEY \`idx_org_activity_member\` (\`owner_type\`, \`owner_id\`, \`character_id\`, \`started_at\`),
      KEY \`idx_org_activity_owner_end\` (\`owner_type\`, \`owner_id\`, \`ended_at\`),
      KEY \`idx_org_activity_started\` (\`started_at\`),
      KEY \`idx_org_activity_open\` (\`ended_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const ORGACT_MIGRATIONS: readonly Migration[] = [v098];
