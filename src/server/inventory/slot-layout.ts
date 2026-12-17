/**
 * SLOTINV Phase 1 (docs/specs/SLOTINV-slot-inventar.md) – Slot-Anordnung über einem Item-Behälter.
 *
 * Die Mengen-Tabellen (ItemBag/PersistentBag) bleiben die einzige Quelle der Mengen. Die Anordnung hält nur fest, in
 * welchem Slot welcher Stapel liegt. Unverletzliche Regel: Summe aller Stapel eines Items = Menge im Behälter.
 * ItemBag ruft nach jeder Änderung `sync(itemId, menge)` auf:
 * - Zugang: zuerst auf einen vorhandenen Stapel (niedrigster Slot im Limit), sonst in den ersten freien Slot ab
 *   allen Slots außer `reserved` (Tasche: die Schnelltasten-Slots 4–6, HOTROW 17.12.2026; vorher 0–2 – sie werden nur
 *   belegt, wenn sonst nichts frei ist), sonst in einen
 *   Überlauf-Slot hinter dem Limit – es geht nie ein Item verloren.
 * - Abgang: zuerst aus Überlauf-Slots, dann vom höchsten Slot abwärts.
 * Gezielte Vorgänge (Phase 2: aus genau diesem Slot nehmen, in genau diesen Slot legen) ändern zuerst die Anordnung
 * (takeAt/putAt) und danach den Behälter – der Abgleich findet dann keine Abweichung mehr.
 *
 * Wird ein Slot im Limit frei (oder steigt das Limit), rücken Überlauf-Stapel nach. Sinkt das Limit (z. B. Gewichts-
 * Tasche abgelegt), werden die Stapel dahinter zu Überlauf – angezeigt rot, nehmen nichts Neues an.
 * Beweismittel 375 ist nicht stapelbar: je Stück ein Slot (eigener Beweistext je Stück, view.ts).
 */
export interface SlotStack {
  itemId: number;
  amount: number;
}

/** Nicht stapelbare Items (je Stück ein Slot) */
export const NON_STACKABLE: ReadonlySet<number> = new Set([375]);
export const isStackable = (itemId: number): boolean => !NON_STACKABLE.has(itemId);

export type MoveResult = 'ok' | 'invalid' | 'empty' | 'occupied' | 'notStackable';

export interface SlotLayoutOptions {
  /** aktuelles Slot-Limit (kann sich ändern, z. B. Gewichts-Tasche) */
  limit: () => number;
  /** Slots, die neue Items nur belegen, wenn sonst nichts frei ist (Tasche: Schnelltasten 4–6, HOTROW 17.12.2026) */
  reserved?: readonly number[];
}

/** Obergrenze für Slot-Nummern (Überlauf eingeschlossen) – schützt vor unsinnigen Eingaben */
export const MAX_SLOT_INDEX = 9999;

export class SlotLayout {
  protected readonly slots = new Map<number, SlotStack>();
  /**
   * SLOTINV Phase 2: Slot-Hinweise für den nächsten Abgleich. Die Slot-Events (slot-events.ts) laufen über die
   * bestehenden Wege (moveItem/dropItem/Benutzen mit allen Prüfungen); der Hinweis lenkt nur, AUS welchem Slot der
   * Abgang und IN welchen Slot der Zugang geht. Die Mengen-Regel bleibt unberührt; der Aufrufer löscht die Hinweise.
   */
  private takeHint: number | null = null;
  private putHint: number | null = null;
  setHints(take: number | null, put: number | null): void {
    this.takeHint = take;
    this.putHint = put;
  }
  clearHints(): void {
    this.takeHint = null;
    this.putHint = null;
  }

  constructor(protected readonly opts: SlotLayoutOptions) {}

  get limit(): number {
    return Math.max(0, Math.floor(this.opts.limit()));
  }
  /** reservierte Slots im Limit, aufsteigend */
  get reserved(): number[] {
    const lim = this.limit;
    return [...new Set(this.opts.reserved ?? [])].filter((s) => s >= 0 && s < lim).sort((a, b) => a - b);
  }

  /* ---------- Abfragen ---------- */

