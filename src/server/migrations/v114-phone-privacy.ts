import type { Migration } from '../core/migrations';

/**
 * V114 PHONE2 (Betreiber 16.12.2026): Handy – Nummern blockieren, „Wo ist?“-Standortfreigaben, Klingel-/SMS-Ton je
 * Charakter. Rein additiv (drei neue Tabellen, keine bestehenden Daten berührt).
 *
 * - `character_phone_blocks`: Charakter blockiert eine Telefonnummer (Anrufe/SMS dieser Nummer werden abgelehnt).
 * - `character_location_shares`: `owner_id` gibt seinen Standort an `viewer_id` frei; sichtbar erst, wenn der
 *   Betrachter angenommen hat (`accepted` = 1) – beide Seiten müssen es wollen.
 * - `character_phone_settings`: gewählter Klingelton und SMS-Ton (Kennungen aus phone/tones.ts, serverseitig geprüft).
 */
const v114: Migration = {
  version: 114,
  name: 'phone_privacy',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`character_phone_blocks\` (
      \`characterID\` INT NOT NULL,
      \`number\` INT NOT NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`characterID\`, \`number\`),
      KEY \`idx_number\` (\`number\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='PHONE2: blockierte Nummern je Charakter'`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`character_location_shares\` (
      \`owner_id\` INT NOT NULL,
      \`viewer_id\` INT NOT NULL,
      \`accepted\` TINYINT(1) NOT NULL DEFAULT 0,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`owner_id\`, \`viewer_id\`),
      KEY \`idx_viewer\` (\`viewer_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='PHONE2: Wo ist? – Standortfreigaben'`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`character_phone_settings\` (
      \`characterID\` INT NOT NULL,
      \`ringtone\` VARCHAR(32) NOT NULL DEFAULT 'call',
      \`sms_tone\` VARCHAR(32) NOT NULL DEFAULT 'sms',
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`characterID\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='PHONE2: Klingel-/SMS-Ton je Charakter'`);
  },
};

export const PHONE_PRIVACY_MIGRATIONS: readonly Migration[] = [v114];
