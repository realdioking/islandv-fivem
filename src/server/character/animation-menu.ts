import { arg } from '../../shared/validation';
import { db, type Queryable } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { carriedBy, carrierOf } from '../interaction/carry';
import { playAnimation, stopAnimation } from './animation';
import { characterOf, type Character } from './character';

/**
 * PLY-04 Animationsfenster, Schnell-Animationen (9 Slots), Laufstile – Spezifikation docs/specs/PLY-04-animations.md.
 * Original: Load/LoadAnimation.cs, RemoteEvent/AnimationList/AnimationEvent.cs, RemoteEvent/Keypress/PressNumpad.cs,
 * CharacterHandler (sendAnimationList, bindAnimation, LoadPlayerSavedAnims, sendNewKeybinds).
 *
 * Abweichungen (SEC-92, BUG-134):
 * - A-01 `animation_playAnim` nahm beliebige dict/name/flag – jetzt nur Einträge der geladenen Liste (bei Tier-Ped die
 *   Tier-Liste); zusätzlich gesperrt bei tot, gefesselt, getragen/tragend, Item-Nutzung, Angeln (wie die Slots).
 * - A-06 `player_animclip_set` setzte beliebige Strings als `walkingStyle` – jetzt nur Clipsets aus `walkingstylelist`
 *   oder `none`, nicht während betrunken (Bestand: der Client prüfte das nur lokal).
 * - A-04/A-05 `animation_bindkey`: Slot nur 1–9 (Spalte aus fester Liste), Animations-ID muss in der Liste stehen.
 * - A-03 Slot 5 spielte nie – gleiche Logik wie alle Slots.
 * - BUG-02/23 Nummernblock: `press_n1–9` spielen Slot 1–9, `press_n0` (auch Minus) bricht ab – dieselben Regeln wie das
 *   N-Menü (im Bestand ohne Server-Handler, Belegung nach Ermessen festgelegt, OPEN-E11).
 * - A-13 Slots mit derselben Animation zeigen beide den Namen (Bestand: nur der erste).
 * - Laufstil wird gespeichert und nach Login/Ausnüchtern wiederhergestellt (Bestand: weg nach Relog/Drunk-Ende, A-16).
 * - Slot-Namen gehen nicht mehr als öffentliche State Bags `anim{i}DisplayName` an alle Spieler, sondern mit den
 *   Slotdaten nur an den eigenen Client (das N-Menü liest sie dort).
 */
const log = createLogger('animation-menu');

export interface AnimEntry {
  id: number;
  displayName: string;
  animDict: string;
  animName: string;
  animFlag: number;
  typeName: string;
  isPlayerAnim: boolean;
}
export interface WalkingStyle {
  id: number;
  displayName: string;
  movementClipset: string;
}

const anims = new Map<number, AnimEntry>();
let walkingStyles: WalkingStyle[] = [];
let playerListJson = '[]';
let pedListJson = '[]';
let walkListJson = '[]';
const PLACEHOLDER = 'Platzhalter';
export const EMPTY_SLOT_TEXT = 'Keine Animation gespeichert';
const WEAPON_UNARMED = 0xa2719263;

/** LoadAnimation.start / startWalkingStyle – JSON-Formate wie im Bestand */
export function setAnimationData(list: AnimEntry[], walks: WalkingStyle[]): void {
  anims.clear();
  for (const a of list) anims.set(a.id, a);
  const visible = list.filter((a) => a.displayName !== PLACEHOLDER);
  const toJson = (xs: AnimEntry[]) =>
    JSON.stringify(xs.map((a) => ({ id: a.id, displayName: a.displayName, animDict: a.animDict, animName: a.animName, animFlag: a.animFlag, typeName: a.typeName })));
  playerListJson = toJson(visible.filter((a) => a.isPlayerAnim));
  pedListJson = toJson(visible.filter((a) => !a.isPlayerAnim));
  walkingStyles = walks.filter((w) => w.displayName !== PLACEHOLDER);
  walkListJson = JSON.stringify(walkingStyles.map((w) => ({ id: w.id, displayName: w.displayName, movementClipset: w.movementClipset })));
}

export async function loadAnimations(q: Queryable): Promise<void> {
  const rows = await q.query(
    'SELECT `animation_list`.`id`, `isPlayerAnim`, `displayName`, `animFlag`, `animDict`, `animName`, `animation_type`.`typeName` FROM `animation_list` INNER JOIN `animation_type` ON `animation_type`.`id` = `animation_list`.`animType`',
  );
  const walks = await q.query('SELECT `id`, `displayName`, `movementClipset` FROM `walkingstylelist`');
  setAnimationData(
    rows.map((r) => ({
      id: Number(r.id),
      displayName: String(r.displayName),
      animDict: String(r.animDict),
      animName: String(r.animName),
      animFlag: Number(r.animFlag),
      typeName: String(r.typeName),
      isPlayerAnim: Number(r.isPlayerAnim) !== 0,
    })),
    walks.map((w) => ({ id: Number(w.id), displayName: String(w.displayName), movementClipset: String(w.movementClipset) })),
  );
  log.info(`Animationen geladen (${anims.size}), Laufstile (${walkingStyles.length})`);
}

/** Slot-Animation (null = leer); Platzhalter zählen als leer */
function slotAnim(c: Character, slot: number): AnimEntry | null {
  const a = anims.get(c.animationSlots[slot - 1] ?? -1);
  return a && a.displayName !== PLACEHOLDER ? a : null;
}
/** sendNewKeybinds: [{displayName, keybind}] – leerer Slot " " wie im Bestand */
export function slotsJson(c: Character): string {
  return JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({ displayName: slotAnim(c, i)?.displayName ?? ' ', keybind: i })));
}

