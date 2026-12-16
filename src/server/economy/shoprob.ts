import { characters, type Character } from '../character/character';
import { command } from '../chat/registry';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer } from '../core/player';
import { memberAmount } from '../fraction/core';
import { addHeatFor, HEAT } from '../fraction/heat';
import { szenarioActive } from '../fraction/szenario';
import { addLspdCall } from '../phone/service';
import { currentWeapon } from '../weapons/index';
import { allShops, type Shop } from './shop';
import { Fraction, STATE_FRACTIONS } from '../../shared/fractions';
import { MINUTES_MS, quickTest, tune, tunedSetting } from '../core/tuning';
import { defineSetting } from '../core/server-settings';
import { payDirtyMoney } from './laundering';
import { memberRight } from '../fraction/member-rights';
import { R_SHOP_SCENARIO } from '../fraction/gameplay-rights';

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
 * - 12.12.2026 OPEN-D6 entschieden („Entscheide du erstmal“): Jeder Laden ist nach einem Raub ROBBED_MS (2 h) gesperrt
 *   (wie bisher), zusätzlich liegen serverweit mindestens ROB_GAP_MS (20 min) zwischen zwei Raubstarts. Das globale
 *   Fenster „15 min nach dem Start bis 2 h“ (Einstellung shoprob.cooldownStart) entfällt – es ließ serverweit nur
 *   einen Raub je 2 h zu. Gesperrter Laden bzw. Abstand melden jetzt die Restzeit (Bestand: stumm bzw. ohne Zeit).
 */
export const ROB_RANGE = 5;
const TICK_MS = 20_000;
/* 13.12.2026 Einstellungen (/settings, Kategorie „Kriminalität“) – Standard = bisherige Werte */
const S_MAX_TICKS = defineSetting({ key: 'shoprob.maxPayouts', label: 'Ladenraub: Auszahlungen je Raub (max., alle 20 s)', category: 'Kriminalität', type: 'int', default: 41, min: 1, max: 500 });
const S_LOOT_MIN = defineSetting({ key: 'shoprob.lootMin', label: 'Ladenraub: Beute je Auszahlung mindestens ($)', category: 'Kriminalität', type: 'int', default: 200, min: 0, max: 1_000_000 });
const S_LOOT_MAX = defineSetting({ key: 'shoprob.lootMax', label: 'Ladenraub: Beute je Auszahlung höchstens ($)', category: 'Kriminalität', type: 'int', default: 399, min: 0, max: 1_000_000, hint: 'kleiner als Mindestwert → Mindestwert' });
const S_MIN_SAPD = defineSetting({ key: 'shoprob.minSapdOnline', label: 'Ladenraub: SAPD online (min.)', category: 'Kriminalität', type: 'int', default: 6, min: 0, max: 100 });
// im Schnellmodus (islandv_quicktest) entfällt die Mindestzahl – in der Startliste aufführen
tune('Ladenraub: SAPD online (min.)', 6, 0);
const minSapd = (): number => (quickTest() ? 0 : S_MIN_SAPD.get());
const S_FIB_MIN_SAPD = defineSetting({ key: 'shoprob.fibExerciseMinSapd', label: 'Ladenraub-Übung FIB: SAPD online (min.)', category: 'Kriminalität', type: 'int', default: 4, min: 0, max: 100 });
const ROBBED_MS = tunedSetting('shoprob.lockTime', 'Ladenraub: Sperre danach (ms)', 'Kriminalität', MINUTES_MS, 2 * 60 * 60_000, 2 * 60_000, { min: 10, max: 720 });
/** 12.12.2026 (OPEN-D6): serverweiter Mindestabstand zwischen zwei Raubstarts (Schnellmodus: 30 s) */
export const ROB_GAP_MS = tunedSetting('shoprob.globalGap', 'Ladenraub: Abstand zwischen zwei Raubstarts, serverweit (ms)', 'Kriminalität', MINUTES_MS, 20 * 60_000, 30_000, { min: 0, max: 240 });

/** Laden → gesperrt bis (12.12.2026: Zeitstempel statt Set + Timer, damit die Restzeit gemeldet werden kann) */
const robbedUntil = new Map<number, number>();
/** Start des letzten Raubs (serverweit) */
let lastRobStart = -Infinity;
/** Shop-Clubs (ShopHandler.isClub, im Bestand nur im Speicher und nie gesetzt) */
export const clubShops = new Set<number>();

/** 12.12.2026: true, solange seit dem letzten Raubstart weniger als ROB_GAP_MS vergangen sind */
export const shopRobCooldown = (now = Date.now()) => now < lastRobStart + ROB_GAP_MS();
/** Restzeit der serverweiten Sperre in ms (0 = frei) */
export const shopRobGapLeft = (now = Date.now()) => Math.max(0, lastRobStart + ROB_GAP_MS() - now);
/** Restzeit der Sperre dieses Ladens in ms (0 = frei) */
export function shopLockLeft(shopId: number, now = Date.now()): number {
  const until = robbedUntil.get(shopId) ?? 0;
  if (until <= now) {
    robbedUntil.delete(shopId);
    return 0;
  }
  return until - now;
}

