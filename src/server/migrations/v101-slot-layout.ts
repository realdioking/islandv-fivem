import type { Migration } from '../core/migrations';

/**
 * V101 SLOTINV (Betreiberentscheidung 15.12.2026, docs/specs/SLOTINV-slot-inventar.md) – Slot-Anordnung je Behälter.
 *
 * Rein additiv: neue Tabelle `inventory_slot_layout`. Die Mengen bleiben in den bestehenden Inventartabellen
 * (character_inventory, vehicle_inventory …) und werden nicht angefasst. Die Anordnung entsteht beim ersten Laden
 * eines Behälters aus der bisherigen Reihenfolge (inventory/slot-store.ts). Weicht sie später von den Mengen ab,
 * gelten die Mengen. Kein backupFirst: es werden keine Bestandsdaten geändert.
 */
export const SLOT_LAYOUT_TABLE_SQL = `CREATE TABLE IF NOT EXISTS \`inventory_slot_layout\` (
  \`bag_kind\` VARCHAR(24) NOT NULL COMMENT 'Behälterart (BAG_TABLES-Schlüssel, z. B. character, trunk)',
  \`owner_id\` INT NOT NULL COMMENT 'Besitzer wie in der Mengen-Tabelle',
  \`sub_id\` INT NOT NULL DEFAULT 0 COMMENT 'zweiter Schlüssel (Verarbeiter), sonst 0',
  \`slot\` SMALLINT UNSIGNED NOT NULL COMMENT '0-basiert; ab Slot-Limit = Überlauf',
  \`item_id\` INT NOT NULL,
  \`amount\` INT UNSIGNED NOT NULL,
  PRIMARY KEY (\`bag_kind\`, \`owner_id\`, \`sub_id\`, \`slot\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='SLOTINV: Slot-Anordnung über den Inventartabellen'`;

const v101: Migration = {
  version: 101,
  name: 'slot_layout',
  async up(ctx) {
    await ctx.db.execute(SLOT_LAYOUT_TABLE_SQL);
    ctx.log('inventory_slot_layout angelegt (Slot-Anordnung, rein additiv)');
  },
};

export const SLOT_LAYOUT_MIGRATIONS: readonly Migration[] = [v101];
