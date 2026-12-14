import type { Migration } from '../core/migrations';

/**
 * V078 (Gesamtprüfung 13.12.2026, Fund Kaution): Kaution an die konkrete Haft binden.
 *
 * Bisher verfiel eine offene Kaution nur, wenn sie außerhalb der Haft abgerufen/bezahlt wurde. Wurde die Haft regulär
 * abgesessen und der Charakter später erneut (länger) eingesperrt, war die alte, niedrige Kaution wieder bezahlbar und
 * führte zur sofortigen Entlassung aus der NEUEN Haft; außerdem blockierte die alte Zeile eine neue Kaution.
 *
 * - characters.prisonStint: Zähler der Einweisungen (fraction/prison.ts setInCell erhöht ihn bei jeder Einweisung).
 *   Nicht Teil des Charakter-Speicherns (character.ts), wird nur von der Einweisung geschrieben.
 * - justice_bails.prison_stint: Einweisung, für die die Kaution festgesetzt wurde. Bestandszeilen bleiben NULL und
 *   gelten als Einweisung 0 – passt zu allen Häftlingen, die vor dieser Migration eingesperrt wurden.
 * Rein additiv und wiederholbar (addColumnIfMissing), keine Daten geändert.
 */
const v078: Migration = {
  version: 78,
  name: 'bail_stint',
  async up(ctx) {
    if (await ctx.tableExists('characters')) {
      await ctx.addColumnIfMissing('characters', 'prisonStint', "INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Zähler der Einweisungen ins Gefängnis (Kaution je Haft)'");
    } else ctx.log('characters fehlt – prisonStint übersprungen');
    if (await ctx.tableExists('justice_bails')) {
      await ctx.addColumnIfMissing('justice_bails', 'prison_stint', "INT UNSIGNED NULL DEFAULT NULL COMMENT 'characters.prisonStint beim Festsetzen (NULL = vor V078 = 0)'");
    } else ctx.log('justice_bails fehlt – prison_stint übersprungen');
  },
};

export const BAIL_STINT_MIGRATIONS: readonly Migration[] = [v078];
