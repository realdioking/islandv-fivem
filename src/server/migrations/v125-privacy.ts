import type { Migration } from '../core/migrations';

/**
 * V125 PRIVACY (Betreiber 18.12.2026: Datenschutz-Lücken schließen). Rein additiv: Löschaufträge nach Art. 17 DSGVO.
 * Das Web-ACP legt einen Auftrag an (status 'pending'); ausgeführt wird beim nächsten Serverstart vor dem Laden der Welt
 * (admin/privacy.ts runPendingErasures). `pending_slot` = 1 solange offen, sonst NULL – der eindeutige Schlüssel
 * (account_id, pending_slot) lässt so höchstens einen offenen Auftrag je Account zu. Erledigte Aufträge bleiben als
 * Nachweis (nur IDs, Grund, Ergebnis).
 */
const v125: Migration = {
  version: 125,
  name: 'privacy_erasure',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`privacy_erasure\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`account_id\` INT NOT NULL,
      \`requested_by\` INT NOT NULL COMMENT 'account.id des Teammitglieds',
      \`reason\` VARCHAR(200) NOT NULL DEFAULT '' COMMENT 'z. B. Ticket-Nummer der Anfrage',
      \`status\` VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT 'pending, done, cancelled',
      \`pending_slot\` TINYINT NULL DEFAULT 1,
      \`requested_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`finished_at\` DATETIME NULL DEFAULT NULL,
      \`kept_account\` TINYINT(1) NULL DEFAULT NULL COMMENT '1 = Account wegen Bann behalten',
      \`result\` TEXT NULL DEFAULT NULL,
      PRIMARY KEY (\`id\`),
      UNIQUE KEY \`uq_privacy_erasure_pending\` (\`account_id\`, \`pending_slot\`),
      KEY \`idx_privacy_erasure_status\` (\`status\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const PRIVACY_MIGRATIONS: readonly Migration[] = [v125];
