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
const BLIP_FIELD = 1;
const BLIP_PROCESSOR = 365;
const BLIP_SELLER = 108;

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

export function setupFarmingWorld(fields: Field[], processors: Processor[], sellers: Seller[]): void {
  for (const f of fields) {
    if (ILLEGAL_FIELD_ITEMS.has(f.itemId)) continue;
    addMarker(25, { x: f.pos.x, y: f.pos.y, z: f.pos.z - 0.95 }, Math.min(Math.max(f.distance, 1.5), 4), { r: 90, g: 200, b: 120, a: 110 }, MARKER_DRAW);
  }
  const routes = legalRoutes(fields, processors, sellers);
  const shown = new Set<unknown>();
  for (const r of routes) {
    for (const c of r.clusters) {
      if (shown.has(c)) continue;
      shown.add(c);
      addBlip(BLIP_FIELD, c.center, 0.8, r.color, c.name, 255, true);
    }
    for (const p of r.processors) {
      if (shown.has(p)) continue;
      shown.add(p);
      addBlip(BLIP_PROCESSOR, p.pos, 0.8, r.color, p.name, 255, true);
    }
    addBlip(BLIP_SELLER, r.seller.pos, 0.8, r.color, r.seller.name, 255, true);
  }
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
