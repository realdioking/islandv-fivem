import type { Migration } from '../core/migrations';

/**
 * V115 HOTROW (Betreiber 17.12.2026): Schnelltasten „. , -“ in Reihe 2 und 4 Slots je Reihe. Die Schnelltasten-Slots der
 * Tasche sind jetzt 4–6 statt 0–2 (0-basiert, slot-config.ts QUICK_SLOT_FIRST). Gespeicherte Anordnungen der Tasche
 * (`inventory_slot_layout`, bag_kind = 'character') tauschen deshalb 0–2 ↔ 4–6: Was auf einer Schnelltaste lag, bleibt
 * auf derselben Taste; was auf 4–6 lag, rückt nach vorne. Mengen bleiben unberührt (nur die Slot-Nummer ändert sich).
 *
 * Zwei Schritte über einen Zwischenbereich (60000 + Slot), weil der Primärschlüssel den Slot enthält. Wiederholbar: Ein
 * Abbruch zwischen den Schritten wird beim nächsten Start vom zweiten Schritt aufgeräumt. Vorher Backup (backupFirst).
 */
const SWAP: readonly (readonly [number, number])[] = [
  [0, 4],
  [1, 5],
  [2, 6],
  [4, 0],
  [5, 1],
  [6, 2],
];
export const QUICK_ROW2_PARK = 60000;

const v115: Migration = {
  version: 115,
  name: 'quick_slots_row2',
  backupFirst: true,
  async up(ctx) {
    if (!(await ctx.tableExists('inventory_slot_layout'))) return;
    const from = SWAP.map(([a]) => a);
    await ctx.db.execute(
      `UPDATE \`inventory_slot_layout\` SET \`slot\` = \`slot\` + ${QUICK_ROW2_PARK} WHERE \`bag_kind\` = 'character' AND \`slot\` IN (${from.join(', ')})`,
    );
    const cases = SWAP.map(([a, b]) => `WHEN ${QUICK_ROW2_PARK + a} THEN ${b}`).join(' ');
    const res = await ctx.db.execute(
      `UPDATE \`inventory_slot_layout\` SET \`slot\` = CASE \`slot\` ${cases} END WHERE \`bag_kind\` = 'character' AND \`slot\` IN (${from.map((a) => QUICK_ROW2_PARK + a).join(', ')})`,
    );
    ctx.log(`Schnelltasten in Reihe 2: ${res.affectedRows} Taschen-Slots getauscht (0–2 ↔ 4–6)`);
  },
};

export const QUICK_ROW2_MIGRATIONS: readonly Migration[] = [v115];
