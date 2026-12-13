import { playAnimation } from '../character/animation';
import type { Character } from '../character/character';
import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type Vec3 } from '../core/player';
import { createWorldObject } from '../core/world-entities';
import { itemDef } from '../inventory/catalog';
import { onPressE } from '../keypress/press-e';

/**
 * EVT-02 Event-Objekte (Load/LoadEventObjects.cs, Handler/Event/EventObjectCollectHandler.cs, PressEEvent:248-334).
 * Kürbisse (Item 102), Schneehaufen (Item 142) und Ostereier (Item 226) aus `event_objects`.
 *
 * Abweichungen (BUG-127):
 * - E-13: /event additem halloween legt einen echten Kürbis an (object 1, Modell Kürbis statt Hash 1); neue Objekte
 *   werden mit disabled = 0 gespeichert und sofort sammelbar – im Bestand waren sie nach dem Neustart weg.
 * - E-14: Ostereier haben immer ein Modell (Bestand: 33,75 % unsichtbar).
 * - Die 2-s-Sperre beim Schneesammeln blockiert nur das Sammeln, nicht jede andere E-Interaktion (E-15).
 */
const log = createLogger('eventObjects');
export const OBJECT_MODELS: Record<number, number> = { 1: -2084538847, 2: 739293418, 3: 342228747 };
const ITEM_RANGE: Record<number, number> = { 102: 2, 142: 5, 226: 2 };

export interface EventObject {
  id: number;
  pos: Vec3;
  r: number;
  object: number;
  itemId: number;
  collected: boolean;
  removeAfterCollect: boolean;
  entity: number;
}
export const eventObjects = new Map<number, EventObject>();
/** character.allowCollect (Schnee-Sammelsperre) */
const collecting = new Set<number>();

function spawn(o: EventObject): void {
  const model = OBJECT_MODELS[o.object];
  if (model !== undefined) o.entity = createWorldObject(model, o.pos, o.r, 'Event-Objekte');
}

export async function loadEventObjects(q: Queryable = db()): Promise<number> {
  for (const o of eventObjects.values()) if (o.entity && DoesEntityExist(o.entity)) DeleteEntity(o.entity);
  eventObjects.clear();
  const rows = await q.query('SELECT `id`, `x`, `y`, `z`, `r`, `object`, `giveItemID`, `collected`, `removeAfterCollect`, `disabled` FROM `event_objects`');
  for (const r of rows) {
    if (Number(r.disabled) === 1 || Number(r.collected) === 1) continue;
    const o: EventObject = {
      id: Number(r.id),
      pos: { x: Number(r.x), y: Number(r.y), z: Number(r.z) },
      r: Number(r.r ?? 0),
      object: Number(r.object),
      itemId: Number(r.giveItemID),
      collected: false,
      removeAfterCollect: Number(r.removeAfterCollect) === 1,
      entity: 0,
    };
    eventObjects.set(o.id, o);
    spawn(o);
  }
  log.info(`${eventObjects.size} Event-Objekte geladen`);
  return eventObjects.size;
}

function collect(c: Character, o: EventObject): void {
  c.inv.addItem(o.itemId, 1);
  if (!o.removeAfterCollect) return;
  o.collected = true;
  eventObjects.delete(o.id);
  setTimeout(() => {
    if (o.entity && DoesEntityExist(o.entity)) DeleteEntity(o.entity);
  }, 59);
  void db()
    .execute('UPDATE `event_objects` SET `collected` = 1 WHERE `id` = ?', [o.id])
    .catch((e) => log.error('Event-Objekt speichern', e));
}

const fits = (c: Character, itemId: number) => {
  const d = itemDef(itemId);
  return !!d && c.inv.getInventoryWeight() + d.weight <= c.inv.getMaxInventoryWeight();
};

export function pressECollect(c: Character): boolean {
  const p = c.player;
  for (const o of eventObjects.values()) {
    const range = ITEM_RANGE[o.itemId];
    if (range === undefined || p.distanceTo(o.pos) > range) continue;
    if (collecting.has(c.characterId)) return true;
    if (o.collected) return true;
    if (!itemDef(o.itemId)) return true;
    if (!fits(c, o.itemId)) {
      notify(p, 'red', 'Inventar', 'Du kannst so viel nicht tragen!');
      return true;
    }
    if (o.itemId !== 142) {
      collect(c, o);
      notify(p, 'green', 'Event', 'Du hast etwas gefunden!');
      return true;
    }
    playAnimation(c, 'anim@mp_snowball', 'pickup_snowball', { flag: 15, duration: 2000, freeze: true });
    p.triggerEvent('player_working', true);
    p.triggerEvent('progress_visible', true);
    p.triggerEvent('progress_value', 2);
    collecting.add(c.characterId);
    setTimeout(() => {
      collecting.delete(c.characterId);
      if (!isConnected(p)) return;
      collect(c, o);
      p.triggerEvent('player_working', false);
      p.triggerEvent('progress_visible', false);
    }, 2000);
    notify(p, 'green', 'Event', 'Du hast etwas gefunden!');
    return true;
  }
  return false;
}

/** /event additem halloween|xmas */
export async function addEventObjectHere(c: Character, kind: 'pumpkin' | 'snow'): Promise<void> {
  const p = c.player;
  const pos = p.position;
  const heading = GetEntityHeading(p.ped);
  const pumpkin = kind === 'pumpkin';
  const o: EventObject = {
    id: 0,
    pos: { x: pos.x, y: pos.y, z: pos.z - (pumpkin ? 1 : 2.35) },
    r: heading,
    object: pumpkin ? 1 : 2,
    itemId: pumpkin ? 102 : 142,
    collected: false,
    removeAfterCollect: pumpkin,
    entity: 0,
  };
  const round = (n: number) => Math.round(n * 1e5) / 1e5;
  const res = await db().execute(
    'INSERT INTO `event_objects` (`x`, `y`, `z`, `r`, `object`, `giveItemID`, `removeAfterCollect`, `disabled`) VALUES (?, ?, ?, ?, ?, ?, ?, 0)',
    [round(o.pos.x), round(o.pos.y), round(o.pos.z), round(o.r), o.object, o.itemId, o.removeAfterCollect ? 1 : 0],
  );
  o.id = Number(res.insertId);
  eventObjects.set(o.id, o);
  spawn(o);
}

export function registerEventObjects(): void {
  onPressE('eventObjects', (_p, c) => pressECollect(c));
}

/** Für Tests */
export function resetEventObjects(): void {
  eventObjects.clear();
  collecting.clear();
}
