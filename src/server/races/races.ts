import { roundMoney } from '../../shared/math';
import { arg, cleanText } from '../../shared/validation';
import { logAdmin } from '../admin/log';
import { anticheatLog } from '../anticheat/report';
import { trackAchievement } from '../character/achievements';
import { characterOf, characters, type Character } from '../character/character';
import { rpLabel, rpName } from '../character/lookup';
import { command, joinFrom, tryInt, tryNum } from '../chat/registry';
import { db, type Queryable, type Row } from '../core/db';
import { expectCallback, onClient } from '../core/events';
import { logMoney } from '../core/gamelog';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, players, type IvPlayer } from '../core/player';
import { can, defineRights } from '../core/rights';
import { defineSetting, onSettingChange } from '../core/server-settings';
import { after, every, stop } from '../core/timers';
import { quickOverride } from '../core/tuning';
import { addBlip, addMarker, removeWorldItem } from '../core/world-entities';
import { invalidateRaceSeasonCache, raceSeasonView, seasonTrackView } from '../events/season-scoring';
import { onPressE } from '../keypress/press-e';
import { reachable } from '../phone/data';
import { canUseInside } from '../vehicles/access';
import { vehicleByEntity } from '../vehicles/vehicle';
import {
  buildRoute,
  classAllowed,
  CLASS_INPUT,
  dist,
  formatTime,
  isVehicleClass,
  lengthText,
  LIMITS,
  previousWeekKey,
  step,
  trackSummary,
  validateDraft,
  vehicleClassOf,
  VEHICLE_CLASSES,
  weekKey,
  type Checkpoint,
  type Draft,
  type Gate,
  type Progress,
  type Sample,
  type StepRules,
  type Track,
  type Vec3,
} from './races-core';

/**
 * RACE – Rennstrecken mit Bestzeiten (13.12.2026, Betreiberwunsch; Spezifikation docs/specs/RACE-rennstrecken.md).
 *
 * - Team (Recht „events.races“) legt Strecken ingame an: /strecke neu|cp|zurück|runden|klasse|fertig|abbrechen
 *   aus der eigenen Position; Verwaltung /strecke liste|an|aus|löschen, Zeiten ungültig /strecke zeit (events.raceTimes).
 * - Spieler: E am Start → NativeUI-Menü (Zeitfahren, Bestzeiten, optional Gruppenrennen-Lobby). Eigenes Fahrzeug,
 *   Fahrersitz, kein Startgeld. Der Client zeigt nur an (Checkpoints, HUD) – Fortschritt und Zeit misst der Server
 *   über Positionsproben im Intervall (races-core.ts `step`: Segment-Durchfahrt, Teleport-Grenze, Mindestzeit je
 *   Abschnitt). Abbruch bei Aussteigen, Fahrzeugwechsel, Tod, Dimension, Disconnect.
 * - Bestzeiten (persönlich, Top 10 gesamt, Top 10 der Woche) am Start und in der Handy-App „Rennen“.
 * - Optionale Wochenpreise (Standard 0) für die besten drei der Vorwoche je Strecke, idempotent über race_weekly_prizes.
 * - SEASON (14.12.2026): Saison-Rangliste je Strecke und Gesamtwertung über Punkte, Saisonende-Auswertung –
 *   events/season-scoring.ts (App-Reiter „Saison“, Event races_requestSeason).
 */
const log = createLogger('races');
const HEADER = 'Rennen';
const MENU_TTL = 2 * 60_000;
const CACHE_MS = 30_000;
const PRIZE_CHECK_MS = 60_000;

const R = defineRights('Events', {
  races: { label: 'Rennstrecken anlegen, aktivieren/deaktivieren, löschen (/strecke)', minRank: 6, roles: ['eventver'] },
  raceTimes: { label: 'Rennzeiten für ungültig erklären (/strecke zeit, /strecke zeiten)', minRank: 7, roles: ['eventver'] },
});
export const RACE_RIGHTS = R;

/* ---------- Einstellungen (/settings, Kategorie „Rennen“) ---------- */
const CAT = 'Rennen';
export const RACE_SETTINGS = {
  enabled: defineSetting({ key: 'races.enabled', label: 'Rennen: Zeitfahren und Gruppenrennen möglich', category: CAT, type: 'bool', default: true }),
  blips: defineSetting({ key: 'races.blips', label: 'Rennen: Blip und Marker am Start jeder Strecke', category: CAT, type: 'bool', default: true }),
  blipSprite: defineSetting({ key: 'races.blipSprite', label: 'Rennen: Blip-Symbol am Start (GTA-Sprite-ID)', category: CAT, type: 'int', default: 315, min: 1, max: 900 }),
  blipColor: defineSetting({ key: 'races.blipColor', label: 'Rennen: Blip-Farbe am Start (GTA-Farb-ID)', category: CAT, type: 'int', default: 46, min: 0, max: 85 }),
  startRadius: defineSetting({ key: 'races.startRadius', label: 'Rennen: Radius des Startpunkts (m)', category: CAT, type: 'number', default: 8, min: 3, max: 30, hint: 'E-Menü, Startprüfung, Ziellinie bei Rundkursen' }),
  sampleMs: defineSetting({ key: 'races.sampleMs', label: 'Rennen: Positionsprüfung alle … ms', category: CAT, type: 'int', default: 1000, min: 500, max: 5000, hint: 'serverseitig; kleiner = genauer, mehr Last' }),
  maxSpeed: defineSetting({ key: 'races.maxSpeed', label: 'Rennen: höchste plausible Geschwindigkeit (m/s)', category: CAT, type: 'number', default: 110, min: 30, max: 300, hint: '110 m/s ≈ 396 km/h; schneller = Teleport/Cheat, Lauf ungültig' }),
  tolerance: defineSetting({ key: 'races.tolerance', label: 'Rennen: Zusatzradius der Checkpoints bei der Prüfung (m)', category: CAT, type: 'number', default: 6, min: 0, max: 30 }),
  minSectionMs: defineSetting({ key: 'races.minSectionMs', label: 'Rennen: Mindestzeit je Abschnitt (ms)', category: CAT, type: 'int', default: 300, min: 0, max: 10_000, hint: 'zusätzlich zur Mindestzeit aus Entfernung ÷ Höchstgeschwindigkeit' }),
  maxMinutes: defineSetting({ key: 'races.maxMinutes', label: 'Rennen: Zeitlimit je Lauf (Minuten)', category: CAT, type: 'int', default: 20, min: 1, max: 120 }),
  countdownSeconds: defineSetting({ key: 'races.countdownSeconds', label: 'Rennen: Countdown vor dem Start (s)', category: CAT, type: 'int', default: 5, min: 3, max: 15 }),
  cpRadiusDefault: defineSetting({ key: 'races.cpRadiusDefault', label: 'Rennen: Standardradius neuer Checkpoints (m)', category: CAT, type: 'number', default: 8, min: 3, max: 30 }),
  cpRadiusMin: defineSetting({ key: 'races.cpRadiusMin', label: 'Rennen: kleinster Checkpoint-Radius (m)', category: CAT, type: 'number', default: 3, min: 1, max: 30 }),
  cpRadiusMax: defineSetting({ key: 'races.cpRadiusMax', label: 'Rennen: größter Checkpoint-Radius (m)', category: CAT, type: 'number', default: 30, min: 3, max: 60 }),
  minGap: defineSetting({ key: 'races.minGap', label: 'Rennen: Mindestabstand benachbarter Checkpoints (m)', category: CAT, type: 'number', default: 15, min: 5, max: 200 }),
  maxCheckpoints: defineSetting({ key: 'races.maxCheckpoints', label: 'Rennen: höchstens Checkpoints je Strecke', category: CAT, type: 'int', default: 60, min: 2, max: 200 }),
  maxTracks: defineSetting({ key: 'races.maxTracks', label: 'Rennen: höchstens Strecken', category: CAT, type: 'int', default: 50, min: 1, max: 500 }),
  restartSeconds: defineSetting({ key: 'races.restartSeconds', label: 'Rennen: Wartezeit bis zum nächsten Start (s)', category: CAT, type: 'int', default: 5, min: 0, max: 300 }),
  group: defineSetting({ key: 'races.group', label: 'Rennen: Gruppenrennen (Lobby am Start)', category: CAT, type: 'bool', default: true }),
  groupMax: defineSetting({ key: 'races.groupMax', label: 'Rennen: höchstens Fahrer je Gruppenrennen', category: CAT, type: 'int', default: 8, min: 2, max: 16 }),
  lobbySeconds: defineSetting({ key: 'races.lobbySeconds', label: 'Rennen: Lobby offen (s), danach Autostart', category: CAT, type: 'int', default: 60, min: 15, max: 600 }),
  groupStartRadius: defineSetting({ key: 'races.groupStartRadius', label: 'Rennen: Umkreis des Startfelds bei Gruppenrennen (m)', category: CAT, type: 'number', default: 35, min: 8, max: 100 }),
  announceRange: defineSetting({ key: 'races.announceRange', label: 'Rennen: Lobby-Hinweis an Spieler im Umkreis (m)', category: CAT, type: 'number', default: 80, min: 0, max: 500 }),
  prize1: defineSetting({ key: 'races.prize1', label: 'Rennen: Wochenpreis Platz 1 je Strecke ($)', category: CAT, type: 'int', default: 0, min: 0, max: 100_000, hint: '0 = aus; Auszahlung aufs Konto nach Wochenwechsel' }),
  prize2: defineSetting({ key: 'races.prize2', label: 'Rennen: Wochenpreis Platz 2 je Strecke ($)', category: CAT, type: 'int', default: 0, min: 0, max: 100_000 }),
  prize3: defineSetting({ key: 'races.prize3', label: 'Rennen: Wochenpreis Platz 3 je Strecke ($)', category: CAT, type: 'int', default: 0, min: 0, max: 100_000 }),
  prizeMinDrivers: defineSetting({ key: 'races.prizeMinDrivers', label: 'Rennen: Wochenpreis nur ab so vielen Fahrern je Strecke', category: CAT, type: 'int', default: 3, min: 1, max: 100 }),
};
const S = RACE_SETTINGS;
/** Schnellmodus: Lobby nur 15 s offen (Gruppenrennen allein/zu zweit schnell testbar) */
const LOBBY_TEST_S = quickOverride('Rennen: Lobbyzeit (s)', 'races.lobbySeconds', 15);
const lobbyMs = () => (LOBBY_TEST_S ?? S.lobbySeconds.get()) * 1000;

