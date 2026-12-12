import { characters } from '../character/character';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { Vec3 } from '../core/player';
import { every } from '../core/timers';
import { addBlip, addMarker } from '../core/world-entities';
import { distance3 as dist } from '../../shared/math';
import { STATE_FRACTIONS } from '../../shared/fractions';
import type { Field, Processor, Seller } from './farming-types';

/**
 * Phase 3 – Farming-Welt (Betreiberwunsch 12.12.2026, ROADMAP „Wirtschaft“):
 * - Sichtbare Punkte: Die Felder sind in der DB schon einzelne Punkte (z. B. 23 Orangenbäume à 5 m). Jeder legale
 *   Punkt bekommt einen Bodenmarker, sichtbar erst in der Nähe (MARKER_DRAW m).
 * - Legale Routen = Ketten Feld → (Verarbeiter →) Käufer (farming_sell). Je Route eine Farbe; Feldpunkte werden
 *   gebündelt (ein Blip je Gruppe statt je Punkt).
 * - Illegale Felder (ILLEGAL_FIELD_ITEMS): keine Marker/Blips; wer hineinläuft, bekommt einmal je Betreten
 *   „Du merkst hier etwas komisches.“ – Beamte im Dienst (SAPD, FIB, DOJ, Army) nicht.
 *   Hinweis: item_list hat kein Illegal-Kennzeichen, deshalb die feste Liste (Kokablätter, Ephedra).
 */
const log = createLogger('farming-routes');

export const ILLEGAL_FIELD_ITEMS: ReadonlySet<number> = new Set([59, 207]);
export const ILLEGAL_NOTIFY_TEXT = 'Du merkst hier etwas komisches.';
/** Feldpunkte gleichen Items in diesem Abstand bilden eine Gruppe (ein Blip) */
export const CLUSTER_RANGE = 150;
/** Zusätzlicher Rand um illegale Feldpunkte für den Hinweis */
const NOTIFY_MARGIN = 10;
const MARKER_DRAW = 30;
const NOTIFY_TICK_MS = 2000;
/** GTA-Blipfarben je Route (Reihenfolge = Reihenfolge der Käufer) */
const ROUTE_COLORS = [27, 17, 25, 3, 46, 8, 38, 5];
/** Blip-Symbole (Betreiberwunsch 12.12.2026): Feld 801, Verarbeiter 365, Verkäufer 478 */
export const BLIP_FIELD = 801;
export const BLIP_PROCESSOR = 365;
export const BLIP_SELLER = 478;
/** Feld-Blips, die näher als dieser Abstand beieinander liegen (auch verschiedene Felder), werden zu einem Blip */
export const BLIP_MERGE_RANGE = 100;
/** Farbe für Testserver-Blips von Punkten ohne legale Route (illegal, ohne Käufer) */
const TEST_COLOR = 44;

interface FieldBlip {
  pos: Vec3;
  names: string[];
  color: number;
  count: number;
  /** alle Einzelpunkte – der Abstand zählt zu jedem Punkt, nicht nur zur Mitte */
  points: Vec3[];
}
/** Feld-Blips zusammenfassen: alles im Abstand BLIP_MERGE_RANGE (verkettet) wird ein Blip in der Mitte */
export function mergeFieldBlips(list: { pos: Vec3; name: string; color: number }[]): { pos: Vec3; name: string; color: number }[] {
  const groups: FieldBlip[] = [];
  for (const b of list) {
    const hits = groups.filter((g) => g.points.some((p) => dist(p, b.pos) <= BLIP_MERGE_RANGE));
    const into: FieldBlip = hits[0] ?? { pos: b.pos, names: [], color: b.color, count: 0, points: [] };
    if (!hits.length) groups.push(into);
    // weitere getroffene Gruppen einschmelzen (Kette)
    for (const h of hits.slice(1)) {
      into.pos = weighted(into.pos, into.count, h.pos, h.count);
      into.count += h.count;
      into.points.push(...h.points);
      for (const n of h.names) if (!into.names.includes(n)) into.names.push(n);
      groups.splice(groups.indexOf(h), 1);
    }
    into.pos = weighted(into.pos, into.count, b.pos, 1);
    into.count += 1;
    into.points.push(b.pos);
    if (!into.names.includes(b.name)) into.names.push(b.name);
  }
  return groups.map((g) => ({ pos: g.pos, name: g.names.join(' / '), color: g.color }));
}
function weighted(a: Vec3, na: number, b: Vec3, nb: number): Vec3 {
  const t = na + nb;
  return t === 0 ? b : { x: (a.x * na + b.x * nb) / t, y: (a.y * na + b.y * nb) / t, z: (a.z * na + b.z * nb) / t };
}

export interface FieldCluster {
  itemId: number;
  name: string;
  center: Vec3;
  /** größte Entfernung eines Punktes (inkl. Radius) vom Mittelpunkt */
  radius: number;
  fields: Field[];
}
export interface FarmRoute {
  color: number;
  seller: Seller;
  processors: Processor[];
  clusters: FieldCluster[];
}

