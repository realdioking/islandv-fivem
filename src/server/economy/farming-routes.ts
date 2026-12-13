import { characters, type Character } from '../character/character';
import { itemDef } from '../inventory/catalog';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { Vec3 } from '../core/player';
import { every } from '../core/timers';
import { addBlip, removeWorldItem } from '../core/world-entities';
import { distance3 as dist } from '../../shared/math';
import { STATE_FRACTIONS } from '../../shared/fractions';
import type { Field, Processor, Seller } from './farming-types';

/**
 * Phase 3 – Farming-Welt (Betreiberwünsche 12.12.2026, ROADMAP „Wirtschaft“):
 * - Legale Routen = Ketten Feld → (Verarbeiter →) Käufer (farming_sell). Feldpunkte werden gebündelt (ein Blip je
 *   Gruppe statt je Punkt). Jede Route bekommt die Blipfarbe ihres Produkts (FARM_PRODUCTS: Orangen orange, Wein
 *   dunkelrot …), alle Farming-Blips in der Blip-Kategorie „farming“.
 * - Illegales (Felder ILLEGAL_FIELD_ITEMS, Verarbeiter/Händler von ILLEGAL_GOODS, Gang-Verarbeiter fractionID 2)
 *   bekommt nie einen Blip – auch nicht auf dem Testserver.
 * - Feld-Gegenwart (tickFieldPresence): wer ein Feld betritt, bekommt einmal je Betreten einen Hinweis – legal
 *   „Du siehst Orangen, die man sammeln kann.“, illegal „Du merkst hier etwas komisches.“ (nicht für Beamte im
 *   Dienst: SAPD, FIB, DOJ, Army). Betreten/Verlassen wird an farming.ts gemeldet (Punkt-zu-Punkt-Farming).
 *   Hinweis: item_list hat kein Illegal-Kennzeichen, deshalb die festen Listen.
 */
const log = createLogger('farming-routes');

/** Illegale Feld-Rohstoffe (Kokablätter, Ephedra) */
export const ILLEGAL_FIELD_ITEMS: ReadonlySet<number> = new Set([59, 207]);
/** Illegale Waren: Weed (nass/trocken), Kokablätter/-paste, Ephedra/Ephedrin/Speed */
export const ILLEGAL_GOODS: ReadonlySet<number> = new Set([8, 9, 59, 60, 207, 208, 209]);
/** farming_processor.fractionID 2 = nur Gangs (Bestand-Kommentar „2 = bad“) */
const GANG_PROCESSOR = 2;
export const ILLEGAL_NOTIFY_TEXT = 'Du merkst hier etwas komisches.';
/** Feldpunkte gleichen Items in diesem Abstand bilden eine Gruppe (ein Blip, ein Feld) */
export const CLUSTER_RANGE = 150;
/** Rand um die Feldpunkte: betreten ab Radius + ENTER_MARGIN, verlassen erst ab Radius + LEAVE_MARGIN (kein Flackern) */
export const ENTER_MARGIN = 10;
export const LEAVE_MARGIN = 20;
const PRESENCE_TICK_MS = 1000;
/** Blip-Symbole (Betreiberwunsch 12.12.2026): Feld 801, Verarbeiter 365, Verkäufer 478 */
export const BLIP_FIELD = 801;
export const BLIP_PROCESSOR = 365;
export const BLIP_SELLER = 478;
/** Feld-Blips, die näher als dieser Abstand beieinander liegen (auch verschiedene Felder), werden zu einem Blip */
export const BLIP_MERGE_RANGE = 100;

/**
 * Produkt → GTA-Blipfarbe (Betreiberwunsch 12.12.2026: „jeder Job seine eigene, passende Farbe“) und Anzeigename
 * für den Feld-Hinweis. Rohstoff und Produkte einer Kette haben dieselbe Farbe. Farb-IDs nach der GTA-Blipfarbliste.
 */
