import type { Migration } from '../core/migrations';
import { ident } from '../core/migrations';

/**
 * V107 RENAME (Betreiber 16.12.2026: „überall wo … Los Santos Medical Department oder LSMD steht → San Andreas Medical
 * Department/SAMD, Los Santos Police Department/LSPD → San Andreas Police Department/SAPD, Department of Justice/DOJ →
 * Government/GOV“). Ändert nur sichtbare Namensspalten der Bestandsdaten; Fraktions-IDs, Schlüssel und Verweise bleiben.
 * Belegt (Bestands-Dump islandv_rageNEW.sql, 16.12.2026): Vorkommen in doors.name (181), clothitem.clothName,
 * jumppoint.description, vehicles_dumb.displayName, garages.garageName, fraction_interaction.name, shop.name/description,
 * cloth_change.Name, ped.description, fraction.name (id 6 „Department of Justice“), fraction_enter.name, blips.name.
 * clothitem.notiz (Kategorienotiz, vom Port nicht gelesen/angezeigt) bleibt unverändert.
 * Ersetzt wird ganzwortig und mit Groß-/Kleinschreibung (REGEXP_REPLACE, Muster mit (?-i) und Wortgrenzen; MariaDB ≥ 10.0.5),
 * damit Teilwörter und andere Schreibweisen (z. B. „Doj“) unberührt bleiben.
 * Mehrfach ausführbar (zweiter Lauf findet nichts mehr). Läuft nach einem vollständigen Backup (backupFirst).
 */
export const NAME_COLUMNS: readonly (readonly [table: string, column: string])[] = [
  ['doors', 'name'],
  ['clothitem', 'clothName'],
  ['jumppoint', 'description'],
  ['vehicles_dumb', 'displayName'],
  ['garages', 'garageName'],
  ['fraction_interaction', 'name'],
  ['shop', 'name'],
  ['shop', 'description'],
  ['cloth_change', 'Name'],
  ['ped', 'description'],
  ['fraction', 'name'],
  ['fraction_enter', 'name'],
  ['blips', 'name'],
];
/** [Muster (PCRE, ganzwortig, (?-i) = Groß-/Kleinschreibung beachten), Ersatz] – lange Namen vor den Kürzeln */
export const RENAMES: readonly (readonly [pattern: string, replacement: string])[] = [
  ['(?-i)Los Santos Medical Department', 'San Andreas Medical Department'],
  ['(?-i)Los Santos Police Department', 'San Andreas Police Department'],
  ['(?-i)Department of Justice', 'Government'],
  ['(?-i)\\bLSMD\\b', 'SAMD'],
  ['(?-i)\\bLSPD\\b', 'SAPD'],
  ['(?-i)\\bDOJ\\b', 'GOV'],
];

const v107: Migration = {
  version: 107,
  name: 'fraction_display_names',
  backupFirst: true,
  async up(ctx) {
    for (const [table, column] of NAME_COLUMNS) {
      if (!(await ctx.tableExists(table)) || !(await ctx.columnExists(table, column))) continue;
      const col = ident(column);
      let changed = 0;
      for (const [pattern, replacement] of RENAMES) {
        try {
          const r = await ctx.db.execute(`UPDATE ${ident(table)} SET ${col} = REGEXP_REPLACE(${col}, ?, ?) WHERE ${col} REGEXP ?`, [pattern, replacement, pattern]);
          changed += r.affectedRows;
        } catch (e) {
          ctx.log(`FEHLER ${table}.${column} (${pattern}): ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      if (changed > 0) ctx.log(`${table}.${column}: ${changed} Änderung(en)`);
    }
  },
};

export const FRACTION_NAME_MIGRATIONS: readonly Migration[] = [v107];
