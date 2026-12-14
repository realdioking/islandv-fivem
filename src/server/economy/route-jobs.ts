import { playAnimation } from '../character/animation';
import type { Character } from '../character/character';
import { trackAchievement } from '../character/achievements';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { calendarJobFactor } from '../events/calendar-effects';
import { every } from '../core/timers';
import { addBlip, createWorldPed } from '../core/world-entities';
import { onPressE } from '../keypress/press-e';
import { distance3 as dist, roundMoney } from '../../shared/math';
import { cleanupOrphanTrailers, jobTrailerOf, jobVehicleOf, showJobMenu, spawnJobVehicles } from './job-common';
import { expMenuInfo, recordRouteTour, registerRouteExperience, routePayFactor } from './route-experience';
import {
  BUS,
  BUS_LINE,
  DELIVERY,
  DELIVERY_DEPOT_DROP,
  DELIVERY_STOPS,
  TRAILER_RANGE,
  TRUCKER,
  TRUCKER_DEPOT_DROP,
  TRUCKER_TARGETS,
  VAN_RANGE,
  type RouteJobDef,
  type RouteStop,
} from './route-jobs-data';

/**
 * Routenjobs (Betreiber „Ja gerne“, 12.12.2026): Trucker (7), Lieferfahrer (8), Busfahrer (9). Neu – im RageMP-Bestand
 * gab es diese Jobs nicht. Aufbau wie die Bestandsjobs (economy/jobs.ts): Stelle im Rathaus annehmen, am Depot E →
 * „Job starten / Job beenden“, Jobfahrzeug −1002 (abgeschlossen, Motor aus, nur der Fahrer schließt mit L auf und
 * startet mit O), Checkpoint/Wegpunkt über den Bestands-Client (job_start/job_next/job_retry/job_stop, job_checkPoint).
 * Lohn geht wie beim Gärtner/Müllmann auf den Nebenjob-Lohn (workedMoney) und wird zum Payday ausgezahlt.
 *
 * - Trucker: Zugmaschine mit Anhänger. Aufträge pendeln Hafen → Ziel → Hafen → …; jede Fahrt zahlt Luftlinie (km) ×
 *   Satz. Der Anhänger muss mit ankommen (Serverprüfung: Anhänger höchstens TRAILER_RANGE m vom Stopp).
 * - Lieferfahrer: Kastenwagen, Tour mit N Paketen (Stopps zufällig aus der Liste, sinnvoll sortiert: jeweils der nächste
 *   Stopp). Abliefern zu Fuß, der Wagen muss in VAN_RANGE m stehen. Je Stopp Lohn, nach Rückkehr zum Depot Tourbonus.
 * - Busfahrer: Linie mit fester Haltestellenreihenfolge (BUS_LINE), je Haltestelle Lohn, die Linie läuft im Kreis.
 *
 * Sicherheit (alles serverseitig, der Client meldet nur „Punkt erreicht“):
 * - Start nur mit dem passenden Job, am Depot (6 m), mit Führerschein (Trucker: LKW-Lizenz, Bus: Personenbeförderungsschein, Lieferfahrer: PKW).
 * - Der Server wählt jeden Stopp selbst und prüft die Entfernung (Radius je Job).
 * - Fahrzeug: im eigenen Jobfahrzeug auf dem Fahrersitz (Trucker, Bus, Rückfahrt Lieferfahrer) bzw. zu Fuß mit dem
 *   eigenen Lieferwagen in der Nähe.
 * - Mindestzeit je Abschnitt = Luftlinie ÷ Höchstgeschwindigkeit (Einstellung, Standard 80 km/h, Trucker 70 km/h):
 *   zu frühe Meldungen werden abgelehnt und protokolliert. Die Mindestzeit allein deckelt den Verdienst nur – wer
 *   teleportiert und die Wartezeit absitzt, verdient so viel wie ein Fahrer mit dieser Luftlinien-Geschwindigkeit
 *   (Prüfung 12.12.2026: mit den früheren 160 km/h bis ~12.800 $/h). Deshalb zusätzlich (12.12.2026):
 * - Positionsabtastung alle 10 s (Jobfahrzeug und Anhänger). Ein Sprung schneller als das Dreifache der
 *   Höchstgeschwindigkeit zwischen zwei Abtastungen (Teleport/Noclip) macht den laufenden Abschnitt ungültig: Der Stopp
 *   wird abgeschlossen, aber nicht bezahlt (Warnung im Log). Ehrliche Fahrten bremst das nicht – der Straßenweg ist
 *   länger als die Luftlinie (≈ 1,3 ×), Luftlinie ÷ 80 km/h bleibt damit unter der realen Fahrzeit.
 * - Geldbeträge mit roundMoney (ADR-023).
 * - HOME2 (14.12.2026): Berufserfahrung (economy/route-experience.ts). Vollständig und gültig abgeschlossene Touren
 *   (Trucker: Rundfahrt Hafen → Ziel → Hafen, Lieferfahrer: Tour mit Rückkehr zum Depot, Bus: komplette Linienrunde)
 *   zählen; jeder Lohn des Jobs erhält den Stufenbonus. Ein ungültiger Abschnitt (Sprung) macht die ganze Tour
 *   unzählbar (`tourClean`). Stufe/Fortschritt im Job-Menü am Depot.
 */
