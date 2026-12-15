import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { itemDef } from './catalog';
import { defaultSlotLimit } from './slot-config';
import type { SlotLayout, SlotLayoutOptions } from './slot-layout';
import { PersistentSlotLayout } from './slot-store';

/**
 * Ein Item-Behälter (ersetzt die vielen Dictionary<int, InventoryItemData> im Bestand: Tasche, Rucksack,
 * Fraktionslager, Kofferraum, Haus, Spind …). Gewicht und Mengen werden hier einmal berechnet statt in jeder
 * Klasse kopiert. Nur ganze, positive Mengen; Menge 0 entfernt den Eintrag.
 */
export class ItemBag {
  protected readonly entries = new Map<number, number>();
  /** SLOTINV: Slot-Anordnung über diesem Behälter (null = keine, z. B. reine Rechenbehälter) */
  layout: SlotLayout | null = null;

  amount(itemId: number): number {
    return this.entries.get(itemId) ?? 0;
  }
  has(itemId: number): boolean {
    return this.entries.has(itemId);
  }
  /** Einträge in Einfügereihenfolge (wie Dictionary im Bestand) */
  list(): [itemId: number, amount: number][] {
    return [...this.entries];
  }
  get size(): number {
    return this.entries.size;
  }
  /** Summe Menge × Gewicht; Items ohne Katalogeintrag zählen nicht (wie im Bestand). */
  weight(): number {
    let w = 0;
    for (const [id, n] of this.entries) w += n * (itemDef(id)?.weight ?? 0);
    return w;
  }
  /** Setzt die Menge direkt (Laden aus der DB). */
  load(itemId: number, amount: number): void {
    if (amount > 0) this.entries.set(itemId, amount);
  }
  add(itemId: number, amount: number): void {
    if (!Number.isInteger(amount) || amount <= 0) return;
    this.entries.set(itemId, this.amount(itemId) + amount);
    this.layout?.sync(itemId, this.amount(itemId));
    this.changed(itemId);
  }
  /** Nimmt bis zu `amount` heraus und liefert die tatsächlich entnommene Menge. */
  take(itemId: number, amount: number): number {
    const have = this.amount(itemId);
    if (have <= 0 || amount <= 0) return 0;
    const taken = Math.min(have, Math.floor(amount));
    if (have - taken > 0) this.entries.set(itemId, have - taken);
    else this.entries.delete(itemId);
    this.layout?.sync(itemId, this.amount(itemId));
    this.changed(itemId);
    return taken;
  }
  remove(itemId: number): void {
    if (!this.entries.delete(itemId)) return;
    this.layout?.sync(itemId, 0);
    this.changed(itemId);
  }
  clear(): void {
    this.entries.clear();
    this.layout?.clear();
    this.cleared();
  }
  protected changed(_itemId: number): void {}
  protected cleared(): void {}
}

const log = createLogger('inventory');

/** Erlaubte Tabellen – Namen gehen nie aus Eingaben ins SQL. */
export const BAG_TABLES = {
  character: { table: 'character_inventory', owner: 'character_id', item: 'item_ID' },
  backpack: { table: 'character_backpack_inventory', owner: 'character_id', item: 'item_ID' },
  fraction: { table: 'fraction_inventory', owner: 'fractionID', item: 'itemID' },
  trunk: { table: 'vehicle_inventory', owner: 'vehicle_ID', item: 'item_ID' },
  gloveBox: { table: 'vehicle_gloveboxinventory', owner: 'vehicle_ID', item: 'item_ID' },
  camper: { table: 'camper_inv', owner: 'vehID', item: 'itemID' },
  house: { table: 'house_inventory', owner: 'houseID', item: 'itemID' },
  houseExpansion: { table: 'house_expansion_inventory', owner: 'houseid', item: 'itemid' },
  storage: { table: 'storage_inventory', owner: 'storageID', item: 'itemID' },
  characterSpind: { table: 'character_spind', owner: 'characterid', item: 'itemid' },
  fractionSpind: { table: 'fraction_spind', owner: 'characterid', item: 'itemid' },
  laboratory: { table: 'fraction_laboratory_inventory', owner: 'characterid', item: 'itemid' },
  /** je Charakter und Verarbeiter (ECO-06); `sub` = zweiter Schlüssel */
  farmingProcess: { table: 'farming_process_inventory', owner: 'characterID', item: 'itemID', sub: 'farmingProcessID' },
} as const;
type BagDef = { table: string; owner: string; item: string; sub?: string };
const def = (k: BagTable): BagDef => BAG_TABLES[k];
export type BagTable = keyof typeof BAG_TABLES;

