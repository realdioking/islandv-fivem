import type { Migration, MigrationContext } from '../core/migrations';
import { createLogger } from '../core/logger';

/**
 * V064 (13.12.2026, Betreiberentscheidung „First-Connect + Discord“): Accounts werden beim ersten Verbinden angelegt
 * und an Rockstar-Lizenz + Discord-ID gebunden (auth/registration.ts, auth/login.ts).
 *
 * - account_tokens.first_seen: wann eine Geräte-Kennung (GetPlayerToken) zum ersten Mal an diesem Account gesehen
 *   wurde (V001 hatte nur last_seen). Für Bestandszeilen gilt der Migrationszeitpunkt. Die Suche „welche Accounts
 *   teilen diese Kennung“ nutzt den vorhandenen Primärschlüssel (`token`, `account_id`) – kein weiterer Index nötig.
 * - account.discordID: normaler Index `idx_account_discord` für die Abfragen beim Verbinden (Ban über Discord-ID,
 *   Zuordnung, Neuanlage) – bisher ohne Index (Vollscan je Verbindung).
 * - Eindeutigkeit Discord-ID: `discordID` ist BIGINT NOT NULL mit 0 = „nicht verknüpft“; ein eindeutiger Index direkt
 *   auf der Spalte scheitert an den vielen 0. Wie V058: VIRTUELLE Hilfsspalte `discord_unique` = NULLIF(discordID, 0)
 *   mit UNIQUE-Index (NULL beliebig oft, jede echte ID nur einmal). Belegt keinen Speicher, wird von keinem Code
 *   geschrieben.
 * - Eindeutigkeit Accountname: UNIQUE-Index auf account.username (Kollation utf8mb4_general_ci → ohne Rücksicht auf
 *   Groß-/Kleinschreibung, genau wie der Login-Vergleich).
 *
 * Bestehende Daten werden NICHT verändert: Gibt es schon Dubletten, wird der jeweilige Index nicht angelegt und eine
 * Warnung mit den Dubletten und dem SQL zum späteren Nachholen geloggt. Die Neuanlage ist zusätzlich prozessweit
 * serialisiert und prüft in einer Transaktion (registration.ts) – ohne Index bleibt sie also korrekt, nur nicht gegen
 * fremde Schreiber (Website/ACP) abgesichert.
 */
const log = createLogger('migrate');

export const ACCOUNT_DISCORD_INDEX = 'idx_account_discord';
export const ACCOUNT_DISCORD_UNIQUE_COLUMN = 'discord_unique';
export const ACCOUNT_DISCORD_UNIQUE_INDEX = 'uq_account_discord';
export const ACCOUNT_USERNAME_UNIQUE_INDEX = 'uq_account_username';
export const ACCOUNT_DISCORD_UNIQUE_SQL = `ALTER TABLE \`account\` ADD UNIQUE INDEX \`${ACCOUNT_DISCORD_UNIQUE_INDEX}\` (\`${ACCOUNT_DISCORD_UNIQUE_COLUMN}\`)`;
export const ACCOUNT_USERNAME_UNIQUE_SQL = `ALTER TABLE \`account\` ADD UNIQUE INDEX \`${ACCOUNT_USERNAME_UNIQUE_INDEX}\` (\`username\`)`;

async function indexExists(ctx: MigrationContext, table: string, index: string): Promise<boolean> {
  const rows = await ctx.db.query(
    'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1',
    [table, index],
  );
  return rows.length > 0;
}

const v064: Migration = {
  version: 64,
  name: 'account_first_connect',
  async up(ctx) {
    await ctx.addColumnIfMissing('account_tokens', 'first_seen', "DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'erstmals an diesem Account gesehen (V064)'");

    if (!(await indexExists(ctx, 'account', ACCOUNT_DISCORD_INDEX))) {
      await ctx.db.execute(`ALTER TABLE \`account\` ADD INDEX \`${ACCOUNT_DISCORD_INDEX}\` (\`discordID\`)`);
      ctx.log(`Index ${ACCOUNT_DISCORD_INDEX} angelegt`);
    }

    await ctx.addColumnIfMissing(
      'account',
      ACCOUNT_DISCORD_UNIQUE_COLUMN,
      "BIGINT AS (NULLIF(`discordID`, 0)) VIRTUAL COMMENT 'nur für den eindeutigen Index (V064), wird von MariaDB berechnet'",
    );
    if (!(await indexExists(ctx, 'account', ACCOUNT_DISCORD_UNIQUE_INDEX))) {
      const dupes = await ctx.db.query<{ v: string; c: number }>(
        'SELECT `discordID` AS `v`, COUNT(*) AS `c` FROM `account` WHERE `discordID` <> 0 GROUP BY `discordID` HAVING `c` > 1',
      );
      if (dupes.length > 0) {
        log.warn(
          `V064: Discord-IDs an mehreren Accounts (${dupes.map((d) => `${String(d.v)} ×${Number(d.c)}`).join(', ')}) – eindeutiger Index NICHT angelegt, ` +
            `Daten unverändert. Bitte Dubletten bereinigen und danach ausführen: ${ACCOUNT_DISCORD_UNIQUE_SQL}`,
        );
      } else {
        await ctx.db.execute(ACCOUNT_DISCORD_UNIQUE_SQL);
        ctx.log(`Eindeutiger Index ${ACCOUNT_DISCORD_UNIQUE_INDEX} auf account.${ACCOUNT_DISCORD_UNIQUE_COLUMN} angelegt`);
      }
    }

    if (!(await indexExists(ctx, 'account', ACCOUNT_USERNAME_UNIQUE_INDEX))) {
      const dupes = await ctx.db.query<{ v: string; c: number }>(
        'SELECT `username` AS `v`, COUNT(*) AS `c` FROM `account` GROUP BY `username` HAVING `c` > 1',
      );
      if (dupes.length > 0) {
        log.warn(
          `V064: Accountnamen mehrfach vergeben (${dupes.map((d) => `${String(d.v)} ×${Number(d.c)}`).join(', ')}) – eindeutiger Index NICHT angelegt, ` +
            `Daten unverändert. Bitte Dubletten bereinigen und danach ausführen: ${ACCOUNT_USERNAME_UNIQUE_SQL}`,
        );
      } else {
        await ctx.db.execute(ACCOUNT_USERNAME_UNIQUE_SQL);
        ctx.log(`Eindeutiger Index ${ACCOUNT_USERNAME_UNIQUE_INDEX} auf account.username angelegt`);
      }
    }
  },
};

export const ACCOUNT_FIRST_CONNECT_MIGRATIONS: readonly Migration[] = [v064];
