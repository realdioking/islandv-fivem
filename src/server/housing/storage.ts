import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { command } from '../chat/registry';
import type { Queryable, Row } from '../core/db';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { logItemUse } from '../core/gamelog';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { every } from '../core/timers';
import { world } from '../core/world';
import { PersistentBag } from '../inventory/bag';
import { registerContainer } from '../inventory/containers';
import { Inv, registerInventorySlot, type MoveContext } from '../inventory/slots';
import { registerItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { onPressL, PressLOrder } from '../keypress/press-l';
import { onKeyChanged } from '../vehicles/keys';
import { vehicleByEntity } from '../vehicles/vehicle';
import { allHouses } from './houses';
import { can, defineRights } from '../core/rights';
import { dbNum as n } from '../core/db-values';
import { defineSetting } from '../core/server-settings';
import { scaledSetting, SECONDS_MS } from '../core/tuning';

const R = defineRights('Immobilien', {
  gotostorage: { label: '/gotostorage – zu einer Lagerhalle teleportieren', minRank: 1 },
});

/**
 * WRL-02 Lagerhallen und Spinde (Handler/Storage/*, Load/LoadStorage.cs, Load/CheckVariables.storage,
 * RemoteEvent/Storage/StorageEvent.cs, PressE „Lagerhallen“ / „Interior Verlassen“, PressL Lagertor,
 * Inventory.cs Spinde + Lager, InventoryEvent Platz 8/14/15, ItemTools Item 64 Schlosswechsel, ChatEvent /gotostorage).
 *
 * Abweichungen mit Grund (KNOWN_ISSUES):
 * - SEC-51: Lager-Events nahmen die Lager-ID vom Client ohne Nähe (Teleport in jedes offene Lager, Kauf aus der
 *   Ferne). Jetzt nur am Lagertor (3 m). Platz 8 prüfte beim Verschieben nur `inStorageID` – jetzt nur, wenn das
 *   Lager gerade offen angezeigt wird (in der Halle).
 * - BUG-64: checkStorageAmount zählte zum alten Wert hinzu, statt neu zu zählen. Ab dem zweiten Kauf war die Zahl
 *   zu hoch: die dritte Halle ließ sich nicht kaufen und der Payday berechnete Miete für Hallen, die es nicht gab.
 * - BUG-65: Die Inventar-Oberfläche erkannte Spinde an `type` 1–10 (Fraktions-ID). Lagerhallen 1–10 wurden
 *   dadurch als Fraktionsspind behandelt (Verschieben schlug fehl bzw. landete im eigenen Fraktionsspind). Der
 *   Server sendet jetzt `spindInv` (0/14/15), die Oberfläche nutzt es.
 * - BUG-66: Ausbauten wurden nur beim Serverstart abgeschlossen. Jetzt zusätzlich alle 5 Minuten.
 * - DB-14: character_spind/fraction_spind ohne eindeutigen Schlüssel (wie DB-13) – Migration V008.
 * - Routing-Bucket: RAGE nutzte die Lager-ID als Dimension; hier STORAGE_BUCKET_BASE + ID.
 */
const log = createLogger('storage');

export const STORAGE_BUCKET_BASE = 300_000;
const OPEN_RANGE = 1.5;
const LOCK_RANGE = 2;
const ACTION_RANGE = 3;
const STORAGE_RANGE = 30;
const SPIND_RANGE = 3;
/** Standardwerte; live über die Einstellungen unten (13.12.2026, Kategorie „Immobilien“) */
export const SPIND_MAX_WEIGHT = 200;
export const STORAGE_LIMIT = 3;
const ITEM_KEY_CHANGE = 64;
const CATEGORY = 'Immobilien';
const S_SPIND_WEIGHT = defineSetting({ key: 'storage.spindMaxWeight', label: 'Spind (privat/Fraktion): Kapazität (kg)', category: CATEGORY, type: 'int', default: SPIND_MAX_WEIGHT, min: 10, max: 5000 });
const S_STORAGE_LIMIT = defineSetting({ key: 'storage.maxPerCharacter', label: 'Lagerhallen je Charakter (max.)', category: CATEGORY, type: 'int', default: STORAGE_LIMIT, min: 1, max: 20 });
const S_KEY_CHANGE_AMOUNT = defineSetting({ key: 'storage.keyChangeLocks', label: 'Mechaniker: Schlösser je Schlosswechsel (Stück)', category: CATEGORY, type: 'int', default: 4, min: 1, max: 50 });
const keyChangeMs = scaledSetting('storage.keyChangeSeconds', 'Mechaniker: Dauer Schlosswechsel', CATEGORY, SECONDS_MS, 10_000, { min: 1, max: 120 });
/** aktuelle Höchstzahl Lagerhallen je Charakter (Einstellung) */
export const storageLimit = (): number => S_STORAGE_LIMIT.get();
const MECHANIC_JOB = 3;

/** Halle je Ausbaustufe: Einstieg, Blickrichtung, IPL, Lagerplatz, Höchstgewicht */
export const STORAGE_LEVELS: Readonly<Record<number, { enter: Vec3; heading: number; ipl: string; inventory: Vec3; max: number }>> = {
  1: { enter: { x: 1104.5592, y: -3099.4316, z: -38.999954 }, heading: 93.88528, ipl: 'ex_exec_warehouse_placement_interior_1_int_warehouse_s_dlc_milo', inventory: { x: 1095.8401, y: -3100.1863, z: -38.99995 }, max: 350 },
  2: { enter: { x: 1072.6619, y: -3102.5608, z: -38.999905 }, heading: -39.00439, ipl: 'ex_exec_warehouse_placement_interior_0_int_warehouse_m_dlc_milo', inventory: { x: 1056.486, y: -3105.724, z: -39.00439 }, max: 450 },
  3: { enter: { x: 1027.3491, y: -3101.5361, z: -38.999905 }, heading: 89.33599, ipl: 'ex_exec_warehouse_placement_interior_2_int_warehouse_l_dlc_milo', inventory: { x: 1013.1868, y: -3100.15, z: -38.99991 }, max: 550 },
};
/** Ausbau: Material aus dem Lager [Item 29, 222, 224] und Dauer */
export const STORAGE_UPGRADES: Readonly<Record<number, { need: readonly [number, number, number]; hours: number }>> = {
  1: { need: [120, 50, 40], hours: 24 },
  2: { need: [180, 70, 80], hours: 48 },
};
const MATERIALS = [29, 222, 224] as const;

/** CharacterSpindHandler.positions */
export const SPIND_POSITIONS: readonly Vec3[] = [
  { x: 441.96075, y: -984.332, z: 30.689589 },
  { x: 473.25266, y: -1007.4525, z: 26.273466 },
  { x: 1689.0221, y: 2580.3604, z: 45.911522 },
  { x: 1845.7618, y: 2587.4172, z: 45.672123 },
  { x: 1829.3914, y: 3681.3918, z: 34.3359 },
  { x: 1848.8939, y: 3678.437, z: 34.326267 },
  { x: -448.16843, y: 6015.4526, z: 31.716518 },
  { x: -435.11093, y: 5992.3984, z: 31.71655 },
];

export interface Storage {
  id: number;
  x: number;
  y: number;
  z: number;
  price: number;
  tax: number;
  level: number;
  open: boolean;
  inUpgrade: boolean;
  ownerCharacterId: number;
  keys: Set<number>;
  items: PersistentBag;
}

const storages = new Map<number, Storage>();
/** fraction_interaction: Spindpositionen der Fraktionen 1–10 */
let fractionPoints: { x: number; y: number; z: number; fractionId: number }[] = [];
/** Spinde je Charakter-ID (beim Laden des Charakters) */
const characterSpinds = new Map<number, PersistentBag>();
const fractionSpinds = new Map<number, PersistentBag>();

export const storageById = (id: number): Storage | undefined => storages.get(id);
export const allStorages = () => storages.values();
const dist = (p: IvPlayer, s: { x: number; y: number; z: number }) => p.distanceTo({ x: s.x, y: s.y, z: s.z });

export function newStorage(r: Row): Storage {
  return {
    id: n(r.id),
    x: n(r.x),
    y: n(r.y),
    z: n(r.z),
    price: n(r.price),
    tax: n(r.tax),
    level: n(r.storageLevel, 1),
    open: false, // Bestand: nach dem Start immer abgeschlossen
    inUpgrade: Boolean(n(r.inUpgrade)),
    ownerCharacterId: n(r.ownerCharacterID),
    keys: new Set(),
    items: new PersistentBag('storage', n(r.id)),
  };
}

/** Für Tests */
export function setStorages(list: Storage[], points: { x: number; y: number; z: number; fractionId: number }[] = []): void {
  storages.clear();
  for (const s of list) storages.set(s.id, s);
  fractionPoints = points;
}

/** CheckVariables.storage: fällige Ausbauten abschließen (Bestand nur beim Start; BUG-66 zusätzlich im Betrieb) */
export async function finishUpgrades(q: Queryable): Promise<number> {
  const due = await q.query('SELECT `storageID`, `upgradeTo` FROM `storage_upgrade` WHERE `dateTime` <= NOW()');
  for (const r of due) {
    const id = n(r.storageID);
    const level = n(r.upgradeTo);
    await q.execute('UPDATE `storage` SET `storageLevel` = ?, `inUpgrade` = 0 WHERE `id` = ?', [level, id]);
    await q.execute('DELETE FROM `storage_upgrade` WHERE `storageID` = ?', [id]);
    const s = storages.get(id);
    if (s) {
      s.level = level;
      s.inUpgrade = false;
    }
  }
  return due.length;
}

export async function loadStorages(q: Queryable): Promise<void> {
  const done = await finishUpgrades(q);
  storages.clear();
  for (const r of await q.query('SELECT * FROM `storage`')) storages.set(n(r.id), newStorage(r));
  for (const r of await q.query('SELECT `storageID`, `itemID`, `amount` FROM `storage_inventory`')) storages.get(n(r.storageID))?.items.load(n(r.itemID), n(r.amount));
  for (const r of await q.query('SELECT `storageID`, `characterID` FROM `storage_key`')) storages.get(n(r.storageID))?.keys.add(n(r.characterID));
  await reloadFractionSpindPoints(q);
  log.info(`Lagerhallen geladen (${storages.size}), Ausbauten abgeschlossen (${done}), Fraktionsspind-Punkte (${fractionPoints.length})`);
}

/** Spindpunkte der Fraktionen 1–10 (fraction_interaction) – beim Start und nach Bau-Befehlen (13.12.2026, ohne Neustart) */
export async function reloadFractionSpindPoints(q: Queryable): Promise<void> {
  fractionPoints = (await q.query('SELECT `x`, `y`, `z`, `fractionID` FROM `fraction_interaction`'))
    .map((r) => ({ x: n(r.x), y: n(r.y), z: n(r.z), fractionId: n(r.fractionID) }))
    .filter((f) => f.fractionId >= 1 && f.fractionId <= 10);
}

/**
 * 13.12.2026 (Bau-Befehle ohne Neustart): Lagerhalle nachziehen. Eine geladene Halle behält Inventar, Schlüssel und
 * Besitz; übernommen wird nur die Position. Neue Hallen kommen leer dazu; fehlt die Zeile, ist sie entfernt.
 */
export async function reloadStorage(q: Queryable, id: number): Promise<void> {
  const [r] = await q.query('SELECT * FROM `storage` WHERE `id` = ?', [id]);
  if (!r) {
    storages.delete(id);
    return;
  }
  const s = storages.get(id);
  if (s) Object.assign(s, { x: n(r.x), y: n(r.y), z: n(r.z) });
  else storages.set(id, newStorage(r));
}

/* ---------- Spinde ---------- */
async function loadSpinds(q: Queryable, characterId: number): Promise<void> {
  const own = new PersistentBag('characterSpind', characterId);
  const frac = new PersistentBag('fractionSpind', characterId);
  for (const r of await q.query('SELECT `itemid`, SUM(`amount`) AS `amount` FROM `character_spind` WHERE `characterid` = ? GROUP BY `itemid`', [characterId])) own.load(n(r.itemid), n(r.amount));
  for (const r of await q.query('SELECT `itemid`, SUM(`amount`) AS `amount` FROM `fraction_spind` WHERE `characterid` = ? GROUP BY `itemid`', [characterId])) frac.load(n(r.itemid), n(r.amount));
  characterSpinds.set(characterId, own);
  fractionSpinds.set(characterId, frac);
}
export const characterSpindOf = (c: Character) => characterSpinds.get(c.characterId);
export const fractionSpindOf = (c: Character) => fractionSpinds.get(c.characterId);

export const nearCharacterSpind = (p: IvPlayer) => SPIND_POSITIONS.some((pos) => p.distanceTo(pos) <= SPIND_RANGE);
/** Fraktionsspind: Fraktion 1–10 an einem Interaktionspunkt der Fraktionen 1–10 → dessen Fraktions-ID */
export function fractionSpindPoint(p: IvPlayer, c: Character): number | undefined {
  if (c.fractionId < 1 || c.fractionId > 10) return undefined;
  return fractionPoints.find((f) => dist(p, f) <= SPIND_RANGE)?.fractionId;
}

/* ---------- Rechte, Anzahl ---------- */
export const isStorageOwner = (c: Character, s: Storage) => s.ownerCharacterId > 0 && s.ownerCharacterId === c.characterId;
const mayLock = (c: Character, s: Storage) => isStorageOwner(c, s) || s.keys.has(c.characterId);
/** checkStorageAmount (BUG-64: neu zählen statt aufaddieren) */
export function countStorages(c: Character): number {
  let count = 0;
  for (const s of storages.values()) if (s.ownerCharacterId === c.characterId) count++;
  c.storageAmount = count;
  return count;
}

function storageAtDoor(p: IvPlayer, id: number, range = ACTION_RANGE): Storage | undefined {
  const s = storages.get(id);
  return s && dist(p, s) <= range ? s : undefined;
}
const gateText = (open: boolean) => `Die Lagerhalle wurde ${open ? 'Aufgeschlossen' : 'Abgeschlossen'}!`;
async function toggle(p: IvPlayer, s: Storage, text: string): Promise<void> {
  notify(p, 'yellow', 'Lagerhalle', text);
  await db().execute('UPDATE `storage` SET `open` = ? WHERE `id` = ?', [s.open ? 1 : 0, s.id]);
}
async function toggleLock(p: IvPlayer, s: Storage, text: (open: boolean) => string = gateText): Promise<void> {
  s.open = !s.open;
  await toggle(p, s, text(s.open));
}

/* ---------- Fenster, Betreten, Verlassen ---------- */
async function ownerName(id: number): Promise<string> {
  if (id === 0) return 'Kein Eigentümer';
  const [r] = await db().query('SELECT `firstname`, `lastname` FROM `characters` WHERE `id` = ? LIMIT 1', [id]);
  return r ? `${r.firstname ?? ''} ${r.lastname ?? ''}` : '';
}

async function pressEStorage(p: IvPlayer, c: Character): Promise<boolean> {
  for (const s of storages.values()) {
    if (dist(p, s) > OPEN_RANGE) continue;
    // Gesamtprüfung 13.12.2026: Halloween-Sperre erst NACH der Distanzprüfung (wie Original und pressEHouse) –
    // vorher schluckte jede Lagerhalle während Halloween jeden E-Druck und alle späteren E-Handler waren tot.
    if (world.eventName === 'halloween') return true;
    const data = { storageID: s.id, isOwner: isStorageOwner(c, s), storageLevel: s.level, open: s.open, owner: await ownerName(s.ownerCharacterId), price: s.price, tax: s.tax };
    p.triggerEvent('window_show', 'Storage', JSON.stringify(data));
    p.triggerEvent('mouse_set', true);
    return true;
  }
  return false;
}

/**
 * 13.12.2026 DOJ-Paket (justice/search-warrants.ts): Polizei im Dienst mit gültigem Durchsuchungsbeschluss darf eine
 * abgeschlossene Lagerhalle betreten/verlassen (das Lager drinnen ist für jeden in der Halle offen, Bestand); das
 * Betreten wird protokolliert. Per Setter angemeldet; ohne Beschluss unverändert.
 */
let warrantHooks: { can: (c: Character, storageId: number) => boolean; entered: (c: Character, storageId: number) => void } = { can: () => false, entered: () => undefined };
export function setStorageWarrantHooks(impl: typeof warrantHooks): void {
  warrantHooks = impl;
}

export function enterStorage(p: IvPlayer, c: Character, id: number): void {
  const s = storageAtDoor(p, id);
  if (!s) return;
  if (!s.open && !warrantHooks.can(c, s.id)) return notify(p, 'red', 'Lagerhalle', 'Die Lagerhalle ist Abgeschlossen!');
  const level = STORAGE_LEVELS[s.level];
  if (!level) return;
  c.inInterior = true;
  c.inStorageId = s.id;
  p.triggerEvent('house_setIPL', level.ipl);
  p.dimension = STORAGE_BUCKET_BASE + s.id;
  p.position = level.enter;
  p.heading = level.heading;
  c.exitHouseAndJumppoint();
  // Gesamtprüfung 13.12.2026: Merker, damit der Beamte auch nach Ablauf des Beschlusses wieder herauskommt
  if (warrantHooks.can(c, s.id)) enteredWithWarrant.set(c, s.id);
  else enteredWithWarrant.delete(c);
  warrantHooks.entered(c, s.id);
}

/**
 * Gesamtprüfung 13.12.2026: Merker „mit Durchsuchungsbeschluss betreten“ (Lagerhallen-ID) – lief der Beschluss ab,
 * während der Beamte in der abgeschlossenen Halle war, kam er nicht mehr heraus. WeakMap: endet mit dem Charakter-Objekt.
 */
const enteredWithWarrant = new WeakMap<Character, number>();

/** PressE „Interior Verlassen“ für Lager (Bestand: im Lager ohne Positionsprüfung, wenn sonst nichts griff) */
function pressEExit(p: IvPlayer, c: Character): boolean {
  if (c.inStorageId <= -1) return false;
  const s = storages.get(c.inStorageId);
  if (!s) return false;
  // Gesamtprüfung 13.12.2026: wer mit Beschluss hineinkam, kommt auch nach dessen Ablauf wieder heraus
  if (!s.open && !warrantHooks.can(c, s.id) && enteredWithWarrant.get(c) !== s.id) {
    notify(p, 'red', 'Tür', 'Die Tür ist abgeschlossen!');
    return true;
  }
  enteredWithWarrant.delete(c);
  c.inHouseId = -1;
  c.inStorageId = -1;
  c.inInterior = false;
  p.position = { x: s.x, y: s.y, z: s.z };
  c.exitHouseAndJumppoint();
  p.dimension = 0;
  return true;
}

async function pressLStorage(p: IvPlayer, c: Character): Promise<boolean> {
  // Tor draußen (zu Fuß)
  if (GetVehiclePedIsIn(p.ped, false) === 0) {
    for (const s of storages.values()) {
      if (dist(p, s) > LOCK_RANGE || !mayLock(c, s)) continue;
      await toggleLock(p, s);
      return true;
    }
  }
  // Tor drinnen
  const inside = storages.get(c.inStorageId);
  if (inside && mayLock(c, inside)) {
    await toggleLock(p, inside);
    return true;
  }
  return false;
}

/* ---------- Fenster-Aktionen ---------- */
export async function changeLock(p: IvPlayer, c: Character, id: number): Promise<void> {
  const s = storageAtDoor(p, id);
  if (!s || !mayLock(c, s)) return;
  await toggleLock(p, s, (open) => `Das Lagerhalle wurde ${open ? 'Aufgeschlossen' : 'Abgeschlossen'}!`);
}

export async function buyStorage(p: IvPlayer, c: Character, id: number): Promise<void> {
  const s = storageAtDoor(p, id);
  if (!s) return;
  if (s.ownerCharacterId !== 0) return notify(p, 'red', 'Lagerhalle', 'Die Lagerhalle ist schon Verkauft!');
  if (countStorages(c) >= storageLimit()) return notify(p, 'red', 'Lagerhalle', storageLimit() === 1 ? 'Du hast bereits eine Lagerhalle!' : `Du hast bereits ${storageLimit()} Lagerhallen!`);
  if (c.moneyHand - s.price < 0) return notify(p, 'red', 'Lagerhalle', 'Du hast nicht genügend Geld für die Lagerhalle!');
  s.ownerCharacterId = c.characterId;
  countStorages(c);
  c.handTransaction(`Lagerhalle + ${s.id} gekauft`, -s.price);
  notify(p, 'green', 'Lagerhalle', 'Du hast die Lagerhalle gekauft!');
  await db().execute('UPDATE `storage` SET `ownerCharacterID` = ? WHERE `id` = ?', [c.characterId, s.id]);
}

const pad = (v: number) => String(v).padStart(2, '0');
const sqlDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

export async function upgradeStorage(p: IvPlayer, c: Character, id: number): Promise<void> {
  const s = storageAtDoor(p, id);
  if (!s || !isStorageOwner(c, s)) return;
  if (s.inUpgrade) return notify(p, 'red', 'Ausbau', 'Das Lager wird derzeit ausgebaut!');
  const up = STORAGE_UPGRADES[s.level];
  if (!up) return;
  if (!MATERIALS.every((item, i) => s.items.amount(item) >= up.need[i]!)) return notify(p, 'red', 'Ausbau', 'Du hast nicht genug Ressourcen!');
  MATERIALS.forEach((item, i) => s.items.take(item, up.need[i]!));
  s.inUpgrade = true;
  notify(p, 'green', 'Ausbau', 'Du hast den Ausbau gestartet!');
  await db().execute('UPDATE `storage` SET `inUpgrade` = 1 WHERE `id` = ?', [s.id]);
  await db().execute('INSERT INTO `storage_upgrade` (`storageID`, `dateTime`, `upgradeTo`) VALUES (?, ?, ?)', [s.id, sqlDate(new Date(Date.now() + up.hours * 3_600_000)), s.level + 1]);
}

/* ---------- Inventar: Platz 8 (Lager), 14 (Charakterspind), 15 (Fraktionsspind) ---------- */
/** Lager in der Halle (am Lagerplatz einer der drei Hallengrößen) */
export function openStorage(p: IvPlayer, c: Character): Storage | undefined {
  if (c.inStorageId === -1 || c.inCamper) return undefined;
  const s = storages.get(c.inStorageId);
  if (!s) return undefined;
  return Object.values(STORAGE_LEVELS).some((l) => p.distanceTo(l.inventory) <= STORAGE_RANGE) ? s : undefined;
}
const storageMax = (s: Storage) => STORAGE_LEVELS[s.level]?.max ?? 0;

function registerStorageInventory(): void {
  registerContainer({
    key: 'storage',
    source: 'Inventory.cs: Charakterspind, Fraktionsspind, Lagerhalle',
    find(p, c, found) {
      if (nearCharacterSpind(p)) {
        const bag = characterSpindOf(c);
        if (bag) return { items: bag.list(), maxWeight: S_SPIND_WEIGHT.get(), type: -1, bag, spind: Inv.CharacterLocker };
      } else {
        const fid = fractionSpindPoint(p, c);
        const bag = fractionSpindOf(c);
        if (fid !== undefined && bag) return { items: bag.list(), maxWeight: S_SPIND_WEIGHT.get(), type: fid, bag, spind: Inv.FractionLocker };
      }
      if (found.has('frac')) return null;
      const s = openStorage(p, c);
      return s ? { items: s.items.list(), maxWeight: storageMax(s), type: s.id, bag: s.items, spind: 0 } : null;
    },
  });

  const storageFor = (ctx: MoveContext) => openStorage(ctx.p, ctx.c);
  registerInventorySlot({
    code: Inv.Storage,
    name: 'Lager',
    accept(ctx) {
      const s = storageFor(ctx);
      if (!s) return false;
      if (s.items.weight() + ctx.weight > storageMax(s)) {
        notify(ctx.p, 'red', 'Inventar', 'So viel platz hast du nicht mehr!');
        return false;
      }
      return true;
    },
    release(ctx) {
      const s = storageFor(ctx);
      if (!s) return 'abort';
      const have = s.items.amount(ctx.itemId);
      if (have <= 0 || have - ctx.amount < 0) return 'fail';
      s.items.take(ctx.itemId, ctx.amount);
      return 'ok';
    },
    put(ctx) {
      storageFor(ctx)?.items.add(ctx.itemId, ctx.amount);
    },
  });

  const spindSlot = (code: number, name: string, bagOf: (ctx: MoveContext) => PersistentBag | undefined) =>
    registerInventorySlot({
      code,
      name,
      accept(ctx) {
        const bag = bagOf(ctx);
        if (!bag) return false;
        if (bag.weight() + ctx.weight > S_SPIND_WEIGHT.get()) {
          notify(ctx.p, 'red', 'Inventar', 'So viel platz hast du nicht mehr!');
          return false;
        }
        return true;
      },
      release(ctx) {
        const bag = bagOf(ctx);
        if (!bag) return 'abort';
        const have = bag.amount(ctx.itemId);
        if (have <= 0 || have - ctx.amount < 0) return 'fail';
        bag.take(ctx.itemId, ctx.amount);
        return 'ok';
      },
      put(ctx) {
        bagOf(ctx)?.add(ctx.itemId, ctx.amount);
      },
    });
  spindSlot(Inv.CharacterLocker, 'Charakterspind', ({ p, c }) => {
    if (nearCharacterSpind(p)) return characterSpindOf(c);
    notify(p, 'red', 'Spind', 'Du bist zu weit vom Spind entfernt!');
    return undefined;
  });
  spindSlot(Inv.FractionLocker, 'Fraktionsspind', ({ p, c }) => {
    if (c.fractionId < 1 || c.fractionId > 10) {
      notify(p, 'red', 'Spind', 'Du hast keinen Zugriff auf das Fraction Spind!');
      return undefined;
    }
    if (fractionSpindPoint(p, c) === undefined) {
      notify(p, 'red', 'Spind', 'Du bist zu weit vom Spind entfernt!');
      return undefined;
    }
    return fractionSpindOf(c);
  });
}

/* ---------- Item 64 Schlosswechsel (Mechaniker) ---------- */
export async function removeKeys(table: 'vehicle_key' | 'house_key' | 'storage_key', col: string, id: number): Promise<void> {
  await db().execute(`DELETE FROM \`${table}\` WHERE \`${col}\` = ?`, [id]);
}

function useKeyChange(p: IvPlayer, c: Character): void {
  if (c.jobId !== MECHANIC_JOB) return;
  // Einstellungen zu Beginn lesen – Änderung während des Wechsels wirkt erst beim nächsten
  const lockAmount = S_KEY_CHANGE_AMOUNT.get();
  const durationMs = keyChangeMs();
  if (c.inv.getItemAmount(ITEM_KEY_CHANGE) < lockAmount) return notify(p, 'red', 'Mechaniker', 'Du hast nicht genug Schlösser!');
  let target: { done: () => Promise<void>; text: string; freeze: boolean } | undefined;
  const ent = GetVehiclePedIsIn(p.ped, false);
  if (ent) {
    const v = vehicleByEntity(ent);
    if (!v) return;
    target = {
      freeze: false,
      text: 'Schlösser wurden gewechselt!',
      done: async () => {
        v.keys.clear();
        await removeKeys('vehicle_key', 'vehicleID', v.id);
      },
    };
  } else {
    const house = [...allHouses()].find((h) => h.open && p.distanceTo({ x: h.x, y: h.y, z: h.z }) <= 3);
    const storage = house ? undefined : [...storages.values()].find((s) => s.open && dist(p, s) <= 3);
    if (house) {
      target = {
        freeze: true,
        text: 'Schlösser gewechselt!',
        done: async () => {
          house.keys.clear();
          await removeKeys('house_key', 'houseID', house.id);
        },
      };
    } else if (storage) {
      target = {
        freeze: true,
        text: 'Schlösser gewechselt!',
        done: async () => {
          storage.keys.clear();
          await removeKeys('storage_key', 'storageID', storage.id);
        },
      };
    }
  }
  if (!target) return notify(p, 'red', 'Mechaniker', 'Du kannst die Schlösser nicht wechseln!');
  const t = target;
  logItemUse(c.characterId, ITEM_KEY_CHANGE);
  c.itemUse = true;
  c.task += 1;
  const task = c.task;
  p.triggerEvent('progress_visible', true);
  p.triggerEvent('progress_value', durationMs / 1000);
  if (t.freeze) p.triggerEvent('player_actionLock', true); // ACTIONLOCK 15.12.2026: nicht durch Fensterschließen aufhebbar
  setTimeout(() => {
    if (!isConnected(p) || c.task !== task || c.dead || p.health <= 0) return;
    // Audit 12.12.2026: Schlösser erneut prüfen – in den 10 s weggelegt, wurde sonst gratis gewechselt
    if (c.inv.getItemAmount(ITEM_KEY_CHANGE) < lockAmount) {
      c.itemUse = false;
      p.triggerEvent('player_itemUse', false);
      if (t.freeze) p.triggerEvent('player_actionLock', false);
      p.triggerEvent('progress_visible', false);
      return notify(p, 'red', 'Mechaniker', 'Du hast nicht genug Schlösser!');
    }
    c.inv.takeItem(ITEM_KEY_CHANGE, lockAmount);
    p.triggerEvent('player_itemUse', false);
    if (t.freeze) p.triggerEvent('player_actionLock', false);
    c.itemUse = false;
    notify(p, 'green', 'Mechaniker', t.text);
    p.triggerEvent('progress_visible', false);
    void t.done().catch((e) => log.error('Schlösser wechseln', e));
  }, durationMs);
}

/* ---------- Registrierung ---------- */
export function registerStorages(): void {
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  const id = [arg.int(0, 1_000_000)] as const;
  onClient('storage_changelock', id, withChar(changeLock));
  onClient('storage_enter', id, withChar(enterStorage));
  onClient('storage_upgradeStorage', id, withChar(upgradeStorage));
  onClient('storage_buyStorage', id, withChar(buyStorage));

  onPressE('storage', pressEStorage);
  onPressL('storage', pressLStorage, PressLOrder.Storage);
  registerStorageInventory();
  registerItemUse(ITEM_KEY_CHANGE, (p, c) => useKeyChange(p, c));

  command('/gotostorage', ({ p, words }) => {
    if (words.length < 2 || !can(p, R.gotostorage)) return;
    const s = /^\d+$/.test(words[1] ?? '') ? storages.get(Number(words[1])) : undefined;
    if (!s) return notify(p, 'green', 'Teleport', 'Die Lagerhalle wurde nicht gefunden!');
    p.position = { x: s.x, y: s.y, z: s.z };
    notify(p, 'green', 'Teleport', `Du hast dich zu der Lagerhalle ${s.id} teleportiert!`);
  });

  onKeyChanged((window, storageId, characterId, has) => {
    if (window !== 3) return;
    const s = storages.get(storageId);
    if (!s) return;
    if (has) s.keys.add(characterId);
    else s.keys.delete(characterId);
  });

  hooks.characterLoaded.add('storages', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    countStorages(c);
    await loadSpinds(db(), c.characterId);
    // Audit 12.12.2026: während des Ladens verlassen → Spinde nicht bis zum Neustart behalten
    if (characters.get(c.accountId) !== c && ![...characters.values()].some((o) => o.characterId === c.characterId)) {
      characterSpinds.delete(c.characterId);
      fractionSpinds.delete(c.characterId);
    }
  });
  hooks.playerLeaving.add('storages', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    const own = characterSpinds.get(c.characterId);
    const frac = fractionSpinds.get(c.characterId);
    await Promise.all([own?.flush(), frac?.flush()]);
    // Nur entfernen, wenn kein anderer Spieler diesen Charakter geladen hat
    if (![...characters.values()].some((o) => o !== c && o.characterId === c.characterId)) {
      characterSpinds.delete(c.characterId);
      fractionSpinds.delete(c.characterId);
    }
  });
  hooks.characterRespawned.add('storages', (p) => {
    const c = characterOf(p);
    if (c && c.inStorageId > -1) {
      c.inStorageId = -1;
      c.inInterior = false;
    }
  });
  every('storageUpgrades', 5 * 60_000, async () => {
    await finishUpgrades(db());
  });
  // Lager-Ausgang nach allen anderen E-Handlern (Bestand: letzter Block der E-Kette)
  onPressE('storageExit', pressEExit);
}

/** Für Tests */
export function clearSpinds(): void {
  characterSpinds.clear();
  fractionSpinds.clear();
}
export const loadSpindsFor = loadSpinds;
