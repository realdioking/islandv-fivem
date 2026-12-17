import type { Migration } from '../core/migrations';

/**
 * V116 RULESROLE (Betreiber 17.12.2026): Regelwerk-Annahmen im Discord. Der Bot vergibt die Regelwerk-Rolle an alle, die
 * auf die Regelwerk-Nachricht reagiert haben, und vermerkt sie hier – spätere Abgleichsrunden fragen sie nicht erneut
 * an. Rein additiv (neue Tabelle).
 */
const v116: Migration = {
  version: 116,
  name: 'discord_rules_accepted',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`discord_rules_accepted\` (
      \`discord_id\` VARCHAR(20) NOT NULL,
      \`accepted_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`discord_id\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='RULESROLE: Regelwerk im Discord angenommen, Rolle vergeben'`);
  },
};

export const DISCORD_RULES_MIGRATIONS: readonly Migration[] = [v116];
