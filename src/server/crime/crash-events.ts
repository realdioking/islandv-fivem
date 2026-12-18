import { logAdmin } from '../admin/log';
import type { Character } from '../character/character';
import { rpLabel } from '../character/lookup';
import { command, joinFrom, tryInt } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { untrackEntity } from '../core/entity-registry';
import { createLogger } from '../core/logger';
import { announceAll, notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting, setSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { defineSettingTool } from '../admin/settings-tools';
import { createWorldObject } from '../core/world-entities';
import { CROWBAR_ITEM, TORCH_ITEM } from '../fraction/szenario';
import { itemDef } from '../inventory/catalog';
import { registerLootSource } from '../inventory/loot-sources';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { interceptItemUse, registerItemUse } from '../inventory/use/registry';
import { openInventory } from '../inventory/index';
import { isBadFraction, STATE_FRACTIONS } from '../../shared/fractions';

/**
 * CRASH (Betreiberauftrag 15.12.2026, docs/specs/CRASH-absturz-asservaten.md) – eigenes System, angelehnt an die Idee
 * „Militärflugzeug-Absturz“ (MAZ) und einen Helikopterabsturz für Zivilisten.
 *
 * - Primetime (Standard 18–23 Uhr Serverzeit): je Tag mindestens crash.mazMin (1) MAZ und crash.heliMin (2)
 *   Heli-Abstürze, zufällig bis …Max. Zeitpunkte werden beim Eintritt in die Primetime zufällig verteilt.
 * - Ort: zufälliger aktiver Eintrag aus `crash_site` (Art passend), möglichst nicht zweimal am selben Tag.
 *   Das Wrack ist ein Server-Objekt mit State-Bag `ivCrash`; der Besitzer-Client setzt es auf den Boden
 *   (client/modules/crash-wrecks.ts). Abstände prüft der Server deshalb in der Ebene (2D).
 * - MAZ: Wrack + Transportkiste. Staat im Dienst oder Badfrak schweißt die Kiste mit dem Schweißbrenner (66) auf →
 *   im Beute-Bereich des Inventars liegen zufällig crash.mazCrates… Militärkisten (730). Badfraks brechen eine
 *   Militärkiste mit der Brechstange (77) auf und bekommen Militärware; der Staat lagert sie in der Asservatenkammer.
 * - Heli: jeder schweißt das Wrack auf → zufällig crash.heliGuns… Langwaffen (illegal) im Beute-Bereich.
 * - Meldung (Betreiber 15.12.2026): Announce an alle Spieler, nur „abgestürzt“ – ohne Ort oder Gebiet.
 * - Ende: Wrack verschwindet nach crash.lifetimeMinutes oder 2 min nach dem Ausräumen.
 *
 * Sicherheit: Position, Fraktion, Dienst, Items, Dauer und Beute bestimmt und prüft nur der Server; der Client meldet
 * nur „Item benutzt“. Beute wird je Wrack einmal gewürfelt, Herausnehmen über die normalen Inventarprüfungen.
 */
const log = createLogger('crash');
const CATEGORY = 'Absturz';
const int = (key: string, label: string, def: number, min: number, max: number, hint?: string) =>
  defineSetting({ key: `crash.${key}`, label, category: CATEGORY, type: 'int', default: def, min, max, ...(hint ? { hint } : {}) });
export const S = {
  enabled: defineSetting({ key: 'crash.enabled', label: 'Abstürze in der Primetime automatisch auslösen', category: CATEGORY, type: 'bool', default: true, hint: 'Manuell auslösen geht immer (Buttons oben)' }),
  primeFrom: int('primeFromHour', 'Primetime ab Stunde', 18, 0, 23, 'Serverzeit'),
  primeTo: int('primeToHour', 'Primetime bis Stunde', 23, 1, 24, 'Serverzeit, exklusiv'),
  mazMin: int('mazMin', 'MAZ (Militärflugzeug) je Primetime: mindestens', 1, 0, 10),
  // 16.12.2026 (Betreiber): je Primetime nur einmal MAZ und einmal Heli (vorher 1–2 bzw. 2–3)
  mazMax: int('mazMax', 'MAZ (Militärflugzeug) je Primetime: höchstens', 1, 0, 10),
  heliMin: int('heliMin', 'Heli-Absturz je Primetime: mindestens', 1, 0, 10),
  heliMax: int('heliMax', 'Heli-Absturz je Primetime: höchstens', 1, 0, 10),
  heliModel: defineSetting({
    key: 'crash.heliModel',
    label: 'Heli-Absturz: Wrack-Modell',
    category: CATEGORY,
    type: 'choice',
    default: 'apa_mp_apa_crashed_usaf_01a',
    choices: [
      ['apa_mp_apa_crashed_usaf_01a', 'Großes Militärflugzeug-Wrack (wie MAZ, ohne Kiste)'],
      ['prop_wrecked_buzzard', 'Militärhelikopter-Wrack (Buzzard)'],
      ['prop_crashed_heli', 'Kleines Heli-Wrack (bis 16.12.2026)'],
    ],
    hint: 'Gilt für den nächsten Absturz; testen mit /absturzadmin start heli',
  }),
  // MAZPOS 18.12.2026 (Betreiber mit Bild: „das kann bisschen noch tiefer so das die reifen vorne boden berühren, die
  // kiste soll zwischen der lücke spawnen also zwischen beiden flugzeug teilen“): Einsinktiefe und Kistenlage einstellbar,
  // Kistenlage ingame per /absturzadmin kiste an der eigenen Position festlegen
  mazSink: int('mazSinkCm', 'MAZ: Wrack tiefer in den Boden setzen (cm)', 200, 0, 1500, 'Gilt für den nächsten Absturz; 0 = Unterkante genau auf dem Boden'),
  mazCrateX: int('mazCrateX', 'MAZ: Kiste – Lage längs zum Wrack (m)', 0, -160, 160, 'Am einfachsten ingame: in die Lücke stellen und /absturzadmin kiste'),
  mazCrateY: int('mazCrateY', 'MAZ: Kiste – Lage quer zum Wrack (m)', 0, -60, 60, 'Am einfachsten ingame: in die Lücke stellen und /absturzadmin kiste'),
  minGap: int('minGapMinutes', 'Mindestabstand zwischen zwei Abstürzen (Minuten)', 25, 0, 180, 'Gilt, soweit die restliche Primetime reicht; gleiche Art liegt nie direkt hintereinander, wenn es sich vermeiden lässt'),
  mazGap: int('mazGapMinutes', 'Mindestabstand zwischen zwei MAZ-Abstürzen (Minuten)', 120, 0, 600, 'Passt er nicht mehr in die restliche Primetime, entfällt der überzählige Absturz'),
  heliGap: int('heliGapMinutes', 'Mindestabstand zwischen zwei Heli-Abstürzen (Minuten)', 90, 0, 600, 'Passt er nicht mehr in die restliche Primetime, entfällt der überzählige Absturz'),
  lifetimeMin: int('lifetimeMinutes', 'Wrack verschwindet nach (Minuten)', 60, 5, 600),
  torchSec: int('torchSeconds', 'Aufschweißen dauert (Sekunden)', 60, 5, 600),
  torchConsume: int('torchConsumePercent', 'Schweißbrenner wird verbraucht (%)', 50, 0, 100),
  mazCratesMin: int('mazCratesMin', 'MAZ: Militärkisten mindestens', 2, 1, 50),
  mazCratesMax: int('mazCratesMax', 'MAZ: Militärkisten höchstens', 6, 1, 50),
  heliGunsMin: int('heliGunsMin', 'Heli: Langwaffen mindestens', 1, 1, 50),
  heliGunsMax: int('heliGunsMax', 'Heli: Langwaffen höchstens', 4, 1, 50),
  crowbarSec: int('crowbarSeconds', 'Militärkiste aufbrechen dauert (Sekunden)', 20, 3, 600),
  crateLootMin: int('crateLootMin', 'Militärkiste: Beuteteile mindestens', 1, 1, 10),
  crateLootMax: int('crateLootMax', 'Militärkiste: Beuteteile höchstens', 3, 1, 10),
};
const R = defineRights('Absturz', {
  manage: { key: 'crash.manage', label: '/absturzadmin – Absturzorte verwalten, Absturz auslösen', minRank: 6 },
});

export const MILITARY_CRATE_ITEM = 730;
export type CrashKind = 'maz' | 'heli';
/** [Item, Menge min, Menge max, Gewicht] – Militärware aus einer Militärkiste */
export const MILITARY_LOOT: readonly (readonly [number, number, number, number])[] = [
  [260, 1, 1, 18], // Carbine Rifle
  [261, 1, 1, 5], // Carbine Rifle MK2
  [11, 1, 1, 12], // Assault Rifle
  [33, 1, 1, 7], // Advanced Rifle
  [34, 1, 1, 10], // Combat PDW
  [268, 2, 5, 22], // Carbine-Munition
  [17, 2, 5, 18], // Assault-Rifle-Munition
  [38, 2, 5, 14], // PDW-Munition
  [10, 1, 2, 20], // Weste
];
/** [Item, Gewicht] – Langwaffen aus dem Heli-Wrack */
export const HELI_GUNS: readonly (readonly [number, number])[] = [
  [32, 10], // Pumpshotgun
  [258, 10], // Compact Rifle
  [271, 10], // SMG
  [11, 8], // Assault Rifle
  [35, 6], // Gusenberg
  [259, 6], // Bullpup Rifle
  [195, 2], // Sniper
];
/** kleines Air-Force-Jet-Wrack (bis 18.12.2026 MAZ-Standard, als Heli-Wrack wählbar) */
const JET_WRECK = 'apa_mp_apa_crashed_usaf_01a';
/**
 * MAZWRECK 18.12.2026 – Verlauf: Betreiber wollte ein Wrack in Cargoplane-/Titan-Größe; cs2_06c_cargoplane_iplgroup
 * erschien nicht (nur Kartenteil, Archetyp in einer _strm-ytyp). Entscheidung Betreiber: „stell es komplett auf
 * xs_combined2_dystplane_10“ – abgestürztes viermotoriges Frachtflugzeug aus der Arena (mpchristmas2018, Prop-ytyp
 * xs_prop_int_arena_combined_02), ca. 261 × 93 × 38 m. Achtung: Modellursprung liegt 41,6 m UNTER dem Rumpf
 * (Umriss z 41,57…79,46) – der Client setzt es deshalb mit dem Modellumriss auf den Boden (crash-wrecks.ts).
 */
export const MAZ_MODEL = 'xs_combined2_dystplane_10';
const CRATE_MODEL = 'prop_mil_crate_01';
/**
 * Lage der Kiste relativ zum Wrack (Modellkoordinaten x/y, Meter). Kleines Jet-Wrack: 9 m neben dem Rumpf.
 * Arena-Frachtflugzeug (MAZPOS 18.12.2026): in der Lücke zwischen den beiden Rumpfteilen – Lage aus /settings
 * (mazCrateX/Y), ingame mit /absturzadmin kiste festgelegt.
 */
function crateLocal(model: string): readonly [number, number] {
  return model === MAZ_MODEL ? [S.mazCrateX.get(), S.mazCrateY.get()] : [9, 0];
}
/** Kistenposition in Weltkoordinaten (Drehung um z mit dem Wrack-Heading in Grad) */
export function crateOffset(model: string, headingDeg: number): { dx: number; dy: number } {
  const [lx, ly] = crateLocal(model);
  const a = (headingDeg * Math.PI) / 180;
  return { dx: lx * Math.cos(a) - ly * Math.sin(a), dy: lx * Math.sin(a) + ly * Math.cos(a) };
}
/** Umkehrung von crateOffset: Weltabstand → Modellkoordinaten (für /absturzadmin kiste) */
export function toLocal(dx: number, dy: number, headingDeg: number): [number, number] {
  const a = (headingDeg * Math.PI) / 180;
  return [dx * Math.cos(a) + dy * Math.sin(a), -dx * Math.sin(a) + dy * Math.cos(a)];
}
const TORCH_RANGE: Record<CrashKind, number> = { maz: 3, heli: 7 };
/** 16.12.2026: großes Wrack als Heli-Absturz – Schweißen/Plündern rund um den Rumpf statt nur an der Mitte (2D-Abstand) */
const BIG_WRECK_RANGE = 12;
const torchRange = (w: Pick<Wreck, 'kind' | 'big'>) => (w.big ? BIG_WRECK_RANGE : TORCH_RANGE[w.kind]);
const LOOT_RANGE = 8;
const EMPTY_GRACE_MS = 2 * 60_000;
const ANNOUNCE_COLOR = '#b5651d';
const TITLE: Record<CrashKind, string> = { maz: 'Militärflugzeug-Absturz', heli: 'Helikopterabsturz' };

export interface CrashSite {
  id: number;
  kind: CrashKind | 'both';
  name: string;
  pos: Vec3;
}
export interface Wreck {
  id: number;
  kind: CrashKind;
  site: CrashSite;
  /** Stelle zum Aufschweißen (MAZ: Kiste neben dem Wrack, Heli: Wrack) */
  target: Vec3;
  /** Heli-Absturz mit großem Wrack-Modell (größerer Schweiß-/Beuteradius) */
  big?: boolean;
  objects: number[];
  spawnedAt: number;
  opened: boolean;
  openedBy: number;
  emptySince: number | null;
  loot: Map<number, number>;
  busy: boolean;
  /** Drehung des Wracks in Grad (für /absturzadmin kiste) */
  heading?: number;
}

const sites = new Map<number, CrashSite>();
const wrecks = new Map<number, Wreck>();
let nextWreckId = 1;
/** Plan des Tages: Zeitpunkte je Art */
let planDay = '';
const plan: { kind: CrashKind; at: number }[] = [];
const usedToday = new Set<number>();

const d2 = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y);
const randInt = (min: number, max: number, random: () => number) => min + Math.floor(random() * (Math.max(min, max) - min + 1));
export const dayKey = (now: number) => new Date(now).toDateString();

