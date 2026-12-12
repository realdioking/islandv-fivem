import type { WorldItem, WorldMarker } from '../../shared/world';
import { makeStatic } from './places';
import { onEvent } from '../core/events';
import { loadAnimDict } from '../core/util';
import { ANIM_BLEND_IN, ANIM_BLEND_OUT } from './world-rules';

/**
 * Weltweite Blips und Marker aus der Serverliste (core/world-entities.ts) sowie Ped-Animationen
 * für serverseitige Peds. Marker werden nur in ihrem Zeichenabstand gezeichnet; ohne Marker in der
 * Nähe prüft der Tick nur alle 500 ms (ARCHITECTURE Abschnitt 10).
 */
const blips = new Map<number, number>();
const markers = new Map<number, WorldMarker>();

function add(item: WorldItem): void {
  remove(item.id);
  if (item.kind === 'blip') {
    const b = AddBlipForCoord(item.x, item.y, item.z);
    SetBlipSprite(b, item.sprite);
    SetBlipScale(b, item.scale);
    SetBlipColour(b, item.color);
    SetBlipAlpha(b, item.alpha);
    SetBlipAsShortRange(b, item.shortRange);
    BeginTextCommandSetBlipName('STRING');
    AddTextComponentSubstringPlayerName(item.name);
    EndTextCommandSetBlipName(b);
    blips.set(item.id, b);
  } else {
    markers.set(item.id, item);
  }
}

function remove(id: number): void {
  const b = blips.get(id);
  if (b !== undefined) RemoveBlip(b);
  blips.delete(id);
  markers.delete(id);
}

let near: WorldMarker[] = [];
function startMarkerLoop(): void {
  // Nahe Marker alle 500 ms bestimmen, gezeichnet wird jedes Frame
  setInterval(() => {
    const [px, py, pz] = GetEntityCoords(PlayerPedId(), true) as number[];
    near = [...markers.values()].filter((m) => Math.hypot(m.x - px!, m.y - py!, m.z - pz!) <= m.drawDistance);
  }, 500);
  setTick(() => {
    for (const m of near) {
      DrawMarker(m.type, m.x, m.y, m.z, 0, 0, 0, 0, 0, 0, m.scale, m.scale, m.scale, m.r, m.g, m.b, m.a, false, false, 2, false, null as unknown as string, null as unknown as string, false);
    }
  });
}

export function initWorld(): void {
  onEvent('iv:world:sync', (json: string) => {
    for (const id of [...blips.keys(), ...markers.keys()]) remove(id);
    for (const item of JSON.parse(String(json)) as WorldItem[]) add(item);
  });
  onEvent('iv:world:add', (json: string) => add(JSON.parse(String(json)) as WorldItem));
  onEvent('iv:world:remove', (id: number) => remove(Number(id)));
  onEvent('iv:world:pedAnim', async (netId: number, loop: boolean, dict: string, anim: string) => {
    if (!NetworkDoesNetworkIdExist(Number(netId))) return;
    const ped = NetToPed(Number(netId));
    if (!NetworkHasControlOfEntity(ped)) return; // nur der Besitzer kann Tasks setzen
    if (!(await loadAnimDict(String(dict)))) return;
    TaskPlayAnim(ped, String(dict), String(anim), ANIM_BLEND_IN, ANIM_BLEND_OUT, -1, loop ? 1 : 0, 0, false, false, false);
  });
  startMarkerLoop();
  // Serverseitige feste NPCs (ivStatic): beim Einstreamen ruhigstellen – auch nach erneutem Einstreamen (neues Handle)
  const calmed = new Set<number>();
  setInterval(() => {
    const present = new Set<number>();
    for (const ped of GetGamePool('CPed') as number[]) {
      if (IsPedAPlayer(ped)) continue;
      present.add(ped);
      if (calmed.has(ped) || !NetworkGetEntityIsNetworked(ped) || !Entity(ped).state.ivStatic) continue;
      makeStatic(ped);
      calmed.add(ped);
    }
    for (const ped of calmed) if (!present.has(ped)) calmed.delete(ped);
  }, 1500);
}