const log = createLogger('route-jobs');

const CATEGORY = 'Jobs';
const S_TRUCK_PER_KM = defineSetting({
  key: 'jobs.trucker.payPerKm',
  label: 'Trucker: Lohn je km Luftlinie ($)',
  category: CATEGORY,
  hint: 'Je Fahrt Start→Ziel. Richtwert 80 $ ≈ 3.000–4.000 $/h (ADR-031)',
  type: 'int',
  default: 80,
  min: 0,
  max: 1000,
});
const S_DELIVERY_PER_STOP = defineSetting({
  key: 'jobs.delivery.payPerStop',
  label: 'Lieferfahrer: Lohn je Paket ($)',
  category: CATEGORY,
  hint: 'Richtwert 120 $ + Tourbonus ≈ 2.500–3.000 $/h (ADR-031)',
  type: 'int',
  default: 120,
  min: 0,
  max: 2000,
});
const S_DELIVERY_BONUS = defineSetting({
  key: 'jobs.delivery.tourBonus',
  label: 'Lieferfahrer: Bonus je abgeschlossener Tour ($)',
  category: CATEGORY,
  hint: 'Bei Rückkehr zum Depot',
  type: 'int',
  default: 100,
  min: 0,
  max: 5000,
});
const S_DELIVERY_STOPS = defineSetting({
  key: 'jobs.delivery.stopsPerTour',
  label: 'Lieferfahrer: Pakete je Tour',
  category: CATEGORY,
  type: 'int',
  default: 5,
  min: 1,
  max: 10,
});
const S_BUS_PER_STOP = defineSetting({
  key: 'jobs.bus.payPerStop',
  label: 'Busfahrer: Lohn je Haltestelle ($)',
  category: CATEGORY,
  hint: 'Richtwert 48 $ ≈ 2.500 $/h (ADR-031)',
  type: 'int',
  default: 48,
  min: 0,
  max: 1000,
});
const S_MAX_SPEED = defineSetting({
  key: 'jobs.route.maxSpeedKmh',
  label: 'Routenjobs: höchste angenommene Geschwindigkeit (km/h)',
  category: CATEGORY,
  hint: 'Mindestzeit je Abschnitt = Luftlinie ÷ diese Geschwindigkeit (Schutz gegen Teleport). Lieferfahrer/Bus; Trucker: eigene Einstellung',
  type: 'int',
  // 12.12.2026: 160 → 80 (Prüfung: 160 km/h ließ mit Teleport bis ~12.800 $/h zu)
  default: 80,
  min: 40,
  max: 400,
});
const S_TRUCK_MAX_SPEED = defineSetting({
  key: 'jobs.trucker.maxSpeedKmh',
  label: 'Trucker: höchste angenommene Geschwindigkeit (km/h)',
  category: CATEGORY,
  hint: 'Mindestzeit je Fahrt = Luftlinie ÷ diese Geschwindigkeit (Zugmaschine mit Anhänger ist langsamer)',
  type: 'int',
  default: 70,
  min: 40,
  max: 400,
});
/** Abstand der serverseitigen Positionsabtastung (ms) */
export const SAMPLE_MS = 10_000;
/** Ein Sprung zwischen zwei Abtastungen ist unplausibel ab diesem Vielfachen der Höchstgeschwindigkeit */
const JUMP_FACTOR = 3;