/** Gewichtete Auswahl */
export function pickWeighted<T extends readonly unknown[]>(list: readonly T[], weightOf: (e: T) => number, random: () => number = Math.random): T {
  const total = list.reduce((s, e) => s + weightOf(e), 0);
  let r = random() * total;
  for (const e of list) {
    r -= weightOf(e);
    if (r < 0) return e;
  }
  return list[list.length - 1]!;
}
const addTo = (m: Map<number, number>, id: number, n: number) => {
  if (n > 0 && itemDef(id)) m.set(id, (m.get(id) ?? 0) + n);
};

/** Beute eines Wracks: MAZ = Militärkisten, Heli = Langwaffen */
export function rollWreckLoot(kind: CrashKind, random: () => number = Math.random): Map<number, number> {
  const m = new Map<number, number>();
  if (kind === 'maz') addTo(m, MILITARY_CRATE_ITEM, randInt(S.mazCratesMin.get(), S.mazCratesMax.get(), random));
  else {
    const n = randInt(S.heliGunsMin.get(), S.heliGunsMax.get(), random);
    for (let i = 0; i < n; i++) addTo(m, pickWeighted(HELI_GUNS, (e) => e[1], random)[0], 1);
  }
  return m;
}

/** Inhalt einer aufgebrochenen Militärkiste */
export function rollCrateLoot(random: () => number = Math.random): Map<number, number> {
  const m = new Map<number, number>();
  const n = randInt(S.crateLootMin.get(), S.crateLootMax.get(), random);
  for (let i = 0; i < n; i++) {
    const [id, min, max] = pickWeighted(MILITARY_LOOT, (e) => e[3], random);
    addTo(m, id, randInt(min, max, random));
  }
  return m;
}

