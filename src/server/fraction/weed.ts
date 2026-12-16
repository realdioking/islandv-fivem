import { trackEntity } from '../core/entity-registry';
import { addHeatFor, HEAT } from './heat';
import { characters, type Character } from '../character/character';
import { command } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { every } from '../core/timers';
import { itemDef } from '../inventory/catalog';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { registerItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { can, defineRights } from '../core/rights';
import { distance3 as d3 } from '../../shared/math';
import { Fraction } from '../../shared/fractions';
import { memberRight } from './member-rights';
import { R_WEED_FIELD, R_WEED_SHEARS } from './gameplay-rights';
import { defineSetting } from '../core/server-settings';
import { HOURS_S, scaledSetting, SECONDS_MS, tune, tunedSetting } from '../core/tuning';

const R = defineRights('Drogen', {
  checkweed: { label: '/checkweed – Hanfpflanzen in der Nähe prüfen', minRank: 4 },
  remweed: { label: '/remweed – Hanfpflanze entfernen', minRank: 4 },
});

/**
 * FRA-02 Paket b: Weed-Anbau (Handler/Drugs/WeedHandler.cs, Load/LoadWeed.cs, SaveThreads.setWeedTimer,
 * ItemConsumable Item 6, ItemRessource Item 58, PressEEvent „WEED INTERAKTION“, ChatEvent /checkweed, /remweed).
 *
 * - Samen (6): Fraktion ≥ 11 oder Zivilist (höchstens 50 bzw. 40 eigene Pflanzen), Fraktion 1 ab Rang 4 nur im Feld
 *   bei Grapeseed (höchstens 10). 1,8 m Abstand zur nächsten Pflanze, 15 s pflanzen, 8 h Wachstum.
 * - Alle 10 min: Wachstum; ab einem Drittel Restzeit mittleres Modell, reif: großes Modell. SAPD/FIB in 20 m riechen es.
 *   Reife Pflanzen verrotten nach 24 h.
 * - Ernte mit E (nur die eigene, 1 m): 1 nasse Knospe (8), selten 2–3.
 * - Heckenschere (58): SAPD ab Rang 5 oder FIB entfernt Pflanzen in 5 m (2 s).
 *
 * Abweichungen (Fehler im Bestand):
 * - BUG-90: Pflanzen wurden über ihre Koordinaten gelöscht/aktualisiert (zwei Pflanzen an exakt derselben Stelle
 *   teilten sich die Zeilen); Port nutzt die Datenbank-ID.
 * - BUG-91: Beim Wachstum wurde die Stufe nicht gemerkt – das Modell wurde alle 10 min gelöscht und neu erstellt.
 *   Neue Pflanzen bekamen im Speicher 24 h Verrottungszeit, in der Datenbank aber 28 h (Spaltenvorgabe); Port speichert 24 h.
 * - Die Erntemenge wird wie im Bestand beim Laden neu gewürfelt (keine Spalte dafür), siehe OPEN-D3.
 */
const log = createLogger('weed');

export const SEED_ITEM = 6;
export const WET_BUD_ITEM = 8;
export const HEDGE_SHEARS_ITEM = 58;
export const GROW_SECONDS = tunedSetting('weed.growTime', 'Weed: Wachstum (s)', 'Fraktionen', HOURS_S, 8 * 60 * 60, 4 * 60, { min: 1, max: 48 });
/** Standard; live über rotSeconds() (13.12.2026, Einstellung weed.rotHours) */
export const ROT_SECONDS = 24 * 60 * 60;
const rotSeconds = scaledSetting('weed.rotHours', 'Weed: reife Pflanze verrottet nach', 'Fraktionen', HOURS_S, ROT_SECONDS, { min: 1, max: 168 }, 'gilt für neu gesetzte Pflanzen');
const plantMs = scaledSetting('weed.plantSeconds', 'Weed: Dauer Pflanzen', 'Fraktionen', SECONDS_MS, 15_000, { min: 1, max: 120 });
const WS = {
  minDistance: defineSetting({ key: 'weed.minDistance', label: 'Weed: Mindestabstand zwischen Pflanzen (m)', category: 'Fraktionen', type: 'number', default: 1.8, min: 0.5, max: 50 }),
  smellRange: defineSetting({ key: 'weed.smellRange', label: 'Weed: SAPD/FIB riechen Pflanzen im Umkreis (m)', category: 'Fraktionen', type: 'int', default: 20, min: 1, max: 500 }),
  limitGang: defineSetting({ key: 'weed.maxPlantsGang', label: 'Weed: Pflanzen je Charakter in einer Gang (max.)', category: 'Fraktionen', type: 'int', default: 50, min: 0, max: 1000 }),
  limitCivil: defineSetting({ key: 'weed.maxPlantsCivilian', label: 'Weed: Pflanzen je Zivilist (max.)', category: 'Fraktionen', type: 'int', default: 40, min: 0, max: 1000 }),
  limitSamd: defineSetting({ key: 'weed.maxPlantsSamdField', label: 'Weed: Pflanzen je SAMD-Mitglied im Feld Grapeseed (max.)', category: 'Fraktionen', type: 'int', default: 10, min: 0, max: 1000 }),
};
const TICK_SECONDS = tune('Weed: Wachstumstakt (s)', 10 * 60, 20);
const HARVEST_RANGE = 1;
const SHEARS_RANGE = 5;
const ADMIN_RANGE = 2;
/** Fraktion 1 darf nur hier pflanzen (ItemConsumable: X 826–841, Y 5354,2–5362) */
const FRACTION1_FIELD = { minX: 826, maxX: 841, minY: 5354.2, maxY: 5362 };

const MODEL_SMALL = 1315651205;
const MODEL_MEDIUM = 2870070400 | 0;
const MODEL_RIPE = 1777486746;

export interface Plant {
  id: number;
  accId: number;
  charId: number;
  x: number;
  y: number;
  z: number;
  restTime: number;
  maxTime: number;
  destroyTime: number;
  giveAmountMax: number;
  evolution: 1 | 2 | 3;
  collected: boolean;
  obj: number;
}

const plants = new Map<number, Plant>();
export const allPlants = () => plants.values();
export const plantById = (id: number) => plants.get(id);


/** Stufe aus der Restzeit (WeedHandler: ≤ ein Drittel und > 0 → 2, 0 → 3) */
export function stageOf(restTime: number, maxTime: number): 1 | 2 | 3 {
  if (restTime === 0) return 3;
  if (restTime <= Math.floor(maxTime / 3)) return 2;
  return 1;
}

function spawnModel(pl: Plant): void {
  if (pl.obj && DoesEntityExist(pl.obj)) DeleteEntity(pl.obj);
  const small = pl.evolution === 1;
  const model = small ? MODEL_SMALL : pl.evolution === 2 ? MODEL_MEDIUM : MODEL_RIPE;
  const obj = trackEntity(CreateObjectNoOffset(model, pl.x, pl.y, pl.z - (small ? 1.4 : 1.0), true, true, false), 'object', 'Weed-Plantagen');
  if (!small) SetEntityRotation(obj, 180, 0, 0, 2, false);
  FreezeEntityPosition(obj, true);
  SetEntityOrphanMode(obj, 2);
  pl.obj = obj;
}

function despawn(pl: Plant): void {
  if (pl.obj && DoesEntityExist(pl.obj)) DeleteEntity(pl.obj);
  pl.obj = 0;
}

/**
 * Bestand: neu 2/9 Chance auf 2–3, sonst 1; beim Laden 1/9 Chance auf 2.
 * Port (OPEN-D3, Betreiber 12.12.2026): die Menge wird beim Pflanzen gespeichert und beim Laden übernommen; die
 * Lade-Variante (fresh = false) wird nicht mehr verwendet und bleibt nur zum Vergleich mit dem Bestand.
 */
export function rollYield(fresh: boolean, random: () => number = Math.random): number {
  const r = 1 + Math.floor(random() * 9); // Next(1, 10)
  if (fresh) return r >= 8 ? 2 + Math.floor(random() * 2) : 1;
  return r === 8 ? 2 : 1;
}

export async function loadWeed(q: Queryable = db(), random: () => number = Math.random): Promise<void> {
  for (const pl of plants.values()) despawn(pl);
  plants.clear();
  const rows = await q.query('SELECT `id`, `accID`, `characterID`, `x`, `y`, `z`, `restTime`, `maxTime`, `destroyTime`, `giveAmountMax` FROM `weed_plant`');
  for (const r of rows) {
    const restTime = Number(r.restTime);
    const maxTime = Number(r.maxTime);
    // OPEN-D3 (V032): gespeicherte Erntemenge übernehmen. Pflanzen von vor V032 haben keinen Wert → einmal wie beim
    // Pflanzen würfeln und speichern, danach bleibt die Menge über Neustarts gleich.
    const stored = Number(r.giveAmountMax);
    const missing = !(Number.isInteger(stored) && stored >= 1 && stored <= 3);
    const giveAmountMax = missing ? rollYield(true, random) : stored;
    if (missing) await q.execute('UPDATE `weed_plant` SET `giveAmountMax` = ? WHERE `id` = ?', [giveAmountMax, Number(r.id)]);
    const pl: Plant = {
      id: Number(r.id),
      accId: Number(r.accID),
      charId: Number(r.characterID),
      x: Number(r.x),
      y: Number(r.y),
      z: Number(r.z),
      restTime,
      maxTime,
      destroyTime: Number(r.destroyTime),
      giveAmountMax,
      evolution: stageOf(restTime, maxTime),
      collected: false,
      obj: 0,
    };
    spawnModel(pl);
    plants.set(pl.id, pl);
  }
  log.info(`Weed-Pflanzen geladen (${plants.size})`);
}

async function removePlant(pl: Plant): Promise<void> {
  plants.delete(pl.id);
  despawn(pl);
  await db().execute('DELETE FROM `weed_plant` WHERE `id` = ?', [pl.id]);
}

const plantNear = (pos: Vec3, range: number) => [...plants.values()].some((pl) => d3(pos, pl) < range);
export const plantCountOf = (charId: number) => [...plants.values()].filter((pl) => pl.charId === charId).length;

function smell(pl: Plant): void {
  for (const o of characters.values()) {
    if (!o.loaded || !isConnected(o.player)) continue;
    if (o.fractionId !== Fraction.SAPD && o.fractionId !== Fraction.FIB) continue;
    if (o.player.distanceTo(pl) < WS.smellRange.get()) notify(o.player, 'yellow', 'Information', 'Du nimmst einen komischen Geruch wahr!', 15);
  }
}

/** WeedHandler.takeTime */
export async function growPlant(pl: Plant, time: number): Promise<void> {
  if (pl.restTime > 0) {
    pl.restTime = Math.max(0, pl.restTime - time);
    const stage = stageOf(pl.restTime, pl.maxTime);
    if (stage !== pl.evolution) {
      pl.evolution = stage;
      spawnModel(pl);
    }
    if (time !== 0) await db().execute('UPDATE `weed_plant` SET `restTime` = ? WHERE `id` = ?', [pl.restTime, pl.id]);
    smell(pl);
    return;
  }
  if (pl.destroyTime - time > 0) {
    pl.destroyTime -= time;
    if (time !== 0) await db().execute('UPDATE `weed_plant` SET `destroyTime` = ? WHERE `id` = ?', [pl.destroyTime, pl.id]);
    smell(pl);
    return;
  }
  await removePlant(pl);
}

/** Wer wo pflanzen darf und wie viele Pflanzen (null = nicht erlaubt, ohne Meldung wie im Bestand) */
export function plantLimit(c: Character, pos: Vec3): number | null {
  if (c.fractionId >= 11) return WS.limitGang.get();
  if (c.fractionId === 0) return WS.limitCivil.get();
  // FRAKRECHTE 16.12.2026: Rang 4 → Recht „Hanf im Anbaufeld pflanzen“ (Vorgabe Rang 4)
  if (c.fractionId === Fraction.SAMD && memberRight(c, R_WEED_FIELD)) {
    const f = FRACTION1_FIELD;
    if (pos.x >= f.minX && pos.x <= f.maxX && pos.y >= f.minY && pos.y <= f.maxY) return WS.limitSamd.get();
  }
  return null;
}

async function createPlant(c: Character, pos: Vec3): Promise<Plant> {
  const grow = GROW_SECONDS();
  const giveAmountMax = rollYield(true);
  const rot = rotSeconds();
  const res = await db().execute(
    'INSERT INTO `weed_plant` (`accID`, `characterID`, `x`, `y`, `z`, `restTime`, `maxTime`, `destroyTime`, `giveAmountMax`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [c.accountId, c.characterId, round5(pos.x), round5(pos.y), round5(pos.z), grow, grow, rot, giveAmountMax],
  );
  const pl: Plant = {
    id: res.insertId,
    accId: c.accountId,
    charId: c.characterId,
    x: round5(pos.x),
    y: round5(pos.y),
    z: round5(pos.z),
    restTime: grow,
    maxTime: grow,
    destroyTime: rot,
    giveAmountMax,
    evolution: 1,
    collected: false,
    obj: 0,
  };
  spawnModel(pl);
  plants.set(pl.id, pl);
  return pl;
}
const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

/** Item 6: Weed Samen */
export function useSeed(p: IvPlayer, c: Character): void {
  if (c.dead || c.cuffed || c.policeCuffed) return;
  const limit = plantLimit(c, p.position);
  if (limit === null) return;
  if (plantNear(p.position, WS.minDistance.get())) {
    notify(p, 'red', 'Pflanzen', 'Du kannst hier keine Samen pflanzen!');
    return;
  }
  if (plantCountOf(c.characterId) >= limit) {
    notify(p, 'red', 'Pflanzen', `Du hast bereits ${limit} Pflanzen gesetzt!`);
    return;
  }
  if (!canStartUse(c)) return;
  notify(p, 'green', 'Pflanzen', 'Du hast eine Pflanze gesetzt!');
  startTimedUse(c, SEED_ITEM, {
    dict: 'amb@world_human_gardener_plant@male@idle_a',
    anim: 'idle_a',
    flag: 9,
    ms: plantMs(),
    freeze: true,
    done: async () => {
      c.itemUse = false;
      p.triggerEvent('progress_visible', false);
      const pos = p.position;
      // erneut prüfen: in der Pflanzzeit kann eine andere Pflanze entstanden sein
      if (plantNear(pos, WS.minDistance.get()) || plantCountOf(c.characterId) >= limit) return;
      if (!c.inv.hasItem(SEED_ITEM)) return;
      c.inv.consumeOne(SEED_ITEM);
      await createPlant(c, pos);
    },
  });
}

/** PressE: eigene Pflanze ernten */
export function pressEHarvest(p: IvPlayer, c: Character): boolean {
  for (const pl of plants.values()) {
    if (d3(p.position, pl) > HARVEST_RANGE || pl.charId !== c.characterId) continue;
    if (pl.restTime === 0 && !pl.collected) {
      const w = (itemDef(WET_BUD_ITEM)?.weight ?? 0.2) * pl.giveAmountMax;
      if (c.inv.getInventoryWeight() + w > c.inv.getMaxInventoryWeight()) {
        notify(p, 'red', 'Inventar', 'Du kannst so viel nicht tragen!');
        return true;
      }
      pl.collected = true;
      c.inv.addItem(WET_BUD_ITEM, pl.giveAmountMax);
      addHeatFor(c, HEAT.weedHarvest, { x: pl.x, y: pl.y, z: pl.z }, 'drugs'); // Phase 3 Heat; HEAT2: Aktivitätsart
      void removePlant(pl).catch((e) => log.error(`Weed-Pflanze ${pl.id} nicht aus der DB gelöscht`, e));
      notify(p, 'green', 'Pflanze', 'Du hast die Pflanze geerntet!');
    }
    return true;
  }
  return false;
}

/** Item 58: Heckenschere */
export function useShears(p: IvPlayer, c: Character): void {
  // FRAKRECHTE 16.12.2026: SAPD Rang 5 / FIB jeder Rang → Recht „Hanfpflanzen entfernen“ (Vorgaben unverändert)
  if (!((c.fractionId === Fraction.SAPD || c.fractionId === Fraction.FIB) && memberRight(c, R_WEED_SHEARS))) return;
  if (!canStartUse(c)) return;
  startTimedUse(c, HEDGE_SHEARS_ITEM, {
    dict: 'amb@medic@standing@tendtodead@idle_a',
    anim: 'idle_a',
    flag: 9,
    ms: 2000,
    freeze: true,
    done: async () => {
      c.itemUse = false;
      p.triggerEvent('progress_visible', false);
      const near = [...plants.values()].filter((pl) => d3(pl, p.position) <= SHEARS_RANGE);
      if (!near.length) {
        notify(p, 'red', 'Pflanze', 'Hier ist keine Pflanze!');
        return;
      }
      for (const pl of near) await removePlant(pl);
      notify(p, 'purple', 'Pflanze', near.length === 1 ? 'Pflanze entfernt' : `${near.length} Pflanzen entfernt`);
    },
  });
}

export function registerWeed(): void {
  registerItemUse(SEED_ITEM, useSeed);
  registerItemUse(HEDGE_SHEARS_ITEM, useShears);
  onPressE('weedHarvest', pressEHarvest);
  every('weedGrow', TICK_SECONDS * 1000, async () => {
    for (const pl of [...plants.values()]) {
      try {
        await growPlant(pl, TICK_SECONDS);
      } catch (e) {
        log.error(`Pflanze ${pl.id}`, e);
      }
    }
  });
  command('/checkweed', ({ p }) => {
    if (!can(p, R.checkweed)) return;
    for (const pl of plants.values()) {
      if (d3(pl, p.position) > ADMIN_RANGE) continue;
      notify(p, 'purple', 'Pflanze', `PflanzenID: ${pl.id} Hersteller AccID: ${pl.accId} CharakterID: ${pl.charId}`);
    }
  });
  command('/remweed', async ({ p }) => {
    if (!can(p, R.remweed)) return;
    for (const pl of [...plants.values()]) {
      if (d3(pl, p.position) > ADMIN_RANGE) continue;
      await removePlant(pl);
      notify(p, 'purple', 'Pflanze', 'Pflanze entfernt');
    }
  });
}

/** Für Tests */
export function resetWeedForTests(): void {
  plants.clear();
}