/**
 * Behälter mit Speicherung. Jede Änderung schreibt den aktuellen Stand genau dieses Items (Upsert bzw. Delete);
 * die Schreibvorgänge eines Behälters laufen nacheinander, mehrere Änderungen vor dem Schreiben werden zusammengefasst. Der Bestand schrieb bei jeder Änderung alle Items
 * und ohne Reihenfolge (async void, DB-06) – ein spätes Upsert konnte ein Delete überholen.
 */
export class PersistentBag extends ItemBag {
  private queue: Promise<void> = Promise.resolve();
  /** Items mit noch nicht geschriebener Änderung – mehrere Änderungen ergeben einen Schreibvorgang. */
  private readonly pending = new Set<number>();

  /** SLOTINV: gespeicherte Slot-Anordnung (inventory_slot_layout) */
  readonly slotLayout: PersistentSlotLayout;

  constructor(
    private readonly kind: BagTable,
    private readonly ownerId: number,
    /** Wert des zweiten Schlüssels (nur Tabellen mit `sub`) */
    private readonly subId = 0,
    /** SLOTINV: Slot-Limit/Schnelltasten-Slots (Standard je Behälterart, slot-config.ts) */
    layoutOpts?: SlotLayoutOptions,
  ) {
    super();
    this.slotLayout = new PersistentSlotLayout(kind, ownerId, subId, layoutOpts ?? { limit: defaultSlotLimit(kind) });
    this.layout = this.slotLayout;
  }

  private where(t: BagDef): { sql: string; params: number[] } {
    return t.sub ? { sql: `\`${t.owner}\` = ? AND \`${t.sub}\` = ?`, params: [this.ownerId, this.subId] } : { sql: `\`${t.owner}\` = ?`, params: [this.ownerId] };
  }

  async loadFrom(q: Queryable): Promise<void> {
    const t = def(this.kind);
    const w = this.where(t);
    const rows = await q.query(`SELECT \`${t.item}\` AS id, \`amount\` AS n FROM \`${t.table}\` WHERE ${w.sql}`, w.params);
    for (const r of rows) this.load(Number(r.id), Number(r.n));
    // SLOTINV: gespeicherte Anordnung laden und an die Mengen angleichen (die Mengen gelten)
    await this.slotLayout.loadRows(q);
    this.slotLayout.syncAll(this.list());
  }

  /** Wartet, bis alle anstehenden Schreibvorgänge erledigt sind (Tests, Disconnect). */
  flush(): Promise<void> {
    return Promise.all([this.queue, this.slotLayout.flush()]).then(() => undefined);
  }

  private enqueue(job: () => Promise<unknown>, what: string): void {
    this.queue = this.queue.then(job).then(
      () => undefined,
      (e) => log.error(`${what} (${this.kind} ${this.ownerId}) fehlgeschlagen`, e),
    );
  }

  protected override changed(itemId: number): void {
    if (this.pending.has(itemId)) return;
    this.pending.add(itemId);
    const t = def(this.kind);
    const w = this.where(t);
    this.enqueue(() => {
      this.pending.delete(itemId);
      const n = this.amount(itemId); // Stand zum Schreibzeitpunkt
      if (n <= 0) return db().execute(`DELETE FROM \`${t.table}\` WHERE ${w.sql} AND \`${t.item}\` = ?`, [...w.params, itemId]);
      return t.sub
        ? db().execute(`INSERT INTO \`${t.table}\` (\`${t.owner}\`, \`${t.sub}\`, \`${t.item}\`, \`amount\`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE \`amount\` = VALUES(\`amount\`)`, [this.ownerId, this.subId, itemId, n])
        : db().execute(`INSERT INTO \`${t.table}\` (\`${t.owner}\`, \`${t.item}\`, \`amount\`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE \`amount\` = VALUES(\`amount\`)`, [this.ownerId, itemId, n]);
    }, `Item ${itemId} speichern`);
  }

  protected override cleared(): void {
    const t = def(this.kind);
    const w = this.where(t);
    // Spätere Änderungen müssen nach dem Leeren geschrieben werden, nicht von einem früheren Auftrag
    this.pending.clear();
    this.enqueue(() => db().execute(`DELETE FROM \`${t.table}\` WHERE ${w.sql}`, w.params), 'Behälter leeren');
  }
}