/* ---------- Zustand ---------- */
const tracks = new Map<number, Track>();
/** Blip/Marker je Strecke */
const trackWorld = new Map<number, number[]>();

type Mode = 'solo' | 'group';
interface Run {
  c: Character;
  track: Track;
  route: Gate[];
  vehicle: number;
  model: string;
  mode: Mode;
  lobby: Lobby | null;
  phase: 'countdown' | 'running';
  goAt: number;
  prog: Progress;
  last: Sample;
}
/** characterId → Lauf */
const runs = new Map<number, Run>();

interface LobbyResult {
  characterId: number;
  name: string;
  ms: number | null;
}
interface Lobby {
  track: Track;
  host: number;
  /** characterIds in Beitrittsreihenfolge */
  members: number[];
  expiresAt: number;
  state: 'open' | 'running';
  /** characterIds, deren Lauf noch nicht beendet ist */
  pending: Set<number>;
  results: LobbyResult[];
  finished: number;
}
/** trackId → Lobby */
const lobbies = new Map<number, Lobby>();
/** characterId → Lobby (offen oder laufend) */
const lobbyOf = new Map<number, Lobby>();
/** Spieler-ID → Strecke des zuletzt geöffneten Menüs (der Client nennt keine Strecke) */
const menuTrack = new Map<number, number>();
/** characterId → Entwurf */
const drafts = new Map<number, Draft>();
/** characterId → frühester nächster Start (ms) */
const nextStart = new Map<number, number>();

let now: () => number = () => Date.now();
let settledWeek = '';
let settling = false;

const charById = (id: number): Character | undefined => {
  for (const c of characters.values()) if (c.characterId === id) return c;
  return undefined;
};
const active = (c: Character) => isConnected(c.player) && characterOf(c.player) === c;
const stepRules = (): StepRules => ({ maxSpeed: S.maxSpeed.get(), tolerance: S.tolerance.get(), minSectionMs: S.minSectionMs.get() });
const round2 = (v: number) => Math.round(v * 100) / 100;

/* ---------- Laden und Welt ---------- */
function rowToTrack(r: Row, cps: Checkpoint[]): Track | null {
  const kind = String(r.kind ?? '');
  const vc = String(r.vehicle_class ?? 'any');
  if ((kind !== 'sprint' && kind !== 'circuit') || !isVehicleClass(vc) || cps.length < 2) return null;
  return {
    id: Number(r.id),
    name: String(r.name ?? ''),
    start: { x: Number(r.start_x), y: Number(r.start_y), z: Number(r.start_z) },
    heading: Number(r.start_heading) || 0,
    kind,
    laps: kind === 'circuit' ? Math.max(2, Number(r.laps) || 2) : 1,
    vehicleClass: vc,
    lengthM: Number(r.length_m) || 0,
    enabled: Number(r.enabled) === 1,
    checkpoints: cps,
  };
}

/** Strecken laden (Serverstart) */
export async function loadRaces(q: Queryable = db()): Promise<number> {
  const rows = await q.query(
    'SELECT `id`, `name`, `start_x`, `start_y`, `start_z`, `start_heading`, `kind`, `laps`, `vehicle_class`, `length_m`, `enabled` FROM `race_tracks` WHERE `deleted_at` IS NULL',
  );
  const cpRows = await q.query(
    'SELECT c.`track_id`, c.`idx`, c.`x`, c.`y`, c.`z`, c.`radius` FROM `race_checkpoints` c JOIN `race_tracks` t ON t.`id` = c.`track_id` WHERE t.`deleted_at` IS NULL ORDER BY c.`track_id`, c.`idx`',
  );
  const byTrack = new Map<number, Checkpoint[]>();
  for (const r of cpRows) {
    const id = Number(r.track_id);
    byTrack.set(id, [...(byTrack.get(id) ?? []), { x: Number(r.x), y: Number(r.y), z: Number(r.z), radius: Number(r.radius) || 8 }]);
  }
  tracks.clear();
  for (const r of rows) {
    const t = rowToTrack(r, byTrack.get(Number(r.id)) ?? []);
    if (t) tracks.set(t.id, t);
    else log.warn(`Rennstrecke #${String(r.id)} ungültig (Art/Klasse/Checkpoints) – übersprungen`);
  }
  return tracks.size;
}

function clearWorld(trackId: number): void {
  for (const id of trackWorld.get(trackId) ?? []) removeWorldItem(id);
  trackWorld.delete(trackId);
}
function placeWorld(t: Track): void {
  clearWorld(t.id);
  if (!t.enabled || !S.blips.get()) return;
  trackWorld.set(t.id, [
    addBlip(S.blipSprite.get(), t.start, 0.8, S.blipColor.get(), `Rennstrecke: ${t.name}`, 255, true, 'other'),
    addMarker(1, { x: t.start.x, y: t.start.y, z: t.start.z - 1 }, 3, { r: 79, g: 140, b: 255, a: 110 }, 60),
  ]);
}
function refreshWorld(): void {
  for (const id of [...trackWorld.keys()]) clearWorld(id);
  for (const t of tracks.values()) placeWorld(t);
}

/* ---------- Voraussetzungen ---------- */
type Eligible = { ok: { vehicle: number; model: string } } | { error: string };

/** Darf c auf dieser Strecke starten? `range` = erlaubter Abstand zum Start (m). */
export function eligible(p: IvPlayer, c: Character, track: Track, range: number): Eligible {
  if (!S.enabled.get()) return { error: 'Rennen sind gerade deaktiviert.' };
  if (!tracks.has(track.id) || !track.enabled) return { error: 'Die Strecke ist gerade gesperrt.' };
  if (p.dimension !== 0) return { error: 'Hier kann kein Rennen starten.' };
  if (c.dead) return { error: 'Du bist bewusstlos.' };
  if (c.cuffed || c.policeCuffed) return { error: 'Du bist gefesselt.' };
  if (c.inPaintball || c.fracFight || c.adminJail || c.cpjail) return { error: 'Das geht gerade nicht.' };
  if (p.distanceTo(track.start) > range) return { error: 'Du bist nicht am Start.' };
  const veh = GetVehiclePedIsIn(p.ped, false);
  if (!veh) return { error: 'Dafür brauchst du dein Fahrzeug.' };
  if (GetPedInVehicleSeat(veh, -1) !== p.ped) return { error: 'Du musst am Steuer sitzen.' };
  const v = vehicleByEntity(veh);
  const access = v ? canUseInside(c, v) : null;
  // „eigenes Fahrzeug“: Besitzer, Schlüssel oder Firmenschlüssel – keine Fraktions-, Job-, Miet- oder Testfahrzeuge
  if (!v || access === null || access === 'fraction') return { error: 'Zeitfahren geht nur mit deinem eigenen Fahrzeug.' };
  if (!classAllowed(track.vehicleClass, vehicleClassOf(v.modelName, v.vehicleType))) return { error: `Auf dieser Strecke nur: ${VEHICLE_CLASSES[track.vehicleClass]}.` };
  return { ok: { vehicle: veh, model: v.modelName.slice(0, 32) } };
}

function busyError(c: Character): string | null {
  if (runs.has(c.characterId)) return 'Du fährst bereits ein Rennen.';
  if (lobbyOf.has(c.characterId)) return 'Du bist bereits in einer Lobby.';
  const until = nextStart.get(c.characterId) ?? 0;
  if (until > now()) return `Warte noch ${Math.ceil((until - now()) / 1000)} s bis zum nächsten Start.`;
  return null;
}