interface FarmProduct {
  color: number;
  /** Mehrzahl/Stoffname für „Du siehst …“ */
  label?: string;
  /** Relativpronomen zum Label (die/den/das) */
  rel?: 'die' | 'den' | 'das';
}
const C = {
  DARK_RED: 76,
  ORANGE: 17,
  BROWN: 56,
  SILVER: 55,
  GOLD: 46,
  BEIGE: 36,
  DARK_GRAY: 40,
  LIGHT_GRAY: 39,
  YELLOW: 5,
  LIGHT_BROWN: 10,
} as const;
export const FARM_PRODUCTS: ReadonlyMap<number, FarmProduct> = new Map<number, FarmProduct>([
  [41, { color: C.DARK_RED, label: 'Weintrauben', rel: 'die' }], // Weintraube
  [42, { color: C.DARK_RED }], // Wein
  [43, { color: C.ORANGE, label: 'Orangen', rel: 'die' }], // Orange
  [44, { color: C.ORANGE }], // Orangensaft
  [104, { color: C.BROWN, label: 'Dreck', rel: 'den' }], // Dreck
  [45, { color: C.SILVER, label: 'Eisen-Nuggets', rel: 'die' }], // Eisen Nugget
  [29, { color: C.SILVER }], // Eisen
  [28, { color: C.SILVER }], // Stahl
  [204, { color: C.GOLD }], // Golderz
  [71, { color: C.GOLD }], // Goldbarren
  [233, { color: C.GOLD }], // Schmuck
  [50, { color: C.BEIGE, label: 'Sand', rel: 'den' }], // Sand
  [31, { color: C.BEIGE }], // Glas
  [51, { color: C.DARK_GRAY, label: 'Holzkohlepulver', rel: 'das' }], // Holzkohlepulver
  [40, { color: C.DARK_GRAY }], // Schwarzpulver
  [52, { color: C.DARK_GRAY, label: 'Öl', rel: 'das' }], // Öl
  [30, { color: C.DARK_GRAY }], // Plastik
  [54, { color: C.YELLOW, label: 'Aramidfasern', rel: 'die' }], // Aramid
  [55, { color: C.YELLOW }], // Kevlar
  [10, { color: C.YELLOW }], // Weste
  [223, { color: C.LIGHT_GRAY, label: 'Steine', rel: 'die' }], // Stein
  [224, { color: C.LIGHT_GRAY }], // Zement
  [221, { color: C.LIGHT_BROWN, label: 'Holz', rel: 'das' }], // Holz
  [222, { color: C.LIGHT_BROWN }], // Planken
]);
/** Farbe für Produkte ohne Eintrag in FARM_PRODUCTS (Weiß) */
export const FALLBACK_COLOR = 0;

/** Blipfarbe: erstes Item der Liste mit Eintrag (Rohstoff vor Produkt), sonst FALLBACK_COLOR */
export function productColor(itemIds: readonly number[]): number {
  for (const id of itemIds) {
    const p = FARM_PRODUCTS.get(id);
    if (p) return p.color;
  }
  return FALLBACK_COLOR;
}

/** Hinweistext beim Betreten eines legalen Feldes */
export function legalFieldText(itemId: number, fallbackName: string): string {
  const p = FARM_PRODUCTS.get(itemId);
  if (p?.label && p.rel) return `Du siehst ${p.label}, ${p.rel} man sammeln kann.`;
  return `Hier kannst du ${itemDef(itemId)?.name ?? fallbackName} sammeln.`;
}

export const isIllegalProcessor = (pr: Processor): boolean => ILLEGAL_GOODS.has(pr.itemId) || ILLEGAL_GOODS.has(pr.outItem) || pr.fractionId === GANG_PROCESSOR;
export const isIllegalSeller = (se: Seller): boolean => ILLEGAL_GOODS.has(se.itemId);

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
  /** Feld eines illegalen Rohstoffs (kein Blip, eigener Hinweis) */
  illegal: boolean;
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
    else out.push({ itemId: f.itemId, name: f.name, center: f.pos, radius: 0, fields: [f], illegal: ILLEGAL_FIELD_ITEMS.has(f.itemId) });
  }
  for (const c of out) {
    const k = c.fields.length;
    c.center = { x: c.fields.reduce((a, f) => a + f.pos.x, 0) / k, y: c.fields.reduce((a, f) => a + f.pos.y, 0) / k, z: c.fields.reduce((a, f) => a + f.pos.z, 0) / k };
    c.radius = Math.max(...c.fields.map((f) => dist(c.center, f.pos) + f.distance));
  }
  return out;
}

/** Legale Routen: Käufer ← Feld direkt oder Käufer ← Verarbeiter ← Feld; Farbe = Produktfarbe der Kette */
export function legalRoutes(fields: Field[], processors: Processor[], sellers: Seller[]): FarmRoute[] {
  const clusters = clusterFields(fields.filter((f) => !ILLEGAL_FIELD_ITEMS.has(f.itemId)));
  const routes: FarmRoute[] = [];
  for (const seller of sellers) {
    if (isIllegalSeller(seller)) continue;
    const procs = processors.filter((p) => p.outItem === seller.itemId && !isIllegalProcessor(p));
    const inputs = new Set([seller.itemId, ...procs.map((p) => p.itemId)]);
    const cl = clusters.filter((c) => inputs.has(c.itemId));
    if (!cl.length) continue;
    const color = productColor([...cl.map((c) => c.itemId), ...procs.map((p) => p.outItem), seller.itemId]);
    routes.push({ color, seller, processors: procs, clusters: cl });
  }
  return routes;
}

/* ---------- Feld-Gegenwart ---------- */

export interface FieldPresenceListener {
  enter(c: Character, area: FieldCluster): void;
  leave(c: Character, area: FieldCluster): void;
}
let areas: FieldCluster[] = [];
/** Account → Feld, in dem der Spieler gerade steht */
const inside = new Map<number, FieldCluster>();
const listeners: FieldPresenceListener[] = [];

