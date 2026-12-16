import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { onClient } from '../core/events';
import { logItemDelete } from '../core/gamelog';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer } from '../core/player';
import { dutyIdJson, licensesJson, personalIdJson } from '../interaction/documents';
import { removeAmmoEvidence } from './ammo-evidence';
import { itemDef } from './catalog';
import { ITEM_RADIO, itemLeftPocket } from './item-effects';
import { buildInventory } from './view';
import { STATE_FRACTIONS } from '../../shared/fractions';
import { isAllowedSelf } from '../core/self-target';

/**
 * Fremdes Inventar (Durchsuchen) und Ausweise aus dem Inventar – InventoryEvent.cs inventory_showPerso (741),
 * inventory_showLicense (787), inventory_dropItem_other (1071), PersonalIDEvent.personalID_getInformation.
 *
 * Abweichungen (SEC-93, BUG-136):
 * - inventory_showPerso/showLicense mit fremder AccountID zeigten Ausweis/Lizenzen jedes Online-Spielers – ohne Nähe
 *   oder Durchsuchung. Jetzt nur das eigene Dokument (-1) oder das einer Person, deren Inventar man gerade
 *   durchsuchen darf (gefesselt/tot und in Reichweite).
 * - personalID_getInformation zeigte den Ausweis jedes Charakters per ID – jetzt nur der eigene Charakter oder eine
 *   durchsuchbare Person in Reichweite.
 * - inventory_dropItem_other prüfte keine Entfernung – jetzt Reichweite wie beim Durchsuchen.
 * - Port-Fehler: Durchsuchen zeigte das eigene Inventar statt das der Person; Aktualisieren nach dem Wegwerfen
 *   ebenso (Bestand: refreshInventory mit dem eigenen Charakter) – jetzt das Inventar der durchsuchten Person.
 */
export const SEARCH_RANGE = 3;

const byAccount = (accId: number) => characters.get(accId);
// Gesamtprüfung 13.12.2026: auch dieselbe Dimension – sonst Durchsuchen über Bucket-Grenzen (gleiche Interior-Koordinaten)
const near = (a: Character, b: Character) => a.player.dimension === b.player.dimension && b.player.distanceTo(a.player.position) <= SEARCH_RANGE;

/** Durchsuchen erlaubt: Person gefesselt oder tot und in Reichweite (menu_ped_searchPerson) */
export function canSearch(c: Character, t: Character | undefined): t is Character {
  // 13.12.2026: Testserver – sich selbst durchsuchen (ohne Fesseln, core/self-target.ts)
  if (t && isAllowedSelf(c, t)) return t.loaded;
  return !!t && t !== c && t.loaded && (t.cuffed || t.policeCuffed || t.dead) && near(c, t);
}
/** Wegwerfen aus fremdem Inventar: gefesselt (lebend), oder tot nur durch Staatsfraktionen (2, 3, 6, 7) */
export function canDropOther(c: Character, t: Character | undefined): t is Character {
  if (t && isAllowedSelf(c, t)) return t.loaded; // Testserver: aus dem „durchsuchten“ eigenen Inventar wegwerfen
  if (!t || t === c || !t.loaded || !near(c, t)) return false;
  return ((t.cuffed || t.policeCuffed) && !t.dead) || (t.dead && STATE_FRACTIONS.includes(c.fractionId));
}

/** Inventar der Person t im Fenster von c (Bestand: getInventory(character2.player, false, accID)) */
export async function openOtherInventory(c: Character, t: Character, show = true): Promise<void> {
  const json = await buildInventory(t.player, t, { ownInv: false, accID: t.accountId, giveItem: false, includeLoot: false });
  if (!isConnected(c.player)) return;
  if (show) {
    c.player.triggerEvent('window_show', 'Inventory', JSON.stringify(json));
    c.player.triggerEvent('mouse_set', true);
  } else c.player.triggerEvent('inventory_setData', JSON.stringify(json));
}

/** Eigener Ausweis (Zivildienst immer Personalausweis; Staat im Dienst Dienstausweis) bzw. der einer Person */
function idDocument(t: Character, foreign: boolean): [string, string] {
  if (!t.civildutyActive && t.duty && t.fractionId >= 1 && t.fractionId <= 10) return ['DutyID', dutyIdJson(t)];
  return ['PersonalID', personalIdJson(t, foreign)];
}

