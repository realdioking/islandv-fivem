import { characterOf, type Character } from '../character/character';
import { logAdmin } from '../admin/log';
import { db, type Row, type SqlParam } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { itemAnomalies, itemName, ITEM_ANOMALY_SETTINGS, type ItemAnomalyReport } from '../ops/item-anomalies';
import { arg } from '../../shared/validation';
import { formatGermanDateTime, parseDbDate } from '../../shared/datetime';
import { searchCharacters } from './support-moneyflow';
import { SUPPORT_MIN_LEVEL, SUPPORT_RIGHTS } from './support';

/**
 * OPS2 2a – Item-Fluss-Auswertung im Support-Laptop (Betreiberwunsch 14.12.2026), Reiter „Itemfluss“ in SUPPORT.vue,
 * aufgebaut wie die Geldfluss-Auswertung (support-moneyflow.ts: gleiche Spielersuche, Zeitraum, Admin-Log je Abruf).
 *
 * „Woher kommt Item X bei Spieler Y?“ aus den BESTEHENDEN Item-Logs (core/gamelog.ts), optional auf ein Item begrenzt:
 * - erhalten von / gegeben an anderen Spielern: `log_itemsgiven` (speichert Namen statt IDs – Zuordnung über
 *   „Vorname Nachname“ des Charakters; Namensänderungen trennen die Einträge),
 * - Verschiebungen zwischen Inventaren (Tasche, Rucksack, Kofferraum, Lager …): `log_itemmove` mit Behälter-Kennung,
 * - entfernt/weggeworfen (selbst bzw. bei ihm durch andere): `log_itemdelete`,
 * - benutzt: `log_itemuse`.
 * Items aus Shops, Herstellung, Farming oder Admin-Vergabe werden im Bestand nicht protokolliert und erscheinen nicht –
 * die Oberfläche sagt das. Serverweit: die größten Item-Zuwächse (dieselbe Auswertung wie die Dupe-Frühwarnung im
 * Tagesbericht, ops/item-anomalies.ts, mit den Schwellen aus /settings).
 *
 * Alle Abfragen mit Zeitgrenze auf der Datumsspalte und LIMIT; Indizes aus V090 (migrations/v090-ops2.ts).
 * Recht support.itemflow (Standard ab Teamlevel 3 wie support.use/support.moneyflow) plus support.use für die App.
 */
const log = createLogger('laptop-itemflow');

export const ITEMFLOW_RIGHTS = defineRights('Support', {
  itemflow: { label: 'Support-App – Item-Fluss-Auswertung (Herkunft von Items je Spieler, größte Item-Zuwächse)', minRank: SUPPORT_MIN_LEVEL },
});

export const ITEMFLOW_HOURS = [1, 24, 72, 168] as const;
export type ItemflowHours = (typeof ITEMFLOW_HOURS)[number];
export const isItemflowHours = (h: number): h is ItemflowHours => (ITEMFLOW_HOURS as readonly number[]).includes(h);
export const ITEMFLOW_LIMITS = { rows: 25, top: 15 } as const;

/** Namen der Inventar-Nummern (inventory/slots.ts Inv) */
export const INVENTORY_NAMES: Readonly<Record<number, string>> = {
  0: 'Tasche',
  1: 'Rucksack',
  2: 'Kofferraum',
  3: 'Fraktionslager',
  4: 'Fraktionslabor',
  5: 'Labor',
  6: 'Staatsbank',
  7: 'Camper',
  8: 'Lagerhalle',
  9: 'Verarbeiter',
  10: 'Haus',
  11: 'Labor/Flecca',
  12: 'Handschuhfach',
  14: 'Spind',
  15: 'Fraktionsspind',
  16: 'Laborbeute',
  17: 'Hauserweiterung',
};
export const inventoryName = (n: number) => INVENTORY_NAMES[n] ?? `Inventar ${n}`;