  /** Stapel nach Slot sortiert */
  stacks(): [slot: number, stack: SlotStack][] {
    return [...this.slots.entries()].sort((a, b) => a[0] - b[0]).map(([s, st]) => [s, { ...st }]);
  }
  at(slot: number): SlotStack | undefined {
    const st = this.slots.get(slot);
    return st ? { ...st } : undefined;
  }
  totalOf(itemId: number): number {
    let n = 0;
    for (const st of this.slots.values()) if (st.itemId === itemId) n += st.amount;
    return n;
  }
  /** Belegte Slots im Limit */
  usedSlots(): number {
    let n = 0;
    const lim = this.limit;
    for (const s of this.slots.keys()) if (s < lim) n++;
    return n;
  }
  overflowSlots(): number[] {
    const lim = this.limit;
    return [...this.slots.keys()].filter((s) => s >= lim).sort((a, b) => a - b);
  }
  /** Erster freier Slot im Limit: zuerst außerhalb der reservierten, dann in den reservierten; -1 = keiner */
  freeSlot(): number {
    const lim = this.limit;
    const reserved = this.reserved;
    const skip = new Set(reserved);
    for (let s = 0; s < lim; s++) if (!skip.has(s) && !this.slots.has(s)) return s;
    for (const s of reserved) if (!this.slots.has(s)) return s;
    return -1;
  }
  freeCount(): number {
    return this.limit - this.usedSlots();
  }
  /** Stapel dieses Items im Limit (niedrigster Slot) */
  private stackInLimit(itemId: number): number {
    const lim = this.limit;
    let best = -1;
    for (const [s, st] of this.slots) if (st.itemId === itemId && s < lim && (best < 0 || s < best)) best = s;
    return best;
  }
  /** Passt `amount` Stück von `itemId` nach Slots (Gewicht prüft der Aufrufer)? */
  fits(itemId: number, amount = 1): boolean {
    if (amount <= 0) return true;
    if (isStackable(itemId)) return this.stackInLimit(itemId) >= 0 || this.freeSlot() >= 0;
    return this.freeCount() >= amount;
  }

  /* ---------- Abgleich mit dem Behälter ---------- */

  /** Menge des Items in der Anordnung an die Behältermenge angleichen */
  sync(itemId: number, target: number): void {
    const want = Math.max(0, Math.floor(target));
    let diff = this.totalOf(itemId) - want;
    if (diff > 0) {
      // Abgang: Überlauf zuerst, dann vom höchsten Slot abwärts
      const own = [...this.slots.entries()].filter(([, st]) => st.itemId === itemId).sort((a, b) => b[0] - a[0]);
      // Phase 2: gewählter Slot zuerst
      const hinted = own.findIndex(([s]) => s === this.takeHint);
      if (hinted > 0) own.unshift(...own.splice(hinted, 1));
      for (const [slot, st] of own) {
        if (diff <= 0) break;
        const n = Math.min(st.amount, diff);
        this.setSlot(slot, st.amount - n > 0 ? { itemId, amount: st.amount - n } : undefined);
        diff -= n;
      }
      this.settleOverflow();
    } else if (diff < 0) {
      this.place(itemId, -diff);
    }
  }

  /** Alle Items angleichen; Items, die nicht mehr im Behälter sind, verschwinden aus der Anordnung */
  syncAll(items: readonly (readonly [itemId: number, amount: number])[]): void {
    const present = new Map<number, number>();
    for (const [id, n] of items) present.set(id, (present.get(id) ?? 0) + n);
    for (const st of [...this.slots.values()]) if (!present.has(st.itemId)) this.sync(st.itemId, 0);
    for (const [id, n] of present) this.sync(id, n);
    this.settleOverflow();
  }

  /** Zugang ohne Zielslot */
  private place(itemId: number, amount: number): void {
    // Phase 2: gewählter Ziel-Slot (leer oder gleiches stapelbares Item im Limit); nicht stapelbar nur ein Stück dorthin
    const h = this.putHint;
    if (h !== null && this.validTarget(h)) {
      const st = this.slots.get(h);
      if (st && st.itemId === itemId && isStackable(itemId)) {
        this.setSlot(h, { itemId, amount: st.amount + amount });
        return;
      }
      if (!st) {
        const n = isStackable(itemId) ? amount : 1;
        this.setSlot(h, { itemId, amount: n });
        if (n === amount) return;
        amount -= n;
      }
    }
    if (isStackable(itemId)) {
      const s = this.stackInLimit(itemId);
      if (s >= 0) {
        const st = this.slots.get(s)!;
        this.setSlot(s, { itemId, amount: st.amount + amount });
        return;
      }
      this.setSlot(this.targetSlot(), { itemId, amount });
      return;
    }
    for (let i = 0; i < amount; i++) this.setSlot(this.targetSlot(), { itemId, amount: 1 });
  }
  private targetSlot(): number {
    const free = this.freeSlot();
    if (free >= 0) return free;
    return this.nextOverflowSlot();
  }
  private nextOverflowSlot(): number {
    let s = this.limit;
    while (this.slots.has(s)) s++;
    return s;
  }

