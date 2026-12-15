import { logAdmin } from '../admin/log';
import { defineSettingTool } from '../admin/settings-tools';
import { characterOf, type Character } from '../character/character';
import { rpLabel } from '../character/lookup';
import { command } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting } from '../core/server-settings';
import { fractionById } from '../fraction/core';
import { loadedFractionStorage } from '../fraction/storage';
import { CROWBAR_ITEM, registerSzenarioBonus, SZ_HUMANLABS } from '../fraction/szenario';
import type { ItemBag } from '../inventory/bag';
import { itemDef } from '../inventory/catalog';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { registerItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { vehicleByEntity, type IvVehicle } from '../vehicles/vehicle';
import { EVIDENCE_POINTS } from '../migrations/v104-evidence-points';
import { Fraction, isBadFraction } from '../../shared/fractions';
import { arg } from '../../shared/validation';

/**
 * CRASH – Asservaten-Transport (Betreiber 15.12.2026, docs/specs/CRASH-absturz-asservaten.md).
 *
 * Jede Behörde hat ihre Asservatenkammer = ihr Fraktionslager: SAPD = LSPD-Lager, FIB = FIB-Lager, Army = Army-Lager
 * (Platz = storageSize). Jede Kammer hat einen LKW-Punkt (evidence_point). Der Fahrer eines Behörden-LKW (Fraktions-
 * fahrzeug SAPD/FIB/Army mit vehicleType 1 – die drei Behörden dürfen ihre LKW gegenseitig nutzen) im Dienst einer
 * der drei Behörden drückt dort E – immer mit Bestätigungsfenster:
 * - Kofferraum leer → Kammer der Behörde dieses Punkts leeren: nur so viel, wie in den Kofferraum passt (Inhalt + Gewicht
 *   der Boxen). Die Items wandern in den Beweismittel-Bestand (evidence_pool), der LKW bekommt Beweismittelboxen (731),
 *   je crash.evidenceBoxKg Inhalt eine Box.
 * - Kofferraum mit Waren ohne Beweismittelbox → in die Kammer einlagern bis storageSize, Rest bleibt im LKW.
 * Abgabe Humane Labs (Punkt „humane“): E → Bestätigung → der Inhalt der Boxen kommt ins Humane-Labs-Lager
 * (evidence_humane) und liegt beim nächsten erfolgreichen Humane-Labs-Szenario zusätzlich zur Beute im Lager.
 * Überfall unterwegs: Badfrak benutzt eine Beweismittelbox mit Brechstange → zufälliger Anteil des Bestands.
 *
 * Sicherheit: Fahrzeug, Sitz, Fraktion, Dienst, Ort und Mengen nur serverseitig; Bestätigung über expectCallback und
 * vollständige Neuprüfung beim Ausführen. Alle Bestände werden gespeichert.
 */
const log = createLogger('evidence');
const CATEGORY = 'Absturz';
const S = {
  boxKg: defineSetting({ key: 'crash.evidenceBoxKg', label: 'Asservaten: Inhalt je Beweismittelbox (kg)', category: CATEGORY, type: 'int', default: 25, min: 1, max: 500 }),
  crowbarSec: defineSetting({ key: 'crash.evidenceCrowbarSeconds', label: 'Beweismittelbox aufbrechen dauert (Sekunden)', category: CATEGORY, type: 'int', default: 20, min: 3, max: 600 }),
};
const R = defineRights('Asservaten', {
  manage: { key: 'evidence.manage', label: '/asservatenadmin – LKW-Punkte setzen, Bestände ansehen', minRank: 6 },
});
export const EVIDENCE_BOX_ITEM = 731;
/** Behörden mit eigener Asservatenkammer (= Fraktionslager) */
export const AGENCIES: Readonly<Record<string, number>> = { sapd: Fraction.SAPD, fib: Fraction.FIB, army: Fraction.ARMY };
export const AGENCY_IDS: readonly number[] = Object.values(AGENCIES);
const POINT_NAMES: Record<string, string> = { sapd: 'Asservatenkammer SAPD', fib: 'Asservatenkammer FIB', army: 'Asservatenkammer Army', humane: 'Abgabe Humane Labs' };
const POINT_RANGE = 10;
const HUMANE_RANGE = 15;
const CONFIRM_EVENT = 'yesNo_evidence';
const TITLE = 'Asservatenkammer';

const points = new Map<string, Vec3>(EVIDENCE_POINTS.map(([k, x, y, z]) => [k, { x, y, z }]));
/** Inhalt der Beweismittelboxen unterwegs */
const pool = new Map<number, number>();
let boxesOut = 0;
/** Abgegeben im Humane-Labs-Lager */
const humane = new Map<number, number>();
type Action = 'empty' | 'fill' | 'deliver';
const pending = new Map<number, { action: Action; vehId: number; point: string }>();

const isAgencyOnDuty = (c: Character) => AGENCY_IDS.includes(c.fractionId) && c.duty && !c.aduty;
const add = (m: Map<number, number>, id: number, n: number) => {
  if (n > 0) m.set(id, (m.get(id) ?? 0) + n);
};

/** Behörden-LKW, in dem der Spieler am Steuer sitzt (nur vehicleType + Fraktion) */
export function stateTruckOf(p: IvPlayer): IvVehicle | undefined {
  const ent = GetVehiclePedIsIn(p.ped, false);
  if (!ent || GetPedInVehicleSeat(ent, -1) !== p.ped) return undefined;
  const v = vehicleByEntity(ent);
  return v && AGENCY_IDS.includes(v.fractionId) && v.vehicleType === 1 ? v : undefined;
}

/** Punkt in Reichweite (2D) */
export function pointAt(p: IvPlayer): string | null {
  if (p.dimension !== 0) return null;
  for (const [key, at] of points) if (Math.hypot(p.position.x - at.x, p.position.y - at.y) <= (key === 'humane' ? HUMANE_RANGE : POINT_RANGE)) return key;
  return null;
}

export function actionFor(point: string, v: IvVehicle): Action | null {
  const boxes = v.trunk.amount(EVIDENCE_BOX_ITEM);
  if (point === 'humane') return boxes > 0 ? 'deliver' : null;
  if (!(point in AGENCIES) || boxes > 0) return null;
  return v.trunk.list().length === 0 ? 'empty' : 'fill';
}

/* ---------- Bestand ---------- */

async function saveAll(q: Queryable = db()): Promise<void> {
  await q.execute('DELETE FROM `evidence_pool`');
  for (const [id, n] of pool) if (n > 0) await q.execute('INSERT INTO `evidence_pool` (`item_id`, `amount`) VALUES (?, ?)', [id, n]);
  await q.execute('UPDATE `evidence_state` SET `boxes_out` = ? WHERE `id` = 1', [boxesOut]);
  await q.execute('DELETE FROM `evidence_humane`');
  for (const [id, n] of humane) if (n > 0) await q.execute('INSERT INTO `evidence_humane` (`item_id`, `amount`) VALUES (?, ?)', [id, n]);
}
let saving: Promise<void> = Promise.resolve();
const persist = () => {
  saving = saving.then(() => saveAll()).catch((e) => log.error('Beweismittel speichern', e));
};

export async function loadEvidence(q: Queryable = db()): Promise<number> {
  pool.clear();
  humane.clear();
  for (const r of await q.query<{ item_id: number; amount: number }>('SELECT `item_id`, `amount` FROM `evidence_pool`')) pool.set(Number(r.item_id), Number(r.amount));
  for (const r of await q.query<{ item_id: number; amount: number }>('SELECT `item_id`, `amount` FROM `evidence_humane`')) humane.set(Number(r.item_id), Number(r.amount));
  for (const r of await q.query<{ key: string; x: number; y: number; z: number }>('SELECT `key`, `x`, `y`, `z` FROM `evidence_point`')) {
    if (points.has(String(r.key))) points.set(String(r.key), { x: Number(r.x), y: Number(r.y), z: Number(r.z) });
  }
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

/* ---------- Aktionen ---------- */

/** Kammer → Bestand + Boxen in den LKW, nur so viel wie in den Kofferraum passt. Ergebnis: Anzahl Boxen */
export function emptyStorage(storage: ItemBag, v: IvVehicle): number {
  const boxKg = S.boxKg.get();
  const boxW = itemDef(EVIDENCE_BOX_ITEM)?.weight ?? 5;
  const free = Math.max(0, v.maxWeight - v.trunk.weight());
  // Inhalt + Boxen müssen in den Kofferraum passen (ungünstigster Fall: jede angefangene Box)
  const cap = free - boxW * Math.ceil(free / boxKg);
  if (cap <= 0) return 0;
  let moved = 0;
  let pieces = 0;
  for (const [id, n] of storage.list()) {
    const w = itemDef(id)?.weight ?? 0;
    const fit = w > 0 ? Math.min(n, Math.floor((cap - moved) / w)) : n;
    if (fit <= 0) continue;
    storage.take(id, fit);
    add(pool, id, fit);
    moved += fit * w;
    pieces += fit;
  }
  if (pieces <= 0) return 0;
  const boxes = Math.max(1, Math.ceil(moved / boxKg));
  v.trunk.add(EVIDENCE_BOX_ITEM, boxes);
  boxesOut += boxes;
  return boxes;
}

/** LKW-Ladung → Kammer bis zur Lagergröße. Ergebnis: [eingelagert, im LKW geblieben] */
export function fillStorage(storage: ItemBag, maxWeight: number, v: IvVehicle): [number, number] {
  let stored = 0;
  let left = 0;
  for (const [id, n] of v.trunk.list()) {
    const w = itemDef(id)?.weight ?? 0;
    const fit = w > 0 ? Math.max(0, Math.min(n, Math.floor((maxWeight - storage.weight()) / w))) : n;
    if (fit > 0) {
      v.trunk.take(id, fit);
      storage.add(id, fit);
      stored += fit;
    }
    left += n - fit;
  }
  return [stored, left];
}

/** Boxen im LKW in Humane Labs abgeben: Inhalt → Humane-Labs-Lager. Ergebnis: Anzahl Boxen */
export function deliverBoxes(v: IvVehicle, random: () => number = Math.random): number {
  const n = v.trunk.amount(EVIDENCE_BOX_ITEM);
  for (let i = 0; i < n; i++) for (const [id, a] of takeBoxShare(random)) add(humane, id, a);
  if (n > 0) v.trunk.take(EVIDENCE_BOX_ITEM, n);
  return n;
}

/** Für das Humane-Labs-Szenario: abgegebene Beweismittel einmal abholen */
export function takeHumaneStock(): Map<number, number> {
  const m = new Map(humane);
  humane.clear();
  if (m.size) persist();
  return m;
}

const QUESTIONS: Record<Action, (point: string) => string> = {
  empty: (pt) => `${POINT_NAMES[pt]} leeren und die Beweismittel in Boxen auf den LKW laden (so viel in den Kofferraum passt)?`,
  fill: (pt) => `Die Ladung des LKW in die ${POINT_NAMES[pt]} einlagern?`,
  deliver: () => 'Alle Beweismittelboxen im Humane-Labs-Lager abgeben?',
};

export function pressEEvidence(p: IvPlayer, c: Character): boolean {
  const point = pointAt(p);
  if (!point) return false;
  const v = stateTruckOf(p);
  if (!v) return false;
  if (!isAgencyOnDuty(c)) {
    notify(p, 'red', TITLE, 'Nur SAPD, FIB und Army im Dienst.');
    return true;
  }
  const action = actionFor(point, v);
  if (!action) {
    if (point === 'humane') notify(p, 'yellow', TITLE, 'Im LKW sind keine Beweismittelboxen.');
    else {
      notify(p, 'yellow', TITLE, 'Im LKW liegen noch Beweismittelboxen – zuerst in Humane Labs abgeben.');
      const h = points.get('humane')!;
      p.triggerEvent('player_setwaypoint', h.x, h.y);
    }
    return true;
  }
  pending.set(c.characterId, { action, vehId: v.id, point });
  expectCallback(p, CONFIRM_EVENT, 60_000);
  p.triggerEvent('hud_show', 'YesNo', JSON.stringify({ title: TITLE, text: QUESTIONS[action](point), function: CONFIRM_EVENT, id: v.id }));
  return true;
}

export function confirmEvidence(p: IvPlayer, c: Character, vehId: number, yes: boolean, random: () => number = Math.random): void {
  const req = pending.get(c.characterId);
  pending.delete(c.characterId);
  if (!yes || !req || req.vehId !== vehId) return;
  const v = stateTruckOf(p);
  if (!v || v.id !== vehId || !isAgencyOnDuty(c) || pointAt(p) !== req.point || actionFor(req.point, v) !== req.action) {
    notify(p, 'red', TITLE, 'Abgebrochen – du bist nicht mehr am Punkt oder nicht mehr am Steuer.');
    return;
  }
  if (req.action === 'deliver') {
    const n = deliverBoxes(v, random);
    persist();
    notify(p, 'green', TITLE, `${n} Beweismittelbox(en) im Humane-Labs-Lager abgegeben.`, 12);
    log.info(`${rpLabel(c)} (#${c.characterId}) hat ${n} Beweismittelboxen in Humane Labs abgegeben`);
    return;
  }
  const fid = AGENCIES[req.point]!;
  const f = fractionById(fid);
  const storage = loadedFractionStorage(fid);
  if (!f || !storage) {
    notify(p, 'red', TITLE, 'Die Asservatenkammer ist gerade nicht erreichbar.');
    return;
  }
  if (req.action === 'empty') {
    const boxes = emptyStorage(storage, v);
    if (boxes <= 0) return notify(p, 'yellow', TITLE, 'Die Asservatenkammer ist leer – oder im LKW ist kein Platz.');
    persist();
    const h = points.get('humane')!;
    p.triggerEvent('player_setwaypoint', h.x, h.y);
    notify(p, 'green', TITLE, `${boxes} Beweismittelbox(en) geladen. Bring sie ins Humane-Labs-Lager (Wegpunkt).`, 15);
    log.info(`${rpLabel(c)} (#${c.characterId}) hat ${POINT_NAMES[req.point]} geleert: ${boxes} Boxen in Fahrzeug ${v.id}`);
    return;
  }
  const [stored, left] = fillStorage(storage, f.storageSize, v);
  notify(p, stored > 0 ? 'green' : 'red', TITLE, stored > 0 ? `${stored} Gegenstände eingelagert.${left > 0 ? ` ${left} passen nicht mehr hinein und bleiben im LKW.` : ''}` : 'Die Asservatenkammer ist voll.', 12);
  log.info(`${rpLabel(c)} (#${c.characterId}) hat ${stored} Gegenstände aus Fahrzeug ${v.id} in ${POINT_NAMES[req.point]} eingelagert (Rest ${left})`);
}

/* ---------- Beweismittelbox aufbrechen (Item 731 benutzen, Brechstange 77) ---------- */

export function useEvidenceBox(p: IvPlayer, c: Character, random: () => number = Math.random): void {
  if (isAgencyOnDuty(c)) {
    notify(p, 'yellow', 'Beweismittelbox', 'Bring die Box ins Humane-Labs-Lager.');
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

/* ---------- Verwaltung ---------- */

const fmt = (m: Map<number, number>) => [...m].map(([id, n]) => `${n}× ${itemDef(id)?.name ?? id}`).join(', ') || 'leer';
/** Für /settings: Punkte mit Name und Position */
export const evidencePoints = (): { key: string; name: string; pos: Vec3 }[] => [...points].map(([key, pos]) => ({ key, name: POINT_NAMES[key] ?? key, pos }));
export const evidenceSummary = (): string => `Unterwegs (${boxesOut} Boxen): ${fmt(pool)} · Humane Labs: ${fmt(humane)}`;

export function registerEvidenceTransport(): void {
  onPressE('evidenceTransport', (p, c) => pressEEvidence(p, c));
  registerItemUse(EVIDENCE_BOX_ITEM, (p, c) => useEvidenceBox(p, c));
  registerSzenarioBonus(SZ_HUMANLABS, takeHumaneStock);
  // SETTOOLS 15.12.2026: /asservatenadmin in /settings → Absturz
  defineSettingTool({
    key: 'evidence.points',
    category: CATEGORY,
    label: 'Asservaten: LKW-Punkte und Humane Labs',
    hint: 'Punkt = deine aktuelle Position (Dimension 0). Kammer = Fraktionslager der Behörde.',
    info: () => evidenceSummary(),
    rows: () =>
      evidencePoints().map((e) => ({
        label: `${e.name} (${Math.round(e.pos.x)} / ${Math.round(e.pos.y)})`,
        actions: [{ id: `set:${e.key}`, label: 'An meine Position setzen', command: `/asservatenadmin punkt ${e.key}`, confirm: `${e.name} an deine Position verschieben?` }],
      })),
  });
  onClient(
    CONFIRM_EVENT,
    [arg.int(), arg.int()] as const,
    (p, vehId, state) => {
      const c = characterOf(p);
      if (c) confirmEvidence(p, c, vehId, state === 1);
    },
    { requireExpectation: true },
  );

  command('/asservatenadmin', async ({ p, c, check }) => {
    if (!can(p, R.manage)) return;
    const say = (ok: boolean, t: string) => notify(p, ok ? 'green' : 'red', TITLE, t, 15);
    const [, area = '', key = ''] = check;
    try {
      if (area === 'punkt' && points.has(key)) {
        if (p.dimension !== 0) return say(false, 'Nur in Dimension 0.');
        const pos = p.position;
        await db().execute('REPLACE INTO `evidence_point` (`key`, `x`, `y`, `z`) VALUES (?, ?, ?, ?)', [key, pos.x, pos.y, pos.z]);
        points.set(key, pos);
        logAdmin(p, 'Asservaten', `${rpLabel(c)} hat „${POINT_NAMES[key]}“ an ${Math.round(pos.x)}/${Math.round(pos.y)} gesetzt`);
        return say(true, `${POINT_NAMES[key]} an deine Position gesetzt.`);
      }
      if (area === 'list') return say(true, evidencePoints().map((e) => `${e.key}: ${e.name} (${Math.round(e.pos.x)}/${Math.round(e.pos.y)})`).join(' · '));
      if (area === 'bestand') return say(true, evidenceSummary());
      say(false, '/asservatenadmin punkt <sapd|fib|army|humane> | list | bestand');
    } catch (e) {
      log.error('/asservatenadmin', e);
      say(false, 'Speichern fehlgeschlagen.');
    }
  });
}

/** Für Tests */
export function resetEvidence(): void {
  pool.clear();
  humane.clear();
  boxesOut = 0;
  pending.clear();
  points.clear();
  for (const [k, x, y, z] of EVIDENCE_POINTS) points.set(k, { x, y, z });
}
export const evidenceState = () => ({ pool, humane, boxesOut: () => boxesOut });
export const setEvidenceForTests = (items: [number, number][], boxes: number) => {
  pool.clear();
  for (const [i, n] of items) pool.set(i, n);
  boxesOut = boxes;
};
