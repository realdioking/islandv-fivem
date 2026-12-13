import { BLIP_CATEGORIES, type BlipCategory, type WorldBlip, type WorldItem, type WorldMarker } from '../../shared/world';
import { callComponent } from '../core/nui';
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
const blipCategory = new Map<number, BlipCategory>();

/**
 * Blip-Einstellungen im Handy (Betreiberwunsch 12.12.2026): ausgeblendete Kategorien gelten nur für die eigene
 * Karte und werden lokal gespeichert (reine Anzeige, nicht sicherheitsrelevant).
 */
const KVP_HIDDEN = 'iv_blips_hidden';
export function parseHiddenCategories(raw: string | null | undefined): Set<BlipCategory> {
  const out = new Set<BlipCategory>();
  for (const k of String(raw ?? '').split(',')) if (k in BLIP_CATEGORIES) out.add(k as BlipCategory);
  return out;
}
let hidden = parseHiddenCategories(GetResourceKvpString(KVP_HIDDEN));

function applyVisibility(id: number): void {
  const b = blips.get(id);
  const cat = blipCategory.get(id);
  if (b === undefined || cat === undefined) return;
  SetBlipDisplay(b, hidden.has(cat) ? 0 : 2);
}

export const isCategoryHidden = (cat: BlipCategory): boolean => hidden.has(cat);

/** Betreiberwunsch 13.12.2026 (nächster Geldautomat): clientseitige Blips außerhalb der Serverliste nachziehen */
const visibilityListeners: (() => void)[] = [];
export function onBlipVisibilityChange(fn: () => void): void {
  visibilityListeners.push(fn);
}

export function setCategoryHidden(cat: string, hide: boolean): void {
  if (!(cat in BLIP_CATEGORIES)) return;
  if (hide) hidden.add(cat as BlipCategory);
  else hidden.delete(cat as BlipCategory);
  SetResourceKvp(KVP_HIDDEN, [...hidden].join(','));
  for (const id of blips.keys()) applyVisibility(id);
  for (const fn of visibilityListeners) fn();
}

function sendBlipSettings(): void {
  const list = Object.entries(BLIP_CATEGORIES).map(([key, label]) => ({ key, label, shown: !hidden.has(key as BlipCategory) }));
  callComponent('settings', 'setBlipSettings', [list], true);
}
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
    blipCategory.set(item.id, (item as WorldBlip).category ?? 'other');
    applyVisibility(item.id);
  } else {
    markers.set(item.id, item);
  }
}

function remove(id: number): void {
  const b = blips.get(id);
  if (b !== undefined) RemoveBlip(b);
  blips.delete(id);
  blipCategory.delete(id);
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
  onEvent('blips_requestSettings', () => sendBlipSettings());
  onEvent('blips_setHidden', (cat: string, hide: boolean) => {
    setCategoryHidden(String(cat), !!hide);
    sendBlipSettings();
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