export function showPerso(c: Character, accId: number): boolean {
  const t = accId === -1 ? c : byAccount(accId);
  if (!t || (t !== c && !canSearch(c, t))) return false;
  const [win, json] = idDocument(t, t !== c);
  c.player.triggerEvent('hud_show', win, json);
  return true;
}
export function showLicenses(c: Character, accId: number): boolean {
  const t = accId === -1 ? c : byAccount(accId);
  if (!t || (t !== c && !canSearch(c, t))) return false;
  c.player.triggerEvent('hud_show', 'Licenses', licensesJson(t));
  return true;
}
export function personalIdByCharacter(c: Character, characterId: number): boolean {
  let t: Character | undefined;
  for (const x of characters.values()) if (x.characterId === characterId) t = x;
  if (!t || (t !== c && !canSearch(c, t))) return false;
  c.player.triggerEvent('hud_show', 'PersonalID', personalIdJson(t, t !== c));
  c.player.triggerEvent('mouse_enable');
  return true;
}

/** inventory_dropItem_other: ganzer Stapel (Bestand: items.Remove) */
export async function dropItemOther(c: Character, itemId: number, invId: number, accId: number): Promise<boolean> {
  const t = byAccount(accId);
  if (!canDropOther(c, t)) return false;
  const p = c.player;
  let done = false;
  if (invId === 0 && t.inv.hasItem(itemId)) {
    if ((itemId === 238 || itemId === 202) && t.inv.isContainerBlockedForDrop(itemId)) {
      notify(p, 'red', 'Inventar', 'Die Tasche kann nicht abgelegt werden, solange sich noch Gegenstände darin befinden!');
      await openOtherInventory(c, t, false);
      return false;
    }
    const n = t.inv.getItemAmount(itemId);
    if (itemId >= 23 && itemId <= 26 && t.inv.isWeightBagBlockedForDrop(itemId, n, itemDef(itemId)?.weight ?? 0)) {
      notify(p, 'red', 'Inventar', 'Die Tasche kann nicht abgelegt werden, solange das Inventar über dem Standardgewicht liegt!');
      await openOtherInventory(c, t, false);
      return false;
    }
    logItemDelete(c.characterId, itemId, n, t.characterId, true);
    t.inv.takeItem(itemId, n);
    notify(p, 'yellow', 'Inventar', 'Du hast den Gegenstand weggeworfen!');
    if (itemId === 375) void removeAmmoEvidence(t.characterId, n);
    if ((itemId === 238 || itemId === 202) && !t.inv.hasItem(238) && !t.inv.hasItem(202)) t.inv.removeBackpackItems();
    if (itemId === ITEM_RADIO) {
      const tp = t.player;
      tp.setShared('funkKanal', -1);
      tp.triggerEvent('hud_setFunk', false);
      tp.triggerEvent('funk_setdata', -1);
      tp.setShared('funkPushToTalk', false);
      tp.setShared('funkStayOnline', false);
      tp.triggerEvent('stats_setFunk', false);
    }
    itemLeftPocket(t, itemId);
    done = true;
  } else if (invId === 1 && t.inv.hasBackpackItem(itemId)) {
    const n = t.inv.getBackpackItemAmount(itemId);
    logItemDelete(c.characterId, itemId, n, t.characterId, true);
    t.inv.takeBackpackItem(itemId, n);
    notify(p, 'yellow', 'Inventar', 'Du hast den Gegenstand weggeworfen!');
    done = true;
  }
  await openOtherInventory(c, t, false);
  return done;
}

export function registerOtherInventory(): void {
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  onClient('inventory_showPerso', [arg.int(-1)] as const, withChar((_p, c, accId: number) => showPerso(c, accId)));
  onClient('inventory_showLicense', [arg.int(-1)] as const, withChar((_p, c, accId: number) => showLicenses(c, accId)));
  onClient('inventory_dropItem_other', [arg.int(0), arg.int(0, 1), arg.int()] as const, withChar((_p, c, itemId: number, invId: number, accId: number) => dropItemOther(c, itemId, invId, accId)));
  onClient('personalID_getInformation', [arg.int(1)] as const, withChar((_p, c, characterId: number) => personalIdByCharacter(c, characterId)));
}
