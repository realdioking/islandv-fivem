import type { Migration } from '../core/migrations';

/**
 * V062 (13.12.2026, Betreiberwunsch Special Units): Commander der Sondereinheiten + Protokoll der Unit-Verwaltung
 * (fraction/special-unit.ts, fraction/codename.ts).
 *
 * - characters.unit_commander: Commander („2. Chef“) der Sondereinheit SEINER Fraktion (SWAT/HRT/Secret Service/SF).
 *   Eine Spalte statt vier wie bei den Chief-Feldern des Bestands (swatchief …): Die Unit ergibt sich eindeutig aus
 *   der Fraktion, und das Verlassen der Fraktion setzt die Spalte zurück (fraction/service-identity.ts). Höchstens
 *   `specialUnit.maxCommanders` je Unit – serverseitig in einer Transaktion mit FOR UPDATE geprüft.
 *   Index (fractionID, unit_commander) für das Zählen je Unit.
 * - log_special_unit: jede Änderung an Codename, Chief, Commander und Unit-Mitgliedschaft (alt → neu, wer, wem, wann,
 *   Weg). Aufbewahrung 30 Tage (core/log-retention.ts, Kategorie support). Indizes (fraction_id, created_at) und
 *   created_at (Log-Aufbewahrung).
 * Rein additiv, keine Bestandsdaten geändert (neue Spalte Standard 0).
 */
export const UNIT_COMMANDER_INDEX = 'idx_characters_unit_commander';

const v062: Migration = {
  version: 62,
  name: 'special_unit_roles',
  async up(ctx) {
    await ctx.addColumnIfMissing('characters', 'unit_commander', "TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Commander der Sondereinheit der eigenen Fraktion (V062)'");

    const idx = await ctx.db.query(
      'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1',
      ['characters', UNIT_COMMANDER_INDEX],
    );
    if (idx.length === 0) {
      await ctx.db.execute(`ALTER TABLE \`characters\` ADD INDEX \`${UNIT_COMMANDER_INDEX}\` (\`fractionID\`, \`unit_commander\`)`);
      ctx.log(`Index ${UNIT_COMMANDER_INDEX} angelegt`);
    }

    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`log_special_unit\` (
      \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
      \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`fraction_id\` INT NOT NULL COMMENT 'Fraktion der Unit',
      \`action\` VARCHAR(16) NOT NULL COMMENT 'codename, chief, commander, member',
      \`target_character_id\` INT NOT NULL,
      \`target_name\` VARCHAR(64) NOT NULL DEFAULT '',
      \`old_value\` VARCHAR(64) NOT NULL DEFAULT '',
      \`new_value\` VARCHAR(64) NOT NULL DEFAULT '',
      \`actor_character_id\` INT NOT NULL,
      \`actor_name\` VARCHAR(64) NOT NULL DEFAULT '',
      \`source\` VARCHAR(16) NOT NULL COMMENT 'laptop, command, leave …',
      PRIMARY KEY (\`id\`),
      KEY \`idx_special_unit_fraction_created\` (\`fraction_id\`, \`created_at\`),
      KEY \`idx_special_unit_created\` (\`created_at\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  },
};

export const SPECIAL_UNIT_MIGRATIONS: readonly Migration[] = [v062];
