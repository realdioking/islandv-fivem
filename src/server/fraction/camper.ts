import { addHeat, HEAT } from './heat';
import { characters, type Character } from '../character/character';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { every } from '../core/timers';
import { world } from '../core/world';
import { registerContainer } from '../inventory/containers';
import { Inv, registerInventorySlot } from '../inventory/slots';
import { onPressE } from '../keypress/press-e';
import { CAMPER_TYPES, allVehicles, vehicleById, type IvVehicle } from '../vehicles/vehicle';
import { distance3 as dist } from '../../shared/math';
import { Fraction, isGang } from '../../shared/fractions';
import { defineSetting } from '../core/server-settings';
import { tune } from '../core/tuning';
import { memberRight } from './member-rights';
import { R_CAMPER_TAKE } from './gameplay-rights';

/**
 * FRA-02 Paket b: Kokain-Küche im Camper (PressEEvent „Camper“, Inventory.cs/InventoryEvent Platz 7,
 * SaveThreads.checkCamperInventory).
 *
 * - E an einem Camper (Fahrzeugtyp 668/671, 4 m, nicht abgeschlossen): Interior „TrevorsTrailerTidy“, eigener Bucket.
 *   Verlassen mit E an der Tür (2 m), nur wenn der Camper offen ist.
 * - Lager (Platz 7, 80 kg) nimmt nur Kokainpaste 60, Baggy 61, Labor Equipment 128, Gaskartusche 129, Luftfilter 228.
 *   SAPD unter Rang 3 kann nichts herausnehmen.
 * - Alle 138 s kocht jeder Camper mit Paste, Baggys, Equipment und Gaskartusche: 1 Paste + 1 (selten 2) Baggys →
 *   1 (2) Kokain; 1:1000 geht eine Gaskartusche kaputt. FIB und GTF in 10 m riechen es, ein Luftfilter verhindert
 *   das zu 61 % und ist nach 60 Kochvorgängen verbraucht.
 * - 13.12.2026 (BALANCING.md V7): Gekocht wird nur, wenn Besitzer bzw. ein Gangmitglied online ist, und höchstens ein
 *   Camper je Gang bzw. Zivilist (cookTick); Heat je Kochen 0,5 → 1,5 (heat.ts HEAT.camperCook).
 *
 * Abweichungen:
 * - BUG-92: Der Luftfilter wurde nur im Kofferraum gesucht, ins Camper-Lager ließ er sich aber legen (und wirkte
 *   dort nicht). Port: Camper-Lager zuerst, sonst Kofferraum.
 * - BUG-93: Wurde der Camper eingeparkt oder gelöscht, während jemand drin war, kam der Spieler nicht mehr heraus
 *   (Ausgang suchte das Fahrzeug). Port: Ausgang an der Stelle, an der er eingestiegen ist.
 * - Bucket: CAMPER_BUCKET_BASE + Fahrzeug-ID (Bestand: Fahrzeug-ID als Dimension, kollidierte mit anderen Systemen).
 */
const log = createLogger('camper');

export const CAMPER_BUCKET_BASE = 500_000;
export const CAMPER_IPL = 'TrevorsTrailerTidy';
export const CAMPER_INSIDE: Vec3 = { x: 1972.9081, y: 3816.4622, z: 33.42874 };
/** Standard; live über die Einstellung camper.maxWeight (13.12.2026) */
export const CAMPER_MAX_WEIGHT = 80;
export const CAMPER_ITEMS = new Set([60, 61, 128, 129, 228]);
export const COOK_MS = tune('Camper: Kochtakt (ms)', 2 * 60 * 1150, 10_000);
const ENTER_RANGE = 4;
const EXIT_RANGE = 2;
/* 13.12.2026: Spielmechanik live änderbar (/settings, Kategorie „Fraktionen“; Standard = bisher) */
const S = {
  maxWeight: defineSetting({ key: 'camper.maxWeight', label: 'Camper-Lager: Höchstgewicht (kg)', category: 'Fraktionen', type: 'int', default: CAMPER_MAX_WEIGHT, min: 10, max: 2000 }),
  smellRange: defineSetting({ key: 'camper.smellRange', label: 'Camper: FIB/GTF riechen das Kochen im Umkreis (m)', category: 'Fraktionen', type: 'int', default: 10, min: 1, max: 500 }),
  filterProtect: defineSetting({ key: 'camper.filterProtectPercent', label: 'Camper: Luftfilter verhindert den Geruch (%)', category: 'Fraktionen', type: 'int', default: 61, min: 0, max: 100 }),
  filterUses: defineSetting({ key: 'camper.filterUses', label: 'Camper: Kochvorgänge je Luftfilter', category: 'Fraktionen', type: 'int', default: 60, min: 1, max: 10_000 }),
};
const PASTE = 60;
const BAGGY = 61;
const EQUIPMENT = 128;
const GAS = 129;
const COCAINE = 27;
const AIR_FILTER = 228;