const MENU_RANGE = 2.4;
const START_RANGE = 6;

const ROUTE_JOBS: Record<number, RouteJobDef> = { [TRUCKER.id]: TRUCKER, [DELIVERY.id]: DELIVERY, [BUS.id]: BUS };

export const isRouteJob = (jobId: number) => jobId in ROUTE_JOBS;
/** Startpunkt für Hinweise (Tutorial) */
export function routeJobStart(jobId: number): { name: string; pos: Vec3 } | undefined {
  const def = ROUTE_JOBS[jobId];
  return def ? { name: def.name, pos: def.depot } : undefined;
}

type Leg = 'target' | 'depot' | 'stop';
interface RouteState {
  jobId: number;
  point: RouteStop;
  leg: Leg;
  /** Startpunkt und Startzeit des Abschnitts (Lohn nach Strecke, Mindestzeit) */
  from: Vec3;
  since: number;
  /** Lieferfahrer: Pakete der Tour und Position */
  tour: RouteStop[];
  tourIndex: number;
  /** Busfahrer: Haltestelle in BUS_LINE */
  lineIndex: number;
  /** Positionsabtastung: letzte Position von Jobfahrzeug/Anhänger und Zeitpunkt (ms) */
  sample?: { at: number; vehicle?: Vec3; trailer?: Vec3 };
  /** Abschnitt ungültig (unplausibler Sprung) – der Stopp wird nicht bezahlt */
  invalid: boolean;
  /** HOME2 14.12.2026: alle Abschnitte der laufenden Tour waren gültig (sonst zählt sie nicht als Berufserfahrung) */
  tourClean: boolean;
}

const states = new Map<number, RouteState>();
const inProgress = new Set<number>();

const asArr = (s: RouteState) => [s.point.x, s.point.y, s.point.z, ROUTE_JOBS[s.jobId]!.radius];
const entityPos = (e: number): Vec3 => {
  const [x = 0, y = 0, z = 0] = GetEntityCoords(e) as number[];
  return { x, y, z };
};
const km = (m: number) => Math.round(m / 100) / 10;

/** Höchste angenommene Geschwindigkeit des Jobs (km/h): Trucker eigene Einstellung */
export const maxSpeedKmhFor = (jobId: number): number => (jobId === TRUCKER.id ? S_TRUCK_MAX_SPEED.get() : S_MAX_SPEED.get());

/** Mindestdauer eines Abschnitts (ms) */
export function minLegMs(from: Vec3, to: Vec3, maxSpeedKmh = S_MAX_SPEED.get()): number {
  return (dist(from, to) / (maxSpeedKmh / 3.6)) * 1000;
}

/** Trucker: Lohn einer Fahrt */
export function truckerPay(from: Vec3, to: Vec3, perKm = S_TRUCK_PER_KM.get()): number {
  return roundMoney((dist(from, to) / 1000) * perKm);
}

/** Lieferfahrer: N verschiedene Stopps zufällig wählen, dann jeweils den nächstgelegenen anfahren */
export function planTour(count: number, random: () => number, start: Vec3 = DELIVERY_DEPOT_DROP): RouteStop[] {
  const pool = [...DELIVERY_STOPS];
  const picked: RouteStop[] = [];
  while (picked.length < Math.min(count, DELIVERY_STOPS.length)) {
    const i = Math.min(pool.length - 1, Math.floor(random() * pool.length));
    picked.push(pool.splice(i, 1)[0]!);
  }
  const tour: RouteStop[] = [];
  let cur: Vec3 = start;
  while (picked.length) {
    let best = 0;
    for (let i = 1; i < picked.length; i++) if (dist(cur, picked[i]!) < dist(cur, picked[best]!)) best = i;
    cur = picked.splice(best, 1)[0]!;
    tour.push(cur as RouteStop);
  }
  return tour;
}