/* ---------- Ablauf eines Laufs ---------- */
function newRun(c: Character, track: Track, veh: { vehicle: number; model: string }, mode: Mode, lobby: Lobby | null): Run {
  const t = now();
  return {
    c,
    track,
    route: buildRoute(track, S.startRadius.get()),
    vehicle: veh.vehicle,
    model: veh.model,
    mode,
    lobby,
    phase: 'countdown',
    goAt: t,
    prog: { next: 0, lastT: t, lastGate: { ...track.start, radius: 0 } },
    last: { pos: c.player.position, t },
  };
}

/** Countdown für einen oder mehrere Läufe (Gruppe: gemeinsamer Startzeitpunkt) */
function beginCountdown(list: Run[]): void {
  const seconds = S.countdownSeconds.get();
  for (const run of list) {
    runs.set(run.c.characterId, run);
    run.c.player.triggerEvent('race_countdown', JSON.stringify({ name: run.track.name, seconds, total: run.route.length, laps: run.track.kind === 'circuit' ? run.track.laps : 1 }));
  }
  after(seconds * 1000, () => go(list));
}

/** Startsignal: Ort, Fahrzeug und Sitz erneut prüfen; ab hier läuft die Zeit (Serverzeit) */
export function go(list: readonly Run[]): void {
  const t = now();
  for (const run of list) {
    if (runs.get(run.c.characterId) !== run || run.phase !== 'countdown') continue;
    const p = run.c.player;
    if (!active(run.c)) {
      endRun(run, null, false);
      continue;
    }
    const range = (run.mode === 'group' ? S.groupStartRadius.get() : S.startRadius.get()) + 10;
    const veh = GetVehiclePedIsIn(p.ped, false);
    if (veh !== run.vehicle || GetPedInVehicleSeat(veh, -1) !== p.ped || p.distanceTo(run.track.start) > range || run.c.dead || p.dimension !== 0) {
      abortRun(run, 'Fehlstart – du warst beim Startsignal nicht mit deinem Fahrzeug am Start.');
      continue;
    }
    run.phase = 'running';
    run.goAt = t;
    run.prog = { next: 0, lastT: t, lastGate: { ...run.track.start, radius: 0 } };
    run.last = { pos: p.position, t };
    p.triggerEvent(
      'race_go',
      JSON.stringify({
        name: run.track.name,
        laps: run.track.kind === 'circuit' ? run.track.laps : 1,
        total: run.route.length,
        gates: run.route.map((g) => [round2(g.x), round2(g.y), round2(g.z), g.radius, g.finish ? 1 : 0, g.lap]),
      }),
    );
  }
}

/** Lauf aus dem Zustand nehmen; Gruppe benachrichtigen. ms = Zielzeit oder null (abgebrochen). */
function endRun(run: Run, ms: number | null, cooldown = true): void {
  if (runs.get(run.c.characterId) === run) runs.delete(run.c.characterId);
  if (cooldown) nextStart.set(run.c.characterId, now() + S.restartSeconds.get() * 1000);
  if (run.lobby) lobbyRunEnded(run.lobby, run.c, ms);
}

export function abortRun(run: Run, reason: string): void {
  endRun(run, null);
  if (active(run.c)) {
    run.c.player.triggerEvent('race_stop', reason);
    notify(run.c.player, 'red', HEADER, reason);
  }
}

/** Unplausible Bewegung: Lauf ungültig, Eintrag im Anti-Cheat-Log – kein Strike, kein Bann */
function invalidRun(run: Run, detail: string): void {
  log.warn(`Rennen „${run.track.name}“ #${run.track.id} ungültig für ${rpLabel(run.c)}: ${detail}`);
  anticheatLog(run.c, `Rennen „${run.track.name}“ (#${run.track.id}) ungültig: ${detail}`);
  abortRun(run, 'Lauf ungültig – unplausible Bewegung erkannt. Die Zeit zählt nicht.');
}

/** Eine Positionsprobe eines laufenden Laufs; liefert die Zielzeit (ms), wenn das Ziel erreicht ist */
function sampleRun(run: Run, t: number): number | void {
  const c = run.c;
  const p = c.player;
  if (!active(c)) return endRun(run, null, false);
  if (!tracks.has(run.track.id) || !run.track.enabled) return abortRun(run, 'Rennen abgebrochen – die Strecke wurde gesperrt.');
  if (!S.enabled.get()) return abortRun(run, 'Rennen abgebrochen – Rennen wurden deaktiviert.');
  if (c.dead || p.health <= 0) return abortRun(run, 'Rennen abgebrochen – du bist verunglückt.');
  if (c.cuffed || c.policeCuffed) return abortRun(run, 'Rennen abgebrochen.');
  if (p.dimension !== 0) return abortRun(run, 'Rennen abgebrochen – du hast die Welt gewechselt.');
  const veh = GetVehiclePedIsIn(p.ped, false);
  if (veh === 0) return abortRun(run, 'Rennen abgebrochen – du bist ausgestiegen.');
  if (veh !== run.vehicle) return abortRun(run, 'Rennen abgebrochen – Fahrzeugwechsel.');
  if (GetPedInVehicleSeat(veh, -1) !== p.ped) return abortRun(run, 'Rennen abgebrochen – du sitzt nicht mehr am Steuer.');
  if (t - run.goAt > S.maxMinutes.get() * 60_000) return abortRun(run, 'Rennen abgebrochen – Zeitlimit überschritten.');
  // Vom Server veranlasster Ortswechsel (Admin-Teleport usw.): nur abbrechen, nicht als Cheat werten
  if (p.lastServerMove > run.last.t) return abortRun(run, 'Rennen abgebrochen – du wurdest versetzt.');
  const cur: Sample = { pos: p.position, t };
  const res = step(run.route, run.prog, run.last, cur, stepRules());
  if (res.kind === 'teleport') return invalidRun(run, `${res.meters} m in ${t - run.last.t} ms (erlaubt ${res.allowed} m)`);
  if (res.kind === 'tooFast') return invalidRun(run, `Abschnitt ${res.gate + 1} in ${res.ms} ms (mindestens ${res.minMs} ms)`);
  run.last = cur;
  if (res.crossed.length === 0) return;
  const lastCross = res.crossed[res.crossed.length - 1]!;
  if (run.prog.next >= run.route.length) return lastCross.t - run.goAt;
  p.triggerEvent('race_progress', JSON.stringify({ next: run.prog.next, elapsed: lastCross.t - run.goAt, lap: run.route[run.prog.next]!.lap }));
}

function finishRun(run: Run, ms: number): void {
  const place = run.lobby ? ++run.lobby.finished : null;
  endRun(run, ms);
  run.c.player.triggerEvent('race_finish', JSON.stringify({ ms, place }));
  void saveTime(run, ms, place).catch((e) => {
    log.error(`Rennzeit speichern (${rpLabel(run.c)}, Strecke #${run.track.id})`, e);
    if (active(run.c)) notify(run.c.player, 'red', HEADER, `Ziel in ${formatTime(ms)} – die Zeit konnte nicht gespeichert werden.`);
  });
}

/** Zielzeit speichern und dem Fahrer seine Platzierung melden */
export async function saveTime(run: Run, ms: number, place: number | null, q: Queryable = db()): Promise<void> {
  const c = run.c;
  const before = await personalBest(run.track.id, c.characterId, q);
  const week = weekKey(new Date(now()));
  // Erfolge (ACH): Wochenführung vor dem Speichern – zählt nur, wenn die Führung neu (zurück)erobert wird
  const weekLeaderBefore = (await topLists(run.track.id, q)).week[0]?.characterId ?? null;
  await q.execute('INSERT INTO `race_times` (`track_id`, `character_id`, `time_ms`, `mode`, `place`, `vehicle_model`, `week_key`) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    run.track.id,
    c.characterId,
    Math.round(ms),
    run.mode,
    place,
    run.model,
    week,
  ]);
  cache.delete(run.track.id);
  invalidateRaceSeasonCache(); // SEASON: Saison-Ranglisten neu berechnen
  const lists = await topLists(run.track.id, q);
  const parts = [`Ziel! ${formatTime(ms)} auf „${run.track.name}“${place !== null ? ` – Platz ${place}` : ''}.`];
  if (before === null) parts.push('Deine erste Zeit auf dieser Strecke.');
  else if (ms < before) parts.push(`Neue persönliche Bestzeit (vorher ${formatTime(before)}).`);
  else parts.push(`Deine Bestzeit: ${formatTime(before)}.`);
  const all = lists.all.findIndex((e) => e.characterId === c.characterId && e.ms === Math.round(ms));
  if (all >= 0) parts.push(`Platz ${all + 1} der Bestenliste!`);
  const wk = lists.week.findIndex((e) => e.characterId === c.characterId && e.ms === Math.round(ms));
  if (wk >= 0) parts.push(`Platz ${wk + 1} dieser Woche.`);
  if (active(c)) notify(c.player, 'green', HEADER, parts.join(' '), 20);
  trackAchievement(c, 'racesFinished'); // Erfolge (ACH): nur gespeicherte, gültige Zielzeiten
  if (wk === 0 && weekLeaderBefore !== c.characterId) trackAchievement(c, 'raceWeeklyBests');
}

