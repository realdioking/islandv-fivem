import type { Migration } from '../core/migrations';
import { createLogger } from '../core/logger';

/**
 * V058 (13.12.2026): Dienstnummern serverweit eindeutig + Änderungsprotokoll (fraction/service-number.ts).
 *
 * Betreiber 13.12.2026: „es darf keine dienstnummer doppelt geben“ → eindeutig über alle Fraktionen.
 * `characters.dienstnummer` ist im Bestand `varchar(4) NOT NULL`; „keine Dienstnummer“ steht dort als '' (Kündigung,
 * /sf, Laptop-Kick schreiben ''). Ein eindeutiger Index direkt auf der Spalte würde an den vielen '' scheitern.
 * Deshalb eine VIRTUELLE Hilfsspalte `dienstnummer_unique` = NULLIF(dienstnummer, '') mit UNIQUE-Index: NULL darf
 * beliebig oft vorkommen, jede echte Nummer nur einmal. Die Spalte belegt keinen Speicherplatz in den Zeilen, ändert
 * keine Daten und wird von keinem Code geschrieben (MariaDB berechnet sie).
 *
 * Bestehende Daten werden NICHT verändert: Gibt es beim Anlegen schon doppelte Nummern, wird der Index nicht angelegt
 * und eine Warnung mit den Dubletten geloggt; die serverseitige Prüfung (service-number.ts) verhindert dann trotzdem
 * neue Dubletten, und `checkServiceNumberIndex` meldet beim Serverstart den fehlenden Index, bis das Team die
 * Dubletten bereinigt und den Index von Hand anlegt (SQL steht in der Warnung).
 *
 * log_service_number: jede Änderung (alt → neu, wer, wem, wann, Weg). Aufbewahrung 30 Tage (core/log-retention.ts,
 * Kategorie support). Indizes: (fraction_id, created_at) für „Letzte Änderungen“ im Verwaltungs-Tab, created_at für
 * die Log-Aufbewahrung.
 */
const log = createLogger('migrate');

export const SERVICE_NUMBER_INDEX = 'uq_characters_dienstnummer';
export const SERVICE_NUMBER_UNIQUE_COLUMN = 'dienstnummer_unique';
export const SERVICE_NUMBER_INDEX_SQL = `ALTER TABLE \`characters\` ADD UNIQUE INDEX \`${SERVICE_NUMBER_INDEX}\` (\`${SERVICE_NUMBER_UNIQUE_COLUMN}\`)`;

const v058: Migration = {
  version: 58,
  name: 'service_numbers',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`log_service_number\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`fraction_id\` INT NOT NULL COMMENT 'Fraktion des Beamten zum Zeitpunkt der Änderung',
      \`target_character_id\` INT NOT NULL,
      \`target_name\` VARCHAR(64) NOT NULL DEFAULT '',
      \`old_value\` VARCHAR(4) NOT NULL DEFAULT '' COMMENT 'leer = keine Dienstnummer',
      \`new_value\` VARCHAR(4) NOT NULL DEFAULT '' COMMENT 'leer = entfernt',
      \`actor_character_id\` INT NOT NULL,
      \`actor_name\` VARCHAR(64) NOT NULL DEFAULT '',
      \`source\` VARCHAR(16) NOT NULL COMMENT 'laptop, command',
      PRIMARY KEY (\`id\`),
      KEY \`idx_service_number_fraction_created\` (\`fraction_id\`, \`created_at\`),
      KEY \`idx_service_number_created\` (\`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);

    await ctx.addColumnIfMissing(
      'characters',
      SERVICE_NUMBER_UNIQUE_COLUMN,
      "VARCHAR(4) AS (NULLIF(`dienstnummer`, '')) VIRTUAL COMMENT 'nur für den eindeutigen Index (V058), wird von MariaDB berechnet'",
    );

    const existing = await ctx.db.query(
      'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1',
      ['characters', SERVICE_NUMBER_INDEX],
    );
    if (existing.length > 0) return;
    const dupes = await ctx.db.query<{ dienstnummer: string; c: number }>(
      "SELECT `dienstnummer`, COUNT(*) AS `c` FROM `characters` WHERE `dienstnummer` IS NOT NULL AND `dienstnummer` <> '' GROUP BY `dienstnummer` HAVING `c` > 1",
    );
    if (dupes.length > 0) {
      log.warn(
        `V058: Dienstnummern mehrfach vergeben (${dupes.map((d) => `${String(d.dienstnummer)} ×${Number(d.c)}`).join(', ')}) – eindeutiger Index NICHT angelegt, ` +
          `Daten unverändert. Bitte Dubletten bereinigen und danach ausführen: ${SERVICE_NUMBER_INDEX_SQL}`,
      );
      return;
    }
    await ctx.db.execute(SERVICE_NUMBER_INDEX_SQL);
    ctx.log(`Eindeutiger Index ${SERVICE_NUMBER_INDEX} auf characters.${SERVICE_NUMBER_UNIQUE_COLUMN} angelegt`);
  },
};

export const SERVICE_NUMBER_MIGRATIONS: readonly Migration[] = [v058];
