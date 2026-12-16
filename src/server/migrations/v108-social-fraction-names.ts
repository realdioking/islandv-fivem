import type { Migration } from '../core/migrations';
import { RENAMES } from './v107-fraction-names';

/**
 * V108 RENAME Islapic (Betreiber 16.12.2026: „Ja, mit umbenennen“). Bestehende Islapic-Fraktionskonten wurden mit dem
 * damaligen Fraktionsnamen angelegt (laptop/social-org.ts ensureOrgProfile: INSERT IGNORE, ein Namenswechsel der
 * Fraktion ändert ein bestehendes Konto nicht). Hier wird nur `display_name` der Fraktionskonten (owner_type 'faction')
 * mit denselben ganzwortigen Mustern wie V107 umbenannt. Das @Handle bleibt unverändert, damit Erwähnungen, Links und
 * gespeicherte Verweise gültig bleiben. Länge auf die Spaltenbreite VARCHAR(32) begrenzt. Mehrfach ausführbar.
 */
export const SOCIAL_NAME_MAX = 32;

const v108: Migration = {
  version: 108,
  name: 'social_fraction_display_names',
  backupFirst: true,
  async up(ctx) {
    if (!(await ctx.tableExists('social_profiles')) || !(await ctx.columnExists('social_profiles', 'owner_type'))) return;
    let changed = 0;
    for (const [pattern, replacement] of RENAMES) {
      try {
        const r = await ctx.db.execute(
          "UPDATE `social_profiles` SET `display_name` = LEFT(REGEXP_REPLACE(`display_name`, ?, ?), ?) WHERE `owner_type` = 'faction' AND `display_name` REGEXP ?",
          [pattern, replacement, SOCIAL_NAME_MAX, pattern],
        );
        changed += r.affectedRows;
      } catch (e) {
        ctx.log(`FEHLER social_profiles.display_name (${pattern}): ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    ctx.log(`social_profiles: ${changed} Fraktionskonto-Name(n) umbenannt`);
  },
};

export const SOCIAL_FRACTION_NAME_MIGRATIONS: readonly Migration[] = [v108];