function randomTarget(random: () => number): RouteStop {
  return TRUCKER_TARGETS[Math.min(TRUCKER_TARGETS.length - 1, Math.floor(random() * TRUCKER_TARGETS.length))]!;
}

function setLeg(st: RouteState, point: RouteStop, leg: Leg, from: Vec3): void {
  st.point = point;
  st.leg = leg;
  st.from = from;
  st.since = Date.now();
  // neuer Abschnitt: Abtastung beginnt neu (die erste Abtastung setzt nur den Bezugspunkt)
  st.invalid = false;
  st.sample = undefined;
}

function announce(p: IvPlayer, st: RouteState): void {
  const d = km(dist(st.from, st.point));
  if (st.jobId === TRUCKER.id)
    notify(p, 'yellow', 'Trucker', st.leg === 'target' ? `Neuer Auftrag: Fracht nach ${st.point.name} (${d} km).` : `Rückfracht zum ${st.point.name} (${d} km).`);
  else if (st.jobId === DELIVERY.id)
    notify(p, 'yellow', 'Lieferdienst', st.leg === 'stop' ? `Paket ${st.tourIndex + 1}/${st.tour.length}: ${st.point.name}` : `Tour fertig – zurück zum ${st.point.name}.`);
  else notify(p, 'yellow', 'Linie 1', `Nächste Haltestelle: ${st.point.name}`);
}

/* ---------- Menü / Start / Ende ---------- */

export function pressERouteJob(p: IvPlayer, c: Character): boolean {
  const def = ROUTE_JOBS[c.jobId];
  if (!def || dist(p.position, def.depot) > MENU_RANGE) return false;
  showJobMenu(p, def.name, expMenuInfo(c, def.id)); // HOME2 14.12.2026: Stufe und Fortschritt der Berufserfahrung
  return true;
}

export function startRouteJob(p: IvPlayer, c: Character, random: () => number = Math.random): void {
  const def = ROUTE_JOBS[c.jobId];
  if (!def || c.inJob) return;
  if (dist(p.position, def.depot) > START_RANGE) return;
  // Führerschein kann seit der Annahme im Rathaus entzogen worden sein
  // Betreiber 13.12.2026: Busfahrer brauchen den Personenbeförderungsschein (transport) statt der LKW-Lizenz
  const missing = def.id === DELIVERY.id ? (!c.car ? 'einen Führerschein' : null) : def.id === TRUCKER.id ? (!c.truck ? 'eine LKW Lizenz' : null) : !c.transport ? 'einen Personenbeförderungsschein' : null;
  if (missing) {
    notify(p, 'red', 'Arbeit', `Du brauchst ${missing}!`);
    return;
  }
  if (!spawnJobVehicles(p, c.accountId, def.vehicle)) return;
  const st: RouteState = { jobId: def.id, point: TRUCKER_DEPOT_DROP, leg: 'target', from: def.depot, since: Date.now(), tour: [], tourIndex: 0, lineIndex: 0, invalid: false, tourClean: true };
  if (def.id === TRUCKER.id) setLeg(st, randomTarget(random), 'target', TRUCKER_DEPOT_DROP);
  else if (def.id === DELIVERY.id) {
    st.tour = planTour(S_DELIVERY_STOPS.get(), random);
    setLeg(st, st.tour[0]!, 'stop', DELIVERY_DEPOT_DROP);
  } else setLeg(st, BUS_LINE[0]!, 'stop', def.depot);
  st.sample = takeSample(c.accountId, st, Date.now());
  states.set(c.accountId, st);
  c.inJob = true;
  p.triggerEvent('job_start', asArr(st));
  const veh = jobVehicleOf(c.accountId);
  const trailer = jobTrailerOf(c.accountId);
  // Client versucht, den Anhänger anzukuppeln (sonst rückwärts an den Anhänger heranfahren)
  if (veh !== undefined && trailer !== undefined) p.triggerEvent('job_trailer', NetworkGetNetworkIdFromEntity(veh), NetworkGetNetworkIdFromEntity(trailer));
  p.triggerEvent('window_close', 'NativeUI');
  notify(p, 'green', 'Arbeit', 'Du hast den Job gestartet!');
  announce(p, st);
}