/* ---------- Plan in der Primetime ---------- */

export function inPrime(now: number): boolean {
  const h = new Date(now).getHours();
  return h >= S.primeFrom.get() && h < S.primeTo.get();
}

/**
 * CRASHSPREAD 16.12.2026 (Betreiber: „zwischen MAZ- und zwischen Heli-Abstürzen soll mehr Zeit liegen“): Reihenfolge so,
 * dass sich die Arten abwechseln (jede Art gleichmäßig über den Abend verteilt, bei Gleichstand zufällig wer beginnt).
 */
export function crashOrder(maz: number, heli: number, random: () => number = Math.random): CrashKind[] {
  const first: CrashKind = random() < 0.5 ? 'maz' : 'heli';
  const items: { kind: CrashKind; pos: number }[] = [];
  for (let i = 0; i < maz; i++) items.push({ kind: 'maz', pos: (i + 0.5) / maz });
  for (let i = 0; i < heli; i++) items.push({ kind: 'heli', pos: (i + 0.5) / heli });
  return items.sort((a, b) => a.pos - b.pos || (a.kind === first ? -1 : 1)).map((e) => e.kind);
}

/**
 * Beim Eintritt in die Primetime (oder Serverstart darin): Zeitpunkte für den restlichen Abend würfeln.
 * CRASHSPREAD 16.12.2026: statt völlig zufälliger Zeiten (bis dahin konnten zwei MAZ 37 min auseinander liegen).
 * Betreiber: MAZ mindestens 2 h, Heli mindestens 1,5 h auseinander (Einstellungen mazGap/heliGap), dazu minGap zwischen
 * zwei beliebigen Abstürzen. Vorgehen: frühestmögliche Zeiten in der Reihenfolge von crashOrder; die übrige Zeit bis zum
 * Ende wird mit sortierten Zufallsversätzen verteilt (nicht fallend → alle Abstände bleiben mindestens erhalten). Reicht
 * die restliche Primetime nicht (z. B. Serverstart spät am Abend), entfällt der jeweils letzte Absturz.
 */