export interface ItemflowEntry {
  itemId: number;
  item: string;
  /** Gegenüber: Spielername, Behälterweg oder Handelnder */
  via: string;
  amount: number;
  count: number;
  last: string;
}
export interface ItemflowResult {
  character: { id: number; name: string; account: string; accountId: number };
  hours: ItemflowHours;
  itemId: number | null;
  item: string | null;
  received: ItemflowEntry[];
  given: ItemflowEntry[];
  moved: ItemflowEntry[];
  removed: ItemflowEntry[];
  removedByOthers: ItemflowEntry[];
  used: ItemflowEntry[];
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const when = (v: unknown) => {
  const d = parseDbDate(v);
  return d ? formatGermanDateTime(d) : '';
};
const nameOf = (r: Row) => `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim() || '?';
const entries = (rows: Row[], via: (r: Row) => string): ItemflowEntry[] =>
  rows.map((r) => ({ itemId: num(r.itemID), item: itemName(num(r.itemID)), via: via(r), amount: num(r.total), count: num(r.n), last: when(r.last) }));

/** Auswertung eines Charakters; null, wenn es den Charakter nicht gibt */
export async function itemflowFor(characterId: number, hours: ItemflowHours, itemId: number | null): Promise<ItemflowResult | null> {
  const q = db();
  const [ch] = await q.query(
    'SELECT c.`id`, c.`firstname`, c.`lastname`, c.`account_id`, a.`username` FROM `characters` c LEFT JOIN `account` a ON a.`id` = c.`account_id` WHERE c.`id` = ? LIMIT 1',
    [characterId],
  );
  if (!ch) return null;
  const name = nameOf(ch);
  const L = ITEMFLOW_LIMITS.rows;
  const item = itemId === null ? '' : ' AND `itemID` = ?';
  const p = (...head: SqlParam[]): SqlParam[] => [...head, hours, ...(itemId === null ? [] : [itemId]), L];

  const received = await q.query(
    `SELECT \`characterName\` AS \`who\`, \`itemID\`, SUM(\`amount\`) AS \`total\`, COUNT(*) AS \`n\`, MAX(\`time\`) AS \`last\` FROM \`log_itemsgiven\` WHERE \`givenCharacterName\` = ? AND \`time\` >= NOW() - INTERVAL ? HOUR${item} GROUP BY \`who\`, \`itemID\` ORDER BY \`total\` DESC LIMIT ?`,
    p(name),
  );
  const given = await q.query(
    `SELECT \`givenCharacterName\` AS \`who\`, \`itemID\`, SUM(\`amount\`) AS \`total\`, COUNT(*) AS \`n\`, MAX(\`time\`) AS \`last\` FROM \`log_itemsgiven\` WHERE \`characterName\` = ? AND \`time\` >= NOW() - INTERVAL ? HOUR${item} GROUP BY \`who\`, \`itemID\` ORDER BY \`total\` DESC LIMIT ?`,
    p(name),
  );
  const moved = await q.query(
    `SELECT \`fromInventory\`, \`toInventory\`, \`iaID\`, \`itemID\`, SUM(\`amount\`) AS \`total\`, COUNT(*) AS \`n\`, MAX(\`time\`) AS \`last\` FROM \`log_itemmove\` WHERE \`charID\` = ? AND \`time\` >= NOW() - INTERVAL ? HOUR${item} GROUP BY \`fromInventory\`, \`toInventory\`, \`iaID\`, \`itemID\` ORDER BY \`total\` DESC LIMIT ?`,
    p(characterId),
  );
  const removed = await q.query(
    `SELECT \`itemID\`, \`iA\`, \`isPlayer\`, SUM(\`amount\`) AS \`total\`, COUNT(*) AS \`n\`, MAX(\`time\`) AS \`last\` FROM \`log_itemdelete\` WHERE \`characterID\` = ? AND \`time\` >= NOW() - INTERVAL ? HOUR${item} GROUP BY \`itemID\`, \`iA\`, \`isPlayer\` ORDER BY \`total\` DESC LIMIT ?`,
    p(characterId),
  );
  const removedByOthers = await q.query(
    'SELECT t.`characterID`, t.`itemID`, t.`total`, t.`n`, t.`last`, c.`firstname`, c.`lastname` FROM (' +
      `SELECT \`characterID\`, \`itemID\`, SUM(\`amount\`) AS \`total\`, COUNT(*) AS \`n\`, MAX(\`time\`) AS \`last\` FROM \`log_itemdelete\` WHERE \`iA\` = ? AND \`isPlayer\` = 1 AND \`characterID\` <> ? AND \`time\` >= NOW() - INTERVAL ? HOUR${item} GROUP BY \`characterID\`, \`itemID\` ORDER BY \`total\` DESC LIMIT ?` +
      ') t LEFT JOIN `characters` c ON c.`id` = t.`characterID` ORDER BY t.`total` DESC',
    p(characterId, characterId),
  );
  const used = await q.query(
    `SELECT \`itemID\`, COUNT(*) AS \`total\`, COUNT(*) AS \`n\`, MAX(\`dateTime\`) AS \`last\` FROM \`log_itemuse\` WHERE \`characterID\` = ? AND \`dateTime\` >= NOW() - INTERVAL ? HOUR${item} GROUP BY \`itemID\` ORDER BY \`total\` DESC LIMIT ?`,
    p(characterId),
  );

  return {
    character: { id: num(ch.id), name, account: String(ch.username ?? '?'), accountId: num(ch.account_id) },
    hours,
    itemId,
    item: itemId === null ? null : itemName(itemId),
    received: entries(received, (r) => String(r.who ?? '?')),
    given: entries(given, (r) => String(r.who ?? '?')),
    moved: entries(moved, (r) => `${inventoryName(num(r.fromInventory))} → ${inventoryName(num(r.toInventory))}${num(r.iaID) ? ` (Kennung ${num(r.iaID)})` : ''}`),
    removed: entries(removed, (r) => (num(r.isPlayer) !== 1 ? `aus Behälter ${num(r.iA)}` : num(r.iA) === characterId ? 'selbst' : `bei Charakter #${num(r.iA)}`)),
    removedByOthers: entries(removedByOthers, (r) => `durch ${nameOf(r)} (#${num(r.characterID)})`),
    used: entries(used, () => 'benutzt'),
  };
}