/** Einstiegspunkt je Charakter (Ausgang, falls der Camper weg ist) */
const entryPoint = new WeakMap<Character, Vec3>();


export function camperOf(c: Character): IvVehicle | undefined {
  if (!c.inCamper) return undefined;
  const v = vehicleById(c.camperId);
  return v && v.camper ? v : undefined;
}

function enterCamper(p: IvPlayer, c: Character, v: IvVehicle): void {
  const pos = v.position();
  entryPoint.set(c, { x: pos.x + 0.5, y: pos.y + 0.5, z: pos.z });
  p.triggerEvent('house_setIPL', CAMPER_IPL);
  c.exitHouseAndJumppoint();
  p.position = { ...CAMPER_INSIDE };
  c.camperId = v.id;
  c.inCamper = true;
  p.dimension = CAMPER_BUCKET_BASE + v.id;
}

function leaveCamper(p: IvPlayer, c: Character, to: Vec3): void {
  p.position = to;
  c.exitHouseAndJumppoint();
  c.camperId = -1;
  c.inCamper = false;
  entryPoint.delete(c);
  p.dimension = 0;
}

export function pressECamper(p: IvPlayer, c: Character): boolean {
  if (GetVehiclePedIsIn(p.ped, false) !== 0) return false;
  if (!c.inCamper) {
    for (const v of allVehicles()) {
      if (!CAMPER_TYPES.has(v.typeId) || !v.exists()) continue;
      if (p.distanceTo(v.position()) > ENTER_RANGE) continue;
      if (world.eventName === 'halloween') return true;
      if (v.locked) notify(p, 'red', 'Camper', 'Der Camper ist abgeschlossen!');
      else enterCamper(p, c, v);
      return true;
    }
    return false;
  }
  if (dist(p.position, CAMPER_INSIDE) > EXIT_RANGE) return false;
  if (world.eventName === 'halloween') return true;
  const v = vehicleById(c.camperId);
  if (v && v.exists()) {
    if (v.locked) {
      notify(p, 'red', 'Camper', 'Der Camper ist abgeschlossen!');
      return true;
    }
    const pos = v.position();
    leaveCamper(p, c, { x: pos.x + 0.5, y: pos.y + 0.5, z: pos.z });
    return true;
  }
  // BUG-93: Camper weg → an der Einstiegsstelle hinaus
  leaveCamper(p, c, entryPoint.get(c) ?? { ...CAMPER_INSIDE });
  return true;
}

/** Ein Kochvorgang (checkCamperInventory) – Zufall injizierbar für Tests */
export function cookOnce(v: IvVehicle, random: () => number = Math.random): boolean {
  const bag = v.camper;
  if (!bag) return false;
  const roll = 1 + Math.floor(random() * 14); // Next(1, 15)
  const amount = roll === 5 || roll === 9 ? 2 : 1;
  if (!(bag.amount(PASTE) > 0 && bag.amount(BAGGY) >= amount && bag.amount(EQUIPMENT) > 0 && bag.amount(GAS) > 0)) return false;

  let sendMsg = true;
  const filterBag = bag.amount(AIR_FILTER) > 0 ? bag : v.trunk.amount(AIR_FILTER) > 0 ? v.trunk : null;
  if (filterBag) {
    const chance = Math.floor(random() * 100); // Next(0, 100)
    v.airCleanerAmount++;
    if (chance < S.filterProtect.get()) sendMsg = false;
    if (v.airCleanerAmount >= S.filterUses.get()) {
      v.airCleanerAmount = 0;
      filterBag.take(AIR_FILTER, 1);
    }
  }
  if (sendMsg && v.exists()) {
    const pos = v.position();
    for (const o of characters.values()) {
      if (!o.loaded || !isConnected(o.player)) continue;
      if (!(o.fractionId === Fraction.FIB || (o.fractionId === Fraction.SAPD && o.gtf))) continue;
      if (o.player.distanceTo(pos) <= S.smellRange.get()) notify(o.player, 'yellow', 'Vorsicht', 'Es riecht hier komisch!', 15);
    }
  }
  if (Math.floor(random() * 1000) === 4) bag.take(GAS, 1);
  bag.take(BAGGY, amount);
  bag.take(PASTE, 1);
  bag.add(COCAINE, amount);
  // Phase 3 Heat: Gang-Fahrzeug → Gang, sonst Besitzer-Charakter; Luftfilter senkt sie
  if (v.exists()) addHeat(camperSubject(v), filterBag ? HEAT.camperCookFiltered : HEAT.camperCook, v.position(), Date.now(), Math.random, 'drugs'); // HEAT2: Aktivitätsart für den Tipp-Text
  return true;
}