/** farming.ts meldet sich hier für Betreten/Verlassen an (Punkt-zu-Punkt-Farming) */
export function onFieldPresence(l: FieldPresenceListener): void {
  listeners.push(l);
}
/** Feld, in dem der Charakter laut letzter Prüfung steht */
export const currentFieldArea = (c: Character): FieldCluster | undefined => inside.get(c.accountId);

/** Felder (alle, legal und illegal) für die Gegenwartsprüfung setzen – ohne Blips */
export function setFieldAreas(fields: Field[]): void {
  for (const [accountId, area] of [...inside]) {
    inside.delete(accountId);
    const c = characters.get(accountId);
    if (c) for (const l of listeners) l.leave(c, area);
  }
  areas = clusterFields(fields);
}

const within = (pos: Vec3, a: FieldCluster, margin: number) => dist(pos, a.center) <= a.radius + margin && a.fields.some((f) => dist(pos, f.pos) <= f.distance + margin);

/** Blips der legalen Routen. testServer: zusätzlich legale Punkte ohne Route (Bestand zeigte dort alle Punkte) – nie Illegales */
/** Von setupFarmingWorld gesetzte Blips (13.12.2026: zum Neuaufbau nach Bau-Befehlen ohne Neustart) */
const farmingBlips: number[] = [];
const farmingBlip = (...a: Parameters<typeof addBlip>): void => {
  farmingBlips.push(addBlip(...a));
};
/** Alle Farming-Blips entfernen (vor einem erneuten setupFarmingWorld) */
export function clearFarmingBlips(): void {
  for (const id of farmingBlips.splice(0)) removeWorldItem(id);
}

export function setupFarmingWorld(fields: Field[], processors: Processor[], sellers: Seller[], testServer = false): void {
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
      farmingBlip(BLIP_PROCESSOR, p.pos, 0.8, r.color, p.name, 255, true, 'farming');
    }
    shown.add(r.seller);
    farmingBlip(BLIP_SELLER, r.seller.pos, 0.8, r.color, r.seller.name, 255, true, 'farming');
  }
  if (testServer) {
    const covered = new Set(routes.flatMap((r) => r.clusters.flatMap((c) => c.fields)));
    const rest = fields.filter((f) => !covered.has(f) && !ILLEGAL_FIELD_ITEMS.has(f.itemId));
    for (const c of clusterFields(rest)) fieldBlips.push({ pos: c.center, name: c.name, color: productColor([c.itemId]) });
    for (const p of processors) if (!shown.has(p) && !isIllegalProcessor(p)) farmingBlip(BLIP_PROCESSOR, p.pos, 0.8, productColor([p.itemId, p.outItem]), p.name, 255, true, 'farming');
    for (const se of sellers) if (!shown.has(se) && !isIllegalSeller(se)) farmingBlip(BLIP_SELLER, se.pos, 0.8, productColor([se.itemId]), se.name, 255, true, 'farming');
  }
  for (const b of mergeFieldBlips(fieldBlips)) farmingBlip(BLIP_FIELD, b.pos, 0.8, b.color, b.name, 255, true, 'farming');
  setFieldAreas(fields);
  log.info(`${routes.length} legale Farming-Routen, ${areas.filter((a) => !a.illegal).length} legale / ${areas.filter((a) => a.illegal).length} illegale Felder`);
}

/** Betreten/Verlassen der Felder (jede Sekunde): Hinweis einmal je Betreten, Meldung an farming.ts */
export function tickFieldPresence(): void {
  const seen = new Set<number>();
  for (const c of characters.values()) {
    if (!c.loaded) continue;
    seen.add(c.accountId);
    const pos = c.player.position;
    const before = inside.get(c.accountId);
    if (before && within(pos, before, LEAVE_MARGIN)) continue;
    const now = areas.find((a) => within(pos, a, ENTER_MARGIN));
    if (before && before !== now) {
      inside.delete(c.accountId);
      for (const l of listeners) l.leave(c, before);
    }
    if (!now) continue;
    inside.set(c.accountId, now);
    if (now.illegal) {
      if (!(c.duty && STATE_FRACTIONS.includes(c.fractionId))) notify(c.player, 'yellow', 'Hmm …', ILLEGAL_NOTIFY_TEXT);
    } else {
      notify(c.player, 'blue', 'Farming', legalFieldText(now.itemId, now.name));
    }
    for (const l of listeners) l.enter(c, now);
  }
  // abgemeldete Charaktere austragen (kein Speicherleck)
  for (const accountId of [...inside.keys()]) if (!seen.has(accountId)) inside.delete(accountId);
}

export function registerFarmingWorld(): void {
  every('farmingFieldPresence', PRESENCE_TICK_MS, tickFieldPresence);
}
