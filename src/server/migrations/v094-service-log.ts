import type { Migration } from '../core/migrations';

/**
 * V094 LAPSTAFF (Betreiberauftrag 14.12.2026, docs/specs/LAPSTAFF-dienstzeiten-protokoll.md) – Dienstprotokoll.
 * Rein additiv, wiederholbar (IF NOT EXISTS), keine Bestandsdaten geändert (kein Backup nötig).
 *
 * faction_service_log: eine Zeile je dienstbezogener Aktion eines Fraktionsmitglieds (fraction/service-log.ts logService):
 * Fraktion des Handelnden zum Zeitpunkt der Aktion, Charakter, kurzer Aktionsschlüssel, kurzer Zusatztext ohne
 * Geheimnisse, Ziel (Name/Akte-ID/Kennzeichen …), Zeitpunkt. Die Leitung (ab serviceLog.minRank) sieht im Laptop je
 * Mitglied die letzten serviceLog.retentionDays Tage (Standard 30); ältere Zeilen löscht ein täglicher Aufräumjob.
 *
 * Indizes: (faction_id, character_id, created_at) für die Anzeige je Mitglied (neueste zuerst, Seitenweise per id),
 * created_at für das Aufräumen.
 */
const v094: Migration = {
  version: 94,
  name: 'faction_service_log',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`faction_service_log\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`faction_id\` INT NOT NULL COMMENT 'Fraktion des Handelnden zum Zeitpunkt der Aktion',
      \`character_id\` INT NOT NULL COMMENT 'handelnder Charakter',
      \`action\` VARCHAR(32) NOT NULL COMMENT 'Aktionsschlüssel (fraction/service-log.ts SERVICE_ACTIONS)',
      \`detail\` VARCHAR(255) NOT NULL DEFAULT '' COMMENT 'kurzer Zusatztext, keine Geheimnisse',
      \`target\` VARCHAR(128) NOT NULL DEFAULT '' COMMENT 'Ziel (Name, Akte-ID, Kennzeichen …)',
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`id\`),
      KEY \`idx_service_log_member\` (\`faction_id\`, \`character_id\`, \`created_at\`),
      KEY \`idx_service_log_created\` (\`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const SERVICE_LOG_MIGRATIONS: readonly Migration[] = [v094];
