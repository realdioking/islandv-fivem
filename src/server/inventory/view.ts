import { characterOf, type Character } from '../character/character';
import { isConnected, type IvPlayer } from '../core/player';
import { evidenceOf, evidenceTextForIndex, loadAmmoEvidence } from './ammo-evidence';
import { itemDef } from './catalog';
import { attachmentLabels, variantOf } from '../weapons/variants';
import { findContainers, type ContainerKey, type ContainerView } from './containers';
import { QUICK_SLOT_FIRST, QUICK_SLOTS, SLOT_COLUMNS } from './slot-config';
import type { SlotLayout } from './slot-layout';

/**
 * Inventar-Daten für Inventory.vue – Portierung von Inventory.getInventory (Öffnen) und
 * InventoryEvent.refreshInventory (Aktualisieren). Feldnamen, Reihenfolge und Sonderfälle wie im Bestand
 * (inventoryTotalData / inventoryData), damit die Oberfläche unverändert bleibt.
 */
export const ITEM_AMMO_EVIDENCE = 375;

/** inventoryData */
export interface InventoryEntry {
  id: number;
  image: string;
  name: string;
  weight: number;
  amount: number;
  usable: boolean;
  /** nur Item 375 */
  ammoEvidence?: string;
  /** WAFFEN2 Etappe 4: Waffen-Item mit Aufsätzen – Namen der Aufsätze (Knopf „Aufsätze entfernen“) */
  attachments?: string[];
}

function entry(id: number, amount: number): InventoryEntry | null {
  const d = itemDef(id);
  if (!d) return null; // Bestand: nur Items mit Katalogeintrag
  const v = variantOf(id);
  return v ? { id, image: d.image, name: d.name, weight: d.weight, amount, usable: d.usable, attachments: attachmentLabels(v.att) } : { id, image: d.image, name: d.name, weight: d.weight, amount, usable: d.usable };
}

function entries(items: readonly [number, number][]): InventoryEntry[] {
  const out: InventoryEntry[] = [];
  for (const [id, n] of items) {
    const e = entry(id, n);
    if (e) out.push(e);
  }
  return out;
}

/** Tasche: Item 375 je Stück mit seinem Beweis (Index i). */
function pocketEntries(c: Character): InventoryEntry[] {
  const out: InventoryEntry[] = [];
  for (const [id, n] of c.inv.items.list()) {
    const e = entry(id, n);
    if (!e) continue;
    if (id === ITEM_AMMO_EVIDENCE) {
      for (let i = 0; i < n; i++) out.push({ ...e, amount: 1, ammoEvidence: evidenceTextForIndex(c.characterId, i) });
    } else out.push(e);
  }
  return out;
}

/**
 * Rucksack: Beweise schließen an die der Tasche an (Offset = Menge 375 in der Tasche). Gibt es Beweise, werden
 * nur so viele Stücke gezeigt, wie Beweise übrig sind; gibt es keine, alle Stücke mit „Keine Beweisdaten.“ – beides
 * wie im Bestand.
 */
function backpackEntries(c: Character): InventoryEntry[] {
  const out: InventoryEntry[] = [];
  const offset = c.inv.getItemAmount(ITEM_AMMO_EVIDENCE);
  for (const [id, n] of c.inv.backpackItems.list()) {
    const e = entry(id, n);
    if (!e) continue;
    if (id !== ITEM_AMMO_EVIDENCE) {
      out.push(e);
      continue;
    }
    const list = evidenceOf(c.characterId);
    if (list.length > 0) {
      const count = Math.min(n, Math.max(0, list.length - offset));
      for (let i = 0; i < count; i++) out.push({ ...e, amount: 1, ammoEvidence: evidenceTextForIndex(c.characterId, offset + i) });
    } else {
      for (let i = 0; i < n; i++) out.push({ ...e, amount: 1, ammoEvidence: 'Keine Beweisdaten.' });
    }
  }
  return out;
}

/** SLOTINV Phase 2: Anordnung eines Behälters für die Oberfläche */
export interface SlotLayoutJson {
  /** Slots im Limit */
  limit: number;
  /** Anzahl Schnelltasten-Slots (Tasche: 3 = Tasten „.“ „,“ „-“) */
  quick: number;
  /** HOTROW 17.12.2026: erster Schnelltasten-Slot (Tasche: 4 = Reihe 2) */
  quickFrom: number;
  /** HOTROW 17.12.2026: Slots je Reihe (4) */
  columns: number;
  /** [Slot, Item-ID, Menge] nach Slot sortiert; Slots ≥ limit sind Überlauf */
  stacks: [slot: number, itemId: number, amount: number][];
}
const layoutJson = (layout: SlotLayout | null | undefined, quick = 0, quickFrom = 0): SlotLayoutJson | null =>
  layout
    ? {
        limit: layout.limit,
        quick: Math.max(0, Math.min(quick, layout.limit - quickFrom)),
        quickFrom,
        columns: SLOT_COLUMNS,
        stacks: layout.stacks().map(([s, st]) => [s, st.itemId, st.amount]),
      }
    : null;