/* ---------- Bestzeiten ---------- */
export interface BoardEntry {
  characterId: number;
  name: string;
  ms: number;
}
interface Lists {
  all: BoardEntry[];
  week: BoardEntry[];
  weekKey: string;
  at: number;
}
const cache = new Map<number, Lists>();

const nameOf = (r: Row) => {
  const n = `${String(r.firstname ?? '').trim()} ${String(r.lastname ?? '').trim()}`.trim();
  return n || 'Unbekannt';
};

async function board(trackId: number, week: string | null, q: Queryable): Promise<BoardEntry[]> {
  const rows = await q.query(
    `SELECT x.\`character_id\`, x.\`best\`, c.\`firstname\`, c.\`lastname\` FROM (SELECT \`character_id\`, MIN(\`time_ms\`) AS \`best\` FROM \`race_times\` WHERE \`track_id\` = ? AND \`invalidated_at\` IS NULL${week ? ' AND `week_key` = ?' : ''} GROUP BY \`character_id\` ORDER BY \`best\` ASC, \`character_id\` ASC LIMIT 10) x LEFT JOIN \`characters\` c ON c.\`id\` = x.\`character_id\` ORDER BY x.\`best\` ASC, x.\`character_id\` ASC`,
    week ? [trackId, week] : [trackId],
  );
  return rows.map((r) => ({ characterId: Number(r.character_id), name: nameOf(r), ms: Number(r.best) }));
}

/** Top 10 gesamt und der laufenden Woche (je Charakter die beste Zeit), 30 s zwischengespeichert */
export async function topLists(trackId: number, q: Queryable = db()): Promise<Lists> {
  const week = weekKey(new Date(now()));
  const hit = cache.get(trackId);
  if (hit && hit.weekKey === week && now() - hit.at < CACHE_MS) return hit;
  const lists: Lists = { all: await board(trackId, null, q), week: await board(trackId, week, q), weekKey: week, at: now() };
  cache.set(trackId, lists);
  return lists;
}

export async function personalBest(trackId: number, characterId: number, q: Queryable = db()): Promise<number | null> {
  const [r] = await q.query('SELECT MIN(`time_ms`) AS `best` FROM `race_times` WHERE `track_id` = ? AND `character_id` = ? AND `invalidated_at` IS NULL', [trackId, characterId]);
  const v = r?.best;
  return v === null || v === undefined ? null : Number(v);
}

/** Kurzfassung für E am Start */
async function bestText(c: Character, t: Track): Promise<string> {
  const lists = await topLists(t.id);
  const mine = await personalBest(t.id, c.characterId);
  const top = lists.all.slice(0, 3).map((e, i) => `${i + 1}. ${e.name} ${formatTime(e.ms)}`);
  const parts = [`„${t.name}“: ${top.length ? top.join(' · ') : 'noch keine Zeiten'}`];
  if (lists.week[0]) parts.push(`Woche: ${lists.week[0].name} ${formatTime(lists.week[0].ms)}`);
  parts.push(mine === null ? 'Du: noch keine Zeit' : `Du: ${formatTime(mine)}`);
  return `${parts.join(' | ')}. Alle Zeiten in der Handy-App „Rennen“.`;
}

/* ---------- Gruppenrennen ---------- */
function nearbyPlayers(pos: Vec3, range: number): IvPlayer[] {
  return players.all().filter((o) => o.dimension === 0 && o.distanceTo(pos) <= range);
}

export function openLobby(p: IvPlayer, c: Character, track: Track): string | null {
  if (!S.group.get()) return 'Gruppenrennen sind gerade deaktiviert.';
  const busy = busyError(c);
  if (busy) return busy;
  if (lobbies.has(track.id)) return 'Auf dieser Strecke ist schon eine Lobby offen.';
  const e = eligible(p, c, track, S.startRadius.get());
  if ('error' in e) return e.error;
  const lobby: Lobby = { track, host: c.characterId, members: [c.characterId], expiresAt: now() + lobbyMs(), state: 'open', pending: new Set(), results: [], finished: 0 };
  lobbies.set(track.id, lobby);
  lobbyOf.set(c.characterId, lobby);
  const secs = Math.round(lobbyMs() / 1000);
  notify(p, 'green', HEADER, `Lobby auf „${track.name}“ eröffnet. Start in ${secs} s oder über das Menü am Start (ab 2 Fahrern).`);
  const range = S.announceRange.get();
  if (range > 0) {
    for (const o of nearbyPlayers(track.start, range)) {
      if (o === p) continue;
      notify(o, 'yellow', HEADER, `${rpName(c)} sucht Gegner auf „${track.name}“ – E am Start zum Beitreten (${secs} s, eigenes Fahrzeug).`, 15);
    }
  }
  return null;
}

export function joinLobby(p: IvPlayer, c: Character, track: Track): string | null {
  const lobby = lobbies.get(track.id);
  if (!lobby || lobby.state !== 'open') return 'Hier ist keine offene Lobby.';
  const busy = busyError(c);
  if (busy) return busy;
  if (lobby.members.length >= S.groupMax.get()) return 'Die Lobby ist voll.';
  const e = eligible(p, c, track, S.groupStartRadius.get());
  if ('error' in e) return e.error;
  lobby.members.push(c.characterId);
  lobbyOf.set(c.characterId, lobby);
  tellLobby(lobby, `${rpName(c)} ist dabei (${lobby.members.length}/${S.groupMax.get()}).`, c.characterId);
  notify(p, 'green', HEADER, `Du bist in der Lobby auf „${track.name}“ (${lobby.members.length}/${S.groupMax.get()}).`);
  return null;
}

function tellLobby(lobby: Lobby, text: string, except = 0, color = 'yellow'): void {
  for (const id of lobby.members) {
    if (id === except) continue;
    const m = charById(id);
    if (m && active(m)) notify(m.player, color, HEADER, text);
  }
}

function dissolve(lobby: Lobby, text: string | null): void {
  if (lobbies.get(lobby.track.id) === lobby) lobbies.delete(lobby.track.id);
  if (text) tellLobby(lobby, text, 0, 'red');
  for (const id of lobby.members) if (lobbyOf.get(id) === lobby) lobbyOf.delete(id);
}

/** Offene Lobby verlassen (laufendes Rennen: Lauf abbrechen) */
export function leaveLobby(c: Character, silent = false): boolean {
  const lobby = lobbyOf.get(c.characterId);
  if (!lobby) return false;
  if (lobby.state === 'running') {
    const run = runs.get(c.characterId);
    if (run) {
      if (silent) endRun(run, null, false);
      else abortRun(run, 'Du hast das Gruppenrennen verlassen.');
    }
    return true;
  }
  lobby.members = lobby.members.filter((id) => id !== c.characterId);
  lobbyOf.delete(c.characterId);
  if (lobby.members.length === 0) {
    dissolve(lobby, null);
    return true;
  }
  if (lobby.host === c.characterId) lobby.host = lobby.members[0]!;
  const host = charById(lobby.host);
  tellLobby(lobby, `${rpName(c)} hat die Lobby verlassen (${lobby.members.length}/${S.groupMax.get()}).${host ? ` Startet: ${rpName(host)}.` : ''}`);
  return true;
}

/** Gruppenrennen starten (Ersteller per Menü oder automatisch nach Ablauf der Lobbyzeit) */
export function startLobby(lobby: Lobby): string | null {
  if (lobby.state !== 'open' || lobbies.get(lobby.track.id) !== lobby) return 'Die Lobby gibt es nicht mehr.';
  const ready: Run[] = [];
  for (const id of [...lobby.members]) {
    const m = charById(id);
    if (!m || !active(m)) {
      lobby.members = lobby.members.filter((x) => x !== id);
      lobbyOf.delete(id);
      continue;
    }
    const e = eligible(m.player, m, lobby.track, S.groupStartRadius.get());
    if ('error' in e) {
      lobby.members = lobby.members.filter((x) => x !== id);
      lobbyOf.delete(id);
      notify(m.player, 'red', HEADER, `Du bist nicht im Gruppenrennen: ${e.error}`);
      continue;
    }
    ready.push(newRun(m, lobby.track, e.ok, 'group', lobby));
  }
  if (ready.length < 2) {
    dissolve(lobby, 'Gruppenrennen abgesagt – zu wenige Fahrer am Start. Du kannst solo fahren.');
    return 'Zu wenige Fahrer am Start (mindestens 2).';
  }
  lobby.state = 'running';
  lobby.pending = new Set(ready.map((r) => r.c.characterId));
  lobby.results = [];
  lobby.finished = 0;
  beginCountdown(ready);
  log.info(`Gruppenrennen „${lobby.track.name}“ #${lobby.track.id} mit ${ready.length} Fahrern gestartet`);
  return null;
}

