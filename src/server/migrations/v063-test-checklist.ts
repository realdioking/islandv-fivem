import type { Migration } from '../core/migrations';

/**
 * V063 (13.12.2026, Betreiberwunsch „/checkliste ingame“): gemeinsamer Teststand der Ingame-Testcheckliste
 * (devtools/checklist.ts, nur Testserver). Eine Zeile je Punkt (Kennung aus scripts/gen-testcheckliste.mjs), zuletzt
 * gesetzter Status (offen/ok/fehler) mit Notiz sowie wer (Account, Charaktername) und wann.
 * Punkte, die später aus der Markdown-Datei verschwinden, bleiben erhalten und werden nur nicht mehr angezeigt.
 * Rein additiv.
 */
const v063: Migration = {
  version: 63,
  name: 'test_checklist',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`test_checklist\` (
      \`item_id\` VARCHAR(16) NOT NULL COMMENT 'Kennung des Punkts (scripts/gen-testcheckliste.mjs)',
      \`status\` VARCHAR(8) NOT NULL DEFAULT 'offen' COMMENT 'offen, ok, fehler',
      \`note\` VARCHAR(255) NOT NULL DEFAULT '',
      \`account_id\` INT NOT NULL COMMENT 'Account der letzten Änderung',
      \`character_name\` VARCHAR(64) NOT NULL DEFAULT '' COMMENT 'Charaktername der letzten Änderung',
      \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (\`item_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const TEST_CHECKLIST_MIGRATIONS: readonly Migration[] = [v063];
