import { playAnimation } from '../character/animation';
import { characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import { db, type Queryable, type Row } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { createWorldPed } from '../core/world-entities';
import { onPressE } from '../keypress/press-e';
import { specialVehicleOf } from '../vehicles/special';
import { deleteJobVehicles, JOB_VEHICLE_ID, jobVehicleOf, resetJobVehicles, showJobMenu, spawnJobVehicles, type JobVehicleDef } from './job-common';
import { isRouteJob, registerRouteJobs, resetRouteJobState, routeCheckPoint, routeJobStart, spawnRouteJobDepots, startRouteJob, stopRouteJob } from './route-jobs';
import { clearTaxiDuty, TAXI_JOB } from '../world/taxi';
import { distance3 as dist } from '../../shared/math';
import { roundMoney } from '../../shared/math';
import { defineSetting } from '../core/server-settings';
import { calendarJobFactor } from '../events/calendar-effects';

/**
 * ECO-06 Nebenjobs (Load/LoadJobs.cs, Handler/Jobs/JobsHandler.cs, RemoteEvent/Jobs/JobEvent.cs,
 * NativeUI/Jobs/NativeUIJobEvent.cs, NativeUI.cs Menü „J“, PressE „Jobs“, module/job/job.js).
 *
 * - Tabelle jobs (Ped am Startpunkt) und job_position (Arbeitspunkte). Den Job wählt man im Rathaus (jobID).
 * - E in 2,4 m am Startpunkt des eigenen Jobs: Menü „Job starten / Job beenden“.
 * - Start: Gärtner (1) bekommt einen Caddy, Müllmann (2) einen Trash2 auf einem freien von drei Plätzen
 *   (frei = kein Fahrzeug in 2 m). Das Jobfahrzeug ist abgeschlossen und aus (Bestand: locked, engine false);
 *   nur sein Fahrer schließt es mit L/Menü auf und startet es mit O.
 * - Arbeitspunkt erreicht: mit Fahrzeug (needVeh) im Fahrzeug, sonst zu Fuß mit Animation; `workTime` s, dann
 *   `money` auf den Nebenjob-Lohn (workedMoney, Auszahlung zum Payday). Müllmann: im Jobfahrzeug, 5 % Item 120,
 *   2 % Item 119.
 *
 * Abweichungen:
 * - SEC-74: Der Server prüfte nicht, ob der Spieler am Punkt ist – „job_checkPoint“ ließ sich überall auslösen
 *   (Lohn ohne Arbeit). Port: der Server wählt den Punkt und prüft 4 m (Checkpoint-Radius).
 * - SEC-75: nativeUI_startJob/stopJob ohne Menü und ohne Nähe; Port: nur nach dem Menü, Start in 6 m.
 * - BUG-118: Abbruch (E, Tod) zahlte trotzdem; Jobfahrzeug blieb nach Verbindungsende stehen (Var.jobVeh je
 *   Player-Objekt). Port: Abbruch zahlt nicht, Punkt bleibt; Fahrzeug weg beim Verlassen.
 *
 * Erweiterung 12.12.2026 (Betreiber): Routenjobs Trucker (7), Lieferfahrer (8), Busfahrer (9) in economy/route-jobs.ts
 * (Routen im Code, route-jobs-data.ts). Start/Ende/Checkpoint werden hierher gemeldet und dorthin weitergereicht;
 * Spawn-Mechanik und Job-Menü liegen gemeinsam in economy/job-common.ts.
 */
const log = createLogger('jobs');

export interface Job {
  id: number;
  name: string;
  pos: Vec3;
  r: number;
  ped: string;
  animDict: string;
  animName: string;
  money: number;
  needVeh: boolean;
  time: number;
  points: Vec3[];
}

export { JOB_VEHICLE_ID, jobVehicleOf };
const MENU_RANGE = 2.4;
const START_RANGE = 6;
const POINT_RANGE = 4;
/* 13.12.2026 Einstellungen (/settings, Kategorie „Nebenjobs“): Müllfund je abgearbeiteter Stelle, Treffer je 99 Würfe */
const S_TRASH_SMALL = defineSetting({ key: 'jobs.garbage.findChance120', label: 'Müllmann: Fund Item 120 (Treffer je 99 Stellen)', category: 'Nebenjobs', type: 'int', default: 5, min: 0, max: 99 });
const S_TRASH_BIG = defineSetting({ key: 'jobs.garbage.findChance119', label: 'Müllmann: Fund Item 119 (Treffer je 99 Stellen)', category: 'Nebenjobs', type: 'int', default: 2, min: 0, max: 99, hint: 'hat Vorrang vor Item 120; beide zusammen höchstens 99' });
const VEHICLES: Record<number, JobVehicleDef> = {
  1: {
    model: 'caddy',
    heading: 180,
    spawns: [
      { x: -1379.7744, y: 55.30348, z: 53.681557 },
      { x: -1380.7567, y: 64.83294, z: 53.677475 },
      { x: -1379.4847, y: 46.852905, z: 53.674732 },
    ],
  },
  2: {
    model: 'trash2',
    heading: 151.30138,
    spawns: [
      { x: -647.5045, y: -1631.4731, z: 24.656134 },
      { x: -639.6921, y: -1618.9005, z: 24.896318 },
      { x: -631.0625, y: -1604.7394, z: 26.362055 },
    ],
  },
};

const jobs = new Map<number, Job>();
const currentPoint = new Map<number, Vec3>(); // Account → Punkt
const inProgress = new Set<number>();

const n = (v: unknown) => Number(v ?? 0);
const asArr = (v: Vec3) => [v.x, v.y, v.z];

const jobFromRow = (r: Row, points: readonly Row[]): Job => {
  const id = n(r.jobID);
  return {
    id, name: String(r.name ?? ''), pos: { x: n(r.x), y: n(r.y), z: n(r.z) }, r: n(r.r), ped: String(r.ped ?? ''), animDict: String(r.animDict ?? ''),
    animName: String(r.animName ?? ''), money: n(r.money), needVeh: Boolean(n(r.needVeh)), time: n(r.workTime),
    points: points.filter((p) => n(p.jobID) === id).map((p) => ({ x: n(p.x), y: n(p.y), z: n(p.z) })),
  };
};
/** Job-ID → Ped (13.12.2026: Bau-Befehle ohne Neustart) */
const jobPeds = new Map<number, number>();
function spawnJobPed(job: Job): void {
  if (job.ped && typeof CreatePed === 'function') jobPeds.set(job.id, createWorldPed(GetHashKey(job.ped), job.pos, job.r, 'Jobs'));
}

export async function loadJobs(q: Queryable = db()): Promise<void> {
  const points = await q.query('SELECT `jobID`, `x`, `y`, `z` FROM `job_position`');
  for (const r of await q.query('SELECT * FROM `jobs`')) {
    const job = jobFromRow(r, points);
    jobs.set(job.id, job);
    spawnJobPed(job);
  }
  spawnRouteJobDepots();
  log.info(`${jobs.size} Jobs geladen (+ Routenjobs Trucker, Lieferfahrer, Busfahrer)`);
}

/**
 * 13.12.2026 (Bau-Befehle ohne Neustart): einen Job samt Arbeitspunkten neu aus der Datenbank laden – nach /createjob,
 * /addjobpoint, /addjobspot, /buildmove oder /buildremove. Der Ped wird ersetzt; fehlt die Zeile, ist der Job entfernt.
 */
export async function reloadJob(q: Queryable, id: number): Promise<void> {
  const ped = jobPeds.get(id);
  jobPeds.delete(id);
  if (ped && DoesEntityExist(ped)) DeleteEntity(ped);
  const [r] = await q.query('SELECT * FROM `jobs` WHERE `jobID` = ?', [id]);
  if (!r) {
    jobs.delete(id);
    return;
  }
  const job = jobFromRow(r, await q.query('SELECT `jobID`, `x`, `y`, `z` FROM `job_position` WHERE `jobID` = ?', [id]));
  jobs.set(id, job);
  spawnJobPed(job);
}

export const jobById = (id: number) => jobs.get(id);
/** Startpunkt eines Jobs – Bestandsjob (DB) oder Routenjob (Code); für Hinweise wie das Tutorial */
export function jobStartPoint(id: number): { name: string; pos: Vec3 } | undefined {
  const job = jobs.get(id);
  return job ? { name: job.name, pos: job.pos } : routeJobStart(id);
}

function nextPoint(p: IvPlayer, c: Character, job: Job, event: 'job_start' | 'job_next', random: () => number): void {
  if (job.points.length === 0) return;
  const pt = job.points[Math.floor(random() * job.points.length)]!;
  currentPoint.set(c.accountId, pt);
  p.triggerEvent(event, asArr(pt));
}

/* ---------- Menü ---------- */

export function pressEJob(p: IvPlayer, c: Character): boolean {
  const job = jobs.get(c.jobId);
  if (!job || dist(p.position, job.pos) > MENU_RANGE) return false;
  showJobMenu(p, job.name);
  return true;
}

/** Spawn-Mechanik in job-common.ts (12.12.2026 herausgelöst, Verhalten unverändert) */
function spawnJobVehicle(p: IvPlayer, c: Character, jobId: number): boolean {
  const def = VEHICLES[jobId];
  if (!def) return true;
  return spawnJobVehicles(p, c.accountId, def);
}

export function startJob(p: IvPlayer, c: Character, random: () => number = Math.random): void {
  // 12.12.2026: Trucker, Lieferfahrer, Busfahrer (Routen im Code, economy/route-jobs.ts)
  if (isRouteJob(c.jobId)) return startRouteJob(p, c, random);
  const job = jobs.get(c.jobId);
  if (!job || c.inJob) return;
  if (dist(p.position, job.pos) > START_RANGE) return;
  if (!spawnJobVehicle(p, c, job.id)) return;
  c.inJob = true;
  nextPoint(p, c, job, 'job_start', random);
  p.triggerEvent('window_close', 'NativeUI');
  notify(p, 'green', 'Arbeit', 'Du hast den Job gestartet!');
}

export function stopJob(p: IvPlayer, c: Character): void {
  if (!c.inJob) return;
  // 13.12.2026: Taxi (Job 5) hat keinen Jobfahrzeug-/Routenzustand, sondern den Taxidienst (world/taxi.ts) – dort austragen
  if (c.jobId === TAXI_JOB) clearTaxiDuty(c);
  deleteJobVehicles(c.accountId);
  stopRouteJob(c.accountId);
  c.inJob = false;
  currentPoint.delete(c.accountId);
  p.triggerEvent('job_stop');
  p.triggerEvent('window_close', 'NativeUI');
  notify(p, 'red', 'Arbeit', 'Du hast den Job beendet!');
}

/* ---------- Arbeitspunkt ---------- */

export function checkPoint(p: IvPlayer, c: Character, random: () => number = Math.random): void {
  if (isRouteJob(c.jobId)) return routeCheckPoint(p, c, random);
  if (!c.inJob || inProgress.has(c.accountId)) return;
  const job = jobs.get(c.jobId);
  const pt = currentPoint.get(c.accountId);
  if (!job || !pt) return;
  const retry = () => p.triggerEvent('job_retry', asArr(pt));
  if (dist(p.position, pt) > POINT_RANGE) return retry();
  const veh = GetVehiclePedIsIn(p.ped, false);
  if (job.needVeh) {
    if (!veh) return retry();
    if (c.jobId === 2) {
      if (specialVehicleOf(veh)?.id !== JOB_VEHICLE_ID) {
        notify(p, 'red', 'Arbeit', 'Du hast das falsche Fahrzeug!');
        return retry();
      }
    }
  } else if (veh) {
    return retry();
  }
  inProgress.add(c.accountId);
  c.itemUse = true;
  c.task += 1;
  const task = c.task;
  p.triggerEvent('progress_visible', true);
  p.triggerEvent('progress_value', job.time);
  if (job.needVeh) p.triggerEvent('player_jobfreeze', true);
  else playAnimation(c, job.animDict, job.animName, { flag: 9, duration: job.time * 1000, freeze: true });
  setTimeout(() => {
    inProgress.delete(c.accountId);
    if (!isConnected(p)) return;
    if (job.needVeh) p.triggerEvent('player_jobfreeze', false);
    p.triggerEvent('progress_visible', false);
    const cancelled = c.task !== task || c.dead || !c.inJob;
    c.itemUse = false;
    if (!c.inJob) return;
    if (cancelled) return retry();
    // Audit 12.12.2026: Müllfund erst bei abgeschlossener Stelle würfeln (Abbrechen + Neustarten würfelte sonst beliebig oft)
    if (c.jobId === 2 && job.needVeh) {
      const num = 1 + Math.floor(random() * 99); // Next(1, 100)
      const big = Math.min(99, S_TRASH_BIG.get());
      const small = Math.min(99 - big, S_TRASH_SMALL.get());
      if (num > 99 - big - small && num <= 99 - big) {
        notify(p, 'green', 'Arbeit', 'Du hast etwas Geld im Müll gefunden!');
        c.inv.addItem(120, 1);
      }
      if (num > 99 - big) {
        notify(p, 'green', 'Arbeit', 'Du hast etwas Geld im Müll gefunden!');
        c.inv.addItem(119, 1);
      }
    }
    c.workedMoney = roundMoney(c.workedMoney + job.money * calendarJobFactor()); // 13.12.2026 Kalender „Bonus Jobs“ (1 = ohne)
    notify(p, 'green', 'Arbeit', 'Du hast die Stelle abgearbeitet!');
    nextPoint(p, c, job, 'job_next', random);
  }, job.time * 1000);
}

/* ---------- Anmeldung ---------- */

export function registerJobs(): void {
  onPressE('job', pressEJob);
  registerRouteJobs();
  const withChar = (fn: (p: IvPlayer, c: Character) => void) => (p: IvPlayer) => {
    const c = characterOf(p);
    if (c) fn(p, c);
  };
  onClient('nativeUI_startJob', [], withChar((p, c) => startJob(p, c)), { requireExpectation: true });
  onClient('nativeUI_stopJob', [], withChar(stopJob), { requireExpectation: true });
  onClient('job_checkPoint', [], withChar((p, c) => checkPoint(p, c)));
  hooks.playerLeaving.add('jobs', (p) => {
    const c = characterOf(p);
    if (!c) return;
    deleteJobVehicles(c.accountId);
    stopRouteJob(c.accountId);
    currentPoint.delete(c.accountId);
    inProgress.delete(c.accountId);
  });
}

/** Für Tests */
export function setJobs(list: Job[]): void {
  jobs.clear();
  for (const j of list) jobs.set(j.id, j);
}
export function resetJobState(): void {
  resetJobVehicles();
  resetRouteJobState();
  currentPoint.clear();
  inProgress.clear();
}
export const currentJobPoint = (accountId: number) => currentPoint.get(accountId);