function lobbyRunEnded(lobby: Lobby, c: Character, ms: number | null): void {
  if (!lobby.pending.delete(c.characterId)) return;
  lobby.results.push({ characterId: c.characterId, name: rpName(c), ms });
  if (lobby.pending.size > 0) return;
  const ranked = lobby.results.filter((r) => r.ms !== null).sort((a, b) => a.ms! - b.ms!);
  const out = lobby.results.filter((r) => r.ms === null);
  const text = [...ranked.map((r, i) => `${i + 1}. ${r.name} ${formatTime(r.ms!)}`), ...out.map((r) => `${r.name} ausgeschieden`)].join(' · ');
  for (const r of lobby.results) {
    const m = charById(r.characterId);
    if (m && active(m)) notify(m.player, 'yellow', HEADER, `Ergebnis „${lobby.track.name}“: ${text}`, 25);
  }
  // Erfolge (ACH): Sieg nur mit gültiger Zielzeit gegen mindestens einen weiteren Starter
  if (ranked[0] && lobby.results.length >= 2) trackAchievement(charById(ranked[0].characterId), 'raceGroupWins');
  dissolve(lobby, null);
}

/* ---------- Takt ---------- */
/** Positionsproben aller laufenden Läufe, Lobby-Autostart */
export function raceTick(): void {
  if (runs.size === 0 && lobbies.size === 0) return;
  const t = now();
  const finished: { run: Run; ms: number }[] = [];
  for (const run of [...runs.values()]) {
    if (run.phase !== 'running' || runs.get(run.c.characterId) !== run) continue;
    try {
      const ms = sampleRun(run, t);
      if (typeof ms === 'number') finished.push({ run, ms });
    } catch (e) {
      log.error(`Rennprobe ${rpLabel(run.c)}`, e);
      abortRun(run, 'Rennen abgebrochen (Fehler).');
    }
  }
  // Ziel in derselben Probe: nach Zielzeit werten (Platz im Gruppenrennen); spätere Proben liegen zeitlich immer danach
  finished.sort((a, b) => a.ms - b.ms);
  for (const f of finished) finishRun(f.run, f.ms);
  for (const lobby of [...lobbies.values()]) {
    if (lobby.state !== 'open' || t < lobby.expiresAt) continue;
    const err = startLobby(lobby);
    if (err) log.info(`Lobby „${lobby.track.name}“ aufgelöst: ${err}`);
  }
}

/* ---------- Wochenpreise ---------- */
type TxDb = Queryable & { transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> };

/** Preise der Vorwoche auszahlen (idempotent je Strecke/Woche/Platz). Liefert die Zahl der Auszahlungen. */
export async function settleWeeklyPrizes(at: Date = new Date(now()), q: TxDb = db()): Promise<number> {
  const prizes = [S.prize1.get(), S.prize2.get(), S.prize3.get()].map((v) => Math.max(0, roundMoney(v)));
  if (prizes.every((v) => v <= 0)) return 0;
  const week = previousWeekKey(at);
  if (settledWeek === week || settling) return 0;
  settling = true;
  try {
    let paid = 0;
    for (const t of [...tracks.values()]) if (t.enabled) paid += await settleTrack(t, week, prizes, q);
    settledWeek = week;
    return paid;
  } finally {
    settling = false;
  }
}

async function settleTrack(t: Track, week: string, prizes: number[], q: TxDb): Promise<number> {
  const [cnt] = await q.query('SELECT COUNT(DISTINCT `character_id`) AS `n` FROM `race_times` WHERE `week_key` = ? AND `track_id` = ? AND `invalidated_at` IS NULL', [week, t.id]);
  if ((Number(cnt?.n ?? 0) || 0) < S.prizeMinDrivers.get()) return 0;
  const top = await q.query(
    'SELECT `character_id`, MIN(`time_ms`) AS `best` FROM `race_times` WHERE `week_key` = ? AND `track_id` = ? AND `invalidated_at` IS NULL GROUP BY `character_id` ORDER BY `best` ASC, `character_id` ASC LIMIT 3',
    [week, t.id],
  );
  let paid = 0;
  for (let i = 0; i < top.length; i++) {
    const amount = prizes[i] ?? 0;
    if (amount <= 0) continue;
    const cid = Number(top[i]!.character_id);
    const best = Number(top[i]!.best);
    const text = `Rennen: Wochenpreis Platz ${i + 1} „${t.name}“ (${week})`;
    const onlineBefore = charById(cid);
    const res = await q.transaction(async (tx) => {
      const ins = await tx.execute('INSERT IGNORE INTO `race_weekly_prizes` (`track_id`, `week_key`, `place`, `character_id`, `time_ms`, `amount`) VALUES (?, ?, ?, ?, ?, ?)', [t.id, week, i + 1, cid, best, amount]);
      if (ins.affectedRows === 0) return null; // schon ausgezahlt
      const up = await tx.execute('UPDATE `characters` SET `moneyBank` = `moneyBank` + ? WHERE `id` = ?', [amount, cid]);
      if (up.affectedRows === 0) return { total: null };
      const [m] = await tx.query('SELECT `moneyBank` FROM `characters` WHERE `id` = ?', [cid]);
      return { total: Number(m?.moneyBank ?? 0) || 0 };
    });
    if (!res) continue;
    if (res.total === null) {
      log.warn(`Wochenpreis ${text}: Charakter #${cid} existiert nicht mehr – nichts ausgezahlt`);
      continue;
    }
    paid++;
    const nowChar = charById(cid);
    if (nowChar && nowChar === onlineBefore) {
      // Geladenes Konto nachziehen (Speichern schreibt absolut); bucht zugleich log_money
      nowChar.bankTransaction(text, amount);
      notify(nowChar.player, 'green', HEADER, `Glückwunsch! ${text}: ${amount}$ wurden deinem Konto gutgeschrieben.`, 20);
    } else {
      if (nowChar || onlineBefore) log.warn(`Wochenpreis an #${cid} während Ein-/Ausloggen gebucht (${amount}$ in der DB) – bitte Kontostand prüfen`);
      logMoney(cid, res.total, amount, text, true);
    }
    log.info(`${text}: ${amount}$ an Charakter #${cid} (${formatTime(best)})`);
  }
  return paid;
}

/* ---------- Editor (Team) ---------- */
type Result = { ok: string } | { error: string };

function sendDraft(p: IvPlayer, d: Draft | null): void {
  p.triggerEvent('race_editor', d ? JSON.stringify({ start: [round2(d.start.x), round2(d.start.y), round2(d.start.z)], cps: d.checkpoints.map((c) => [round2(c.x), round2(c.y), round2(c.z), c.radius]) }) : '');
}

/** Position für den Editor: im Fahrzeug die Fahrzeugmitte, sonst der Spieler */
function editorPos(p: IvPlayer): { pos: Vec3; heading: number } {
  const veh = GetVehiclePedIsIn(p.ped, false);
  if (veh) {
    const [x = 0, y = 0, z = 0] = GetEntityCoords(veh);
    return { pos: { x: round2(x), y: round2(y), z: round2(z) }, heading: round2(GetEntityHeading(veh)) };
  }
  const at = p.position;
  return { pos: { x: round2(at.x), y: round2(at.y), z: round2(at.z) }, heading: round2(p.heading) };
}

export function draftNew(p: IvPlayer, c: Character, rawName: string): Result {
  const name = cleanText(rawName, LIMITS.nameMax);
  if (name.length < LIMITS.nameMin) return { error: `Der Name braucht ${LIMITS.nameMin}–${LIMITS.nameMax} Zeichen.` };
  if (p.dimension !== 0) return { error: 'Strecken nur in der normalen Welt (Dimension 0).' };
  if (tracks.size >= S.maxTracks.get()) return { error: `Es gibt bereits ${tracks.size} Strecken (Höchstzahl).` };
  const at = editorPos(p);
  drafts.set(c.characterId, { name, start: at.pos, heading: at.heading, laps: 1, vehicleClass: 'any', checkpoints: [] });
  sendDraft(p, drafts.get(c.characterId)!);
  return { ok: `Entwurf „${name}“ angelegt, Start hier gesetzt. Jetzt /strecke cp [Radius] an jedem Checkpoint, zum Schluss /strecke fertig.` };
}

