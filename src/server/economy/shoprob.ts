import { characters, type Character } from '../character/character';
import { command } from '../chat/registry';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer } from '../core/player';
import { memberAmount } from '../fraction/core';
import { szenarioActive } from '../fraction/szenario';
import { addLspdCall } from '../phone/service';
import { currentWeapon } from '../weapons/index';
import { allShops, type Shop } from './shop';
import { Fraction, STATE_FRACTIONS } from '../../shared/fractions';
import { MINUTES_MS, tunedSetting, tuneMin } from '../core/tuning';

/**
 * FRA-03 C: Ladenraub /rob (ChatEvent.cs /rob, CharacterHandler.shopRob).
 *
 * - Zivilisten und Fraktionen ab 10 mit Waffe in der Hand in 5 m eines Ladens mit shoprobAllowed (kein Waffenladen,
 *   kein Club), der Laden nicht kürzlich überfallen, mindestens 6 SAPD online: Meldung an SAPD/FIB/GOV/Army,
 *   LSPD-Ruf „Ladenbesitzer“, dann alle 20 s 200–399 $ bar (höchstens 41-mal), solange der Spieler in 5 m bleibt.
 * - FIB ab Rang 10 mit mindestens 4 SAPD online: nur Übungsmeldung an FIB und SAPD plus LSPD-Ruf (Bestand).
 *
 * Abweichungen:
 * - BUG-110: Nach „Szenario läuft“ kam die Fehlermeldung, der Raub lief trotzdem weiter → jetzt Abbruch.
 * - BUG-111: Der globale Raub-Cooldown wurde 15 min nach dem ersten Raub gesetzt und nie wieder aufgehoben (danach
 *   bis zum Neustart kein Raub mehr). Port: Cooldown ab 15 min nach dem Start bis der Laden wieder freigegeben ist
 *   (2 h), siehe OPEN-D6. Der Beutezähler wird auch beim Verlassen des Ladens zurückgesetzt.
 */
export const ROB_RANGE = 5;
const TICK_MS = 20_000;
const MAX_TICKS = 41;
const MIN_SAPD = tuneMin('Ladenraub: SAPD online (min.)', 6);
const ROBBED_MS = tunedSetting('shoprob.lockTime', 'Ladenraub: Sperre danach (ms)', 'Kriminalität', MINUTES_MS, 2 * 60 * 60_000, 2 * 60_000, { min: 10, max: 720 });
const COOLDOWN_AFTER_MS = tunedSetting('shoprob.cooldownStart', 'Ladenraub: Cooldown-Beginn (ms)', 'Kriminalität', MINUTES_MS, 15 * 60_000, 30_000, { min: 0, max: 120 });

const robbed = new Set<number>();
/** Var.cooldownShopRob – bis wann */
let cooldownUntil = 0;
let cooldownFrom = Infinity;
/** Shop-Clubs (ShopHandler.isClub, im Bestand nur im Speicher und nie gesetzt) */
export const clubShops = new Set<number>();

export const shopRobCooldown = (now = Date.now()) => now >= cooldownFrom && now < cooldownUntil;

function deny(p: IvPlayer): void {
  notify(p, 'red', 'Diebstahl', 'Du kannst den Laden derzeit nicht ausrauben!', 20);
}

export function rob(p: IvPlayer, c: Character, random: () => number = Math.random, now = Date.now()): void {
  if (shopRobCooldown(now) || szenarioActive()) return deny(p);
  const shop = [...allShops()].find((s) => p.distanceTo(s) <= ROB_RANGE);
  if (!shop) return;
  if (c.fractionId === Fraction.FIB && c.fracRank >= 10) {
    if (memberAmount(2) >= 4) {
      for (const o of characters.values()) {
        if (o.fractionId === Fraction.FIB) notify(o.player, 'red', 'Diebstahl', `Es wird ein Laden Szenario gestartet. Laden: ${shop.description}`, 20);
        if (o.fractionId === Fraction.SAPD) notify(o.player, 'red', 'Diebstahl', `Es wird ein Laden ausgeraubt. Laden: ${shop.description}`, 20);
      }
      addLspdCall('Ladenbesitzer', 'Hilfe mein Laden wird überfallen!', '', shop);
    } else deny(p);
  }
  if (c.fractionId !== 0 && c.fractionId < 10) return;
  const weapon = currentWeapon(c);
  if (!weapon || weapon === 'Unarmed') return;
  if (!shop.shoprobAllowed || shop.isGunstore || clubShops.has(shop.id) || robbed.has(shop.id)) return;
  if (memberAmount(2) < MIN_SAPD) return deny(p);
  for (const o of characters.values()) {
    if (STATE_FRACTIONS.includes(o.fractionId)) notify(o.player, 'red', 'Diebstahl', `Es wird ein Laden ausgeraubt. Laden: ${shop.description}`, 20);
  }
  addLspdCall('Ladenbesitzer', 'Hilfe mein Laden wird überfallen!', '', shop);
  p.triggerEvent('progress_visible', true);
  p.triggerEvent('progress_value', 600);
  robbed.add(shop.id);
  setTimeout(() => robbed.delete(shop.id), ROBBED_MS());
  cooldownFrom = now + COOLDOWN_AFTER_MS();
  cooldownUntil = now + ROBBED_MS();
  c.task += 1;
  robTick(c, shop, c.task, 0, random);
}

function robTick(c: Character, shop: Shop, task: number, count: number, random: () => number): void {
  setTimeout(() => {
    const p = c.player;
    if (!isConnected(p)) return;
    if (c.task !== task) {
      p.triggerEvent('progress_visible', false);
      p.triggerEvent('player_itemUse', false);
      return;
    }
    if (count >= MAX_TICKS) {
      p.triggerEvent('progress_visible', false);
      notify(p, 'red', 'Diebstahl', 'Der Laden hat kein Geld mehr!');
      return;
    }
    // Audit 12.12.2026: tot oder gefesselt endet der Raub
    if (p.distanceTo(shop) > ROB_RANGE || c.dead || c.cuffed || c.policeCuffed) {
      p.triggerEvent('progress_visible', false);
      notify(p, 'red', 'Diebstahl', 'Du hast aufgehört den Laden auszurauben!');
      return;
    }
    const money = 200 + Math.floor(random() * 200);
    c.handTransaction('Laden ausgeraubt', money);
    notify(p, 'green', 'Diebstahl', `Du hast den Laden um $ ${money} erleichtert!`);
    robTick(c, shop, task, count + 1, random);
  }, TICK_MS);
}

export function registerShopRob(): void {
  command('/rob', ({ p, c }) => rob(p, c));
}

/** Für Tests */
export function resetShopRob(): void {
  robbed.clear();
  cooldownUntil = 0;
  cooldownFrom = Infinity;
}