/** Tasche, Rucksack und offene Lager mit Behälter (Anzeige-Lager wie Loot/Szenario haben keine Anordnung) */
export function slotLayoutsJson(c: Character, found: ReadonlyMap<ContainerKey, ContainerView>): Record<string, SlotLayoutJson> {
  const out: Record<string, SlotLayoutJson> = {};
  const inv = layoutJson(c.inv.items.layout, QUICK_SLOTS, QUICK_SLOT_FIRST);
  if (inv) out.inventory = inv;
  if (c.inv.getBackPackSize() >= 0.01) {
    const bp = layoutJson(c.inv.backpackItems.layout);
    if (bp) out.backpack = bp;
  }
  for (const [key, view] of found) {
    const l = layoutJson(view.bag?.layout);
    if (l) out[key] = l;
  }
  return out;
}

export interface InventoryRequest {
  /** false = Ansicht für einen anderen Spieler (inventory_requestData_other / Durchsuchen) */
  ownInv: boolean;
  accID: number;
  giveItem: boolean;
  /** getInventory und (LOOTOPEN 15.12.2026) refreshInventory liefern die Beute in der Nähe (Labor, Wracks) */
  includeLoot: boolean;
}

/** inventoryTotalData */
export async function buildInventory(p: IvPlayer, c: Character, req: InventoryRequest): Promise<Record<string, unknown>> {
  // Fallback-Laden der Beweise, wenn 375 da ist, aber noch nichts geladen wurde
  if (c.inv.getItemAmount(ITEM_AMMO_EVIDENCE) > 0 && evidenceOf(c.characterId).length === 0) await loadAmmoEvidence(c.characterId);

  const found = findContainers(p, c);
  const own = req.ownInv;
  const has = (k: ContainerKey) => found.has(k);
  const items = (k: ContainerKey) => entries(found.get(k)?.items ?? []);
  const max = (k: ContainerKey) => found.get(k)?.maxWeight ?? 0;
  let type = -1;
  for (const v of found.values()) if (v.type !== undefined) type = v.type;

  const working: ContainerView[] = [found.get('working'), found.get('labWorking')].filter((v): v is ContainerView => !!v);
  const workingName = found.get('labWorking')?.workingName ?? found.get('working')?.workingName ?? '';
  const backpackSize = c.inv.getBackPackSize();
  const hasBackpack = backpackSize >= 0.01;

  const json: Record<string, unknown> = {
    inventoryItems: pocketEntries(c),
    maxInventoryWeight: c.inv.getMaxInventoryWeight(),
    backpack: hasBackpack,
    maxBackpackWeight: backpackSize,
    backpackItems: hasBackpack ? backpackEntries(c) : null,
    trunk: own ? has('trunk') : false,
    trunkItems: own && has('trunk') ? items('trunk') : null,
    trunkMaxWeight: own ? max('trunk') : 0,
    frac: own ? has('frac') : false,
    fracItems: own && has('frac') ? items('frac') : null,
    fracMaxWeight: max('frac'),
    humanLab: own ? has('humanLab') : false,
    humanLabItems: own && has('humanLab') ? items('humanLab') : null,
    stateBank: own ? has('stateBank') : false,
    stateBankItems: own && has('stateBank') ? items('stateBank') : null,
    camperInv: own ? has('camper') : false,
    camperItems: items('camper'),
    storageInv: own ? has('storage') : false,
    storageItems: items('storage'),
    storageMax: max('storage'),
    spindInv: own ? (found.get('storage')?.spind ?? 0) : 0,
    workingInv: own ? working.length > 0 : false,
    workingItems: working.flatMap((v) => entries(v.items)),
    workingName,
    houseInv: own ? has('house') : false,
    houseItems: items('house'),
    houseMax: max('house'),
    houseExpansionInv: own ? has('houseExpansion') : false,
    houseExpansionItems: items('houseExpansion'),
    houseExpansionMax: max('houseExpansion'),
    fleccaInv: has('flecca'),
    fleccaItems: items('flecca'),
    lootInv: req.includeLoot ? has('loot') : false,
    lootItems: req.includeLoot ? items('loot') : null,
    lootName: req.includeLoot ? (found.get('loot')?.workingName ?? '') : '',
    gloveBoxInv: has('gloveBox'),
    gloveBoxItems: items('gloveBox'),
    // Gesamtprüfung 13.12.2026: Tragkraft für die Anzeige (die UI rechnete fest mit 3 kg statt vehicles.gloveBoxMaxWeight)
    gloveBoxMaxWeight: max('gloveBox'),
    fracRank: c.fracRank,
    money: c.moneyHand,
    type,
    ownInventory: own,
    accID: req.accID,
    giveItem: req.giveItem,
    // SLOTINV Phase 2: Slot-Anordnung für die Raster-Oberfläche (Phase 3); die bisherigen Listen bleiben unverändert
    slotLayouts: slotLayoutsJson(c, own ? found : new Map()),
  };
  return json;
}

/** InventoryEvent.refreshInventory → inventory_setData (der Client übernimmt es nur bei offenem Inventar) */
/** (Phase 1c aus inventory/index.ts hierher verschoben) */
export async function refreshInventory(p: IvPlayer, ownInv = true, accID = -1, giveItem = false): Promise<void> {
  const c = characterOf(p);
  if (!c) return;
  // LOOTOPEN 15.12.2026 (Betreiber: „beim Rausholen schließt sich das Inventar“): bisher ohne Beute (Bestand Labor) – nach
  // jedem Herausnehmen verschwand das Wrack-/Labor-Fenster. Jetzt bleibt die Beute in der Nähe sichtbar, wie beim Öffnen.
  const json = await buildInventory(p, c, { ownInv, accID, giveItem, includeLoot: true });
  if (isConnected(p)) p.triggerEvent('inventory_setData', JSON.stringify(json));
}