export function draftCheckpoint(p: IvPlayer, c: Character, radius: number | null): Result {
  const d = drafts.get(c.characterId);
  if (!d) return { error: 'Kein Entwurf – zuerst /strecke neu <Name>.' };
  if (p.dimension !== 0) return { error: 'Checkpoints nur in der normalen Welt.' };
  if (d.checkpoints.length >= S.maxCheckpoints.get()) return { error: `Höchstens ${S.maxCheckpoints.get()} Checkpoints.` };
  const r = radius ?? S.cpRadiusDefault.get();
  if (!(r >= S.cpRadiusMin.get() && r <= S.cpRadiusMax.get())) return { error: `Radius ${S.cpRadiusMin.get()}–${S.cpRadiusMax.get()} m.` };
  const at = editorPos(p).pos;
  const prev: Checkpoint = d.checkpoints[d.checkpoints.length - 1] ?? { ...d.start, radius: 0 };
  const need = Math.max(S.minGap.get(), prev.radius + r + 2 * S.tolerance.get());
  if (dist(prev, at) < need) return { error: `Zu dicht am vorigen Punkt (${Math.round(dist(prev, at))} m, nötig ${Math.ceil(need)} m).` };
  d.checkpoints.push({ ...at, radius: r });
  sendDraft(p, d);
  return { ok: `Checkpoint ${d.checkpoints.length} gesetzt (Radius ${r} m, ${Math.round(dist(prev, at))} m vom vorigen).` };
}

export async function draftFinish(p: IvPlayer, c: Character, q: TxDb = db()): Promise<Result> {
  const d = drafts.get(c.characterId);
  if (!d) return { error: 'Kein Entwurf – zuerst /strecke neu <Name>.' };
  if (tracks.size >= S.maxTracks.get()) return { error: `Es gibt bereits ${tracks.size} Strecken (Höchstzahl).` };
  const v = validateDraft(d, { maxCheckpoints: S.maxCheckpoints.get(), minGap: S.minGap.get(), radiusMin: S.cpRadiusMin.get(), radiusMax: S.cpRadiusMax.get(), tolerance: S.tolerance.get() }, S.startRadius.get());
  if ('error' in v) return v;
  const { name, kind, lengthM } = v.ok;
  const laps = kind === 'circuit' ? d.laps : 1;
  const cps = d.checkpoints.map((x) => ({ ...x }));
  drafts.delete(c.characterId); // vor dem await: kein doppeltes Speichern bei Doppeleingabe
  let id: number;
  try {
    id = await q.transaction(async (tx) => {
      const res = await tx.execute(
        'INSERT INTO `race_tracks` (`name`, `start_x`, `start_y`, `start_z`, `start_heading`, `kind`, `laps`, `vehicle_class`, `length_m`, `enabled`, `created_by`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)',
        [name, d.start.x, d.start.y, d.start.z, d.heading, kind, laps, d.vehicleClass, lengthM, c.characterId],
      );
      const params: (number | string)[] = [];
      cps.forEach((x, i) => params.push(res.insertId, i, x.x, x.y, x.z, x.radius));
      await tx.execute(`INSERT INTO \`race_checkpoints\` (\`track_id\`, \`idx\`, \`x\`, \`y\`, \`z\`, \`radius\`) VALUES ${cps.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}`, params);
      return res.insertId;
    });
  } catch (e) {
    drafts.set(c.characterId, d); // Entwurf nicht verlieren
    throw e;
  }
  const t: Track = { id, name, start: d.start, heading: d.heading, kind, laps, vehicleClass: d.vehicleClass, lengthM, enabled: true, checkpoints: cps };
  tracks.set(id, t);
  placeWorld(t);
  sendDraft(p, null);
  logAdmin(p, 'Rennen', `${rpLabel(c)} hat die Rennstrecke #${id} „${name}“ angelegt (${trackSummary(t)})`);
  return { ok: `Strecke #${id} „${name}“ gespeichert: ${trackSummary(t)}.` };
}

/** Strecke aktivieren/deaktivieren; deaktiviert → laufende Läufe und Lobby enden */
export async function setEnabled(p: IvPlayer, c: Character, id: number, on: boolean, q: Queryable = db()): Promise<Result> {
  const t = tracks.get(id);
  if (!t) return { error: 'Die Strecke gibt es nicht.' };
  const res = await q.execute('UPDATE `race_tracks` SET `enabled` = ?, `updated_by` = ?, `updated_at` = NOW() WHERE `id` = ? AND `deleted_at` IS NULL', [on ? 1 : 0, c.characterId, id]);
  if (res.affectedRows === 0) return { error: 'Die Strecke gibt es nicht mehr.' };
  t.enabled = on;
  placeWorld(t);
  if (!on) stopTrack(t, 'Rennen abgebrochen – die Strecke wurde gesperrt.');
  logAdmin(p, 'Rennen', `${rpLabel(c)} hat die Rennstrecke #${id} „${t.name}“ ${on ? 'aktiviert' : 'deaktiviert'}`);
  return { ok: `Strecke #${id} „${t.name}“ ist ${on ? 'aktiv' : 'gesperrt'}.` };
}

/** Strecke löschen (Soft Delete; Zeiten bleiben in der DB) */
export async function deleteTrack(p: IvPlayer, c: Character, id: number, q: Queryable = db()): Promise<Result> {
  const t = tracks.get(id);
  if (!t) return { error: 'Die Strecke gibt es nicht.' };
  const res = await q.execute('UPDATE `race_tracks` SET `deleted_at` = NOW(), `deleted_by` = ? WHERE `id` = ? AND `deleted_at` IS NULL', [c.characterId, id]);
  tracks.delete(id);
  clearWorld(id);
  cache.delete(id);
  invalidateRaceSeasonCache(); // SEASON: gelöschte Strecken zählen nicht
  stopTrack(t, 'Rennen abgebrochen – die Strecke wurde gelöscht.');
  if (res.affectedRows === 0) return { error: 'Die Strecke war bereits gelöscht.' };
  logAdmin(p, 'Rennen', `${rpLabel(c)} hat die Rennstrecke #${id} „${t.name}“ gelöscht`);
  return { ok: `Strecke #${id} „${t.name}“ gelöscht.` };
}

function stopTrack(t: Track, reason: string): void {
  for (const run of [...runs.values()]) if (run.track.id === t.id) abortRun(run, reason);
  const lobby = lobbies.get(t.id);
  if (lobby && lobby.state === 'open') dissolve(lobby, reason);
}

/** Zeit für ungültig erklären (bleibt gespeichert) */
export async function invalidateTime(p: IvPlayer, c: Character, timeId: number, q: Queryable = db()): Promise<Result> {
  const [row] = await q.query('SELECT `track_id`, `character_id`, `time_ms` FROM `race_times` WHERE `id` = ? AND `invalidated_at` IS NULL', [timeId]);
  if (!row) return { error: 'Diese Zeit gibt es nicht oder sie ist schon ungültig.' };
  const res = await q.execute('UPDATE `race_times` SET `invalidated_at` = NOW(), `invalidated_by` = ? WHERE `id` = ? AND `invalidated_at` IS NULL', [c.characterId, timeId]);
  if (res.affectedRows === 0) return { error: 'Die Zeit ist schon ungültig.' };
  cache.delete(Number(row.track_id));
  invalidateRaceSeasonCache(); // SEASON: ungültige Zeiten zählen nicht
  logAdmin(p, 'Rennen', `${rpLabel(c)} hat die Rennzeit #${timeId} (${formatTime(Number(row.time_ms))}, Charakter #${String(row.character_id)}, Strecke #${String(row.track_id)}) für ungültig erklärt`);
  return { ok: `Zeit #${timeId} (${formatTime(Number(row.time_ms))}) ist ungültig.` };
}

async function timesText(trackId: number, q: Queryable = db()): Promise<string> {
  const rows = await q.query(
    'SELECT t.`id`, t.`time_ms`, c.`firstname`, c.`lastname` FROM `race_times` t LEFT JOIN `characters` c ON c.`id` = t.`character_id` WHERE t.`track_id` = ? AND t.`invalidated_at` IS NULL ORDER BY t.`time_ms` ASC, t.`id` ASC LIMIT 10',
    [trackId],
  );
  return rows.length ? rows.map((r) => `#${String(r.id)} ${nameOf(r)} ${formatTime(Number(r.time_ms))}`).join(' | ') : 'Keine gültigen Zeiten.';
}

/* ---------- Menü am Start (E) ---------- */
export const RACE_MENU = {
  solo: 'nativeUI_raceSolo',
  best: 'nativeUI_raceBest',
  open: 'nativeUI_raceLobbyOpen',
  join: 'nativeUI_raceLobbyJoin',
  start: 'nativeUI_raceLobbyStart',
  leave: 'nativeUI_raceLobbyLeave',
} as const;

const menuRange = (t: Track) => Math.max(S.startRadius.get(), lobbies.get(t.id)?.state === 'open' ? S.groupStartRadius.get() : 0);

/** Nächster aktiver Start in Reichweite (bei offener Lobby größerer Umkreis) */
export function nearestTrack(p: IvPlayer): Track | null {
  if (p.dimension !== 0) return null;
  let best: Track | null = null;
  let bestD = Infinity;
  for (const t of tracks.values()) {
    if (!t.enabled) continue;
    const d = p.distanceTo(t.start);
    if (d <= menuRange(t) && d < bestD) {
      best = t;
      bestD = d;
    }
  }
  return best;
}

