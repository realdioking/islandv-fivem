import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { SlotLayout, type SlotLayoutOptions } from './slot-layout';

/**
 * SLOTINV Phase 1 – Speicherung der Slot-Anordnung in `inventory_slot_layout` (Migration V101).
 * Wie PersistentBag: eine Warteschlange je Anordnung, mehrere Änderungen desselben Slots ergeben einen
 * Schreibvorgang (Stand zum Schreibzeitpunkt), Upsert bzw. Delete je Slot. `bag_kind` kommt nur aus BAG_TABLES
 * (Whitelist im Aufrufer) und geht als Parameter, nie als SQL-Text.
 * Fehlt die Tabelle (Migration noch nicht gelaufen), arbeitet die Anordnung nur im Speicher und meldet das einmal.
 */
export const LAYOUT_TABLE = 'inventory_slot_layout';
const log = createLogger('inventory:slots');
let missingTableLogged = false;

export class PersistentSlotLayout extends SlotLayout {
  private queue: Promise<void> = Promise.resolve();
  private readonly pending = new Set<number>();
  private disabled = false;
  /** true, wenn beim Laden gespeicherte Zeilen vorhanden waren (sonst Erstaufbau aus der Einfügereihenfolge) */
  hadRows = false;

  constructor(
    private readonly kind: string,
    private readonly ownerId: number,
    private readonly subId: number,
    opts: SlotLayoutOptions,
  ) {
    super(opts);
  }

  /** Gespeicherte Zeilen laden; ungültige Zeilen werden verworfen (der Abgleich danach korrigiert) */
  async loadRows(q: Queryable): Promise<void> {
    this.resetSilently();
    this.hadRows = false;
    let rows: Record<string, unknown>[];
    try {
      rows = (await q.query(`SELECT \`slot\`, \`item_id\`, \`amount\` FROM \`${LAYOUT_TABLE}\` WHERE \`bag_kind\` = ? AND \`owner_id\` = ? AND \`sub_id\` = ?`, [
        this.kind,
        this.ownerId,
        this.subId,
      ])) as Record<string, unknown>[];
    } catch (e) {
      this.disabled = true;
      if (!missingTableLogged) {
        missingTableLogged = true;
        log.warn(`Slot-Anordnung wird nicht gespeichert (${LAYOUT_TABLE} nicht lesbar – Migration V101?): ${e instanceof Error ? e.message : String(e)}`);
      }
      return;
    }
    if (!Array.isArray(rows)) return;
    for (const r of rows) if (this.loadRow(Number(r.slot), Number(r.item_id), Number(r.amount))) this.hadRows = true;
  }

  flush(): Promise<void> {
    return this.queue;
  }

  protected override slotChanged(slot: number): void {
    if (this.disabled || this.pending.has(slot)) return;
    this.pending.add(slot);
    this.queue = this.queue
      .then(() => {
        this.pending.delete(slot);
        const st = this.at(slot);
        if (!st)
          return db().execute(`DELETE FROM \`${LAYOUT_TABLE}\` WHERE \`bag_kind\` = ? AND \`owner_id\` = ? AND \`sub_id\` = ? AND \`slot\` = ?`, [this.kind, this.ownerId, this.subId, slot]);
        return db().execute(
          `INSERT INTO \`${LAYOUT_TABLE}\` (\`bag_kind\`, \`owner_id\`, \`sub_id\`, \`slot\`, \`item_id\`, \`amount\`) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE \`item_id\` = VALUES(\`item_id\`), \`amount\` = VALUES(\`amount\`)`,
          [this.kind, this.ownerId, this.subId, slot, st.itemId, st.amount],
        );
      })
      .then(
        () => undefined,
        (e) => log.error(`Slot ${slot} speichern (${this.kind} ${this.ownerId}) fehlgeschlagen`, e),
      );
  }
}
