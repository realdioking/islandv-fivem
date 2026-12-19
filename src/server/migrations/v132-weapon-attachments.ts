import type { Migration } from '../core/migrations';
import { ATTACHMENTS, attachmentItemId } from '../../shared/weapon-attachments';

/**
 * V132 WAFFEN2 Etappe 4 – Aufsätze (shared/weapon-attachments.ts). Rein additiv, mehrfach ausführbar (kein Backup nötig):
 * - item_list: je Aufsatz-Art ein Zivil- und ein Beamten-Item (ItemType 7, feste IDs 1400+/1450+), INSERT IGNORE.
 * - weapon_variant: Waffen-Item mit Aufsätzen (eigenes Item je Basis-Waffe + Aufsatzliste, entsteht beim Zerlegen einer
 *   Waffe mit Aufsätzen; gleiche Kombination = gleiches, stapelbares Item).
 * - character_weapons.attachments: Aufsätze der ausgerüsteten Waffe (Item-IDs, kommagetrennt).
 */
export const ATTACHMENT_ITEM_SQL =
  'INSERT IGNORE INTO `item_list` (`itemID`, `name`, `weight`, `type_id`, `image`, `usable`, `value_one`, `value_two`, `value_three`, `description`, `price`) VALUES (?, ?, ?, 7, ?, 1, ?, \'\', \'\', ?, 0)';

export function attachmentItemRows(): [id: number, name: string, weight: number, image: string, kind: string, description: string][] {
  return ATTACHMENTS.flatMap((a) => [
    [attachmentItemId(a, false), a.label, a.weight, a.icon, a.kind, 'Waffenaufsatz – benutzen bringt ihn an der Waffe in der Hand an'] as [number, string, number, string, string, string],
    [attachmentItemId(a, true), `Beamten ${a.label}`, a.weight, a.icon, a.kind, 'Beamten-Waffenaufsatz – nur Staatsfraktionen im Dienst'] as [number, string, number, string, string, string],
  ]);
}

const v132: Migration = {
  version: 132,
  name: 'weapon_attachments',
  async up(ctx) {
    let added = 0;
    if (await ctx.tableExists('item_list')) for (const r of attachmentItemRows()) added += (await ctx.db.execute(ATTACHMENT_ITEM_SQL, r)).affectedRows;
    await ctx.db.execute(
      'CREATE TABLE IF NOT EXISTS `weapon_variant` (`item_id` INT UNSIGNED NOT NULL PRIMARY KEY, `base_item` INT UNSIGNED NOT NULL, ' +
        '`attachments` VARCHAR(64) NOT NULL, `created` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY `uq_variant` (`base_item`, `attachments`)) ' +
        'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    );
    if (await ctx.tableExists('character_weapons')) await ctx.addColumnIfMissing('character_weapons', 'attachments', "VARCHAR(64) NOT NULL DEFAULT ''");
    ctx.log(`Aufsätze: ${added} Items ergänzt, weapon_variant und character_weapons.attachments bereit`);
  },
};

export const WEAPON_ATTACHMENT_MIGRATIONS: readonly Migration[] = [v132];
