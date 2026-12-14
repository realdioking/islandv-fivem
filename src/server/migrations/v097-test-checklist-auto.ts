import type { Migration } from '../core/migrations';

/**
 * V097 CHECKAUTO (14.12.2026): Ingame-Testcheckliste (devtools/checklist.ts, nur Testserver) – automatische Erkennung
 * und HUD-Pins.
 *
 * - `test_checklist_auto`: je Punkt die ERSTE automatische Erkennung (Auslöser, Account, Charaktername, Zeitpunkt).
 *   Getrennt von `test_checklist` (V063), damit der manuell gesetzte Status nie überschrieben wird – ein automatischer
 *   Haken ist ein Hinweis, keine Abnahme.
 * - `test_checklist_pin`: bis zu drei angepinnte Punkte je Account (Grenze prüft der Server), überleben Relog.
 *
 * Rein additiv, wiederholbar (IF NOT EXISTS), keine Bestandsdaten berührt, kein Backup nötig.
 */
const v097: Migration = {
  version: 97,
  name: 'test_checklist_auto',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`test_checklist_auto\` (
      \`item_id\` VARCHAR(16) NOT NULL COMMENT 'Kennung des Punkts (scripts/gen-testcheckliste.mjs)',
      \`trigger_key\` VARCHAR(80) NOT NULL COMMENT 'Auslöser, z. B. cmd:/defcon, event:name, hook:name',
      \`account_id\` INT NOT NULL COMMENT 'Account, bei dem erkannt wurde',
      \`character_name\` VARCHAR(64) NOT NULL DEFAULT '',
      \`detected_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`item_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`test_checklist_pin\` (
      \`account_id\` INT NOT NULL,
      \`item_id\` VARCHAR(16) NOT NULL COMMENT 'Kennung des Punkts (scripts/gen-testcheckliste.mjs)',
      \`pinned_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`account_id\`, \`item_id\`),
      KEY \`idx_test_checklist_pin_item\` (\`item_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const TEST_CHECKLIST_AUTO_MIGRATIONS: readonly Migration[] = [v097];
