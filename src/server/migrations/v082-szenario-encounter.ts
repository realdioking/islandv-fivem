import type { Migration } from '../core/migrations';

/** Neue Spalten von szenario_result (V082) in Reihenfolge – auch in tests/migrations.test.ts geprüft */
export const SZENARIO_ENCOUNTER_COLUMNS: readonly (readonly [column: string, definition: string])[] = [
  ['state_members_peak', "SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'SZCAP: höchste Zahl Staat im Dienst im Umkreis'"],
  ['bad_members_peak', "SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'SZCAP: höchste Zahl Mitglieder der Starterfraktion im Umkreis'"],
  ['state_vehicles_peak', "SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'SZCAP: höchste Zahl Staatsfahrzeuge im Umkreis'"],
  ['bad_vehicles_peak', "SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'SZCAP: höchste Zahl Fahrzeuge der Starterfraktion im Umkreis'"],
  ['fight', "TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'SZCAP: Waffentreffer zwischen den Seiten im Umkreis'"],
  ['state_alive', "SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'SZCAP: Lebende Staat im Umkreis am Ende'"],
  ['bad_alive', "SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'SZCAP: Lebende Angreifer im Umkreis am Ende'"],
  ['outcome', "VARCHAR(5) NULL DEFAULT NULL COMMENT 'SZCAP: done = Tresor auf, abort = abgebrochen (NULL = vor V082)'"],
  ['reason', "VARCHAR(16) NULL DEFAULT NULL COMMENT 'SZCAP: Wertungsgrund fight/fight_tie/no_fight/no_encounter/old_rule/no_state (NULL = vor V082)'"],
];

/**
 * V082 (14.12.2026, SZCAP – Betreiberwunsch dynamisches Cap nach Begegnung/Gefecht, docs/specs/SZCAP-begegnung-gefecht.md):
 * szenario_result (V065) bekommt die Zahlen der Begegnung (Spitzen Mitglieder/Fahrzeuge je Seite), ob es ein Gefecht
 * gab, die Lebenden je Seite am Ende, den Ausgang und den Wertungsgrund. Nicht gewertete Läufe werden ab jetzt mit
 * winner = 'none' gespeichert (Spalte VARCHAR(5) – keine Typänderung nötig).
 *
 * Rein additiv und wiederholbar (addColumnIfMissing): Bestandszeilen behalten ihre Werte, neue Spalten 0 bzw. NULL
 * (NULL = vor V082, gilt im Code als bisherige Regel). Keine Daten geändert, kein Backup nötig.
 */
const v082: Migration = {
  version: 82,
  name: 'szenario_encounter',
  async up(ctx) {
    if (!(await ctx.tableExists('szenario_result'))) {
      ctx.log('szenario_result fehlt – Begegnungs-Spalten übersprungen');
      return;
    }
    for (const [column, definition] of SZENARIO_ENCOUNTER_COLUMNS) await ctx.addColumnIfMissing('szenario_result', column, definition);
  },
};

export const SZENARIO_ENCOUNTER_MIGRATIONS: readonly Migration[] = [v082];