export function earliestOffsets(order: readonly CrashKind[], gapMs: Record<CrashKind, number>, anyGapMs: number): number[] {
  const out: number[] = [];
  const lastOf: Partial<Record<CrashKind, number>> = {};
  order.forEach((kind, i) => {
    let t = i === 0 ? 0 : out[i - 1]! + anyGapMs;
    const prev = lastOf[kind];
    if (prev !== undefined) t = Math.max(t, prev + gapMs[kind]);
    out.push(t);
    lastOf[kind] = t;
  });
  return out;
}

export function makePlan(now: number, random: () => number = Math.random): void {
  planDay = dayKey(now);
  plan.length = 0;
  usedToday.clear();
  const end = new Date(now);
  end.setHours(S.primeTo.get(), 0, 0, 0);
  const last = end.getTime() - 15 * 60_000; // Wrack soll noch in der Primetime erreichbar sein
  // CRASHLATE 16.12.2026: Planung in den letzten 15 min der Primetime (oder danach) → nichts mehr; bisher bekam der
  // Plan mindestens 1 min Spielraum und setzte einen Absturz kurz vor Primetime-Ende
  const span = last - now;
  const order = crashOrder(randInt(S.mazMin.get(), S.mazMax.get(), random), randInt(S.heliMin.get(), S.heliMax.get(), random), random);
  const gapMs: Record<CrashKind, number> = { maz: S.mazGap.get() * 60_000, heli: S.heliGap.get() * 60_000 };
  const anyGap = S.minGap.get() * 60_000;
  let base = earliestOffsets(order, gapMs, anyGap);
  const dropped: CrashKind[] = [];
  while (order.length && (span <= 0 || base[base.length - 1]! > span)) {
    dropped.push(order.pop()!);
    base = earliestOffsets(order, gapMs, anyGap);
  }
  const slack = order.length ? Math.max(0, span - base[base.length - 1]!) : 0;
  const shifts = order.map(() => random() * slack).sort((a, b) => a - b);
  order.forEach((kind, i) => plan.push({ kind, at: now + Math.floor(base[i]! + shifts[i]!) }));
  if (dropped.length) log.info(`Absturzplan: ${dropped.join(', ')} entfällt – Mindestabstände passen nicht mehr in die restliche Primetime`);
  log.info(`Absturzplan ${planDay}: ${plan.map((e) => `${e.kind} ${new Date(e.at).toTimeString().slice(0, 5)}`).join(', ') || 'keiner'}`);
}

