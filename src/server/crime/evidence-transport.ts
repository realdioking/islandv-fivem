import { characterOf, type Character } from '../character/character';
import { rpLabel } from '../character/lookup';
import { db, type Queryable } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { fractionById } from '../fraction/core';
import { loadedFractionStorage } from '../fraction/storage';
import { CROWBAR_ITEM } from '../fraction/szenario';
import { itemDef } from '../inventory/catalog';
import type { ItemBag } from '../inventory/bag';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { registerItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { vehicleByEntity, type IvVehicle } from '../vehicles/vehicle';
import { arg } from '../../shared/validation';
import { isBadFraction, STATE_FRACTIONS } from '../../shared/fractions';

/**
 * CRASH – Asservaten-Transport (Betreiberauftrag 15.12.2026, docs/specs/CRASH-absturz-asservaten.md).
 *
 * Die Asservatenkammer ist das LSPD-Fraktionslager (Fraktion 2, begrenzt durch storageSize). Am LKW-Punkt hinter dem
 * Mission Row PD (Bestands-Datenpunkt „LSPD Transport“) drückt der Fahrer eines Staats-LKW (Fraktion SAPD/FIB/DOJ/Army,
 * vehicleType 1) im Dienst E – immer mit Bestätigungsfenster:
 * - Kofferraum leer → Asservatenkammer leeren: Items wandern in den Beweismittel-Bestand (evidence_pool), der LKW bekommt
 *   Beweismittelboxen (731), je crash.evidenceBoxKg Inhalt eine Box (höchstens so viele, wie in den Kofferraum passen).
 * - Kofferraum mit Waren, aber ohne Beweismittelbox → Asservatenkammer befüllen (bis storageSize, Rest bleibt im LKW).
 * Am Vernichtungsort (Fort Zancudo, Bestands-Datenpunkt) vernichtet E die Boxen im Kofferraum samt ihrem Anteil.
 * Unterwegs können Badfraks den LKW überfallen: eine Beweismittelbox mit der Brechstange aufbrechen → zufälliger Anteil
 * des Beweismittel-Bestands (Bestand / Boxen unterwegs, Rest zufällig), die letzte Box enthält alles Übrige.
 *
 * Sicherheit: Fahrzeug, Sitz, Fraktion, Dienst, Ort und Mengen nur serverseitig; Bestätigung über expectCallback und
 * erneute Prüfung beim Ausführen. Bestand und Boxenzahl werden gespeichert (evidence_pool / evidence_state).
 */
const log = createLogger('evidence');
const CATEGORY = 'Absturz';
const S = {
  boxKg: defineSetting({ key: 'crash.evidenceBoxKg', label: 'Asservaten: Inhalt je Beweismittelbox (kg)', category: CATEGORY, type: 'int', default: 25, min: 1, max: 500 }),
  crowbarSec: defineSetting({ key: 'crash.evidenceCrowbarSeconds', label: 'Beweismittelbox aufbrechen dauert (Sekunden)', category: CATEGORY, type: 'int', default: 20, min: 3, max: 600 }),
};
export const EVIDENCE_BOX_ITEM = 731;
const LSPD = 2;
/** Bestands-Datenpunkte (`garages`: „LSPD Transport“ id 69, „Fort Zancudo Garage Fraktion“ id 55) */
export const TRUCK_POINT: Vec3 = { x: 413.59155, y: -1024.1332, z: 29.50323 };
export const DESTROY_POINT: Vec3 = { x: -2388.5757, y: 3305.9482, z: 32.9778 };
const POINT_RANGE = 10;
const CONFIRM_EVENT = 'yesNo_evidence';

const pool = new Map<number, number>();
let boxesOut = 0;
type Action = 'empty' | 'fill' | 'destroy';
const pending = new Map<number, { action: Action; vehId: number }>();

const isStateOnDuty = (c: Character) => STATE_FRACTIONS.includes(c.fractionId) && c.duty && !c.aduty;

/** Staats-LKW, in dem der Spieler am Steuer sitzt */
export function stateTruckOf(p: IvPlayer): IvVehicle | undefined {
  const ent = GetVehiclePedIsIn(p.ped, false);
  if (!ent || GetPedInVehicleSeat(ent, -1) !== p.ped) return undefined;
  const v = vehicleByEntity(ent);
  return v && STATE_FRACTIONS.includes(v.fractionId) && v.vehicleType === 1 ? v : undefined;
}

const near = (p: IvPlayer, at: Vec3) => p.dimension === 0 && Math.hypot(p.position.x - at.x, p.position.y - at.y) <= POINT_RANGE;
const weightOf = (id: number, n: number) => n * (itemDef(id)?.weight ?? 0);

/** Welche Aktion gilt für diesen LKW an diesem Ort? */
export function actionFor(p: IvPlayer, v: IvVehicle): Action | null {
  const boxes = v.trunk.amount(EVIDENCE_BOX_ITEM);
  if (near(p, DESTROY_POINT)) return boxes > 0 ? 'destroy' : null;
  if (!near(p, TRUCK_POINT)) return null;
  if (boxes > 0) return null;
  return v.trunk.list().length === 0 ? 'empty' : 'fill';
}

/* ---------- Bestand ---------- */

async function savePool(q: Queryable = db()): Promise<void> {
  await q.execute('DELETE FROM `evidence_pool`');
  for (const [id, n] of pool) if (n > 0) await q.execute('INSERT INTO `evidence_pool` (`item_id`, `amount`) VALUES (?, ?)', [id, n]);
  await q.execute('UPDATE `evidence_state` SET `boxes_out` = ? WHERE `id` = 1', [boxesOut]);
}
const persist = () => void savePool().catch((e) => log.error('Beweismittel-Bestand speichern', e));

export async function loadEvidence(q: Queryable = db()): Promise<number> {
  pool.clear();
  for (const r of await q.query<{ item_id: number; amount: number }>('SELECT `item_id`, `amount` FROM `evidence_pool`')) pool.set(Number(r.item_id), Number(r.amount));
  const [s] = await q.query<{ boxes_out: number }>('SELECT `boxes_out` FROM `evidence_state` WHERE `id` = 1');
  boxesOut = Number(s?.boxes_out ?? 0);
  return boxesOut;
}

/** Anteil einer Box aus dem Bestand nehmen (die letzte Box nimmt alles) */
export function takeBoxShare(random: () => number = Math.random): Map<number, number> {
  const share = new Map<number, number>();
  if (boxesOut <= 0) return share;
  for (const [id, n] of pool) {
    const exact = boxesOut === 1 ? n : n / boxesOut;
    const take = Math.min(n, Math.floor(exact) + (random() < exact - Math.floor(exact) ? 1 : 0));
    if (take <= 0) continue;
    share.set(id, take);
    if (n - take <= 0) pool.delete(id);
    else pool.set(id, n - take);
  }
  boxesOut--;
  return share;
}

/* ---------- Aktionen am LKW ---------- */

/** Asservatenkammer → Beweismittel-Bestand + Boxen in den LKW. Ergebnis: Anzahl Boxen */
export function emptyStorage(storage: ItemBag, v: IvVehicle): number {
  const boxW = itemDef(EVIDENCE_BOX_ITEM)?.weight ?? 5;
  const maxBoxes = Math.floor(Math.max(0, v.maxWeight - v.trunk.weight()) / Math.max(0.1, boxW));
  if (maxBoxes <= 0) return 0;
  const cap = maxBoxes * S.boxKg.get();
  let moved = 0;
  let pieces = 0;
  for (const [id, n] of storage.list()) {
    const w = itemDef(id)?.weight ?? 0;
    const fit = w > 0 ? Math.min(n, Math.floor((cap - moved) / w)) : n;
    if (fit <= 0) continue;
    storage.take(id, fit);
    pool.set(id, (pool.get(id) ?? 0) + fit);
    moved += weightOf(id, fit);
    pieces += fit;
  }
  if (pieces <= 0) return 0;
  const boxes = Math.max(1, Math.min(maxBoxes, Math.ceil(moved / S.boxKg.get())));
  v.trunk.add(EVIDENCE_BOX_ITEM, boxes);
  boxesOut += boxes;
  return boxes;
}

/** LKW-Ladung → Asservatenkammer bis zur Lagergröße. Ergebnis: [eingelagert, im LKW geblieben] */
export function fillStorage(storage: ItemBag, maxWeight: number, v: IvVehicle): [number, number] {
  let stored = 0;
  let left = 0;
  for (const [id, n] of v.trunk.list()) {
    const w = itemDef(id)?.weight ?? 0;
    const free = maxWeight - storage.weight();
    const fit = w > 0 ? Math.min(n, Math.floor(free / w)) : n;
    if (fit > 0) {
      v.trunk.take(id, fit);
      storage.add(id, fit);
      stored += fit;
    }
    left += n - Math.max(0, fit);
  }
  return [stored, left];
}

/** Boxen im LKW vernichten (samt Anteil am Bestand). Ergebnis: Anzahl */
export function destroyBoxes(v: IvVehicle, random: () => number = Math.random): number {
  const n = v.trunk.amount(EVIDENCE_BOX_ITEM);
  for (let i = 0; i < n; i++) takeBoxShare(random);
  if (n > 0) v.trunk.take(EVIDENCE_BOX_ITEM, n);
  return n;
}

const QUESTIONS: Record<Action, string> = {
  empty: 'Asservatenkammer leeren und die Beweismittel in Boxen auf den LKW laden?',
  fill: 'Die Ladung des LKW in die Asservatenkammer einlagern?',
  destroy: 'Alle Beweismittelboxen im LKW vernichten?',
};

export function pressEEvidence(p: IvPlayer, c: Character): boolean {
  if (!near(p, TRUCK_POINT) && !near(p, DESTROY_POINT)) return false;
  const v = stateTruckOf(p);
  if (!v) return false;
  if (!isStateOnDuty(c)) {
    notify(p, 'red', 'Asservatenkammer', 'Nur Beamte im Dienst.');
    return true;
  }
  const action = actionFor(p, v);
  if (!action) {
    notify(p, 'yellow', 'Asservatenkammer', near(p, DESTROY_POINT) ? 'Im LKW sind keine Beweismittelboxen.' : 'Im LKW liegen noch Beweismittelboxen – zuerst zur Vernichtung (Fort Zancudo) bringen.');
    if (!near(p, DESTROY_POINT)) p.triggerEvent('player_setwaypoint', DESTROY_POINT.x, DESTROY_POINT.y);
    return true;
  }
  pending.set(c.characterId, { action, vehId: v.id });
  expectCallback(p, CONFIRM_EVENT, 60_000);
  p.triggerEvent('hud_show', 'YesNo', JSON.stringify({ title: 'Asservatenkammer', text: QUESTIONS[action], function: CONFIRM_EVENT, id: v.id }));
  return true;
}

export function confirmEvidence(p: IvPlayer, c: Character, vehId: number, yes: boolean, random: () => number = Math.random): void {
  const req = pending.get(c.characterId);
  pending.delete(c.characterId);
  if (!yes || !req || req.vehId !== vehId) return;
  const v = stateTruckOf(p);
  if (!v || v.id !== vehId || !isStateOnDuty(c) || actionFor(p, v) !== req.action) {
    notify(p, 'red', 'Asservatenkammer', 'Abgebrochen – du bist nicht mehr am Punkt oder nicht mehr am Steuer.');
    return;
  }
  const f = fractionById(LSPD);
  const storage = loadedFractionStorage(LSPD);
  if (req.action !== 'destroy' && (!f || !storage)) {
    notify(p, 'red', 'Asservatenkammer', 'Die Asservatenkammer ist gerade nicht erreichbar.');
    return;
  }
  if (req.action === 'empty') {
    const boxes = emptyStorage(storage!, v);
    if (boxes <= 0) return notify(p, 'yellow', 'Asservatenkammer', 'Die Asservatenkammer ist leer – oder im LKW ist kein Platz.');
    persist();
    p.triggerEvent('player_setwaypoint', DESTROY_POINT.x, DESTROY_POINT.y);
    notify(p, 'green', 'Asservatenkammer', `${boxes} Beweismittelbox(en) geladen. Bring sie zur Vernichtung nach Fort Zancudo (Wegpunkt).`, 15);
    log.info(`${rpLabel(c)} (#${c.characterId}) hat die Asservatenkammer geleert: ${boxes} Boxen in Fahrzeug ${v.id}`);
    return;
  }
  if (req.action === 'fill') {
    const [stored, left] = fillStorage(storage!, f!.storageSize, v);
    notify(p, stored > 0 ? 'green' : 'red', 'Asservatenkammer', stored > 0 ? `${stored} Gegenstände eingelagert.${left > 0 ? ` ${left} passen nicht mehr hinein und bleiben im LKW.` : ''}` : 'Die Asservatenkammer ist voll.', 12);
    log.info(`${rpLabel(c)} (#${c.characterId}) hat ${stored} Gegenstände aus Fahrzeug ${v.id} eingelagert (Rest ${left})`);
    return;
  }
  const n = destroyBoxes(v, random);
  persist();
  notify(p, 'green', 'Asservatenkammer', `${n} Beweismittelbox(en) vernichtet.`, 12);
  log.info(`${rpLabel(c)} (#${c.characterId}) hat ${n} Beweismittelboxen vernichtet`);
}

/* ---------- Beweismittelbox aufbrechen (Item 731 benutzen, Brechstange 77) ---------- */

export function useEvidenceBox(p: IvPlayer, c: Character, random: () => number = Math.random): void {
  if (isStateOnDuty(c)) {
    notify(p, 'yellow', 'Beweismittelbox', 'Zur Vernichtung bestimmt – bring die Box nach Fort Zancudo.');
    return;
  }
  if (!isBadFraction(c.fractionId)) {
    notify(p, 'red', 'Beweismittelbox', 'Die Box ist versiegelt.');
    return;
  }
  if (c.inv.getItemAmount(CROWBAR_ITEM) <= 0) {
    notify(p, 'red', 'Beweismittelbox', 'Dafür brauchst du eine Brechstange.');
    return;
  }
  if (!canStartUse(c)) return;
  startTimedUse(c, EVIDENCE_BOX_ITEM, {
    dict: 'missheist_agency2aig_13',
    anim: 'pickup_briefcase_upperbody',
    flag: 1,
    ms: S.crowbarSec.get() * 1000,
    freeze: true,
    done: () => {
      if (c.inv.getItemAmount(EVIDENCE_BOX_ITEM) <= 0 || c.inv.getItemAmount(CROWBAR_ITEM) <= 0) return;
      c.inv.takeItem(EVIDENCE_BOX_ITEM, 1);
      const share = takeBoxShare(random);
      persist();
      const got: string[] = [];
      for (const [id, n] of share) {
        if (!c.inv.canAddItem(id, n)) {
          notify(p, 'red', 'Beweismittelbox', `Kein Platz für ${n}× ${itemDef(id)?.name ?? id} – es ist verloren.`);
          continue;
        }
        c.inv.addItem(id, n);
        got.push(`${n}× ${itemDef(id)?.name ?? id}`);
      }
      notify(p, 'green', 'Beweismittelbox', got.length ? `Aufgebrochen: ${got.join(', ')}` : 'Die Box war leer.', 12);
      log.info(`Beweismittelbox von ${rpLabel(c)} (#${c.characterId}) aufgebrochen: ${got.join(', ') || 'leer'}`);
    },
  });
}

export function registerEvidenceTransport(): void {
  onPressE('evidenceTransport', (p, c) => pressEEvidence(p, c));
  registerItemUse(EVIDENCE_BOX_ITEM, (p, c) => useEvidenceBox(p, c));
  onClient(
    CONFIRM_EVENT,
    [arg.int(), arg.int()] as const,
    (p, vehId, state) => {
      const c = characterOf(p);
      if (c) confirmEvidence(p, c, vehId, state === 1);
    },
    { requireExpectation: true },
  );
}

/** Für Tests */
export function resetEvidence(): void {
  pool.clear();
  boxesOut = 0;
  pending.clear();
}
export const evidenceState = () => ({ pool, boxesOut: () => boxesOut });
export const setEvidenceForTests = (items: [number, number][], boxes: number) => {
  pool.clear();
  for (const [i, n] of items) pool.set(i, n);
  boxesOut = boxes;
};