/** 12.12.2026: Restzeit lesbar („3 Minuten“, „45 Sekunden“), aufgerundet */
export function remainingText(ms: number): string {
  if (ms < 60_000) {
    const sec = Math.max(1, Math.ceil(ms / 1000));
    return `${sec} ${sec === 1 ? 'Sekunde' : 'Sekunden'}`;
  }
  const min = Math.ceil(ms / 60_000);
  if (min < 60) return `${min} ${min === 1 ? 'Minute' : 'Minuten'}`;
  const h = Math.floor(min / 60);
  const rest = min % 60;
  return `${h} ${h === 1 ? 'Stunde' : 'Stunden'}${rest ? ` ${rest} ${rest === 1 ? 'Minute' : 'Minuten'}` : ''}`;
}

function deny(p: IvPlayer): void {
  notify(p, 'red', 'Diebstahl', 'Du kannst den Laden derzeit nicht ausrauben!', 20);
}

export function rob(p: IvPlayer, c: Character, random: () => number = Math.random, now = Date.now()): void {
  if (szenarioActive()) return deny(p);
  // 12.12.2026 (OPEN-D6): serverweiter Abstand zwischen zwei Raubstarts, mit Restzeit
  const gapLeft = shopRobGapLeft(now);
  if (gapLeft > 0) {
    notify(p, 'red', 'Diebstahl', `Gerade wurde erst ein Laden überfallen. Der nächste Raub ist in ${remainingText(gapLeft)} möglich.`, 20);
    return;
  }
  const shop = [...allShops()].find((s) => p.distanceTo(s) <= ROB_RANGE);
  if (!shop) return;
  // FRAKRECHTE 16.12.2026: Rang 10 → Recht „Laden-Szenario starten“ (Vorgabe Rang 10)
  if (c.fractionId === Fraction.FIB && memberRight(c, R_SHOP_SCENARIO)) {
    if (memberAmount(2) >= S_FIB_MIN_SAPD.get()) {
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
  if (!shop.shoprobAllowed || shop.isGunstore || clubShops.has(shop.id)) return;
  // 12.12.2026 (OPEN-D6): Laden nach einem Raub gesperrt – jetzt mit Restzeit (Bestand: stumm)
  const lockLeft = shopLockLeft(shop.id, now);
  if (lockLeft > 0) {
    notify(p, 'red', 'Diebstahl', `Dieser Laden wurde vor Kurzem überfallen. Er kann erst in ${remainingText(lockLeft)} wieder ausgeraubt werden.`, 20);
    return;
  }
  if (memberAmount(2) < minSapd()) return deny(p);
  for (const o of characters.values()) {
    if (STATE_FRACTIONS.includes(o.fractionId)) notify(o.player, 'red', 'Diebstahl', `Es wird ein Laden ausgeraubt. Laden: ${shop.description}`, 20);
  }
  addLspdCall('Ladenbesitzer', 'Hilfe mein Laden wird überfallen!', '', shop);
  p.triggerEvent('progress_visible', true);
  p.triggerEvent('progress_value', 600);
  robbedUntil.set(shop.id, now + ROBBED_MS());
  lastRobStart = now;
  // HEAT2 (14.12.2026): Spur je Ladenraub (Ort = Laden), zusätzlich zu Meldung und Notruf; nicht bei der FIB-Übung (return oben)
  addHeatFor(c, HEAT.shopRob, { x: shop.x, y: shop.y, z: shop.z }, 'shoprob');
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
    if (count >= S_MAX_TICKS.get()) {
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
    const lootMin = S_LOOT_MIN.get();
    const money = lootMin + Math.floor(random() * (Math.max(lootMin, S_LOOT_MAX.get()) - lootMin + 1));
    // DIRTYONLY 15.12.2026: illegale Einnahmen nur als Schwarzgeld (volle 100-$-Bündel)
    const paid = payDirtyMoney(c, money, 'Laden ausgeraubt');
    notify(p, 'green', 'Diebstahl', `Du hast den Laden um $ ${(paid.dirty + paid.cash).toLocaleString('de-DE')} erleichtert!${paid.dirty > 0 ? ' (Schwarzgeld – muss gewaschen werden)' : ''}`);
    robTick(c, shop, task, count + 1, random);
  }, TICK_MS);
}

export function registerShopRob(): void {
  command('/rob', ({ p, c }) => rob(p, c));
}

/** Für Tests */
export function resetShopRob(): void {
  robbedUntil.clear();
  lastRobStart = -Infinity;
}