function pickSite(kind: CrashKind, random: () => number): CrashSite | undefined {
  const fits = [...sites.values()].filter((s) => s.kind === kind || s.kind === 'both');
  const busy = new Set([...wrecks.values()].map((w) => w.site.id));
  const fresh = fits.filter((s) => !usedToday.has(s.id) && !busy.has(s.id));
  const pool = fresh.length ? fresh : fits.filter((s) => !busy.has(s.id));
  return pool[Math.floor(random() * pool.length)];
}

/* ---------- Wrack ---------- */

export function spawnWreck(kind: CrashKind, now = Date.now(), random: () => number = Math.random, site = pickSite(kind, random)): Wreck | null {
  if (!site) {
    log.warn(`Kein Absturzort für ${kind} – /absturzadmin ort add`);
    return null;
  }
  usedToday.add(site.id);
  const heading = random() * 360;
  const model = kind === 'heli' ? S.heliModel.get() : MAZ_MODEL;
  const objects = [createWorldObject(GetHashKey(model), site.pos, heading, 'Absturz')];
  let target = site.pos;
  if (kind === 'maz') {
    const { dx, dy } = crateOffset(model, heading);
    target = { x: site.pos.x + dx, y: site.pos.y + dy, z: site.pos.z };
    objects.push(createWorldObject(GetHashKey(CRATE_MODEL), target, heading, 'Absturz'));
  }
  for (const o of objects) Entity(o).state.set('ivCrash', true, true);
  if (kind === 'maz') Entity(objects[0]!).state.set('ivCrashSink', S.mazSink.get() / 100, true);
  const w: Wreck = { id: nextWreckId++, kind, site, target, objects, spawnedAt: now, opened: false, openedBy: 0, emptySince: null, loot: new Map(), busy: false, big: kind === 'heli' && model === JET_WRECK, heading };
  wrecks.set(w.id, w);
  announce(w);
  log.info(`${TITLE[kind]} ${w.id} bei „${site.name}“ (${Math.round(site.pos.x)}/${Math.round(site.pos.y)})`);
  return w;
}

const isStateOnDuty = (c: Character) => STATE_FRACTIONS.includes(c.fractionId) && c.duty && !c.aduty;

function announce(w: Wreck): void {
  announceAll(TITLE[w.kind], w.kind === 'maz' ? 'Ein Militärflugzeug ist abgestürzt!' : 'Ein Helikopter ist abgestürzt!', ANNOUNCE_COLOR, 20);
}

function removeWreck(w: Wreck): void {
  wrecks.delete(w.id);
  for (const o of w.objects) {
    untrackEntity(o);
    if (DoesEntityExist(o)) DeleteEntity(o);
  }
  log.info(`Wrack ${w.id} entfernt`);
}

export function crashTick(now = Date.now(), random: () => number = Math.random): void {
  for (const w of wrecks.values()) {
    if (w.busy) continue;
    if (w.opened && w.loot.size === 0) w.emptySince ??= now;
    const expired = now - w.spawnedAt >= S.lifetimeMin.get() * 60_000;
    if (expired || (w.emptySince !== null && now - w.emptySince >= EMPTY_GRACE_MS)) removeWreck(w);
  }
  if (!S.enabled.get() || !inPrime(now)) return;
  if (planDay !== dayKey(now)) makePlan(now, random);
  while (plan.length && plan[0]!.at <= now) spawnWreck(plan.shift()!.kind, now, random);
}