/** Zustand verwerfen (Job beenden, Kündigung, Verlassen). Fahrzeuge räumt jobs.ts/job-common.ts ab. */
export function stopRouteJob(accountId: number): void {
  states.delete(accountId);
  inProgress.delete(accountId);
}

/* ---------- Stopp erreicht ---------- */

/** true = Fahrzeugbedingungen erfüllt; sonst Meldung an den Spieler */
function vehicleOk(p: IvPlayer, c: Character, st: RouteState): boolean {
  const own = jobVehicleOf(c.accountId);
  if (own === undefined || !DoesEntityExist(own)) {
    notify(p, 'red', 'Arbeit', 'Dein Jobfahrzeug ist weg – beende den Job und starte ihn neu!');
    return false;
  }
  const veh = GetVehiclePedIsIn(p.ped, false);
  const onFoot = st.jobId === DELIVERY.id && st.leg === 'stop';
  if (onFoot) {
    if (veh) {
      notify(p, 'red', 'Lieferdienst', 'Steig aus und bring das Paket zu Fuß!');
      return false;
    }
    if (dist(entityPos(own), st.point) > VAN_RANGE) {
      notify(p, 'red', 'Lieferdienst', 'Dein Lieferwagen steht zu weit weg!');
      return false;
    }
    return true;
  }
  if (veh !== own || GetPedInVehicleSeat(veh, -1) !== p.ped) {
    notify(p, 'red', 'Arbeit', 'Du musst mit deinem Jobfahrzeug hier sein!');
    return false;
  }
  if (st.jobId === TRUCKER.id) {
    const trailer = jobTrailerOf(c.accountId);
    if (trailer === undefined || !DoesEntityExist(trailer)) {
      notify(p, 'red', 'Trucker', 'Dein Anhänger ist weg – beende den Job und starte ihn neu!');
      return false;
    }
    if (dist(entityPos(trailer), st.point) > TRAILER_RANGE) {
      notify(p, 'red', 'Trucker', 'Der Anhänger muss mit ankommen!');
      return false;
    }
  }
  return true;
}

export function routeCheckPoint(p: IvPlayer, c: Character, random: () => number = Math.random): void {
  const st = states.get(c.accountId);
  if (!c.inJob || !st || st.jobId !== c.jobId || inProgress.has(c.accountId)) return;
  const def = ROUTE_JOBS[st.jobId]!;
  const retry = () => p.triggerEvent('job_retry', asArr(st));
  if (dist(p.position, st.point) > def.radius) return retry();
  if (!vehicleOk(p, c, st)) return retry();
  const elapsed = Date.now() - st.since;
  const needed = minLegMs(st.from, st.point, maxSpeedKmhFor(st.jobId));
  if (elapsed < needed) {
    log.warn(`Account ${c.accountId} (${def.name}) meldet ${st.point.name} nach ${Math.round(elapsed / 1000)} s, Mindestzeit ${Math.round(needed / 1000)} s – abgelehnt`);
    notify(p, 'red', 'Arbeit', 'Das ging zu schnell – dieser Stopp zählt noch nicht!');
    return retry();
  }

  inProgress.add(c.accountId);
  c.itemUse = true;
  c.task += 1;
  const task = c.task;
  const onFoot = st.jobId === DELIVERY.id && st.leg === 'stop';
  p.triggerEvent('progress_visible', true);
  p.triggerEvent('progress_value', def.workTime);
  if (onFoot) playAnimation(c, 'anim@heists@box_carry@', 'idle', { flag: 49, duration: def.workTime * 1000, freeze: true });
  else p.triggerEvent('player_jobfreeze', true);
  setTimeout(() => {
    inProgress.delete(c.accountId);
    if (!isConnected(p)) return;
    if (!onFoot) p.triggerEvent('player_jobfreeze', false);
    p.triggerEvent('progress_visible', false);
    const cancelled = c.task !== task || c.dead || !c.inJob || states.get(c.accountId) !== st;
    c.itemUse = false;
    if (!c.inJob || states.get(c.accountId) !== st) return;
    if (cancelled) return retry();
    complete(p, c, st, random);
  }, def.workTime * 1000);
}

