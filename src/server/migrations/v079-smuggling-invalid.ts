import type { Migration } from '../core/migrations';

/** Spaltendefinition log_smuggling.result nach V079 (auch in tests/migrations.test.ts geprüft) */
export const SMUGGLE_RESULT_ENUM = "ENUM('started','delivered','dead','left','timeout','lost','cancelled','invalid') NOT NULL";

/**
 * V079 (Gesamtprüfung 13.12.2026, Schmuggel-Fund 1): Ergebnis „invalid“ für log_smuggling.result.
 *
 * economy/smuggling.ts lässt eine Lieferung jetzt scheitern, wenn die Spielerposition zwischen zwei Servertakten
 * unplausibel springt, ohne dass der Server den Spieler versetzt hat (Teleport-Verdacht, wie races.ts invalidRun).
 * Damit das im Schmuggel-Protokoll von „lost“ (Kiste weg) unterscheidbar bleibt, bekommt das ENUM einen neuen Wert am
 * Ende. Rein additiv: vorhandene Werte und Zeilen bleiben unverändert (MariaDB ändert dabei nur die Metadaten),
 * wiederholbar (übersprungen, wenn der Wert schon da ist oder die Tabelle fehlt).
 */
const v079: Migration = {
  version: 79,
  name: 'smuggling_invalid_result',
  async up(ctx) {
    if (!(await ctx.tableExists('log_smuggling'))) {
      ctx.log('log_smuggling fehlt – Ergebnis „invalid“ übersprungen');
      return;
    }
    const [r] = await ctx.db.query<{ t: unknown }>(
      "SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'log_smuggling' AND COLUMN_NAME = 'result' LIMIT 1",
    );
    if (String(r?.t ?? '').includes("'invalid'")) return;
    await ctx.db.execute(`ALTER TABLE \`log_smuggling\` MODIFY COLUMN \`result\` ${SMUGGLE_RESULT_ENUM}`);
  },
};

export const SMUGGLING_INVALID_MIGRATIONS: readonly Migration[] = [v079];