/* ---------- Aufschweißen (Schweißbrenner 66) ---------- */

export function wreckForTorch(p: IvPlayer): Wreck | undefined {
  if (p.dimension !== 0) return undefined;
  for (const w of wrecks.values()) if (!w.opened && d2(p.position, w.target) <= torchRange(w)) return w;
  return undefined;
}

/** Abfänger für den Schweißbrenner: true = am Wrack erledigt */
export function torchAtWreck(p: IvPlayer, c: Character, random: () => number = Math.random): boolean {
  const w = wreckForTorch(p);
  if (!w) return false;
  if (w.kind === 'maz' && !isStateOnDuty(c) && !isBadFraction(c.fractionId)) {
    notify(p, 'red', TITLE.maz, 'Das ist Militärgut – damit hast du nichts zu tun.');
    return true;
  }
  if (w.busy) {
    notify(p, 'red', TITLE[w.kind], 'Hier schweißt schon jemand.');
    return true;
  }
  if (!canStartUse(c)) return true;
  w.busy = true;
  startTimedUse(c, TORCH_ITEM, {
    dict: 'amb@world_human_welding@male@base',
    anim: 'base',
    ms: S.torchSec.get() * 1000,
    freeze: true,
    done: async () => {
      w.busy = false;
      if (!wrecks.has(w.id) || w.opened) return;
      if (d2(p.position, w.target) > torchRange(w) + 2) return;
      w.opened = true;
      w.openedBy = c.characterId;
      w.loot = rollWreckLoot(w.kind, random);
      if (random() * 100 < S.torchConsume.get() && c.inv.getItemAmount(TORCH_ITEM) > 0) c.inv.takeItem(TORCH_ITEM, 1);
      notify(p, 'green', TITLE[w.kind], w.kind === 'maz' ? 'Die Transportkiste ist offen – darin liegen Militärkisten.' : 'Das Wrack ist offen – darin liegen Waffen.');
      log.info(`Wrack ${w.id} geöffnet von ${rpLabel(c)} (#${c.characterId}): ${[...w.loot].map(([i, n]) => `${n}×${i}`).join(', ')}`);
      await openInventory(p, c);
    },
    onCancel: () => {
      w.busy = false;
    },
  });
  return true;
}

/* ---------- Militärkiste aufbrechen (Item 730 benutzen, Brechstange 77 nötig) ---------- */

export async function useMilitaryCrate(p: IvPlayer, c: Character, random: () => number = Math.random): Promise<void> {
  if (isStateOnDuty(c)) {
    notify(p, 'yellow', 'Militärkiste', 'Beweismittel – bring die Kiste in die Asservatenkammer.');
    return;
  }
  if (!isBadFraction(c.fractionId)) {
    notify(p, 'red', 'Militärkiste', 'Du weißt nicht, wie du die versiegelte Kiste aufbekommst.');
    return;
  }
  if (c.inv.getItemAmount(CROWBAR_ITEM) <= 0) {
    notify(p, 'red', 'Militärkiste', 'Dafür brauchst du eine Brechstange.');
    return;
  }
  if (!canStartUse(c)) return;
  startTimedUse(c, MILITARY_CRATE_ITEM, {
    dict: 'missheist_agency2aig_13',
    anim: 'pickup_briefcase_upperbody',
    flag: 1,
    ms: S.crowbarSec.get() * 1000,
    freeze: true,
    done: () => {
      if (c.inv.getItemAmount(MILITARY_CRATE_ITEM) <= 0 || c.inv.getItemAmount(CROWBAR_ITEM) <= 0) return;
      const loot = rollCrateLoot(random);
      c.inv.takeItem(MILITARY_CRATE_ITEM, 1);
      const got: string[] = [];
      for (const [id, n] of loot) {
        if (!c.inv.canAddItem(id, n)) {
          notify(p, 'red', 'Militärkiste', `Kein Platz für ${itemDef(id)?.name ?? id} – es bleibt liegen.`);
          continue;
        }
        c.inv.addItem(id, n);
        got.push(`${n}× ${itemDef(id)?.name ?? id}`);
      }
      notify(p, 'green', 'Militärkiste', got.length ? `Aufgebrochen: ${got.join(', ')}` : 'Die Kiste war leer.');
      log.info(`Militärkiste von ${rpLabel(c)} (#${c.characterId}) geöffnet: ${got.join(', ') || 'leer'}`);
    },
  });
}

/* ---------- Absturzorte ---------- */