export function clusterFields(fields: Field[]): FieldCluster[] {
  const out: FieldCluster[] = [];
  for (const f of fields) {
    const c = out.find((x) => x.itemId === f.itemId && x.fields.some((o) => dist(o.pos, f.pos) <= CLUSTER_RANGE));
    if (c) c.fields.push(f);
    else out.push({ itemId: f.itemId, name: f.name, center: f.pos, radius: 0, fields: [f] });
  }
  for (const c of out) {
    const k = c.fields.length;
    c.center = { x: c.fields.reduce((a, f) => a + f.pos.x, 0) / k, y: c.fields.reduce((a, f) => a + f.pos.y, 0) / k, z: c.fields.reduce((a, f) => a + f.pos.z, 0) / k };
    c.radius = Math.max(...c.fields.map((f) => dist(c.center, f.pos) + f.distance));
  }
  return out;
}

/** Legale Routen: Käufer ← Feld direkt oder Käufer ← Verarbeiter ← Feld */
export function legalRoutes(fields: Field[], processors: Processor[], sellers: Seller[]): FarmRoute[] {
  const clusters = clusterFields(fields.filter((f) => !ILLEGAL_FIELD_ITEMS.has(f.itemId)));
  const routes: FarmRoute[] = [];
  let colors = 0;
  for (const seller of sellers) {
    const procs = processors.filter((p) => p.outItem === seller.itemId);
    const inputs = new Set([seller.itemId, ...procs.map((p) => p.itemId)]);
    const cl = clusters.filter((c) => inputs.has(c.itemId));
    if (!cl.length) continue;
    // gleiche Kette mit zweitem Käufer (z. B. Dreck links/rechts): gleiche Farbe, nur Käufer ergänzen
    const same = routes.find((r) => r.clusters.length === cl.length && r.clusters.every((c, i) => c === cl[i]));
    const color = same ? same.color : ROUTE_COLORS[colors++ % ROUTE_COLORS.length]!;
    routes.push({ color, seller, processors: procs, clusters: cl });
  }
  return routes;
}

let illegal: FieldCluster[] = [];
/** Account → Index der illegalen Gruppe, in der der Spieler gerade steht */
const insideIllegal = new Map<number, number>();

/** testServer: zusätzlich Blips für Punkte ohne legale Route (Bestand zeigte auf dem Testserver alle Punkte) */
export function setupFarmingWorld(fields: Field[], processors: Processor[], sellers: Seller[], testServer = false): void {
  for (const f of fields) {
    if (ILLEGAL_FIELD_ITEMS.has(f.itemId)) continue;
    addMarker(25, { x: f.pos.x, y: f.pos.y, z: f.pos.z - 0.95 }, Math.min(Math.max(f.distance, 1.5), 4), { r: 90, g: 200, b: 120, a: 110 }, MARKER_DRAW);
  }
  const routes = legalRoutes(fields, processors, sellers);
  const shown = new Set<unknown>();
  const fieldBlips: { pos: Vec3; name: string; color: number }[] = [];
  for (const r of routes) {
    for (const c of r.clusters) {
      if (shown.has(c)) continue;
      shown.add(c);
      fieldBlips.push({ pos: c.center, name: c.name, color: r.color });
    }
    for (const p of r.processors) {
      if (shown.has(p)) continue;
      shown.add(p);
      addBlip(BLIP_PROCESSOR, p.pos, 0.8, r.color, p.name, 255, true);
    }
    shown.add(r.seller);
    addBlip(BLIP_SELLER, r.seller.pos, 0.8, r.color, r.seller.name, 255, true);
  }
  if (testServer) {
    const covered = new Set(routes.flatMap((r) => r.clusters.flatMap((c) => c.fields)));
    for (const c of clusterFields(fields.filter((f) => !covered.has(f)))) fieldBlips.push({ pos: c.center, name: c.name, color: TEST_COLOR });
    for (const p of processors) if (!shown.has(p)) addBlip(BLIP_PROCESSOR, p.pos, 0.8, TEST_COLOR, p.name, 255, true);
    for (const se of sellers) if (!shown.has(se)) addBlip(BLIP_SELLER, se.pos, 0.8, TEST_COLOR, se.name, 255, true);
  }
  for (const b of mergeFieldBlips(fieldBlips)) addBlip(BLIP_FIELD, b.pos, 0.8, b.color, b.name, 255, true);
  illegal = clusterFields(fields.filter((f) => ILLEGAL_FIELD_ITEMS.has(f.itemId)));
  insideIllegal.clear();
  log.info(`${routes.length} legale Farming-Routen, ${illegal.length} illegale Feldgruppen`);
}

/** Hinweis beim Betreten eines illegalen Feldes (einmal je Betreten) */
export function tickIllegalFields(): void {
  for (const c of characters.values()) {
    if (!c.loaded) continue;
    const onDuty = c.duty && STATE_FRACTIONS.includes(c.fractionId);
    const pos = c.player.position;
    const idx = illegal.findIndex((g) => dist(pos, g.center) <= g.radius + NOTIFY_MARGIN && g.fields.some((f) => dist(pos, f.pos) <= f.distance + NOTIFY_MARGIN));
    const before = insideIllegal.get(c.accountId);
    if (idx === -1) {
      insideIllegal.delete(c.accountId);
      continue;
    }
    if (before === idx) continue;
    insideIllegal.set(c.accountId, idx);
    if (!onDuty) notify(c.player, 'yellow', 'Hmm …', ILLEGAL_NOTIFY_TEXT);
  }
}

export function registerFarmingWorld(): void {
  every('farmingIllegalNotify', NOTIFY_TICK_MS, tickIllegalFields);
}
