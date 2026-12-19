import type { Queryable } from '../core/db';
import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { addItemDef, itemDef } from '../inventory/catalog';
import { attachmentKey, attachmentOfItem, parseAttachments } from '../../shared/weapon-attachments';

/**
 * WAFFEN2 Etappe 4: Waffen-Items mit Aufsätzen (Architekturentscheidung in docs/specs/WAFFEN2-waffen-aufsaetze-schrank.md).
 * Wird eine Waffe mit Aufsätzen zerlegt, entsteht ein eigenes Item je (Basis-Waffe, Aufsatzliste) – eine Zeile in
 * item_list (Kopie der Basis-Waffe, Name „… mit …“) plus weapon_variant. Gleiche Kombination = dasselbe Item, also
 * stapelbar und über alle Lager, Kofferräume, Tausch und Shops tragbar, ohne Datenspalte in jeder Inventar-Tabelle.
 * Ausrüsten gibt die Basis-Waffe samt Aufsätzen; „Aufsätze entfernen“ tauscht das Item gegen Basis-Waffe + Aufsatz-Items.
 */
const log = createLogger('weapons');

export interface Variant {
  itemId: number;
  base: number;
  att: number[];
}
const byItem = new Map<number, Variant>();
const byKey = new Map<string, number>();
const pending = new Map<string, Promise<number | null>>();
const keyOf = (base: number, att: readonly number[]) => `${base}:${attachmentKey(att)}`;

function remember(v: Variant): void {
  byItem.set(v.itemId, v);
  byKey.set(keyOf(v.base, v.att), v.itemId);
}

export async function loadWeaponVariants(q: Queryable): Promise<number> {
  byItem.clear();
  byKey.clear();
  const rows = await q.query('SELECT `item_id`, `base_item`, `attachments` FROM `weapon_variant`');
  for (const r of rows) {
    const att = parseAttachments(r.attachments);
    if (att.length > 0) remember({ itemId: Number(r.item_id), base: Number(r.base_item), att });
  }
  return byItem.size;
}

export const variantOf = (itemId: number): Variant | undefined => byItem.get(itemId);

/** Anzeigename: „Pistol mit Schalldämpfer“, ab zwei Aufsätzen „… mit 3 Aufsätzen“ (item_list.name max. 64 Zeichen) */
export function variantName(baseName: string, att: readonly number[]): string {
  const only = att.length === 1 ? attachmentOfItem(att[0]!)?.def.label : undefined;
  return `${baseName} mit ${only ?? `${att.length} Aufsätzen`}`.slice(0, 64);
}
export const attachmentLabels = (att: readonly number[]): string[] =>
  att.map((id) => itemDef(id)?.name ?? attachmentOfItem(id)?.def.label ?? `#${id}`);

/**
 * Item für Basis-Waffe + Aufsätze (ohne Aufsätze: die Basis-Waffe). Legt das Item beim ersten Mal an.
 * null = Anlegen fehlgeschlagen (Aufrufer gibt dann die Basis-Waffe und die Aufsätze einzeln zurück).
 */
export async function variantItemFor(base: number, att: readonly number[]): Promise<number | null> {
  if (att.length === 0) return base;
  const key = keyOf(base, att);
  const known = byKey.get(key);
  if (known !== undefined) return known;
  const running = pending.get(key);
  if (running) return running;
  const job = createVariant(base, [...att].sort((a, b) => a - b)).finally(() => pending.delete(key));
  pending.set(key, job);
  return job;
}

async function createVariant(base: number, att: number[]): Promise<number | null> {
  const def = itemDef(base);
  if (!def) return null;
  const name = variantName(def.name, att);
  const description = `Aufsätze: ${attachmentLabels(att).join(', ')}`;
  try {
    const r = await db().execute(
      'INSERT INTO `item_list` (`name`, `weight`, `type_id`, `image`, `usable`, `value_one`, `value_two`, `value_three`, `description`, `price`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)',
      [name, def.weight, def.type_id, def.image, def.usable ? 1 : 0, def.value_one, def.value_two, def.value_three, description],
    );
    const itemId = Number(r.insertId);
    await db().execute('INSERT INTO `weapon_variant` (`item_id`, `base_item`, `attachments`) VALUES (?, ?, ?)', [itemId, base, attachmentKey(att)]);
    addItemDef({ ...def, itemID: itemId, name, description, price: 0 });
    remember({ itemId, base, att });
    return itemId;
  } catch (e) {
    log.error(`Waffen-Item mit Aufsätzen konnte nicht angelegt werden (Basis ${base}, ${attachmentKey(att)})`, e);
    return null;
  }
}

/** Für Tests */
export function setWeaponVariants(list: readonly Variant[]): void {
  byItem.clear();
  byKey.clear();
  for (const v of list) remember(v);
}
