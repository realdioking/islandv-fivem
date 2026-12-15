import { characterOf, characters, type Character } from '../character/character';
import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { every } from '../core/timers';
import { createWorldObject } from '../core/world-entities';
import { registerContainer, type ContainerKey } from '../inventory/containers';
import { Inv, registerInventorySlot, type MoveContext, type ReleaseResult } from '../inventory/slots';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { registerItemUse } from '../inventory/use/registry';
import { onPressE } from '../keypress/press-e';
import { allVehicles, CAMPER_TYPES, type IvVehicle } from '../vehicles/vehicle';
import { lockDoorsNear, setTorchFallback } from '../world/doors';
import { toDbDateTime, parseDbDate } from '../../shared/datetime';
import { onlineOnDuty } from './core';
import { setLaboratorySlotFallback } from './laboratory';
import { distance3 as d3 } from '../../shared/math';
import { Fraction, STATE_FRACTIONS } from '../../shared/fractions';
import { defineSetting } from '../core/server-settings';
import { MINUTES_MS, quickOverride, quickTest, scaledSetting, SECONDS_MS, tune } from '../core/tuning';
import { notifyTeam } from '../anticheat/report';
import { hooks } from '../core/hooks';
import {
  CAP_SETTINGS,
  capsForFraction,
  decideResult,
  fractionLabel,
  involvedCounts,
  isInvolved,
  loadSzenarioResults,
  markFight,
  markInvolved,
  newCapRun,
  recordSzenarioResult,
  registerSzenarioCapCommand,
  resetSzenarioCapState,
  trackCount,
  trackEncounter,
  type CapOutcome,
  type CapRun,
  type CapSide,
  type SideCounts,
} from './szenario-cap';

/**
 * FRA-03 Szenarien (Handler/Szenario/SzenarioHandler.cs, SzenarioCapUpdate.cs, Load/LoadSzenario.cs, ItemTools
 * Items 66/77/232, InventoryEvent/Inventory.cs Lager 5/6/11, PressEEvent Tresor-Teleport). Spezifikation:
 * docs/specs/FRA-03-szenarien.md. Der Ladenraub (/rob) steht in economy/shoprob.ts.
 *
 * A. Tabelle `szenario`: Start mit dem Trigger-Item (Schweißbrenner 66) an einem Trigger-Ort, Fortschritt, danach
 *    Lager offen (storage_open_minutes), Cooldown (cooldown_hours) und globale Sperre (cooldown_reset_minutes).
 *    Lager im Inventar: Human Labs (Szenario 1, Fraktion ≥ 31, Platz 5), Staatsbank (2, Fraktion 11–30, Platz 6),
 *    Flecca (3, Zivilisten, Platz 11). Cap-Anzeige Staat gegen Angreifer im Umkreis von 100 m.
 * B. Tresor-Hack mit Item 232, danach Teleport zwischen zwei Punkten mit E.
 * D. Brechstange (77): FIB bricht Fahrzeuge auf; Gangs brechen die Asservatenkammer auf.
 *
 * Abweichungen (Fehler im Bestand, KNOWN_ISSUES BUG-107 ff.):
 * - Platz 11 war Labor und Flecca zugleich (Itemverlust); Lager ohne Offen-/Ortsprüfung; Human Labs/Staatsbank immer
 *   Lager 0 → jetzt nur das offene Lager am Standort.
 * - Beute nur beim Serverstart gewürfelt (danach leer bis Neustart) → bei jedem erfolgreichen Aufbruch neu.
 * - Tresor-Hack und Asservatenkammer setzten „Szenario läuft“ nie zurück (alle Szenarien, /rob, Hack gesperrt),
 *   Hack ließ itemUse hängen, Asservatenkammer blieb dauerhaft offen (10-min-Timer setzte erneut auf offen).
 * - Abbruch wurde erst nach Ablauf bemerkt, Überfall-Meldungen kamen auch nach Abbruch; gleiches Szenario parallel
 *   startbar; mehrere Cap-Schleifen; cooldown_hours ≤ 0 sperrte für immer.
 */
const log = createLogger('szenario');

export const TORCH_ITEM = 66;
export const CROWBAR_ITEM = 77;
export const HACK_ITEM = 232;
export const SZ_HUMANLABS = 1;
export const SZ_STATEBANK = 2;
export const SZ_FLECCA = 3;
/* 13.12.2026: fest codierte Werte live änderbar (/settings, Kategorie „Szenarien“; Standard = bisher). Die Werte je
   Szenario (Dauer, Cooldown, Lagerzeit) stehen weiterhin in der Tabelle szenario. */