function pay(p: IvPlayer, c: Character, jobId: number, header: string, text: string, amount: number): void {
  // HOME2 14.12.2026: Lohnbonus der Berufserfahrung (Stufe 1 = Faktor 1, Einstellungen jobs.route.expLevel*BonusPercent)
  const exp = routePayFactor(c, jobId);
  const money = roundMoney(amount * calendarJobFactor() * exp); // 13.12.2026 Kalender „Bonus Jobs“ (1 = ohne)
  if (money > 0) c.workedMoney = roundMoney(c.workedMoney + money);
  trackAchievement(c, 'routeStops'); // Erfolge: gültig erledigter Routenjob-Auftrag (13.12.2026)
  const expText = exp > 1 ? `, inkl. +${Math.round((exp - 1) * 100)} % Berufserfahrung` : '';
  notify(p, 'green', header, `${text} +${money} $ (Auszahlung zum Payday${expText})`);
}

function complete(p: IvPlayer, c: Character, st: RouteState, random: () => number): void {
  const here = st.point;
  // 12.12.2026: Abschnitt durch unplausiblen Sprung ungültig (Positionsabtastung) → Stopp zählt für den Ablauf, aber
  // ohne Lohn/Tourbonus. Vor setLeg auswerten (setLeg setzt invalid zurück).
  const valid = !st.invalid;
  if (!valid) notify(p, 'red', 'Arbeit', 'Diese Fahrt war nicht plausibel – für diesen Stopp gibt es keinen Lohn.');
  const earn = (header: string, text: string, amount: number) => {
    if (valid) pay(p, c, st.jobId, header, text, amount);
  };
  // HOME2 14.12.2026: Tour zählt für die Berufserfahrung nur, wenn alle ihre Abschnitte gültig waren
  if (!valid) st.tourClean = false;
  let tourDone = false;
  if (st.jobId === TRUCKER.id) {
    earn('Trucker', st.leg === 'target' ? `Fracht in ${here.name} abgeliefert.` : 'Rückfracht im Hafen abgeliefert.', truckerPay(st.from, here));
    if (st.leg === 'target') setLeg(st, TRUCKER_DEPOT_DROP, 'depot', here);
    else {
      tourDone = true; // Rundfahrt Hafen → Ziel → Hafen abgeschlossen
      setLeg(st, randomTarget(random), 'target', here);
    }
  } else if (st.jobId === DELIVERY.id) {
    if (st.leg === 'stop') {
      earn('Lieferdienst', `Paket bei ${here.name} abgegeben.`, S_DELIVERY_PER_STOP.get());
      st.tourIndex += 1;
      if (st.tourIndex < st.tour.length) setLeg(st, st.tour[st.tourIndex]!, 'stop', here);
      else setLeg(st, DELIVERY_DEPOT_DROP, 'depot', here);
    } else {
      earn('Lieferdienst', 'Tour abgeschlossen.', S_DELIVERY_BONUS.get());
      tourDone = true;
      st.tour = planTour(S_DELIVERY_STOPS.get(), random);
      st.tourIndex = 0;
      setLeg(st, st.tour[0]!, 'stop', here);
    }
  } else {
    earn('Linie 1', `Haltestelle ${here.name} bedient.`, S_BUS_PER_STOP.get());
    st.lineIndex = (st.lineIndex + 1) % BUS_LINE.length;
    if (st.lineIndex === 0) tourDone = true; // letzte Haltestelle der Linie bedient – Runde komplett
    setLeg(st, BUS_LINE[st.lineIndex]!, 'stop', here);
  }
  if (tourDone) {
    if (st.tourClean) recordRouteTour(c, st.jobId);
    st.tourClean = true; // nächste Tour beginnt
  }
  // Bezugspunkt der Abtastung sofort setzen – sonst bliebe ein Sprung direkt nach dem Stopp bis zur ersten Abtastung unerkannt
  st.sample = takeSample(c.accountId, st, Date.now());
  p.triggerEvent('job_next', asArr(st));
  announce(p, st);
}