/** Serverweit: größte Item-Zuwächse im Zeitraum (Schwellen aus /settings, wie im Tagesbericht) */
export function itemflowTop(hours: ItemflowHours): Promise<ItemAnomalyReport> {
  return itemAnomalies(db(), hours, ITEM_ANOMALY_SETTINGS.amount.get(), ITEM_ANOMALY_SETTINGS.moves.get(), ITEMFLOW_LIMITS.top);
}

const fullName = (c: Character) => `${c.firstname} ${c.lastname}`;
const send = (p: IvPlayer, what: string, data: unknown) => p.triggerEvent('laptop_support_setData', what, JSON.stringify(data));
function allowed(p: IvPlayer): Character | undefined {
  const c = characterOf(p);
  if (!c || !can(p, SUPPORT_RIGHTS.use)) return undefined;
  if (!can(p, ITEMFLOW_RIGHTS.itemflow)) {
    notify(p, 'red', 'Support', 'Keine Berechtigung für die Item-Fluss-Auswertung.');
    return undefined;
  }
  return c;
}
const hoursArg = arg.int(1, 168);
const HOURS_TEXT = `Zeitraum ${ITEMFLOW_HOURS.join(', ')} Stunden.`;

export function registerSupportItemflow(): void {
  onClient('laptop_support_itemflow_search', [arg.str(200)] as const, async (p, query) => {
    if (!allowed(p)) return;
    try {
      const r = await searchCharacters(query);
      if ('error' in r) return notify(p, 'red', 'Support', r.error);
      send(p, 'itemflowSearch', r.hits);
    } catch (e) {
      log.error('Spielersuche fehlgeschlagen', e);
      notify(p, 'red', 'Support', 'Suche fehlgeschlagen.');
    }
  });
  // itemId 0 = alle Items
  onClient('laptop_support_itemflow_load', [arg.int(1, 2_147_483_647), hoursArg, arg.int(0, 2_147_483_647)] as const, async (p, characterId, hours, itemId) => {
    const c = allowed(p);
    if (!c) return;
    if (!isItemflowHours(hours)) return notify(p, 'red', 'Support', HOURS_TEXT);
    try {
      const r = await itemflowFor(characterId, hours, itemId > 0 ? itemId : null);
      if (!r) return notify(p, 'red', 'Support', 'Charakter nicht gefunden.');
      logAdmin(
        p,
        'Itemfluss',
        `${fullName(c)}(${p.accountName ?? ''}) hat den Item-Fluss von ${r.character.name}(${r.character.account}, Charakter #${characterId})${r.itemId !== null ? ` für ${r.item} (ID ${r.itemId})` : ''} der letzten ${hours} h abgerufen.`,
        false,
        { targetAccount: r.character.accountId || null },
      );
      send(p, 'itemflow', r);
    } catch (e) {
      log.error(`Item-Fluss für Charakter #${characterId} fehlgeschlagen`, e);
      notify(p, 'red', 'Support', 'Auswertung fehlgeschlagen.');
    }
  });
  onClient('laptop_support_itemflow_top', [hoursArg] as const, async (p, hours) => {
    const c = allowed(p);
    if (!c) return;
    if (!isItemflowHours(hours)) return notify(p, 'red', 'Support', HOURS_TEXT);
    try {
      const top = await itemflowTop(hours);
      logAdmin(p, 'Itemfluss', `${fullName(c)}(${p.accountName ?? ''}) hat die serverweiten Item-Zuwächse der letzten ${hours} h abgerufen.`, false);
      send(p, 'itemflowTop', top);
    } catch (e) {
      log.error('Item-Zuwächse fehlgeschlagen', e);
      notify(p, 'red', 'Support', 'Auswertung fehlgeschlagen.');
    }
  });
}