export async function loadCrashSites(q: Queryable = db()): Promise<number> {
  const rows = await q.query<{ id: number; kind: string; name: string; x: number; y: number; z: number }>('SELECT `id`, `kind`, `name`, `x`, `y`, `z` FROM `crash_site` WHERE `active` = 1');
  sites.clear();
  for (const r of rows) {
    const kind = r.kind === 'maz' || r.kind === 'heli' ? r.kind : 'both';
    sites.set(Number(r.id), { id: Number(r.id), kind, name: String(r.name), pos: { x: Number(r.x), y: Number(r.y), z: Number(r.z) } });
  }
  return sites.size;
}

const KIND_CHOICES = [['maz', 'MAZ (Militärflugzeug)'], ['heli', 'Helikopter'], ['both', 'Beides']] as const;
const planText = () => (plan.length ? plan.map((e) => `${e.kind === 'maz' ? 'MAZ' : 'Heli'} ${new Date(e.at).toTimeString().slice(0, 5)}`).join(', ') : 'nichts mehr geplant');

/** SETTOOLS 15.12.2026: /absturzadmin in /settings → Absturz */
function registerCrashTools(): void {
  defineSettingTool({
    key: 'crash.manual',
    category: CATEGORY,
    label: 'Absturz manuell auslösen',
    hint: 'Löst sofort an einem zufälligen passenden Ort aus – unabhängig von Primetime und Plan.',
    info: () => `Heute geplant: ${planText()} · aktive Wracks: ${[...wrecks.values()].map((w) => `${TITLE[w.kind]} „${w.site.name}“${w.opened ? ' (offen)' : ''}`).join(', ') || 'keine'}`,
    actions: () => [
      { id: 'maz', label: 'MAZ jetzt auslösen', command: '/absturzadmin start maz', confirm: 'Militärflugzeug-Absturz jetzt auslösen?' },
      { id: 'heli', label: 'Heli-Absturz jetzt auslösen', command: '/absturzadmin start heli', confirm: 'Helikopterabsturz jetzt auslösen?' },
      { id: 'kiste', label: 'MAZ-Kiste an meine Position', command: '/absturzadmin kiste', confirm: 'Kiste an deine Position setzen und die Lage für alle weiteren MAZ speichern?' },
    ],
  });
  defineSettingTool({
    key: 'crash.sites',
    category: CATEGORY,
    label: 'Absturzorte',
    hint: 'Neuer Ort = deine aktuelle Position (Dimension 0).',
    actions: () => [
      {
        id: 'add',
        label: 'An meiner Position hinzufügen',
        command: '/absturzadmin ort add {kind} {name}',
        fields: [
          { name: 'kind', label: 'Art', type: 'choice', choices: KIND_CHOICES },
          { name: 'name', label: 'Name', type: 'text' },
        ],
      },
    ],
    rows: () =>
      [...sites.values()].map((s) => ({
        label: `${s.id}: ${s.name} [${s.kind === 'maz' ? 'MAZ' : s.kind === 'heli' ? 'Heli' : 'beides'}] (${Math.round(s.pos.x)} / ${Math.round(s.pos.y)})`,
        actions: [{ id: `remove:${s.id}`, label: 'Entfernen', command: `/absturzadmin ort remove ${s.id}`, confirm: `Absturzort „${s.name}“ entfernen?`, danger: true }],
      })),
  });
}

const USAGE = '/absturzadmin ort add <maz|heli|both> <Name> | ort remove <ID> | ort list | start <maz|heli> | plan | kiste';
/** MAZPOS: nächstes MAZ-Wrack im Umkreis (2D) */
const KISTE_RANGE = 200;
function nearestMaz(pos: Vec3): Wreck | null {
  let best: Wreck | null = null;
  for (const w of wrecks.values()) if (w.kind === 'maz' && d2(pos, w.site.pos) <= KISTE_RANGE && (!best || d2(pos, w.site.pos) < d2(pos, best.site.pos))) best = w;
  return best;
}

