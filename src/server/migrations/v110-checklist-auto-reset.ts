import type { Migration } from '../core/migrations';

/**
 * V110 CHECKRESET (Betreiber 16.12.2026: „Die 2 offenen Punkte kannst du gerne auch angehen“): Bis CHECKLIST3 (2420fde)
 * zählte jedes bloße Auslösen eines Befehls/Events als automatische Erkennung – auch wenn danach eine Fehlermeldung kam.
 * Diese alten Einträge in `test_checklist_auto` sind deshalb nicht belastbar und werden entfernt, damit nur noch echte
 * Erfolge (ohne rote Meldung) als „Erledigt“ gelten.
 *
 * - Vollständiges DB-Backup vorher (backupFirst) und zusätzlich eine Kopie der Tabelle in
 *   `test_checklist_auto_bak_v110` (Wiederherstellung: INSERT IGNORE … SELECT aus der Kopie).
 * - Manuelle Status (test_checklist) und HUD-Pins (test_checklist_pin) bleiben unverändert.
 * - Läuft einmal (Migrationsversion); spätere Erkennungen sind bereits erfolgsbasiert.
 */
const v110: Migration = {
  version: 110,
  name: 'checklist_auto_reset',
  backupFirst: true,
  async up(ctx) {
    if (!(await ctx.tableExists('test_checklist_auto'))) return;
    if (!(await ctx.tableExists('test_checklist_auto_bak_v110'))) {
      await ctx.db.execute('CREATE TABLE `test_checklist_auto_bak_v110` AS SELECT * FROM `test_checklist_auto`');
    }
    const res = await ctx.db.execute('DELETE FROM `test_checklist_auto`');
    ctx.log(`test_checklist_auto: ${res.affectedRows} alte Erkennung(en) entfernt (Kopie in test_checklist_auto_bak_v110)`);
  },
};

export const CHECKLIST_AUTO_RESET_MIGRATIONS: readonly Migration[] = [v110];