/* ---------- Positionsabtastung (12.12.2026) ---------- */

/** true = Strecke a → b in dtMs ist schneller als JUMP_FACTOR × Höchstgeschwindigkeit (Teleport/Noclip) */
export function implausibleJump(a: Vec3, b: Vec3, dtMs: number, maxSpeedKmh: number): boolean {
  if (dtMs <= 0) return false;
  return dist(a, b) > (maxSpeedKmh / 3.6) * JUMP_FACTOR * (dtMs / 1000);
}

function takeSample(accountId: number, st: RouteState, now: number): NonNullable<RouteState['sample']> {
  const veh = jobVehicleOf(accountId);
  const trailer = st.jobId === TRUCKER.id ? jobTrailerOf(accountId) : undefined;
  return {
    at: now,
    vehicle: veh !== undefined && DoesEntityExist(veh) ? entityPos(veh) : undefined,
    trailer: trailer !== undefined && DoesEntityExist(trailer) ? entityPos(trailer) : undefined,
  };
}

/**
 * Alle SAMPLE_MS (every in registerRouteJobs): Position der Jobfahrzeuge abtasten. Ein unplausibler Sprung seit der
 * letzten Abtastung macht den laufenden Abschnitt ungültig (kein Lohn für diesen Stopp). Räumt außerdem Anhänger ab,
 * deren Zugmaschine gelöscht wurde (job-common.cleanupOrphanTrailers).
 */
export function sampleRouteVehicles(now = Date.now()): void {
  cleanupOrphanTrailers();
  for (const [accountId, st] of states) {
    if (st.invalid) continue;
    const prev = st.sample;
    const cur = takeSample(accountId, st, now);
    st.sample = cur;
    if (!prev) continue;
    const dt = now - prev.at;
    const max = maxSpeedKmhFor(st.jobId);
    const jumped = (a?: Vec3, b?: Vec3) => a !== undefined && b !== undefined && implausibleJump(a, b, dt, max);
    if (!jumped(prev.vehicle, cur.vehicle) && !jumped(prev.trailer, cur.trailer)) continue;
    st.invalid = true;
    const moved = Math.max(prev.vehicle && cur.vehicle ? dist(prev.vehicle, cur.vehicle) : 0, prev.trailer && cur.trailer ? dist(prev.trailer, cur.trailer) : 0);
    log.warn(`Account ${accountId} (${ROUTE_JOBS[st.jobId]!.name}): Jobfahrzeug ${Math.round(moved)} m in ${Math.round(dt / 1000)} s (max. ${max} km/h × ${JUMP_FACTOR}) – Abschnitt nach ${st.point.name} ungültig`);
  }
}

/* ---------- Welt / Anmeldung ---------- */

/** Depot-Peds und Kartensymbole (beim Laden der Jobs) */
export function spawnRouteJobDepots(): void {
  for (const def of Object.values(ROUTE_JOBS)) {
    if (typeof CreatePed === 'function') createWorldPed(GetHashKey(def.ped), def.depot, def.depotHeading, 'Routen-Jobs');
    addBlip(def.blip, def.depot, 0.8, 5, def.name, 255, true, 'farming');
  }
}

export function registerRouteJobs(): void {
  onPressE('routeJob', pressERouteJob);
  every('routeJobSample', SAMPLE_MS, () => sampleRouteVehicles());
  registerRouteExperience(); // HOME2 14.12.2026: Berufserfahrung (Laden/Speichern, Erfolge)
}

/** Für Tests */
export function resetRouteJobState(): void {
  states.clear();
  inProgress.clear();
}
export const routeStateOf = (accountId: number) => states.get(accountId);
