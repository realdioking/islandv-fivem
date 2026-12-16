import type { Migration } from '../core/migrations';

/**
 * V112 CLOTHORDER (Betreiber 16.12.2026: Kleidungs-Packs einfach in [clothes] legen, ohne dass sich Nummern verschieben).
 * Rein additiv, wiederholbar, keine Bestandsdaten geändert (kein Backup nötig).
 *
 * `clothing_packs`: feste Ladereihenfolge der Kleidungs-Ressourcen. FiveM hängt Add-on-Kleidung in Startreihenfolge
 * hinter die Originalkleidung; die Drawable-Nummern in clothitem/Outfits/character_cloth hängen davon ab. Ein Pack
 * bekommt beim ersten Erkennen die nächste Position und behält sie für immer (server/assets/clothing-packs.ts).
 */
const v112: Migration = {
  version: 112,
  name: 'clothing_packs',
  async up(ctx) {
    await ctx.db.execute(`CREATE TABLE IF NOT EXISTS \`clothing_packs\` (
      \`position\` INT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Ladereihenfolge, nie ändern',
      \`name\` VARCHAR(64) NOT NULL COMMENT 'Ressourcenname (Ordner in [clothes])',
      \`added\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (\`position\`),
      UNIQUE KEY \`uq_clothing_packs_name\` (\`name\`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='CLOTHORDER: feste Ladereihenfolge der Kleidungs-Packs'`);
  },
};

export const CLOTHING_PACKS_MIGRATIONS: readonly Migration[] = [v112];
