import { addHeatFor, HEAT } from './heat';
import { toDbDateTime, parseDbDate } from '../../shared/datetime';
import { characterOf, characters, type Character } from '../character/character';
import { db, type Queryable } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { every } from '../core/timers';
import { PersistentBag } from '../inventory/bag';
import { itemDef } from '../inventory/catalog';
import { registerContainer } from '../inventory/containers';
import { openInventory } from '../inventory/index';
import { Inv, registerInventorySlot, type MoveContext, type ReleaseResult } from '../inventory/slots';
import { interceptItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { onPressL, PressLOrder } from '../keypress/press-l';
import { distance3 as dist } from '../../shared/math';
import { Fraction } from '../../shared/fractions';
import { defineSetting } from '../core/server-settings';
import { HOURS_MS, MINUTES_MS, tune, tunedSetting } from '../core/tuning';

/**
 * FRA-02 Paket c: Fraktionslabore (Handler/Fraction/FractionLaboratoryHandler.cs, Load/LoadFractionLaboratory.cs,
 * SaveThreads.startLaboratoryProcess, PressE/PressL „Fraction Laboratory“, Inventory.cs Labor + Loot,
 * InventoryEvent Platz 11/16 und Schweißbrenner 66 an der Labortür).
 *
 * - E am Eingang (1,5 m): eigene Fraktion betritt das offene Labor; Angreifer nach Aufbruch öffnen das Loot-Lager.
 *   E am Ausgang (1,5 m) verlässt es. L in 3 m (Eingang, Ausgang, Lager) schließt auf/ab – nur die eigene Fraktion.
 * - Labor-Lager (Platz 11): je Charakter, 400 kg, nur die Rohstoffe und das Produkt des Labors.
 * - Alle 138 s: Für jedes Mitglied (online) werden die Rohstoffe (bis zu drei, je Menge) in das Produkt umgewandelt.
 * - Schweißbrenner (66) an der verschlossenen Tür eines fremden Labors: SAPD/FIB oder Fraktion ≥ 11, jeweils Rang ≥ 7.
 *   10 min, Abbruch mit E. Danach ist das Labor offen, 24 h nicht erneut angreifbar, und ein Teil des Lagerbestands
 *   aller Mitglieder wandert in ein Loot-Lager (Platz 16) für die Angreifer-Fraktion.
 *   12.12.2026 (OPEN-D4, Betreiber): je Aufbruch zufällig LOOT_MIN_PERCENT–LOOT_MAX_PERCENT % jedes Bestands, auch aus
 *   den Lagern OFFLINE-Mitglieder (Bestand: 5 %, nur online); Zugriff auf das Loot nur LOOT_ACCESS_MS lang (Bestand:
 *   bis zum Neustart), danach wird es entfernt.
 *
 * Abweichungen:
 * - SEC-69: Einlagern (Platz 11) nahm die Labor-ID vom Client und prüfte weder Nähe noch Fraktion; Port: nur am
 *   eigenen Lagerpunkt im Labor. Loot (Platz 16) ebenso nur in 3 m am Eingang.
 * - BUG-94: Nach dem Aufbruch wurde das Labor nur in der Datenbank geöffnet, im Speicher blieb es verschlossen –
 *   das Loot-Lager ließ sich deshalb nie öffnen. Entnahme aus dem Loot schrieb das Item zusätzlich direkt ins
 *   Inventar (doppelte Items).
 * - BUG-95: `fraction_laboratory_inventory` hatte keinen Schlüssel; jedes Speichern fügte neue Zeilen hinzu, beim
 *   nächsten Laden brach das Laden der Labor-Items ab (doppelter Eintrag). Migration V010 ergänzt den Schlüssel.
 * - Bucket: LAB_BUCKET_BASE + Fraktion (Bestand: Fraktion × 100, kollidierte mit Admin-Dimension 100).
 */
const log = createLogger('laboratory');

export const LAB_BUCKET_BASE = 700_000;
/** Standard; live über labMaxWeight() (13.12.2026, Einstellung laboratory.maxWeight) */
export const LAB_MAX_WEIGHT = 400;
export const LAB_TICK_MS = tune('Labor: Verarbeitungstakt (ms)', 2 * 60 * 1150, 10_000);
export const BREAK_MS = tunedSetting('laboratory.breakTime', 'Labor: Aufbrechen (ms)', 'Fraktionen', MINUTES_MS, 10 * 60 * 1000, 30_000, { min: 1, max: 60 });
const LAB_COOLDOWN_MS = tunedSetting('laboratory.protection', 'Labor: Schutz nach Überfall (ms)', 'Fraktionen', HOURS_MS, 24 * 60 * 60 * 1000, 2 * 60_000, { min: 1, max: 168 });
export const TORCH_ITEM = 66;
const RANGE = 1.5;
const L_RANGE = 3;
const LOOT_RANGE = 3;
const TORCH_RANGE = 2;
/** 12.12.2026 (OPEN-D4): Anteil je Aufbruch – ein zufälliger ganzer Prozentsatz in diesem Bereich (einschließlich) */
export const LOOT_MIN_PERCENT = 5;
export const LOOT_MAX_PERCENT = 15;
/** 13.12.2026: Beuteanteil und Lagergröße live änderbar (Standard wie oben) */
const S = {
  lootMin: defineSetting({ key: 'laboratory.lootMinPercent', label: 'Labor-Aufbruch: Beute je Bestand mindestens (%)', category: 'Fraktionen', type: 'int', default: LOOT_MIN_PERCENT, min: 0, max: 100 }),
  lootMax: defineSetting({ key: 'laboratory.lootMaxPercent', label: 'Labor-Aufbruch: Beute je Bestand höchstens (%)', category: 'Fraktionen', hint: 'unter dem Mindestwert gilt der Mindestwert', type: 'int', default: LOOT_MAX_PERCENT, min: 0, max: 100 }),
  maxWeight: defineSetting({ key: 'laboratory.maxWeight', label: 'Labor-Lager je Charakter: Höchstgewicht (kg)', category: 'Fraktionen', type: 'int', default: LAB_MAX_WEIGHT, min: 10, max: 10_000 }),
};
export const labMaxWeight = (): number => S.maxWeight.get();
/** 12.12.2026 (OPEN-D4): so lange hat die Angreifer-Fraktion Zugriff auf das Loot, danach wird es entfernt */
export const LOOT_ACCESS_MS = tunedSetting('laboratory.lootAccess', 'Labor: Loot-Zugriff nach Aufbruch (ms)', 'Fraktionen', MINUTES_MS, 30 * 60_000, 3 * 60_000, { min: 1, max: 1440 });

export interface Lab {
  id: number;
  fractionId: number;
  entry: Vec3;
  inside: Vec3;
  inv: Vec3;
  inputs: { itemId: number; amount: number }[];
  outputItem: number;
  outputAmount: number;
  locked: boolean;
  cooldownUntil: Date | null;
}

const labs = new Map<number, Lab>();
const labBags = new Map<number, PersistentBag>();
const breakIn = new Map<number, number>(); // Labor → Charakter-ID
const attacker = new Map<number, number>(); // Labor → Angreifer-Fraktion
const lootPool = new Map<number, Map<number, number>>();
/** 12.12.2026: Labor → Ablauf des Loot-Zugriffs (Zeitstempel) und Aufräum-Timer */
const lootExpires = new Map<number, number>();
const lootTimers = new Map<number, ReturnType<typeof setTimeout>>();
/** 12.12.2026: Charaktere, deren Labor-Lager gerade aus der DB geladen wird (Offline-Beute überspringt sie) */
const bagsLoading = new Set<number>();
/**
 * 12.12.2026: laufende Offline-Entnahmen – Laden eines Lagers wartet darauf (sonst alter Stand im Speicher).
 * Als Set: bei zwei gleichzeitigen Aufbrüchen überschrieb die zweite die erste (Laden wartete nur auf eine).
 */
const offlineRaids = new Set<Promise<void>>();

export const allLabs = () => labs.values();
export const labById = (id: number) => labs.get(id);
export const lootOf = (labId: number) => (lootActive(labId) ? lootPool.get(labId) : undefined);
export const labBagOf = (c: Character) => labBags.get(c.characterId);
const bucketOf = (lab: Lab) => LAB_BUCKET_BASE + lab.fractionId;
const n = (v: unknown) => Number(v ?? 0);

export async function loadLaboratories(q: Queryable = db()): Promise<void> {
  labs.clear();
  const rows = await q.query('SELECT * FROM `fraction_laboratory`');
  for (const r of rows) {
    const inputs: Lab['inputs'] = [];
    for (const [i, a] of [['item_id', 'amount'], ['item_id2', 'amount2'], ['item_id3', 'amount3']] as const) {
      if (r[i] !== null && r[i] !== undefined) inputs.push({ itemId: n(r[i]), amount: n(r[a]) });
    }
    labs.set(n(r.id), {
      id: n(r.id),
      fractionId: n(r.fraction_id),
      entry: { x: n(r.x), y: n(r.y), z: n(r.z) },
      inside: { x: n(r.xx), y: n(r.yy), z: n(r.zz) },
      inv: { x: n(r.inv_x), y: n(r.inv_y), z: n(r.inv_z) },
      inputs,
      outputItem: n(r.getitem_id),
      outputAmount: n(r.getamount),
      locked: Boolean(n(r.locked)),
      cooldownUntil: r.breakable_cooldown_until ? parseDbDate(r.breakable_cooldown_until as string | Date) : null,
    });
  }
  log.info(`Labore geladen (${labs.size})`);
}

export const canBeAttacked = (lab: Lab, now = new Date()) => !lab.cooldownUntil || now >= lab.cooldownUntil;
export const canUseItem = (lab: Lab, itemId: number) => lab.inputs.some((i) => i.itemId === itemId) || itemId === lab.outputItem;

function setLocked(lab: Lab, locked: boolean): void {
  lab.locked = locked;
  void db().execute('UPDATE `fraction_laboratory` SET `locked` = ? WHERE `id` = ?', [locked ? 1 : 0, lab.id]).catch((e) => log.error(`Labor ${lab.id}: Schloss nicht gespeichert`, e));
}

/** Ein Produktionsschritt für einen Charakter (startLaboratoryProcess) */
export function produce(lab: Lab, bag: PersistentBag): boolean {
  if (bag.weight() > labMaxWeight()) return false;
  if (!lab.inputs.every((i) => bag.amount(i.itemId) >= i.amount)) return false;
  for (const i of lab.inputs) bag.take(i.itemId, i.amount);
  bag.add(lab.outputItem, lab.outputAmount);
  return true;
}

function insideLab(p: IvPlayer, lab: Lab, point: Vec3, range: number): boolean {
  return p.dimension === bucketOf(lab) && dist(p.position, point) <= range;
}

function ownLabAtInventory(p: IvPlayer, c: Character): Lab | undefined {
  for (const lab of labs.values()) if (lab.fractionId === c.fractionId && insideLab(p, lab, lab.inv, L_RANGE)) return lab;
  return undefined;
}
/** 12.12.2026: Loot-Zugriff noch gültig? Abgelaufenes Loot wird dabei entfernt (der Timer räumt zusätzlich auf). */
function lootActive(labId: number): boolean {
  const until = lootExpires.get(labId);
  if (until !== undefined && Date.now() >= until) clearLoot(labId);
  return lootPool.has(labId);
}
function clearLoot(labId: number): void {
  const t = lootTimers.get(labId);
  if (t) clearTimeout(t);
  lootTimers.delete(labId);
  lootExpires.delete(labId);
  lootPool.delete(labId);
  attacker.delete(labId);
}

function lootLabNear(p: IvPlayer, c: Character): Lab | undefined {
  for (const lab of labs.values()) {
    if (attacker.get(lab.id) !== c.fractionId || !lootActive(lab.id)) continue;
    if (p.dimension === 0 && dist(p.position, lab.entry) <= LOOT_RANGE) return lab;
  }
  return undefined;
}

export function pressELab(p: IvPlayer, c: Character): boolean {
  for (const lab of labs.values()) {
    if (p.dimension === 0 && dist(p.position, lab.entry) <= RANGE) {
      if (c.fractionId === lab.fractionId) {
        if (lab.locked) notify(p, 'red', 'Labor', 'Das Labor ist abgeschlossen!');
        else {
          p.position = { ...lab.inside };
          p.dimension = bucketOf(lab);
          c.exitHouseAndJumppoint();
          c.shortFreeze();
        }
      } else if (attacker.get(lab.id) === c.fractionId && !lab.locked && lootActive(lab.id)) {
        void openInventory(p, c);
      } else notify(p, 'red', 'Labor', 'Du hast keinen Zugang zu diesem Labor!');
      return true;
    }
    if (insideLab(p, lab, lab.inside, RANGE)) {
      if (lab.locked) notify(p, 'red', 'Labor', 'Das Labor ist abgeschlossen!');
      else {
        p.position = { ...lab.entry };
        p.dimension = 0;
        c.exitHouseAndJumppoint();
        c.shortFreeze();
      }
      return true;
    }
    if (insideLab(p, lab, lab.inv, RANGE)) {
      if (c.fractionId === lab.fractionId) void openInventory(p, c);
      else notify(p, 'red', 'Labor', 'Du hast keinen Zugang zu diesem Labor!');
      return true;
    }
  }
  return false;
}

export function pressLLab(p: IvPlayer, c: Character): boolean {
  for (const lab of labs.values()) {
    if (c.fractionId !== lab.fractionId) continue;
    const near = (p.dimension === 0 && dist(p.position, lab.entry) <= L_RANGE) || insideLab(p, lab, lab.inside, L_RANGE) || insideLab(p, lab, lab.inv, L_RANGE);
    if (!near) continue;
    setLocked(lab, !lab.locked);
    notify(p, 'yellow', 'Labor', lab.locked ? 'Das Labor wurde abgeschlossen!' : 'Das Labor wurde aufgeschlossen!');
    return true;
  }
  return false;
}

/** Schweißbrenner an der Labortür (true = erledigt, sonst normale Benutzung, z. B. Türen) */
export function torchAtLab(p: IvPlayer, c: Character, now = new Date()): boolean {
  const lab = [...labs.values()].find(
    (l) => p.dimension === 0 && dist(p.position, l.entry) <= TORCH_RANGE && l.locked && c.fractionId !== l.fractionId && canBeAttacked(l, now) && !breakIn.has(l.id),
  );
  if (!lab) {
    if ([...labs.values()].some((l) => dist(p.position, l.entry) <= TORCH_RANGE && c.fractionId !== l.fractionId))
      notify(p, 'red', 'Labor', 'Dieses Labor kann gerade nicht angegriffen werden (Cooldown oder bereits aufgebrochen).');
    return false;
  }
  if (!((c.fractionId === Fraction.SAPD || c.fractionId === Fraction.FIB || c.fractionId >= 11) && c.fracRank >= 7)) {
    notify(p, 'red', 'Labor', 'Du hast keine Berechtigung, ein Labor anzugreifen!');
    return true;
  }
  if (c.itemUse) return true;
  c.task += 1;
  const task = c.task;
  c.inv.takeItem(TORCH_ITEM, 1);
  c.itemUse = true;
  p.triggerEvent('player_actionLock', true); // ACTIONLOCK 15.12.2026: nicht durch Fensterschließen aufhebbar
  p.triggerEvent('player_itemUse', true);
  p.triggerEvent('progress_visible', true);
  p.triggerEvent('progress_value', BREAK_MS() / 1000);
  breakIn.set(lab.id, c.characterId);
  for (const o of characters.values()) {
    if (o.loaded && o.fractionId === lab.fractionId && isConnected(o.player)) notify(o.player, 'red', 'Labor', 'Euer Labor wird aufgebrochen!');
  }
  const attackerFraction = c.fractionId;
  const started = Date.now();
  const end = (ok: boolean) => {
    clearInterval(timer);
    breakIn.delete(lab.id);
    if (isConnected(p)) {
      p.triggerEvent('progress_visible', false);
      p.triggerEvent('player_actionLock', false);
      p.triggerEvent('player_itemUse', false);
    }
    c.itemUse = false;
    if (ok) {
      void breakOpen(lab, attackerFraction).catch((e) => log.error(`Labor ${lab.id}: Beute aus Offline-Lagern`, e));
      notify(p, 'green', 'Labor', 'Die Tür ist aufgebrochen. Ihr habt Zugriff auf das Loot-Inventar.');
    }
  };
  // Abbruch mit E (Task) gibt das Labor sofort frei
  const timer = setInterval(() => {
    if (!isConnected(p) || c.task !== task || c.dead) return end(false);
    if (Date.now() - started >= BREAK_MS()) end(true);
  }, 1000);
  return true;
}

/** 12.12.2026: Beuteanteil je Aufbruch (ganzzahlig LOOT_MIN_PERCENT–LOOT_MAX_PERCENT %, als Bruch) */
export function lootFraction(rng: () => number = Math.random): number {
  const min = S.lootMin.get();
  const max = Math.max(min, S.lootMax.get());
  const span = max - min + 1;
  const pct = min + Math.min(span - 1, Math.floor(rng() * span));
  return pct / 100;
}

/**
 * Nach dem Aufbruch: offen, 24 h Sperre, Loot aus den Lagern aller Mitglieder (12.12.2026: zufälliger Anteil, auch offline,
 * Zugriff zeitlich begrenzt). Online-Lager werden sofort über die geladene Bag entnommen; Offline-Lager danach je Item
 * atomar per DB (amount >= x), nur erfolgreich entnommene Mengen kommen ins Loot.
 */
export async function breakOpen(lab: Lab, attackerFraction: number, rng: () => number = Math.random): Promise<void> {
  setLocked(lab, false);
  lab.cooldownUntil = new Date(Date.now() + LAB_COOLDOWN_MS());
  void db().execute('UPDATE `fraction_laboratory` SET `breakable_cooldown_until` = ? WHERE `id` = ?', [toDbDateTime(lab.cooldownUntil), lab.id]).catch((e) => log.error(`Labor ${lab.id}: Sperre nicht gespeichert`, e));
  clearLoot(lab.id);
  attacker.set(lab.id, attackerFraction);
  const share = lootFraction(rng);
  const pool = new Map<number, number>();
  const addLoot = (itemId: number, amount: number) => pool.set(itemId, (pool.get(itemId) ?? 0) + amount);
  // 12.12.2026: online bereits geplünderte Lager – loggt das Mitglied während der Offline-Entnahme aus, wurde sein
  // (geflushtes) Lager sonst ein zweites Mal aus der DB abgezogen
  const raidedOnline = new Set<number>();
  for (const o of characters.values()) {
    if (!o.loaded || o.fractionId !== lab.fractionId) continue;
    const bag = labBags.get(o.characterId);
    if (!bag) continue;
    raidedOnline.add(o.characterId);
    for (const [itemId, amount] of bag.list()) {
      const take = Math.floor(amount * share);
      if (take <= 0) continue;
      bag.take(itemId, take);
      addLoot(itemId, take);
    }
  }
  lootPool.set(lab.id, pool);
  const access = LOOT_ACCESS_MS();
  const until = Date.now() + access;
  lootExpires.set(lab.id, until);
  lootTimers.set(lab.id, setTimeout(() => {
    if (lootExpires.get(lab.id) === until) clearLoot(lab.id);
  }, access));
  // Offline-Mitglieder: Lager ohne geladene Bag (geladene/ladende Lager sind oben bzw. werden übersprungen)
  const run = takeFromOfflineBags(lab, share, addLoot, raidedOnline);
  offlineRaids.add(run);
  try {
    await run;
  } finally {
    offlineRaids.delete(run);
  }
}

async function takeFromOfflineBags(lab: Lab, share: number, addLoot: (itemId: number, amount: number) => void, raidedOnline: ReadonlySet<number>): Promise<void> {
  const rows = await db().query(
    'SELECT i.`characterid` AS cid, i.`itemid` AS item, i.`amount` AS n FROM `fraction_laboratory_inventory` i INNER JOIN `characters` ch ON ch.`id` = i.`characterid` WHERE ch.`fractionID` = ? AND i.`amount` > 0',
    [lab.fractionId],
  );
  for (const r of rows) {
    const characterId = n(r.cid);
    if (raidedOnline.has(characterId) || labBags.has(characterId) || bagsLoading.has(characterId)) continue; // online: Bag ist maßgeblich
    const take = Math.floor(n(r.n) * share);
    if (take <= 0) continue;
    const res = await db().execute(
      'UPDATE `fraction_laboratory_inventory` SET `amount` = `amount` - ? WHERE `characterid` = ? AND `itemid` = ? AND `amount` >= ?',
      [take, characterId, n(r.item), take],
    );
    if (res.affectedRows === 1) addLoot(n(r.item), take);
  }
}

async function loadBag(c: Character): Promise<void> {
  // 12.12.2026: während einer Offline-Entnahme erst danach laden (sonst überschriebe die Bag die Entnahme)
  bagsLoading.add(c.characterId);
  try {
    if (offlineRaids.size > 0) await Promise.allSettled([...offlineRaids]);
    const bag = new PersistentBag('laboratory', c.characterId);
    await bag.loadFrom(db());
    labBags.set(c.characterId, bag);
    c.inv.extraSources.push(bag);
  } finally {
    bagsLoading.delete(c.characterId);
  }
}
/** Inventar-Platz 11 außerhalb des Labors (Flecca-Szenario, FRA-03) */
let slot11Fallback: ((ctx: MoveContext) => ReleaseResult) | null = null;
export function setLaboratorySlotFallback(fn: (ctx: MoveContext) => ReleaseResult): void {
  slot11Fallback = fn;
}

export function registerLaboratories(): void {
  onPressE('laboratory', pressELab);
  onPressL('laboratory', pressLLab, PressLOrder.Jumppoint);
  interceptItemUse(TORCH_ITEM, (p, c) => torchAtLab(p, c));

  hooks.characterLoaded.add('laboratory', async (p) => {
    const c = characterOf(p);
    if (c) await loadBag(c);
  });
  hooks.playerLeaving.add('laboratory', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    const bag = labBags.get(c.characterId);
    await bag?.flush();
    if (![...characters.values()].some((o) => o !== c && o.characterId === c.characterId)) labBags.delete(c.characterId);
  });

  registerContainer({
    key: 'loot',
    source: 'Inventory.cs: Labor-Loot',
    find(p, c) {
      const lab = lootLabNear(p, c);
      if (!lab) return null;
      return { items: [...lootPool.get(lab.id)!.entries()].filter(([, a]) => a > 0), maxWeight: 0, type: lab.id };
    },
  });
  registerContainer({
    key: 'labWorking',
    source: 'Inventory.cs: Labor',
    find(p, c, found) {
      if (found.has('loot')) return null;
      const lab = ownLabAtInventory(p, c);
      const bag = labBags.get(c.characterId);
      if (!lab || !bag) return null;
      return { items: bag.list(), maxWeight: labMaxWeight(), type: lab.id, workingName: 'Labor', bag };
    },
  });

  registerInventorySlot({
    code: Inv.Laboratory,
    name: 'Labor',
    accept({ p, c, itemId, amount }) {
      const lab = ownLabAtInventory(p, c);
      const bag = labBags.get(c.characterId);
      if (!lab || !bag) return false;
      if (!canUseItem(lab, itemId)) {
        notify(p, 'red', 'Labor', 'Dieses Item kann nicht in das Labor gelegt werden!');
        return false;
      }
      const w = (itemDef(itemId)?.weight ?? 0) * amount;
      if (bag.weight() + w > labMaxWeight()) {
        notify(p, 'red', 'Labor', 'Das Labor ist voll!');
        return false;
      }
      return true;
    },
    release(ctx) {
      const { p, c, itemId, amount } = ctx;
      const bag = labBags.get(c.characterId);
      // Platz 11 ist als Quelle auch das Flecca-Lager (FRA-03); Bestand: Labor-Block nahm, Flecca-Block verwarf → Itemverlust
      if (!bag || !ownLabAtInventory(p, c)) return slot11Fallback ? slot11Fallback(ctx) : 'abort';
      const have = bag.amount(itemId);
      if (have <= 0 || have - amount < 0) return 'fail';
      bag.take(itemId, amount);
      return 'ok';
    },
    put({ p, c, itemId, amount }) {
      if (ownLabAtInventory(p, c)) labBags.get(c.characterId)?.add(itemId, amount);
    },
  });
  registerInventorySlot({
    code: Inv.LabLoot,
    name: 'Labor-Loot',
    release({ p, c, itemId, amount }) {
      const lab = lootLabNear(p, c);
      const pool = lab && lootPool.get(lab.id);
      if (!pool) return 'abort';
      const have = pool.get(itemId) ?? 0;
      if (have < amount) return 'fail';
      if (have - amount <= 0) pool.delete(itemId);
      else pool.set(itemId, have - amount);
      return 'ok';
    },
  });

  every('laboratoryProcess', LAB_TICK_MS, () => {
    for (const lab of labs.values()) {
      for (const c of characters.values()) {
        if (!c.loaded || c.fractionId !== lab.fractionId) continue;
        const bag = labBags.get(c.characterId);
        // Phase 3 Heat: Produktion erzeugt Heat für die Gang (Ort: Labor-Eingang)
        if (bag && produce(lab, bag)) addHeatFor(c, HEAT.labStep, lab.entry, 'drugs'); // HEAT2: Aktivitätsart
      }
    }
  });
}

/** Für Tests */
export function resetLabStateForTests(): void {
  breakIn.clear();
  for (const id of [...lootPool.keys()]) clearLoot(id);
  attacker.clear();
  lootPool.clear();
  labBags.clear();
}
export async function loadLabBagForTests(c: Character): Promise<void> {
  await loadBag(c);
}
