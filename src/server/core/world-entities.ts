import type { BlipCategory, WorldBlip, WorldItem, WorldMarker } from '../../shared/world';
import { trackEntity } from './entity-registry';
import { emitAll } from './events';
import { hooks } from './hooks';
import type { IvPlayer, Vec3 } from './player';

/**
 * Weltweite Blips, Marker, Objekte und Peds (Ersatz für NAPI.Blip/Marker/Object/Ped.Create).
 * Blips und Marker sind in FiveM clientseitig: der Server führt die Liste, schickt sie jedem Client beim
 * Login-Bildschirm (wie RAGE-Entitäten, die sofort für alle sichtbar waren) und Neuzugänge an alle.
 * Objekte und Peds sind serverseitige OneSync-Entitäten.
 */
const items = new Map<number, WorldItem>();
let nextId = 1;

function publish(item: WorldItem): number {
  items.set(item.id, item);
  emitAll('iv:world:add', JSON.stringify(item));
  return item.id;
}

/** NAPI.Blip.CreateBlip(sprite, pos, scale, color, name, alpha, drawDistance, shortRange) */
export function addBlip(sprite: number, pos: Vec3, scale: number, color: number, name: string, alpha = 255, shortRange = false, category: BlipCategory = 'other'): number {
  const b: WorldBlip = { id: nextId++, kind: 'blip', sprite, x: pos.x, y: pos.y, z: pos.z, scale, color, name, alpha, shortRange, category };
  return publish(b);
}

/** NAPI.Marker.CreateMarker(type, pos, dir, rot, scale, color) */
export function addMarker(type: number, pos: Vec3, scale: number, color: { r: number; g: number; b: number; a?: number }, drawDistance = 100): number {
  const m: WorldMarker = { id: nextId++, kind: 'marker', type, x: pos.x, y: pos.y, z: pos.z, scale, r: color.r, g: color.g, b: color.b, a: color.a ?? 255, drawDistance };
  return publish(m);
}

export function removeWorldItem(id: number): void {
  if (!items.delete(id)) return;
  emitAll('iv:world:remove', id);
}

export function worldItems(): WorldItem[] {
  return [...items.values()];
}

/** Systemname für die Entity-Zählung (/monitor), wenn die Erzeugungsstelle keinen angibt */
const UNASSIGNED = 'ohne Zuordnung';

/** NAPI.Object.CreateObject(model, pos, rot) – bleibt bestehen, auch ohne Spieler in der Nähe. system: Name für /monitor */
export function createWorldObject(model: number, pos: Vec3, heading: number, system = UNASSIGNED): number {
  const obj = trackEntity(CreateObjectNoOffset(model, pos.x, pos.y, pos.z, true, true, false), 'object', system);
  SetEntityHeading(obj, heading);
  FreezeEntityPosition(obj, true);
  SetEntityOrphanMode(obj, 2);
  return obj;
}

/** NAPI.Ped.CreatePed(model, pos, heading) – system: Name für /monitor */
export function createWorldPed(model: number, pos: Vec3, heading: number, system = UNASSIGNED): number {
  const ped = trackEntity(CreatePed(4, model, pos.x, pos.y, pos.z, heading, true, true), 'ped', system);
  SetEntityOrphanMode(ped, 2);
  // feste NPCs: eingefroren; Unverwundbarkeit/keine Reaktion setzt jeder Client (modules/world.ts, ivStatic)
  FreezeEntityPosition(ped, true);
  Entity(ped).state.set('ivStatic', true, true);
  return ped;
}

/** NAPI.Ped.PlayPedAnimation(ped, loop, dict, anim) – Animationen laufen beim Besitzer-Client. */
export function playWorldPedAnimation(ped: number, loop: boolean, dict: string, anim: string): void {
  emitAll('iv:world:pedAnim', NetworkGetNetworkIdFromEntity(ped), loop, dict, anim);
}

export function registerWorldEntities(): void {
  hooks.loginScreen.add('worldEntities', (p: IvPlayer) => {
    p.triggerEvent('iv:world:sync', JSON.stringify(worldItems()));
  });
}
