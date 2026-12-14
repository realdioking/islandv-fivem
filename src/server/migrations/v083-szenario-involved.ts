import type { Migration } from '../core/migrations';

/** Neue Spalten von szenario_result (V083) in Reihenfolge – auch in tests/migrations.test.ts geprüft */
export const SZENARIO_INVOLVED_COLUMNS: readonly (readonly [column: string, definition: string])[] = [
  ['state_involved', "SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'SZCAP 14.12.2026: am Gefecht beteiligte Staat-Spieler (getroffen oder selbst getroffen)'"],
  ['bad_involved', "SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'SZCAP 14.12.2026: am Gefecht beteiligte Angreifer (getroffen oder selbst getroffen)'"],
];

/**
 * V083 (14.12.2026, SZCAP Betreiber-Entscheidung 3 – „mitglieder nur gezählt … wenn sie … mit machen bei der
 * schießerei“, docs/specs/SZCAP-begegnung-gefecht.md): szenario_result (V065/V082) bekommt die Zahl der Beteiligten je
 * Seite. Ab V083 bedeuten state_alive/bad_alive „lebende Beteiligte im Umkreis am Ende“ (vorher: alle Lebenden der Seite
 * im Umkreis); die Spitzen state_members_peak/bad_members_peak bleiben Anwesende (nur Information, nie Wertung).
 *
 * Rein additiv und wiederholbar (addColumnIfMissing): Bestandszeilen behalten ihre Werte, neue Spalten 0. Keine Daten
 * geändert, kein Backup nötig.
 */
const v083: Migration = {
  version: 83,
  name: 'szenario_involved',
  async up(ctx) {
    if (!(await ctx.tableExists('szenario_result'))) {
      ctx.log('szenario_result fehlt – Beteiligten-Spalten übersprungen');
      return;
    }
    for (const [column, definition] of SZENARIO_INVOLVED_COLUMNS) await ctx.addColumnIfMissing('szenario_result', column, definition);
  },
};

export const SZENARIO_INVOLVED_MIGRATIONS: readonly Migration[] = [v083];