export function registerCrashEvents(): void {
  registerLootSource({
    name: 'crash',
    find(p) {
      if (p.dimension !== 0) return null;
      for (const w of wrecks.values()) if (w.opened && d2(p.position, w.target) <= Math.max(LOOT_RANGE, torchRange(w))) return { title: TITLE[w.kind], items: w.loot, type: w.id };
      return null;
    },
  });
  interceptItemUse(TORCH_ITEM, (p, c) => torchAtWreck(p, c));
  registerItemUse(MILITARY_CRATE_ITEM, (p, c) => useMilitaryCrate(p, c));
  every('crashEvents', 30_000, () => crashTick());
  registerCrashTools();

  command('/absturzadmin', async ({ p, c, check, words }) => {
    if (!can(p, R.manage)) return;
    const say = (ok: boolean, t: string) => notify(p, ok ? 'green' : 'red', 'Absturz', t, 15);
    const [, area = '', action = ''] = check;
    try {
      if (area === 'ort' && action === 'add') {
        const kind = String(check[3] ?? '');
        const name = joinFrom(words, 4).replace(/[<>]/g, '').trim().slice(0, 40);
        if (!['maz', 'heli', 'both'].includes(kind) || !name || p.dimension !== 0) return say(false, '/absturzadmin ort add <maz|heli|both> <Name> (in Dimension 0)');
        const pos = p.position;
        const r = await db().execute('INSERT INTO `crash_site` (`kind`, `name`, `x`, `y`, `z`, `created_by`) VALUES (?, ?, ?, ?, ?, ?)', [kind, name, pos.x, pos.y, pos.z, c.characterId]);
        sites.set(Number(r.insertId), { id: Number(r.insertId), kind: kind as CrashSite['kind'], name, pos });
        logAdmin(p, 'Absturz', `${rpLabel(c)} hat Absturzort ${r.insertId} „${name}“ (${kind}) gesetzt`);
        return say(true, `Absturzort ${r.insertId} „${name}“ (${kind}) gesetzt.`);
      }
      if (area === 'ort' && action === 'remove') {
        const id = tryInt(check[3]);
        if (id === null || !sites.has(id)) return say(false, '/absturzadmin ort remove <ID> (siehe list)');
        await db().execute('UPDATE `crash_site` SET `active` = 0 WHERE `id` = ?', [id]);
        sites.delete(id);
        logAdmin(p, 'Absturz', `${rpLabel(c)} hat Absturzort ${id} entfernt`);
        return say(true, `Absturzort ${id} entfernt.`);
      }
      if (area === 'ort' && action === 'list') {
        const list = [...sites.values()];
        return say(true, list.length ? list.map((s) => `${s.id}: ${s.name} [${s.kind}] (${Math.round(s.pos.x)}/${Math.round(s.pos.y)})`).join(' · ') : 'Keine Absturzorte.');
      }
      if (area === 'start' && (action === 'maz' || action === 'heli')) {
        const w = spawnWreck(action);
        if (w) logAdmin(p, 'Absturz', `${rpLabel(c)} hat ${TITLE[action]} ${w.id} ausgelöst`);
        return say(!!w, w ? `${TITLE[action]} bei „${w.site.name}“ ausgelöst.` : 'Kein passender Absturzort.');
      }
      if (area === 'kiste') {
        // MAZPOS: Kiste dorthin, wo der Admin steht; Lage relativ zum Wrack für alle weiteren MAZ speichern
        const w = p.dimension === 0 ? nearestMaz(p.position) : null;
        if (!w) return say(false, `Kein MAZ-Wrack im Umkreis von ${KISTE_RANGE} m (erst /absturzadmin start maz).`);
        const [lx, ly] = toLocal(p.position.x - w.site.pos.x, p.position.y - w.site.pos.y, w.heading ?? 0);
        const rx = Math.max(-160, Math.min(160, Math.round(lx)));
        const ry = Math.max(-60, Math.min(60, Math.round(ly)));
        for (const [key, v] of [['crash.mazCrateX', rx], ['crash.mazCrateY', ry]] as const) {
          const r = await setSetting(db(), key, v, c.accountId);
          if ('error' in r) return say(false, r.error);
        }
        const crate = w.objects[1];
        w.target = { x: p.position.x, y: p.position.y, z: p.position.z };
        if (crate && DoesEntityExist(crate)) SetEntityCoords(crate, p.position.x, p.position.y, p.position.z - 1, false, false, false, false);
        logAdmin(p, 'Absturz', `${rpLabel(c)} hat die MAZ-Kistenlage auf ${rx}/${ry} gesetzt`);
        return say(true, `Kiste versetzt; gilt ab jetzt für jeden MAZ (längs ${rx} m, quer ${ry} m).`);
      }
      if (area === 'plan') {
        return say(true, plan.length ? plan.map((e) => `${e.kind} ${new Date(e.at).toTimeString().slice(0, 5)}`).join(', ') : `Heute nichts mehr geplant (Primetime ${S.primeFrom.get()}–${S.primeTo.get()} Uhr).`);
      }
      say(false, USAGE);
    } catch (e) {
      log.error('/absturzadmin', e);
      say(false, 'Speichern fehlgeschlagen.');
    }
  });
}

/** Für Tests */
export function resetCrash(): void {
  sites.clear();
  wrecks.clear();
  plan.length = 0;
  planDay = '';
  usedToday.clear();
  nextWreckId = 1;
}
export const crashState = () => ({ sites, wrecks, plan });
export const setCrashSitesForTests = (list: CrashSite[]) => {
  sites.clear();
  for (const s of list) sites.set(s.id, s);
};