export function registerCamper(): void {
  onPressE('camper', pressECamper);

  registerContainer({
    key: 'camper',
    source: 'Inventory.cs: Camper',
    find(_p, c, found) {
      if (found.has('frac')) return null;
      const v = camperOf(c);
      return v ? { items: v.camper!.list(), maxWeight: S.maxWeight.get(), type: v.id, bag: v.camper! } : null;
    },
  });

  registerInventorySlot({
    code: Inv.Camper,
    name: 'Camper',
    accept({ p, c, itemId, weight }) {
      if (!CAMPER_ITEMS.has(itemId)) return false;
      const v = camperOf(c);
      if (!v) return false;
      if (v.camper!.weight() + weight > S.maxWeight.get()) {
        notify(p, 'red', 'Inventar', 'So viel platz hast du nicht mehr!');
        return false;
      }
      return true;
    },
    release({ c, itemId, amount }) {
      const v = camperOf(c);
      if (!v) return 'abort';
      // FRAKRECHTE 16.12.2026: SAPD Rang 3 → Recht „Aus dem Camper-Lager entnehmen“ (Vorgabe Rang 3); andere Fraktionen frei
      if (c.fractionId === Fraction.SAPD && !memberRight(c, R_CAMPER_TAKE)) return 'abort';
      const have = v.camper!.amount(itemId);
      if (have <= 0) return 'abort';
      if (have - amount < 0) return 'fail';
      v.camper!.take(itemId, amount);
      return 'ok';
    },
    put({ c, itemId, amount }) {
      camperOf(c)?.camper!.add(itemId, amount);
    },
  });

  every('camperCook', COOK_MS, () => {
    cookTick();
  });
}

/** Heat-/Limit-Subjekt eines Campers: Gang-Fahrzeug (11–40) → `f:<Gang>`, sonst Besitzer-Charakter `c:<ID>` */
export const camperSubject = (v: Pick<IvVehicle, 'fractionId' | 'ownerCharacterId'>): string => (isGang(v.fractionId) ? `f:${v.fractionId}` : `c:${v.ownerCharacterId}`);

/** 13.12.2026 (BALANCING.md V7): Gang-Camper → ein Mitglied der Gang online, sonst der Besitzer-Charakter online */
export function camperOwnerOnline(v: Pick<IvVehicle, 'fractionId' | 'ownerCharacterId'>): boolean {
  const gang = isGang(v.fractionId);
  for (const o of characters.values()) {
    if (!o.loaded || !isConnected(o.player)) continue;
    if (gang ? o.fractionId === v.fractionId : o.characterId === v.ownerCharacterId) return true;
  }
  return false;
}

/**
 * Ein Kochtakt über alle Camper (alle COOK_MS). 13.12.2026 (BALANCING.md V7, Exploit „Camper ohne Spieler“):
 * - Ein Camper kocht nur, wenn sein Besitzer bzw. bei Gang-Campern ein Mitglied der Gang online ist.
 * - Je Gang bzw. Zivilist kocht höchstens ein Camper je Takt (der erste, der tatsächlich kocht); weitere befüllte
 *   Camper warten mit ihrem Inhalt, nichts geht verloren.
 * Liefert die Anzahl der Camper, die gekocht haben.
 */
export function cookTick(random: () => number = Math.random): number {
  const cooked = new Set<string>();
  for (const v of allVehicles()) {
    if (!CAMPER_TYPES.has(v.typeId)) continue;
    const subject = camperSubject(v);
    if (cooked.has(subject) || !camperOwnerOnline(v)) continue;
    try {
      if (cookOnce(v, random)) cooked.add(subject);
    } catch (e) {
      log.error(`Camper ${v.id}`, e);
    }
  }
  return cooked.size;
}