export function raceMenu(c: Character, t: Track): { windowTitle: string; options: { id: number; title: string; description: string; function: string }[] } {
  const options = [
    { id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' },
    { id: 1, title: 'Zeitfahren starten', description: `${trackSummary(t)}. Eigenes Fahrzeug, am Steuer. Kein Startgeld.`, function: RACE_MENU.solo },
    { id: 2, title: 'Bestzeiten', description: 'Top 3, Wochenbester und deine Bestzeit', function: RACE_MENU.best },
  ];
  if (S.group.get()) {
    const lobby = lobbies.get(t.id);
    const max = S.groupMax.get();
    if (!lobby) options.push({ id: 3, title: 'Gruppenrennen eröffnen', description: `Lobby für bis zu ${max} Fahrer, Start nach ${Math.round(lobbyMs() / 1000)} s oder per Menü`, function: RACE_MENU.open });
    else if (lobby.state === 'open' && !lobby.members.includes(c.characterId)) options.push({ id: 3, title: `Gruppenrennen beitreten (${lobby.members.length}/${max})`, description: 'Eigenes Fahrzeug, am Steuer, im Startfeld', function: RACE_MENU.join });
    else if (lobby.state === 'open') {
      if (lobby.host === c.characterId) options.push({ id: 3, title: `Gruppenrennen starten (${lobby.members.length} Fahrer)`, description: 'Ab 2 Fahrern; wer nicht im Startfeld ist, fährt nicht mit', function: RACE_MENU.start });
      options.push({ id: 4, title: 'Lobby verlassen', description: '', function: RACE_MENU.leave });
    }
  }
  return { windowTitle: `Rennstrecke: ${t.name}`, options };
}

export function pressERace(p: IvPlayer, c: Character): boolean {
  if (!S.enabled.get() || runs.has(c.characterId)) return false;
  const t = nearestTrack(p);
  if (!t) return false;
  menuTrack.set(p.id, t.id);
  for (const e of Object.values(RACE_MENU)) expectCallback(p, e, MENU_TTL);
  p.triggerEvent('window_show', 'NativeUI', JSON.stringify(raceMenu(c, t)));
  return true;
}

/* ---------- Handy-App „Rennen“ ---------- */
export async function appData(c: Character, q: Queryable = db()) {
  const week = weekKey(new Date(now()));
  const mine = await q.query('SELECT `track_id`, MIN(`time_ms`) AS `best` FROM `race_times` WHERE `character_id` = ? AND `invalidated_at` IS NULL GROUP BY `track_id`', [c.characterId]);
  const weekRows = await q.query('SELECT `track_id`, MIN(`time_ms`) AS `best` FROM `race_times` WHERE `week_key` = ? AND `invalidated_at` IS NULL GROUP BY `track_id`', [week]);
  const mineMap = new Map(mine.map((r) => [Number(r.track_id), Number(r.best)]));
  const weekMap = new Map(weekRows.map((r) => [Number(r.track_id), Number(r.best)]));
  return {
    week,
    enabled: S.enabled.get(),
    tracks: [...tracks.values()]
      .filter((t) => t.enabled)
      .sort((a, b) => a.name.localeCompare(b.name, 'de'))
      .map((t) => ({
        id: t.id,
        name: t.name,
        summary: trackSummary(t),
        lobby: lobbies.get(t.id)?.state === 'open' ? lobbies.get(t.id)!.members.length : 0,
        mine: mineMap.has(t.id) ? formatTime(mineMap.get(t.id)!) : '',
        weekBest: weekMap.has(t.id) ? formatTime(weekMap.get(t.id)!) : '',
      })),
  };
}

export async function appTrack(c: Character, id: number, q: Queryable = db()) {
  const t = tracks.get(id);
  if (!t || !t.enabled) return null;
  const lists = await topLists(id, q);
  const mine = await personalBest(id, c.characterId, q);
  const fmt = (l: BoardEntry[]) => l.map((e, i) => ({ place: i + 1, name: e.name, time: formatTime(e.ms), me: e.characterId === c.characterId }));
  return {
    id,
    name: t.name,
    summary: trackSummary(t),
    length: lengthText(t.lengthM),
    week: lists.weekKey,
    top: fmt(lists.all),
    weekTop: fmt(lists.week),
    mine: mine === null ? '' : formatTime(mine),
    prizes: [S.prize1.get(), S.prize2.get(), S.prize3.get()],
    // SEASON 14.12.2026: Saison-Rangliste dieser Strecke (null = keine laufende Kalender-Saison)
    season: await seasonTrackView(id, c.characterId, q),
  };
}

/* ---------- Registrierung ---------- */
const CLASS_HELP = Object.keys(CLASS_INPUT).filter((k) => /^[a-zäöü]+$/.test(k) && !['any', 'car', 'bike', 'truck', 'boat', 'air', 'flug', 'fahrrad'].includes(k)).join('|');

function reply(p: IvPlayer, r: Result): void {
  notify(p, 'ok' in r ? 'green' : 'red', HEADER, 'ok' in r ? r.ok : r.error, 15);
}

async function guard(p: IvPlayer, what: string, fn: () => Promise<Result>): Promise<void> {
  try {
    reply(p, await fn());
  } catch (e) {
    log.error(`${what} fehlgeschlagen`, e);
    notify(p, 'red', HEADER, 'Das hat nicht geklappt – bitte später erneut versuchen.');
  }
}

function startTimer(): void {
  stop('races');
  every('races', S.sampleMs.get(), () => raceTick());
}

/** Spieler weg/Charakterwechsel: Lauf und Lobby still beenden, Menü und Entwurf verwerfen */
function forget(p: IvPlayer): void {
  menuTrack.delete(p.id);
  const c = characterOf(p);
  if (!c) return;
  const run = runs.get(c.characterId);
  if (run) endRun(run, null, false);
  leaveLobby(c, true);
  drafts.delete(c.characterId);
}

export function registerRaces(): void {
  hooks.playerLeaving.add('races', (p) => forget(p));
  hooks.characterDied.add('races', (p) => {
    const c = characterOf(p);
    const run = c ? runs.get(c.characterId) : undefined;
    if (run) abortRun(run, 'Rennen abgebrochen – du bist verunglückt.');
  });

  onPressE('races', (p, c) => pressERace(p, c));
  const atTrack = (fn: (p: IvPlayer, c: Character, t: Track) => unknown) => async (p: IvPlayer) => {
    const c = characterOf(p);
    const t = tracks.get(menuTrack.get(p.id) ?? 0);
    if (!c || !c.loaded || !t) return;
    // Menü bleibt bedienbar: alle Einträge erneut freigeben (Ablehnung, Bestzeiten)
    for (const e of Object.values(RACE_MENU)) expectCallback(p, e, MENU_TTL);
    if (p.distanceTo(t.start) > menuRange(t) + 5) return notify(p, 'red', HEADER, 'Du bist nicht mehr am Start.');
    await fn(p, c, t);
  };
  const result = (p: IvPlayer, err: string | null, closeOnOk = true) => {
    if (err) return notify(p, 'red', HEADER, err);
    if (closeOnOk) p.triggerEvent('window_close', 'NativeUI');
  };
  onClient(
    RACE_MENU.solo,
    [],
    atTrack((p, c, t) => {
      const busy = busyError(c);
      if (busy) return result(p, busy);
      const e = eligible(p, c, t, S.startRadius.get());
      if ('error' in e) return result(p, e.error);
      beginCountdown([newRun(c, t, e.ok, 'solo', null)]);
      log.info(`Zeitfahren „${t.name}“ #${t.id}: ${rpLabel(c)}`);
      result(p, null);
    }),
    { requireExpectation: true, cost: 2 },
  );
  onClient(
    RACE_MENU.best,
    [],
    atTrack(async (p, c, t) => notify(p, 'yellow', HEADER, await bestText(c, t), 25)),
    { requireExpectation: true, cost: 2 },
  );
  onClient(RACE_MENU.open, [], atTrack((p, c, t) => result(p, openLobby(p, c, t))), { requireExpectation: true, cost: 2 });
  onClient(RACE_MENU.join, [], atTrack((p, c, t) => result(p, joinLobby(p, c, t))), { requireExpectation: true, cost: 2 });
  onClient(
    RACE_MENU.start,
    [],
    atTrack((p, c, t) => {
      const lobby = lobbies.get(t.id);
      if (!lobby || lobby.host !== c.characterId) return result(p, 'Nur wer die Lobby eröffnet hat, startet das Rennen.');
      result(p, startLobby(lobby));
    }),
    { requireExpectation: true, cost: 2 },
  );
  onClient(
    RACE_MENU.leave,
    [],
    atTrack((p, c) => {
      if (!leaveLobby(c)) return result(p, 'Du bist in keiner Lobby.');
      notify(p, 'yellow', HEADER, 'Du hast die Lobby verlassen.');
      result(p, null);
    }),
    { requireExpectation: true },
  );

  // Handy-App „Rennen“ (Handy nötig wie die übrigen Apps)
  const withPhone =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => Promise<void> | void) =>
    async (p: IvPlayer, ...a: A): Promise<void> => {
      const c = characterOf(p);
      if (!c || !c.loaded || !reachable(c)) return;
      try {
        await fn(p, c, ...a);
      } catch (e) {
        log.error('Rennen-App', e);
        notify(p, 'red', HEADER, 'Die Rennen-App ist gerade nicht erreichbar.');
      }
    };
  onClient('races_request', [], withPhone(async (p, c) => p.triggerEvent('smartphone_setRaceData', JSON.stringify(await appData(c)))), { cost: 2 });
  onClient(
    'races_requestTrack',
    [arg.int(1, 4_294_967_295)] as const,
    withPhone(async (p, c, id) => {
      const data = await appTrack(c, id);
      if (!data) return notify(p, 'red', HEADER, 'Die Strecke gibt es nicht (mehr).');
      p.triggerEvent('smartphone_setRaceTrack', JSON.stringify(data));
    }),
    { cost: 2 },
  );
  // SEASON 14.12.2026: Reiter „Saison“ (Gesamtwertung über Punkte, Strecken, letzte Saison) – events/season-scoring.ts
  onClient('races_requestSeason', [], withPhone(async (p, c) => p.triggerEvent('smartphone_setRaceSeason', JSON.stringify(await raceSeasonView(c.characterId)))), { cost: 2 });
  onClient(
    'races_locate',
    [arg.int(1, 4_294_967_295)] as const,
    withPhone((p, _c, id) => {
      const t = tracks.get(id);
      if (!t || !t.enabled) return notify(p, 'red', HEADER, 'Die Strecke gibt es nicht (mehr).');
      p.triggerEvent('smartphone_locate', t.start.x, t.start.y);
      notify(p, 'green', HEADER, `Route zum Start von „${t.name}“ gesetzt.`);
    }),
  );

  // /rennen – Spieler: Stand anzeigen / abbrechen
  command('/rennen', ({ p, c, check }) => {
    const run = runs.get(c.characterId);
    const lobby = lobbyOf.get(c.characterId);
    if (check[1] === 'abbrechen' || check[1] === 'stop') {
      if (run) return abortRun(run, 'Rennen abgebrochen.');
      if (lobby && leaveLobby(c)) return notify(p, 'yellow', HEADER, 'Du hast die Lobby verlassen.');
      return notify(p, 'red', HEADER, 'Du fährst gerade kein Rennen.');
    }
    if (run) return notify(p, 'yellow', HEADER, `Du fährst „${run.track.name}“ – Checkpoint ${run.prog.next}/${run.route.length}. Abbrechen: /rennen abbrechen`);
    if (lobby) return notify(p, 'yellow', HEADER, `Du bist in der Lobby „${lobby.track.name}“ (${lobby.members.length}/${S.groupMax.get()}). Verlassen: /rennen abbrechen`);
    notify(p, 'yellow', HEADER, 'Rennstrecken findest du auf der Karte und in der Handy-App „Rennen“. Am Start E drücken.');
  });

  // /strecke – Team
  command('/strecke', async ({ p, c, check, words }) => {
    if (!can(p, R.races) && !can(p, R.raceTimes)) return;
    const sub = check[1] ?? '';
    const team = can(p, R.races);
    const id = tryInt(check[2]);
    if ((sub === 'zeit' || sub === 'zeiten') && can(p, R.raceTimes)) {
      if (id === null || id < 1) return notify(p, 'red', HEADER, sub === 'zeit' ? 'Benutzung: /strecke zeit <Zeit-ID>' : 'Benutzung: /strecke zeiten <Strecken-ID>');
      if (sub === 'zeiten') return guard(p, 'Rennzeiten anzeigen', async () => ({ ok: await timesText(id) }));
      return guard(p, 'Rennzeit ungültig', () => invalidateTime(p, c, id));
    }
    if (!team) return;
    const d = drafts.get(c.characterId);
    switch (sub) {
      case 'neu': {
        const name = joinFrom(words, 2).trim();
        if (name.length < LIMITS.nameMin) return notify(p, 'red', HEADER, 'Benutzung: /strecke neu <Name>');
        return reply(p, draftNew(p, c, name));
      }
      case 'cp': {
        const r = check[2] === undefined ? null : tryNum(check[2]);
        if (check[2] !== undefined && r === null) return notify(p, 'red', HEADER, 'Benutzung: /strecke cp [Radius in m]');
        return reply(p, draftCheckpoint(p, c, r));
      }
      case 'zurück':
      case 'zurueck': {
        if (!d || d.checkpoints.length === 0) return notify(p, 'red', HEADER, 'Kein Checkpoint zum Entfernen.');
        d.checkpoints.pop();
        sendDraft(p, d);
        return notify(p, 'yellow', HEADER, `Letzter Checkpoint entfernt (${d.checkpoints.length} übrig).`);
      }
      case 'runden': {
        if (!d) return notify(p, 'red', HEADER, 'Kein Entwurf – zuerst /strecke neu <Name>.');
        if (id === null || id < 1 || id > LIMITS.lapsMax) return notify(p, 'red', HEADER, `Benutzung: /strecke runden <1–${LIMITS.lapsMax}> (1 = Sprint, ab 2 Rundkurs mit Ziel am Start)`);
        d.laps = id;
        return notify(p, 'yellow', HEADER, id === 1 ? 'Sprint: der letzte Checkpoint ist das Ziel.' : `Rundkurs mit ${id} Runden: Ziel ist die Startlinie.`);
      }
      case 'klasse': {
        if (!d) return notify(p, 'red', HEADER, 'Kein Entwurf – zuerst /strecke neu <Name>.');
        const cls = CLASS_INPUT[check[2] ?? ''];
        if (!cls) return notify(p, 'red', HEADER, `Benutzung: /strecke klasse <${CLASS_HELP}>`);
        d.vehicleClass = cls;
        return notify(p, 'yellow', HEADER, `Fahrzeugklasse: ${VEHICLE_CLASSES[cls]}.`);
      }
      case 'fertig':
        return guard(p, 'Rennstrecke speichern', () => draftFinish(p, c));
      case 'abbrechen': {
        if (!drafts.delete(c.characterId)) return notify(p, 'red', HEADER, 'Kein Entwurf vorhanden.');
        sendDraft(p, null);
        return notify(p, 'yellow', HEADER, 'Entwurf verworfen.');
      }
      case 'liste': {
        const list = [...tracks.values()].sort((a, b) => a.id - b.id).map((t) => `#${t.id} ${t.name}${t.enabled ? '' : ' (gesperrt)'}`);
        return notify(p, 'yellow', HEADER, list.length ? list.join(' | ') : 'Noch keine Strecken.', 25);
      }
      case 'an':
      case 'aus':
        if (id === null || id < 1) return notify(p, 'red', HEADER, `Benutzung: /strecke ${sub} <ID>`);
        return guard(p, 'Rennstrecke umschalten', () => setEnabled(p, c, id, sub === 'an'));
      case 'löschen':
      case 'loeschen':
        if (id === null || id < 1) return notify(p, 'red', HEADER, 'Benutzung: /strecke löschen <ID>');
        return guard(p, 'Rennstrecke löschen', () => deleteTrack(p, c, id));
      default:
        notify(
          p,
          'yellow',
          HEADER,
          `/strecke neu <Name> | cp [Radius] | zurück | runden <n> | klasse <${CLASS_HELP}> | fertig | abbrechen | liste | an/aus <ID> | löschen <ID>${can(p, R.raceTimes) ? ' | zeiten <Strecken-ID> | zeit <Zeit-ID>' : ''}${d ? ` – Entwurf „${d.name}“: ${d.checkpoints.length} Checkpoints` : ''}`,
          25,
        );
    }
  });

  for (const key of ['races.blips', 'races.blipSprite', 'races.blipColor']) onSettingChange(key, () => refreshWorld());
  onSettingChange('races.sampleMs', () => startTimer());
  refreshWorld();
  startTimer();
  every('races-prizes', PRIZE_CHECK_MS, () => settleWeeklyPrizes().then(() => undefined));
  void settleWeeklyPrizes().catch((e) => log.error('Wochenpreise Rennen', e));
}

/* ---------- Für Tests ---------- */
export function setRaceClock(fn: () => number): void {
  now = fn;
}
export function resetRaces(): void {
  for (const id of [...trackWorld.keys()]) clearWorld(id);
  tracks.clear();
  runs.clear();
  lobbies.clear();
  lobbyOf.clear();
  menuTrack.clear();
  drafts.clear();
  nextStart.clear();
  cache.clear();
  settledWeek = '';
  settling = false;
  now = () => Date.now();
}
export const raceState = () => ({ tracks, runs, lobbies, lobbyOf, drafts, trackWorld, menuTrack });