function sendAnimationData(p: IvPlayer, c: Character): void {
  p.triggerEvent('animation_sendData', c.pedId !== 0 ? pedListJson : playerListJson, slotsJson(c), walkListJson);
}

const unarmed = (p: IvPlayer) => GetSelectedPedWeapon(p.ped) >>> 0 === WEAPON_UNARMED;
const inVehicle = (p: IvPlayer) => GetVehiclePedIsIn(p.ped, false) !== 0;
const busy = (c: Character) =>
  c.dead || c.cuffed || c.policeCuffed || c.isFishing || c.itemUse || carriedBy(c.accountId) !== undefined || carrierOf(c.accountId) !== undefined;

/** PressNumpad menu_Anim_PlayN (Waffe, Angeln, Item-Nutzung, Fahrzeug, Slot leer) – plus tot/gefesselt/Tragen */
export function playSlot(p: IvPlayer, c: Character, slot: number): boolean {
  if (slot < 1 || slot > 9) return false;
  if (!unarmed(p) || busy(c) || inVehicle(p)) return false;
  const a = slotAnim(c, slot);
  if (!a) return false;
  stopAnimation(c);
  playAnimation(c, a.animDict, a.animName, { flag: a.animFlag, duration: -1 });
  return true;
}

/** PressNumpad menu_Anim_StopAnim */
export function stopSlotAnimation(p: IvPlayer, c: Character): void {
  if (c.isFishing) return;
  if (!c.dead && !c.cuffed && !inVehicle(p)) {
    stopAnimation(c);
    p.setShared('player_freeze', false);
  }
}

/** AnimationEvent animation_playAnim – nur freigegebene Einträge */
export function playFromList(p: IvPlayer, c: Character, dict: string, name: string, flag: number): boolean {
  if (!unarmed(p) || inVehicle(p) || busy(c)) return false;
  const wantPed = c.pedId !== 0;
  let found: AnimEntry | undefined;
  for (const a of anims.values()) {
    if (a.animDict === dict && a.animName === name && a.animFlag === flag && a.isPlayerAnim !== wantPed && a.displayName !== PLACEHOLDER) {
      found = a;
      break;
    }
  }
  if (!found) {
    log.warn(`animation_playAnim: nicht freigegebene Animation von Charakter ${c.characterId} (${dict}/${name}/${flag})`);
    return false;
  }
  stopAnimation(c);
  playAnimation(c, found.animDict, found.animName, { flag: found.animFlag, duration: -1 });
  return true;
}

/** CharacterHandler.bindAnimation */
export async function bindSlot(p: IvPlayer, c: Character, slot: number, animId: number): Promise<boolean> {
  if (slot < 1 || slot > 9) return false;
  const a = anims.get(animId);
  if (!a || a.displayName === PLACEHOLDER || a.isPlayerAnim === (c.pedId !== 0)) return false;
  c.animationSlots[slot - 1] = animId;
  await db().execute(`UPDATE \`characters\` SET \`anim${slot}\` = ? WHERE \`id\` = ?`, [animId, c.characterId]);
  notify(p, 'green', 'Animation', 'Du hast den Keybind geändert!');
  p.triggerEvent('animation_updateKeybinds', slotsJson(c));
  return true;
}

/** Gespeicherter Laufstil, wenn er (noch) in der Liste steht – sonst „none“ */
export function savedWalkingStyle(c: Character): string {
  const v = c.walkingStyle;
  return v !== 'none' && walkingStyles.some((w) => w.movementClipset === v && v !== 'remove') ? v : 'none';
}

/** AnimationEvent player_animclip_set – nur Laufstile der Liste oder „none“; wird gespeichert (V013, Betreiberwunsch) */
export async function setWalkingStyle(p: IvPlayer, c: Character, val: string): Promise<boolean> {
  // Betrunken-Gang (Shared Data „drunk“ wie Login/Trinken) darf nicht überschrieben werden
  if (p.serverShared('drunk') === true) return false;
  if (val !== 'none' && !walkingStyles.some((w) => w.movementClipset === val && val !== 'remove')) return false;
  p.setShared('walkingStyle', val);
  if (c.walkingStyle !== val) {
    c.walkingStyle = val;
    await db().execute('UPDATE `characters` SET `walkingStyle` = ? WHERE `id` = ?', [val === 'none' ? null : val, c.characterId]);
  }
  return true;
}

export function registerAnimationMenu(): void {
  hooks.characterLoaded.add('animation-menu', (p) => {
    const c = characterOf(p);
    if (c) sendAnimationData(p, c);
  });
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };

  onClient('animation_playAnim', [arg.str(128), arg.str(128), arg.int()] as const, withChar((p, c, dict: string, name: string, flag: number) => playFromList(p, c, dict, name, flag)));
  onClient('animation_bindkey', [arg.int(), arg.int()] as const, withChar((p, c, slot: number, animId: number) => bindSlot(p, c, slot, animId)));
  onClient('player_animclip_set', [arg.str(256)] as const, withChar((p, c, val: string) => setWalkingStyle(p, c, val)));

  // N-Menü: Bestand sendete evtl. die zuletzt gewählte AccountID mit (A-02) – wird ignoriert
  onClient('menu_Anim_StopAnim', [arg.optional(arg.any(), null)] as const, withChar((p, c) => stopSlotAnimation(p, c)));
  for (let i = 1; i <= 9; i++) {
    onClient(`menu_Anim_Play${i}`, [arg.optional(arg.any(), null)] as const, withChar((p, c) => playSlot(p, c, i)));
    onClient(`press_n${i}`, [], withChar((p, c) => playSlot(p, c, i)));
  }
  onClient('press_n0', [], withChar((p, c) => stopSlotAnimation(p, c)));
}