  /** Überlauf-Stapel in freie Slots im Limit nachrücken lassen (stapelbare zuerst auf vorhandene Stapel) */
  settleOverflow(): void {
    for (const slot of this.overflowSlots()) {
      const st = this.slots.get(slot)!;
      if (isStackable(st.itemId)) {
        const s = this.stackInLimit(st.itemId);
        if (s >= 0) {
          const target = this.slots.get(s)!;
          this.setSlot(s, { itemId: st.itemId, amount: target.amount + st.amount });
          this.setSlot(slot, undefined);
          continue;
        }
      }
      const free = this.freeSlot();
      if (free < 0) break;
      this.setSlot(free, st);
      this.setSlot(slot, undefined);
    }
  }

  /* ---------- Gezielte Vorgänge (Phase 2) ---------- */

  /** Bis zu `amount` aus genau diesem Slot nehmen (vor bag.take aufrufen); liefert die entnommene Menge */
  takeAt(slot: number, amount: number): number {
    const st = this.slots.get(slot);
    if (!st || amount <= 0) return 0;
    const n = Math.min(st.amount, Math.floor(amount));
    this.setSlot(slot, st.amount - n > 0 ? { itemId: st.itemId, amount: st.amount - n } : undefined);
    return n;
  }
  /** In genau diesen Slot legen (vor bag.add aufrufen): leer oder gleiches stapelbares Item, im Limit */
  putAt(slot: number, itemId: number, amount: number): boolean {
    if (!this.validTarget(slot) || amount <= 0) return false;
    const st = this.slots.get(slot);
    if (st && (st.itemId !== itemId || !isStackable(itemId))) return false;
    if (!st && !isStackable(itemId) && amount !== 1) return false;
    this.setSlot(slot, { itemId, amount: (st?.amount ?? 0) + amount });
    return true;
  }
  private validTarget(slot: number): boolean {
    return Number.isInteger(slot) && slot >= 0 && slot < this.limit;
  }

  /**
   * Innerhalb des Behälters: verschieben (Ziel leer), teilen (Teilmenge auf leeres Ziel), zusammenführen (gleiches
   * stapelbares Item), tauschen (ganzer Stapel auf anderes Item). Mengen im Behälter ändern sich nicht.
   */
  move(from: number, to: number, amount: number): MoveResult {
    if (!Number.isInteger(from) || from < 0 || from > MAX_SLOT_INDEX || !this.validTarget(to) || from === to) return 'invalid';
    const src = this.slots.get(from);
    if (!src) return 'empty';
    const n = Math.floor(amount);
    if (!Number.isInteger(n) || n <= 0 || n > src.amount) return 'invalid';
    const dst = this.slots.get(to);
    if (!dst) {
      this.setSlot(to, { itemId: src.itemId, amount: n });
      this.setSlot(from, n === src.amount ? undefined : { itemId: src.itemId, amount: src.amount - n });
      return 'ok';
    }
    if (dst.itemId === src.itemId) {
      if (!isStackable(src.itemId)) return 'notStackable';
      this.setSlot(to, { itemId: dst.itemId, amount: dst.amount + n });
      this.setSlot(from, n === src.amount ? undefined : { itemId: src.itemId, amount: src.amount - n });
      return 'ok';
    }
    if (n !== src.amount) return 'occupied';
    // Tausch – liegt die Quelle im Überlauf, käme das Ziel-Item dorthin: erlaubt (nichts geht verloren)
    this.setSlot(to, src);
    this.setSlot(from, dst);
    return 'ok';
  }

  /* ---------- Laden / Speicherhaken ---------- */

  /** Gespeicherte Zeile übernehmen (ohne Speicherhaken); ungültige Zeilen werden verworfen */
  loadRow(slot: number, itemId: number, amount: number): boolean {
    if (!Number.isInteger(slot) || slot < 0 || slot > MAX_SLOT_INDEX) return false;
    if (!Number.isInteger(itemId) || itemId <= 0 || !Number.isInteger(amount) || amount <= 0) return false;
    if (this.slots.has(slot)) return false;
    this.slots.set(slot, { itemId, amount });
    return true;
  }
  /** Anordnung ohne Speicherhaken leeren (Neuaufbau beim Laden) */
  protected resetSilently(): void {
    this.slots.clear();
  }
  clear(): void {
    for (const s of [...this.slots.keys()]) this.setSlot(s, undefined);
  }

  protected setSlot(slot: number, stack: SlotStack | undefined): void {
    if (stack && stack.amount > 0) this.slots.set(slot, { itemId: stack.itemId, amount: stack.amount });
    else this.slots.delete(slot);
    this.slotChanged(slot);
  }
  /** Speicherhaken (PersistentSlotLayout) */
  protected slotChanged(_slot: number): void {}

  /** Kopie ohne Speicherung (Tausch-Simulation) */
  copy(): SlotLayout {
    const x = new SlotLayout(this.opts); // ohne Hinweise
    for (const [s, st] of this.slots) x.slots.set(s, { ...st });
    return x;
  }
}