const CATEGORY = 'Szenarien';
const SZ = {
  capRadius: defineSetting({ key: 'szenario.capRadius', label: 'Cap-Anzeige: Umkreis um den Startpunkt (m)', category: CATEGORY, type: 'int', default: 100, min: 10, max: 1000 }),
  torchConsume: defineSetting({ key: 'szenario.torchConsumePercent', label: 'Schweißbrenner wird beim Szenario verbraucht (%)', category: CATEGORY, type: 'int', default: 80, min: 0, max: 100 }),
  hackConsume: defineSetting({ key: 'szenario.hackConsumePercent', label: 'Hack-Item wird beim Tresor-Hack verbraucht (%)', category: CATEGORY, type: 'int', default: 70, min: 0, max: 100 }),
  evidenceMinState: defineSetting({ key: 'szenario.evidenceMinState', label: 'Asservatenkammer: SAPD+FIB+DOJ im Dienst (min.)', category: CATEGORY, type: 'int', default: 16, min: 0, max: 200 }),
};
const crowbarVehicleMs = scaledSetting('szenario.crowbarVehicleSeconds', 'Brechstange (FIB): Fahrzeug aufbrechen', CATEGORY, SECONDS_MS, 45_000, { min: 1, max: 600 });
const crowbarRelockMs = scaledSetting('szenario.crowbarRelockMinutes', 'Brechstange (FIB): Fahrzeug schließt wieder nach', CATEGORY, MINUTES_MS, 10 * 60_000, { min: 1, max: 240 });
const evidenceBreakMs = scaledSetting('szenario.evidenceBreakSeconds', 'Asservatenkammer: Schloss knacken', CATEGORY, SECONDS_MS, 60_000, { min: 1, max: 600 });
const evidenceWaitMs = scaledSetting('szenario.evidenceWaitMinutes', 'Asservatenkammer: Wartezeit bis offen', CATEGORY, MINUTES_MS, 3 * 60_000, { min: 0, max: 60 });
const evidenceOpenMs = scaledSetting('szenario.evidenceOpenMinutes', 'Asservatenkammer: bleibt offen', CATEGORY, MINUTES_MS, 10 * 60_000, { min: 1, max: 240 });
/** Gesamtprüfung 13.12.2026: Sperre desselben Szenarios nach einem Abbruch (0 = aus); bisher gab es beim Abbruch keine */
const abortCooldownMs = scaledSetting('szenario.abortCooldownMinutes', 'Szenario: Sperre nach einem Abbruch (gleiches Szenario, 0 = aus)', CATEGORY, MINUTES_MS, 10 * 60_000, {
  min: 0,
  max: 240,
});
/** Szenario-ID → Ende der Abbruch-Sperre (ms); nur im Speicher (kurz, Neustart hebt sie auf) */
const abortLockedUntil = new Map<number, number>();
const KNEEL = { dict: 'amb@medic@standing@kneel@base', anim: 'base' } as const;
export const EVIDENCE_POS: Vec3 = { x: 473.83472, y: -992.61743, z: 26.27342 };

export interface SzLocation extends Vec3 {
  radius: number;
  type: 'trigger' | 'storage';
  storageIndex: number;
}
export interface Szenario {
  id: number;
  name: string;
  cooldownHours: number;
  resetMinutes: number;
  triggerItemId: number;
  isBadfrak: boolean;
  isZivi: boolean;
  minOnline: { fractionIds: number[]; min: number } | null;
  storageConfig: { itemId: number; min: number; max: number }[][];
  progressSeconds: number;
  notifyFractionIds: number[];
  notifyMessage: string;
  storageOpenMinutes: number;
  hasSafe: boolean;
  safePos: Vec3 | null;
  safeTriggerItemId: number;
  safeProgressSeconds: number;
  safeOpenMinutes: number;
  locations: SzLocation[];
  safeTeleports: Vec3[];
  /** Ende des Cooldowns */
  cooldownUntil: Date | null;
  storages: Map<number, Map<number, number>>;
  open: Set<number>;
  openSafe: boolean;
}

export interface Running {
  /** Szenario-ID; -1 = Asservatenkammer */
  id: number;
  starterFractionId: number;
  center: Vec3 | null;
  characterId: number;
  /** Betreiberwunsch 13.12.2026 (dynamisches Szenario-Cap): Obergrenzen/Spitzenwerte, nur bei Start durch eine Badfraktion */
  cap?: CapRun;
  /** SZCAP: Dimension (Routing-Bucket) des Starters beim Start – Zählung im Umkreis nur in derselben Dimension */
  dimension?: number;
}
const szenarios = new Map<number, Szenario>();
let running: Running | null = null;
let resetLockedUntil = 0;
/** Var.lspdStorageOpen – Fraktionslager des LSPD für Fremde sichtbar (FRA-01 Fraktionslager liest den Wert) */
export let lspdStorageOpen = false;

export const szenarioById = (id: number) => szenarios.get(id);
export const runningSzenario = () => running;
/** Var.szenario */
export const szenarioActive = () => running !== null;

const num = (v: unknown, fb: number) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? fb : Number(v));
function json<T>(v: unknown): T | null {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  try {
    return JSON.parse(String(v)) as T;
  } catch {
    return null;
  }
}
const vec = (o: Record<string, unknown> | null | undefined): Vec3 | null => (o ? { x: num(o.x, 0), y: num(o.y, 0), z: num(o.z, 0) } : null);

/* ---------- Laden ---------- */

