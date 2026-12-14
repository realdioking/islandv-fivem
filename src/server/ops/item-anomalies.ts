import type { Queryable, Row } from '../core/db';
import { defineSetting } from '../core/server-settings';
import { itemDef } from '../inventory/catalog';

/**
 * OPS2 2b – Ungewöhnliche Item-Zuwächse je Charakter (Dupe-Frühwarnung, Betreiberwunsch 14.12.2026).
 *
 * Grundlage sind die bestehenden Item-Logs (core/gamelog.ts). Es gibt im Bestand KEIN Protokoll für Items aus Shops,
 * Herstellung, Farming oder Admin-Vergabe – nur Weitergaben, Verschiebungen zwischen Inventaren, Löschen und Benutzen.
 * Gewertet werden deshalb die Wege, über die Dupes typischerweise laufen:
 * - erhaltene Weitergaben (`log_itemsgiven`, Empfänger über den Namen – das Log speichert keine IDs),
 * - Entnahmen in Tasche/Rucksack aus anderen Behältern (`log_itemmove` toInventory 0/1, fromInventory nicht 0/1),
 * - auffällig viele Verschiebungen je Charakter (`log_itemmove`, jede Richtung).
 * Schwellen über /settings (Kategorie „Betrieb“). Abfragen nur im Zeitfenster über die Datumsindizes aus V090, mit
 * HAVING-Schwelle und LIMIT; nur lesend, einmal je Tagesbericht bzw. Abruf im Support-Laptop.
 */
const CATEGORY = 'Betrieb';
export const ITEM_ANOMALY_SETTINGS = {
  amount: defineSetting({
    key: 'ops.itemAnomalyAmount',
    label: 'Dupe-Frühwarnung: auffällig ab Stück je Item und Charakter in 24 h',
    category: CATEGORY,
    hint: 'erhaltene Weitergaben bzw. Entnahmen aus Lagern in Tasche/Rucksack',
    type: 'int',
    default: 500,
    min: 1,
    max: 10_000_000,
  }),
  moves: defineSetting({
    key: 'ops.itemAnomalyMoves',
    label: 'Dupe-Frühwarnung: auffällig ab Verschiebungen je Charakter in 24 h',
    category: CATEGORY,
    type: 'int',
    default: 1_000,
    min: 1,
    max: 10_000_000,
  }),
};

/** Inventar-Nummern aus inventory/slots.ts (Inv.Pocket, Inv.Backpack) */
export const PERSONAL_INVENTORIES = [0, 1] as const;

export interface ItemGain {
  /** Charakter-ID (nur bei Entnahmen bekannt) */
  characterId: number | null;
  name: string;
  itemId: number;
  item: string;
  amount: number;
  count: number;
  via: 'Weitergabe' | 'Entnahme';
}
export interface MoveSpike {
  characterId: number;
  name: string;
  moves: number;
  amount: number;
}
export interface ItemAnomalyReport {
  hours: number;
  amountThreshold: number;
  movesThreshold: number;
  gains: ItemGain[];
  moves: MoveSpike[];
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
export const itemName = (id: number) => itemDef(id)?.name ?? `Item ${id}`;
const nameOf = (r: Row) => `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim() || `#${num(r.charID)}`;

/** Auffällige Zuwächse und Verschiebungs-Spitzen im Zeitfenster (nur lesend) */
export async function itemAnomalies(q: Queryable, hours: number, amountThreshold: number, movesThreshold: number, limit: number): Promise<ItemAnomalyReport> {
  const given = await q.query(
    'SELECT `givenCharacterName` AS `name`, `itemID`, SUM(`amount`) AS `total`, COUNT(*) AS `n` FROM `log_itemsgiven` WHERE `time` >= NOW() - INTERVAL ? HOUR ' +
      'GROUP BY `givenCharacterName`, `itemID` HAVING SUM(`amount`) >= ? ORDER BY `total` DESC LIMIT ?',
    [hours, amountThreshold, limit],
  );
  const taken = await q.query(
    'SELECT t.`charID`, t.`itemID`, t.`total`, t.`n`, c.`firstname`, c.`lastname` FROM (' +
      'SELECT `charID`, `itemID`, SUM(`amount`) AS `total`, COUNT(*) AS `n` FROM `log_itemmove` WHERE `time` >= NOW() - INTERVAL ? HOUR ' +
      `AND \`toInventory\` IN (${PERSONAL_INVENTORIES.join(', ')}) AND \`fromInventory\` NOT IN (${PERSONAL_INVENTORIES.join(', ')}) ` +
      'GROUP BY `charID`, `itemID` HAVING SUM(`amount`) >= ? ORDER BY `total` DESC LIMIT ?' +
      ') t LEFT JOIN `characters` c ON c.`id` = t.`charID` ORDER BY t.`total` DESC',
    [hours, amountThreshold, limit],
  );
  const spikes = await q.query(
    'SELECT t.`charID`, t.`n`, t.`total`, c.`firstname`, c.`lastname` FROM (' +
      'SELECT `charID`, COUNT(*) AS `n`, SUM(`amount`) AS `total` FROM `log_itemmove` WHERE `time` >= NOW() - INTERVAL ? HOUR GROUP BY `charID` HAVING COUNT(*) >= ? ORDER BY `n` DESC LIMIT ?' +
      ') t LEFT JOIN `characters` c ON c.`id` = t.`charID` ORDER BY t.`n` DESC',
    [hours, movesThreshold, limit],
  );
  const gains: ItemGain[] = [
    ...given.map((r) => ({ characterId: null, name: String(r.name ?? '?'), itemId: num(r.itemID), item: itemName(num(r.itemID)), amount: num(r.total), count: num(r.n), via: 'Weitergabe' as const })),
    ...taken.map((r) => ({ characterId: num(r.charID), name: nameOf(r), itemId: num(r.itemID), item: itemName(num(r.itemID)), amount: num(r.total), count: num(r.n), via: 'Entnahme' as const })),
  ]
    .sort((a, b) => b.amount - a.amount)
    .slice(0, limit);
  return {
    hours,
    amountThreshold,
    movesThreshold,
    gains,
    moves: spikes.map((r) => ({ characterId: num(r.charID), name: nameOf(r), moves: num(r.n), amount: num(r.total) })),
  };
}

/** Zeilen für Tagesbericht (Discord/ingame) */
export function itemAnomalyLines(r: ItemAnomalyReport): string[] {
  const lines = r.gains.map(
    (g) => `${g.name}${g.characterId !== null ? ` (#${g.characterId})` : ''}: +${g.amount}× ${g.item} (ID ${g.itemId}) per ${g.via} in ${g.count} Vorgängen`,
  );
  lines.push(...r.moves.map((m) => `${m.name} (#${m.characterId}): ${m.moves} Verschiebungen (${m.amount} Stück)`));
  return lines.length ? lines : ['keine Auffälligkeiten'];
}
