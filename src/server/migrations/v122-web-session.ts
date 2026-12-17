import type { Migration } from '../core/migrations';

/**
 * V122 WEBSESSION (Betreiber 17.12.2026: „wenn man sich mit Discord einloggt, soll man eingeloggt bleiben, bis man sich
 * abmeldet“): Website-Sitzungen überstehen Neustarts. Gespeichert wird nur der SHA-256 des Cookie-Werts, nie das Cookie.
 * Rein additiv (neue Tabelle); geschrieben nur vom Website-Backend (Anmelden, Abmelden, „zuletzt gesehen“).
 */
const v122: Migration = {
  version: 122,
  name: 'web_session',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`web_session\` (
      \`token_hash\` CHAR(43) NOT NULL,
      \`account_id\` INT NOT NULL,
      \`discord_id\` VARCHAR(20) NOT NULL,
      \`discord_name\` VARCHAR(64) NOT NULL DEFAULT '',
      \`avatar\` VARCHAR(255) NULL,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`last_seen\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`token_hash\`),
      KEY \`idx_web_session_account\` (\`account_id\`),
      KEY \`idx_web_session_seen\` (\`last_seen\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='WEBSESSION: Website-Login (nur Hash des Cookies)'`);
  },
};

export const WEB_SESSION_MIGRATIONS: readonly Migration[] = [v122];