export function parseSzenario(r: Record<string, unknown>, now = new Date()): Szenario {
  const p1 = num(r.progress_phase1_seconds, 90);
  const p2 = num(r.progress_phase2_seconds, 0);
  let progress = num(r.progress_phase_seconds, 90);
  if (progress <= 0) progress = p1 + (p2 > 0 ? p2 : 0);
  if (progress <= 0) progress = 90;
  const min = json<{ fraction_ids?: number[]; min?: number }>(r.min_online_json);
  const locs = json<Record<string, unknown>[]>(r.locations_json) ?? [];
  const sz: Szenario = {
    id: num(r.id, 0),
    name: String(r.name ?? ''),
    cooldownHours: num(r.cooldown_hours, 8),
    resetMinutes: num(r.cooldown_reset_minutes, 90),
    triggerItemId: num(r.trigger_item_id, TORCH_ITEM),
    isBadfrak: Boolean(num(r.isBadfrak, 0)),
    isZivi: Boolean(num(r.isZivi, 0)),
    minOnline: min ? { fractionIds: (min.fraction_ids ?? []).map(Number), min: num(min.min, 0) } : null,
    storageConfig: (json<Record<string, unknown>[][]>(r.storage_items_json) ?? []).map((list) =>
      (list ?? []).map((e) => ({ itemId: num(e.item_id, 0), min: num(e.min, 0), max: num(e.max, 0) })),
    ),
    progressSeconds: progress,
    notifyFractionIds: String(r.notify_fraction_ids ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter((x) => x !== '' && Number.isFinite(Number(x)))
      .map(Number),
    notifyMessage: String(r.notify_message ?? ''),
    storageOpenMinutes: num(r.storage_open_minutes, 30),
    hasSafe: Boolean(num(r.has_safe, 0)),
    safePos: vec(json<Record<string, unknown>>(r.safe_position_json)),
    safeTriggerItemId: num(r.safe_trigger_item_id, 0),
    safeProgressSeconds: num(r.safe_progress_seconds, 180),
    safeOpenMinutes: num(r.safe_open_minutes, 180),
    locations: locs.map((l) => ({
      x: num(l.x, 0),
      y: num(l.y, 0),
      z: num(l.z, 0),
      radius: num(l.radius, 0),
      type: l.type === 'storage' ? 'storage' : 'trigger',
      storageIndex: num(l.storage_index, 0),
    })),
    safeTeleports: (json<Record<string, unknown>[]>(r.safe_teleport_positions_json) ?? []).map((t) => vec(t)!),
    cooldownUntil: null,
    storages: new Map(),
    open: new Set(),
    openSafe: false,
  };
  // CheckLastDone: Spalte enthält das Cooldown-Ende (neu) oder den Abschluss (alt)
  const raw = parseDbDate(r.lastDone);
  if (raw) {
    const legacyEnd = raw.getTime() + sz.cooldownHours * 3_600_000;
    sz.cooldownUntil = raw.getTime() > now.getTime() ? raw : legacyEnd > now.getTime() ? new Date(legacyEnd) : raw;
  }
  return sz;
}

/**
 * CRASH2 15.12.2026: Zusatzbeute je Szenario (z. B. Beweismittel im Humane-Labs-Lager). Wird beim erfolgreichen
 * Aufbruch einmal abgeholt und in das geöffnete Lager gelegt; was nicht entnommen wird, verfällt mit dem Lager.
 */
const storageBonus = new Map<number, () => Map<number, number>>();
export function registerSzenarioBonus(szId: number, take: () => Map<number, number>): void {
  storageBonus.set(szId, take);
}
function addBonus(sz: Szenario, idx: number): void {
  const take = storageBonus.get(sz.id);
  if (!take) return;
  const bag = sz.storages.get(idx) ?? new Map<number, number>();
  for (const [id, n] of take()) if (n > 0) bag.set(id, (bag.get(id) ?? 0) + n);
  sz.storages.set(idx, bag);
}

/** SetStorageItems: je Lager und Item rand(min..max) */
export function rollStorages(sz: Szenario, random: () => number = Math.random): void {
  sz.storages.clear();
  sz.storageConfig.forEach((list, idx) => {
    const m = new Map<number, number>();
    for (const e of list) {
      const amount = e.min + Math.floor(random() * (e.max - e.min + 1));
      if (amount > 0) m.set(e.itemId, amount);
    }
    sz.storages.set(idx, m);
  });
}

export async function loadSzenarios(q: Queryable, now = new Date(), random: () => number = Math.random): Promise<void> {
  log.info('Szenarien werden geladen');
  szenarios.clear();
  for (const r of await q.query('SELECT * FROM `szenario`')) {
    try {
      const sz = parseSzenario(r, now);
      rollStorages(sz, random);
      for (const g of json<Record<string, unknown>[]>(r.grid_config_json) ?? []) {
        const obj = createWorldObject(num(g.hash, 0), { x: num(g.x, 0), y: num(g.y, 0), z: num(g.z, 0) }, num(g.rz, 0), 'Szenarien');
        if (obj) SetEntityRotation(obj, num(g.rx, 0), num(g.ry, 0), num(g.rz, 0), 2, true);
      }
      szenarios.set(sz.id, sz);
    } catch (e) {
      log.warn(`[LoadSzenario] Zeile übersprungen: ${String(r.id)} (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  log.info(`Szenarien wurden geladen: ${szenarios.size}`);
  // Betreiberwunsch 13.12.2026 (dynamisches Szenario-Cap): Bilanz je Fraktion
  await loadSzenarioResults(q);
}

/* ---------- Regeln (SzenarioHandler) ---------- */

export function fractionAllowed(sz: Szenario, fid: number): boolean {
  if (sz.isBadfrak && sz.isZivi) return fid === 0 || fid >= 11;
  if (sz.isBadfrak) return fid >= 11;
  if (sz.isZivi) return fid === 0;
  return false;
}
const SZ_COOLDOWN_MS = quickOverride('Szenario: Cooldown (ms)', 'cooldownHours je Szenario (DB, z. B. 8 h)', 2 * 60_000);
// im Schnellmodus entfällt die Mindestzahl – in der Startliste aufführen
tune('Asservatenkammer: SAPD+FIB+DOJ im Dienst (min.)', 16, 0);
const evidenceMinState = (): number => (quickTest() ? 0 : SZ.evidenceMinState.get());
const SZ_MIN_ONLINE_OFF = quickOverride('Szenario: Mindestanzahl im Dienst', 'je Szenario (DB)', 0) !== null;
export function meetsMinOnline(sz: Szenario): boolean {
  if (!sz.minOnline || SZ_MIN_ONLINE_OFF) return true;
  return sz.minOnline.fractionIds.reduce((s, f) => s + onlineOnDuty(f), 0) >= sz.minOnline.min;
}
export function inCooldown(sz: Szenario, now = Date.now()): boolean {
  if (sz.cooldownHours <= 0 || !sz.cooldownUntil) return false;
  return now < sz.cooldownUntil.getTime();
}
export function triggerIndex(sz: Szenario, pos: Vec3, itemId: number): number | null {
  if (itemId !== sz.triggerItemId) return null;
  const l = sz.locations.find((x) => x.type === 'trigger' && d3(pos, x) <= x.radius);
  return l ? l.storageIndex : null;
}
export function storageAt(sz: Szenario, pos: Vec3): number | null {
  const l = sz.locations.find((x) => x.type === 'storage' && d3(pos, x) <= x.radius);
  return l ? l.storageIndex : null;
}
const firstTrigger = (sz: Szenario): Vec3 | null => sz.locations.find((x) => x.type === 'trigger') ?? null;

/** „HH:mm Uhr“ heute, sonst „dd.MM. HH:mm Uhr“ */
export function untilText(d: Date | null, now = new Date()): string {
  if (!d) return '-';
  const p = (n: number) => String(n).padStart(2, '0');
  const time = `${p(d.getHours())}:${p(d.getMinutes())} Uhr`;
  return d.toDateString() === now.toDateString() ? time : `${p(d.getDate())}.${p(d.getMonth() + 1)}. ${time}`;
}

function notifyFractions(sz: Szenario, text: string, color = 'red'): void {
  for (const c of characters.values()) if (sz.notifyFractionIds.includes(c.fractionId)) notify(c.player, color, sz.notifyMessage, text, 30);
}

/* ---------- A. Start mit dem Trigger-Item ---------- */

export function torchSzenario(p: IvPlayer, c: Character, now = new Date(), random: () => number = Math.random): void {
  const red = (t: string, title = 'Szenario', sec = 10) => notify(p, 'red', title, t, sec);
  for (const sz of szenarios.values()) {
    if (sz.triggerItemId !== TORCH_ITEM) continue;
    const idx = triggerIndex(sz, p.position, TORCH_ITEM);
    if (idx === null) continue;
    if (!fractionAllowed(sz, c.fractionId)) return red('Deine Fraktion darf dieses Szenario nicht starten.');
    if (inCooldown(sz, now.getTime())) return red(`Dieses Szenario kann erst wieder angegriffen werden (Cooldown bis ${untilText(sz.cooldownUntil, now)}).`);
    // Gesamtprüfung 13.12.2026: kurze Sperre nach einem Abbruch (szenario.abortCooldownMinutes)
    const abortUntil = abortLockedUntil.get(sz.id) ?? 0;
    if (now.getTime() < abortUntil) return red(`Dieses Szenario wurde gerade abgebrochen. Neuer Versuch ab ${untilText(new Date(abortUntil), now)}.`);
    if (now.getTime() < resetLockedUntil) return red(`Ein anderes Szenario wurde gerade abgeschlossen. Weitere Szenarien erst ab ${untilText(new Date(resetLockedUntil), now)} startbar.`);
    if (running) return red('Ein anderes Szenario läuft gerade.');
    if (!meetsMinOnline(sz)) return red('Du kannst derzeit kein weiteres Scenario machen!', 'Scenario', 15);
    return startSzenario(c, sz, idx, random);
  }
  red('Du bist nicht an einer Szenario-Position oder der Trigger-Bereich wurde nicht getroffen.');
}

function startSzenario(c: Character, sz: Szenario, idx: number, random: () => number): void {
  const p = c.player;
  const run: Running = { id: sz.id, starterFractionId: c.fractionId, center: firstTrigger(sz), characterId: c.characterId, dimension: p.dimension };
  // Betreiberwunsch 13.12.2026 (dynamisches Szenario-Cap): Grenze beim Start aus der Bilanz gegen diese Fraktion festlegen
  if (hasCap(run)) run.cap = newCapRun(capsForFraction(run.starterFractionId));
  running = run;
  const capText = run.cap ? ` Cap: Staat ${run.cap.stateMax} / Angreifer ${run.cap.badMax}` : '';
  const raid = `Es wurde ein Überfall auf das ${sz.notifyMessage} Tresor gemeldet!${capText}`;
  const success = `Das ${sz.notifyMessage} Tresor wurde aufgebrochen!`;
  notifyFractions(sz, raid);
  if (run.cap) notify(p, 'yellow', sz.notifyMessage, `Überfall gestartet.${capText}`, 15);
  for (const ms of [30_000, 60_000]) setTimeout(() => running === run && notifyFractions(sz, raid), ms);
  /**
   * outcome: Tresor aufgebrochen = done, abgebrochen (tot/gefesselt/abgebrochen/offline) = abort.
   * SZCAP: Wer gewinnt, entscheidet decideResult (Begegnung + Gefecht → mehr Lebende im Umkreis; ohne Gefecht nicht
   * gewertet bzw. bisherige Regel mit szenario.capCountWithoutFight). Zum Ende wird noch einmal aktuell gezählt
   * (Gesamtprüfung 13.12.2026: Staat kann erst kurz vor dem Abbruch angekommen sein).
   */
  const finish = (outcome: CapOutcome) => {
    const cap = run.cap;
    if (cap) {
      const now = sidesInRange(run);
      cap.statePeak = Math.max(cap.statePeak, now.stateCap);
      cap.badPeak = Math.max(cap.badPeak, now.badCap);
      trackEncounter(cap, countSides(run, now.inRange));
      // SZCAP 14.12.2026: nur lebende Gefechtsbeteiligte im Umkreis zählen (Zuschauer nicht)
      const result = decideResult(cap, outcome, aliveInvolvedInRange(run, now.inRange, Date.now()), CAP_SETTINGS.countWithoutFight.get());
      const inv = involvedCounts(cap);
      log.info(
        `Szenario ${sz.id} gegen Fraktion ${run.starterFractionId} beendet (${outcome}): ${result.winner ?? 'keine Wertung'} – ${result.reason}, ` +
          `Beteiligte ${inv.state}/${inv.bad}, davon lebend im Umkreis ${result.aliveState}/${result.aliveBad}`,
      );
      void recordSzenarioResult(sz.id, run.starterFractionId, result, cap);
    }
    if (running === run) running = null;
    hideCapAll();
  };
  startTimedUse(c, TORCH_ITEM, {
    ...KNEEL,
    flag: 49,
    ms: sz.progressSeconds * 1000,
    freeze: true,
    onCancel: () => {
      c.itemUse = false;
      // Gesamtprüfung 13.12.2026: Bisher zählte JEDER Abbruch als Staatssieg – auch Selbstabbruch/Ausloggen des Starters
      // ohne Gegenwehr (5 kostenlose Abbrüche = Cap +5). SZCAP: Ein Abbruch zählt nur noch nach einem Gefecht (oder mit
      // szenario.capCountWithoutFight nach der Regel „Staat war im Umkreis“) – siehe finish/decideResult.
      // kurze Sperre auch beim Abbruch (Einstellung), damit Start/Abbruch nicht beliebig oft wiederholbar ist
      const lockMs = abortCooldownMs();
      if (lockMs > 0) abortLockedUntil.set(sz.id, Date.now() + lockMs);
      finish('abort');
    },
    done: async () => {
      c.itemUse = false;
      p.triggerEvent('progress_visible', false);
      if (random() < SZ.torchConsume.get() / 100) c.inv.consumeOne(TORCH_ITEM);
      rollStorages(sz, random);
      const multi = sz.storages.size > 1;
      const openIdx = multi ? idx : 0;
      addBonus(sz, openIdx);
      sz.open.add(openIdx);
      setTimeout(() => (multi ? sz.open.clear() : sz.open.delete(0)), sz.storageOpenMinutes * 60_000);
      await setLastDone(sz);
      if (sz.resetMinutes > 0) resetLockedUntil = Date.now() + sz.resetMinutes * 60_000;
      finish('done');
      notify(p, 'green', sz.notifyMessage, success, 30);
      notifyFractions(sz, success);
    },
  });
}

async function setLastDone(sz: Szenario): Promise<void> {
  if (sz.cooldownHours <= 0) return;
  const until = new Date(Date.now() + (SZ_COOLDOWN_MS ?? sz.cooldownHours * 3_600_000));
  sz.cooldownUntil = until;
  try {
    await db().execute('UPDATE `szenario` SET `lastDone` = ? WHERE `id` = ?', [toDbDateTime(until), sz.id]);
  } catch (e) {
    log.error(`Szenario ${sz.id}: lastDone speichern fehlgeschlagen`, e);
  }
}

/* ---------- Cap-Anzeige ---------- */

/**
 * Gesamtprüfung 13.12.2026 (Perf., Fund 9): je Empfänger der zuletzt gesendete Stand – capTick (alle 2 s) sendet nur
 * bei Änderung (vorher an alle im Umkreis bei jedem Takt). Eintrag hängt am Spielerobjekt: eine neue Verbindung mit
 * derselben ID bekommt den Stand sofort. Sicherheitsnetz: unveränderter Stand spätestens nach CAP_RESEND_MS erneut
 * (z. B. nach Neuladen der Oberfläche).
 */
const capShown = new Map<number, { p: IvPlayer; payload: string; at: number }>();
export const CAP_RESEND_MS = 30_000;

/** Cap-Anzeige und -Grenze nur mit Startpunkt und bei Start durch eine Fraktion (nicht Zivilisten/Flecca) */
const hasCap = (run: Running): boolean => run.center !== null && run.starterFractionId !== 0;
const isStateSide = (c: Character): boolean => [2, 3, 7].includes(c.fractionId) || c.specialduty;

/**
 * Payload von szenario_cap_update. Abwärtskompatibel: stateCap/badCap wie bisher; neu (Betreiberwunsch 13.12.2026,
 * dynamisches Szenario-Cap) stateMax/badMax und badName (null = „Angreifer“ anzeigen).
 */
export function capPayload(stateCap: number, badCap: number, cap: CapRun | undefined, badName: string | null): string {
  return JSON.stringify(cap ? { stateCap, badCap, stateMax: cap.stateMax, badMax: cap.badMax, badName } : { stateCap, badCap });
}

/** Seite liegt länger als die Kulanzzeit über ihrer Grenze: Team + Spieler der Seite einmal informieren, keine Strafe */
function reportOver(run: Running, side: CapSide, count: number, inRange: readonly Character[]): void {
  const cap = run.cap!;
  const max = side === 'state' ? cap.stateMax : cap.badMax;
  const name = szenarios.get(run.id)?.name || `Szenario ${run.id}`;
  const text =
    `${name} gegen ${fractionLabel(run.starterFractionId)} (${run.starterFractionId}): ${side === 'state' ? 'Staat' : 'Angreifer'} seit über ` +
    `${CAP_SETTINGS.overGraceSeconds.get()} s über dem Cap (${count}/${max}).`;
  log.warn(`Cap überschritten: ${text}`);
  notifyTeam('Szenario-Cap', text, { onlyToggleChat: false, color: 'yellow', seconds: 20 });
  for (const c of inRange) {
    const own = side === 'state' ? isStateSide(c) : c.fractionId === run.starterFractionId;
    if (own) notify(c.player, 'red', 'Szenario', `Cap überschritten (${count}/${max})`, 15);
  }
}

/** SZCAP: Staatsfraktionen für Begegnung/Gefecht/Fahrzeuge (wie die Cap-Zählung: Fraktion 2/3/7) */
const STATE_SIDE_FRACTIONS: readonly number[] = [2, 3, 7];
/**
 * SZCAP: Staat-Seite für Begegnung/Gefecht/Lebende. Betreiber-Entscheidung 14.12.2026 („Nein nur die Specialduty mit
 * dabei sind, nicht die normalen mitglieder“): LSPD/FIB/Army (2/3/7) im Dienst; Mitglieder anderer Fraktionen (z. B.
 * DOJ/GOV 6 mit Secret Service) nur im Spezialdienst (`specialduty`, /specialdienst – setzt Dienst und Unit-Mitgliedschaft
 * `gtf` voraus). Spezialdienst wird zusätzlich an `duty` gebunden (applyDutyStatus hält beides zusammen – Absicherung).
 */
export const isStateOnDuty = (c: Pick<Character, 'fractionId' | 'duty' | 'specialduty'>): boolean =>
  c.duty && (c.specialduty || STATE_SIDE_FRACTIONS.includes(c.fractionId));
/** SZCAP: Seite eines Charakters in diesem Lauf (null = unbeteiligt) */
export function sideOf(run: Running, c: Character): CapSide | null {
  if (c.fractionId === run.starterFractionId) return 'bad';
  return isStateOnDuty(c) ? 'state' : null;
}
/** Position im Cap-Umkreis und in der Dimension des Laufs (SZCAP: Dimensionsprüfung) */
function inCapArea(run: Running, pos: Vec3, dimension: number): boolean {
  return run.center !== null && dimension === (run.dimension ?? 0) && d3(pos, run.center) <= SZ.capRadius.get();
}

/** Personen im Cap-Umkreis (lebend, verbunden) und Zählung je Seite – Cap-Anzeige und Abbruch-Wertung (Gesamtprüfung 13.12.2026) */
function sidesInRange(run: Running): { inRange: Character[]; stateCap: number; badCap: number } {
  if (!run.center) return { inRange: [], stateCap: 0, badCap: 0 };
  const inRange = [...characters.values()].filter((c) => !c.dead && isConnected(c.player) && inCapArea(run, c.player.position, c.player.dimension));
  return { inRange, stateCap: inRange.filter(isStateSide).length, badCap: inRange.filter((c) => c.fractionId === run.starterFractionId).length };
}

/** SZCAP: Mitglieder (aus inRange) und Fraktionsfahrzeuge je Seite im Umkreis */
function countSides(run: Running, inRange: readonly Character[]): SideCounts {
  const n: SideCounts = { stateMembers: 0, badMembers: 0, stateVehicles: 0, badVehicles: 0 };
  for (const c of inRange) {
    const side = sideOf(run, c);
    if (side === 'state') n.stateMembers++;
    else if (side === 'bad') n.badMembers++;
  }
  for (const v of allVehicles()) {
    // billige Prüfung zuerst: nur Fraktionsfahrzeuge der beiden Seiten
    const side: CapSide | null = v.fractionId === run.starterFractionId ? 'bad' : STATE_SIDE_FRACTIONS.includes(v.fractionId) ? 'state' : null;
    if (!side || !v.exists() || !inCapArea(run, v.position(), GetEntityRoutingBucket(v.entity))) continue;
    if (side === 'state') n.stateVehicles++;
    else n.badVehicles++;
  }
  return n;
}

/**
 * SZCAP: Lebende je Seite im Umkreis (nicht tot, nicht niedergestreckt) – Wertung beim Ende. Betreiber-Entscheidung
 * 14.12.2026: nur Gefechtsbeteiligte (markInvolved) derselben Seite, optional mit Zeitfenster szenario.capInvolvedMinutes.
 * Beteiligte außerhalb des Umkreises zählen nicht (Rückzug/Flucht = nicht mehr am Ort, Spec SZCAP).
 */
function aliveInvolvedInRange(run: Running, inRange: readonly Character[], nowMs: number): { state: number; bad: number } {
  const alive = { state: 0, bad: 0 };
  const cap = run.cap;
  if (!cap) return alive;
  const windowMs = CAP_SETTINGS.involvedMinutes.get() * 60_000;
  for (const c of inRange) {
    if (c.dead || c.smgKnockdown) continue;
    const side = sideOf(run, c);
    if (side && isInvolved(cap, c.characterId, side, nowMs, windowMs)) alive[side]++;
  }
  return alive;
}

/**
 * SZCAP: Treffer (hooks.playerHit aus weapons/damage.ts) → Gefecht, wenn Angreifer und Opfer verschiedenen Seiten
 * angehören und beide im Umkreis/in der Dimension des laufenden Szenarios sind. Kein Friendly Fire, keine Unbeteiligten,
 * keine Admins im Admindienst. Betreiber-Entscheidung 14.12.2026: jeder solche Treffer macht Schützen und Getroffenen zu
 * Beteiligten (markInvolved) – deshalb wird nach dem ersten Treffer weiter ausgewertet.
 */
export function onSzenarioHit(attacker: IvPlayer, victim: IvPlayer): void {
  const run = running;
  const cap = run?.cap;
  if (!run || !cap) return; // kein Szenario mit Cap – billigster Ausstieg
  const ac = characterOf(attacker);
  const vc = characterOf(victim);
  if (!ac || !vc || ac.aduty || vc.aduty) return;
  const as = sideOf(run, ac);
  const vs = sideOf(run, vc);
  if (!as || !vs || as === vs) return;
  if (!inCapArea(run, attacker.position, attacker.dimension) || !inCapArea(run, victim.position, victim.dimension)) return;
  const nowMs = Date.now();
  markInvolved(cap, ac.characterId, as, nowMs);
  markInvolved(cap, vc.characterId, vs, nowMs);
  if (markFight(cap)) log.info(`Szenario ${run.id} gegen Fraktion ${run.starterFractionId}: Gefecht erkannt (${as === 'state' ? 'Staat' : 'Angreifer'} trifft ${vc.characterId})`);
}


export function capTick(): void {
  const run = running;
  if (!run || !hasCap(run)) {
    if (capShown.size) hideCapAll();
    return;
  }
  const { inRange, stateCap, badCap } = sidesInRange(run);
  const cap = run.cap;
  if (cap) {
    const graceMs = CAP_SETTINGS.overGraceSeconds.get() * 1000;
    const nowMs = Date.now();
    if (trackCount(cap, 'state', stateCap, nowMs, graceMs)) reportOver(run, 'state', stateCap, inRange);
    if (trackCount(cap, 'bad', badCap, nowMs, graceMs)) reportOver(run, 'bad', badCap, inRange);
    // SZCAP: Begegnung (beide Seiten gleichzeitig präsent) und Spitzenwerte Mitglieder/Fahrzeuge
    if (trackEncounter(cap, countSides(run, inRange))) log.info(`Szenario ${run.id} gegen Fraktion ${run.starterFractionId}: Begegnung Staat/Angreifer`);
  }
  // Fraktionsname: die Angreifer sehen ihn immer, der Staat nur mit szenario.capShowFractionName (sonst „Angreifer“)
  const own = capPayload(stateCap, badCap, cap, fractionLabel(run.starterFractionId));
  const other = CAP_SETTINGS.showFractionName.get() ? own : capPayload(stateCap, badCap, cap, null);
  const now = new Set(inRange.map((c) => c.player.id));
  const nowMs = Date.now();
  for (const c of inRange) {
    const payload = c.fractionId === run.starterFractionId ? own : other;
    const last = capShown.get(c.player.id);
    if (last && last.p === c.player && last.payload === payload && nowMs - last.at < CAP_RESEND_MS) continue;
    c.player.triggerEvent('szenario_cap_update', payload);
    capShown.set(c.player.id, { p: c.player, payload, at: nowMs });
  }
  for (const c of characters.values()) {
    if (capShown.has(c.player.id) && !now.has(c.player.id)) {
      c.player.triggerEvent('szenario_cap_hide');
      capShown.delete(c.player.id);
    }
  }
}
function hideCapAll(): void {
  for (const c of characters.values()) if (capShown.has(c.player.id)) c.player.triggerEvent('szenario_cap_hide');
  capShown.clear();
}

/* ---------- Lager 5/6/11 ---------- */

const RULES: Record<number, (fid: number) => boolean> = {
  [SZ_HUMANLABS]: (fid) => fid >= 31,
  [SZ_STATEBANK]: (fid) => fid >= 11 && fid <= 30,
  [SZ_FLECCA]: (fid) => fid <= 0,
};

/** Offenes Lager am Standort (Bestand: Anzeige mit Offen-Prüfung, Entnahme ohne) */
export function openStorageAt(szId: number, c: Character): { sz: Szenario; idx: number } | null {
  const sz = szenarios.get(szId);
  if (!sz || !RULES[szId]!(c.fractionId)) return null;
  const idx = storageAt(sz, c.player.position);
  if (idx === null || !sz.open.has(idx)) return null;
  return { sz, idx };
}

function view(szId: number, c: Character) {
  const s = openStorageAt(szId, c);
  if (!s) return null;
  return { items: [...(s.sz.storages.get(s.idx) ?? new Map<number, number>()).entries()].filter(([, a]) => a > 0), maxWeight: 0 };
}

function release(szId: number, ctx: MoveContext): ReleaseResult {
  const s = openStorageAt(szId, ctx.c);
  if (!s) return 'abort';
  const bag = s.sz.storages.get(s.idx);
  const have = bag?.get(ctx.itemId) ?? 0;
  if (!bag || have - ctx.amount < 0) return 'fail';
  if (have - ctx.amount <= 0) bag.delete(ctx.itemId);
  else bag.set(ctx.itemId, have - ctx.amount);
  return 'ok';
}

function registerStorages(): void {
  const none = (found: ReadonlySet<ContainerKey>, keys: ContainerKey[]) => keys.every((k) => !found.has(k));
  registerContainer({
    key: 'humanLab',
    source: 'Inventory.cs: Human Labs (Szenario 1)',
    find: (_p, c, found) => (none(found, ['frac', 'camper', 'storage']) ? view(SZ_HUMANLABS, c) : null),
  });
  registerContainer({
    key: 'stateBank',
    source: 'Inventory.cs: Staatsbank (Szenario 2)',
    find: (_p, c, found) => (none(found, ['frac', 'camper', 'storage', 'humanLab']) ? view(SZ_STATEBANK, c) : null),
  });
  registerContainer({
    key: 'flecca',
    source: 'Inventory.cs: Flecca (Szenario 3)',
    find: (p, c, found) =>
      none(found, ['frac', 'humanLab', 'stateBank', 'storage', 'trunk', 'working', 'house', 'houseExpansion']) && GetVehiclePedIsIn(p.ped, false) === 0 && c.camperId === -1 ? view(SZ_FLECCA, c) : null,
  });
  // Hineinlegen in 5/6 war im Bestand gesperrt (kein accept → Platz nimmt nichts an)
  registerInventorySlot({ code: Inv.HumanLabs, name: 'Human Labs', release: (ctx) => release(SZ_HUMANLABS, ctx) });
  registerInventorySlot({ code: Inv.StateBank, name: 'Staatsbank', release: (ctx) => release(SZ_STATEBANK, ctx) });
  setLaboratorySlotFallback((ctx) => release(SZ_FLECCA, ctx));
}

/* ---------- B. Tresor-Hack (232) und Teleport ---------- */

export function useHackTool(p: IvPlayer, c: Character, random: () => number = Math.random): void {
  if (!c.inv.hasItem(HACK_ITEM)) return;
  for (const sz of szenarios.values()) {
    if (!sz.hasSafe || !sz.safePos || sz.safeTriggerItemId !== HACK_ITEM || d3(p.position, sz.safePos) > 1.5) continue;
    if (!fractionAllowed(sz, c.fractionId)) continue;
    if (running) {
      notify(p, 'red', 'Bank', 'Du kannst den Tresor derzeit nicht aufbrechen!');
      return;
    }
    if (!canStartUse(c)) return;
    const run: Running = { id: sz.id, starterFractionId: c.fractionId, center: null, characterId: c.characterId };
    running = run;
    startTimedUse(c, HACK_ITEM, {
      ...KNEEL,
      flag: 49,
      ms: sz.safeProgressSeconds * 1000,
      freeze: true,
      onCancel: () => {
        c.itemUse = false;
        if (running === run) running = null;
      },
      done: () => {
        c.itemUse = false;
        if (random() < SZ.hackConsume.get() / 100) c.inv.consumeOne(HACK_ITEM);
        notify(p, 'green', 'Inventar', 'Schloss gehackt!');
        p.triggerEvent('progress_visible', false);
        sz.openSafe = true;
        setTimeout(() => {
          sz.openSafe = false;
          if (running === run) running = null;
        }, sz.safeOpenMinutes * 60_000);
      },
    });
    return;
  }
}

export function pressESafeTeleport(p: IvPlayer): boolean {
  for (const sz of szenarios.values()) {
    if (!sz.openSafe || sz.safeTeleports.length < 2) continue;
    const [a, b] = sz.safeTeleports as [Vec3, Vec3];
    if (d3(p.position, a) <= 1.3) p.position = b;
    else if (d3(p.position, b) <= 1.3) p.position = a;
    else continue;
    return true;
  }
  return false;
}

/* ---------- D. Brechstange (77) ---------- */

function nearestBreakable(p: IvPlayer, c: Character): IvVehicle | null | 'blocked' {
  let best: IvVehicle | null = null;
  let bestDist = Infinity;
  for (const v of allVehicles()) {
    if (!v.exists()) continue;
    const dist = d3(p.position, v.position());
    if (dist > 3 || dist >= bestDist) continue;
    if (CAMPER_TYPES.has(v.typeId) && !((c.fractionId === Fraction.SAPD && c.gtf) || (c.fractionId === Fraction.FIB && c.fracRank >= 3))) return 'blocked';
    best = v;
    bestDist = dist;
  }
  return best;
}

function breakVehicle(p: IvPlayer, c: Character): void {
  const veh = nearestBreakable(p, c);
  if (!veh || veh === 'blocked') return;
  if (!canStartUse(c)) return;
  for (const o of characters.values()) {
    if (o.characterId !== veh.ownerCharacterId) continue;
    for (let i = 0; i < 3; i++) notify(o.player, 'red', 'Alarm', `Dein Fahrzeug ${veh.displayName} wird aufgebrochen!`, 120);
  }
  startTimedUse(c, CROWBAR_ITEM, {
    ...KNEEL,
    flag: 49,
    ms: crowbarVehicleMs(),
    freeze: true,
    done: () => {
      c.itemUse = false;
      veh.setLocked(false, false);
      notify(p, 'green', 'Fahrzeug', 'Du hast das Schloss aufgebrochen!');
      db()
        .execute('INSERT INTO `log_breaklock` (`characterID`, `vehID`) VALUES (?, ?)', [c.characterId, veh.id])
        .catch((e) => log.error('log_breakLock', e));
      p.triggerEvent('progress_visible', false);
      setTimeout(() => {
        if (!veh.exists()) return;
        const at = veh.position();
        for (const o of characters.values()) if (d3(o.player.position, at) <= 30) o.player.triggerEvent('veh_stopAlarm', NetworkGetNetworkIdFromEntity(veh.entity));
      }, 30_000);
      setTimeout(() => veh.setLocked(true, false), crowbarRelockMs());
    },
  });
}

export function useCrowbar(p: IvPlayer, c: Character): void {
  if (c.fractionId === Fraction.FIB) return breakVehicle(p, c);
  if (c.fractionId < 11 || d3(p.position, EVIDENCE_POS) > 1) return;
  if (running) {
    notify(p, 'red', 'Lager', 'Das Lager lässt sich derzeit nicht aufbrechen!');
    return;
  }
  if (onlineOnDuty(2) + onlineOnDuty(3) + onlineOnDuty(6) < evidenceMinState()) {
    notify(p, 'red', 'Lager', 'Die Kammer kann nicht aufgebrochen werden!');
    return;
  }
  if (!canStartUse(c)) return;
  const run: Running = { id: -1, starterFractionId: c.fractionId, center: null, characterId: c.characterId };
  running = run;
  const end = () => {
    if (running === run) running = null;
  };
  for (const o of characters.values()) if (STATE_FRACTIONS.includes(o.fractionId)) notify(o.player, 'red', 'Lager', 'Die Asservatenkammer wird aufgebrochen!', 30);
  notify(p, 'green', 'Lager', 'Du knackst das Schloss auf!');
  startTimedUse(c, CROWBAR_ITEM, {
    ...KNEEL,
    flag: 49,
    ms: evidenceBreakMs(),
    freeze: true,
    onCancel: () => {
      c.itemUse = false;
      end();
    },
    done: () => {
      c.itemUse = false;
      const waitMs = evidenceWaitMs();
      notify(p, 'green', 'Lager', `Ihr braucht noch ca ${Math.round(waitMs / 60_000)} Minuten bis das Schloss offen ist!`);
      p.triggerEvent('progress_visible', false);
      c.inv.consumeOne(CROWBAR_ITEM);
      const task = c.task;
      setTimeout(() => {
        if (c.task !== task || c.dead || !isConnected(p) || p.health <= 0) return end();
        lspdStorageOpen = true;
        notify(p, 'green', 'Lager', 'Du hast das Schloss aufgebrochen!');
        lockDoorsNear(EVIDENCE_POS, 30);
        setTimeout(() => {
          lspdStorageOpen = false;
          end();
        }, evidenceOpenMs());
      }, waitMs);
    },
  });
}

/* ---------- Anmeldung ---------- */

export function registerSzenarios(): void {
  setTorchFallback((p, c) => torchSzenario(p, c));
  registerItemUse(HACK_ITEM, (p, c) => useHackTool(p, c));
  registerItemUse(CROWBAR_ITEM, (p, c) => useCrowbar(p, c));
  onPressE('szenarioSafeTeleport', (p) => pressESafeTeleport(p));
  registerStorages();
  every('szenarioCap', 2000, capTick);
  registerSzenarioCapCommand();
  // SZCAP: Gefecht zwischen Staat und Angreifern erkennen
  hooks.playerHit.add('szenario', (attacker, victim) => onSzenarioHit(attacker, victim));
}

/** Für Tests */
export function setSzenarios(list: Szenario[]): void {
  szenarios.clear();
  for (const s of list) szenarios.set(s.id, s);
}
export function resetSzenarioState(): void {
  running = null;
  resetLockedUntil = 0;
  abortLockedUntil.clear();
  lspdStorageOpen = false;
  capShown.clear();
  resetSzenarioCapState();
}
