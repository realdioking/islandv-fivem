import { playAnimation } from '../character/animation';
import { characterOf, type Character } from '../character/character';
import { expectCallback, onClient } from '../core/events';
import { db, type Queryable } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { createWorldPed } from '../core/world-entities';
import { onPressE } from '../keypress/press-e';
import { spawnType } from '../vehicles/model-type';
import { addSpecialVehicle, removeSpecialVehicle, specialVehicleOf } from '../vehicles/special';
import { distance3 as dist } from '../../shared/math';
import { roundMoney } from '../../shared/math';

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

export const JOB_VEHICLE_ID = -1002;
const MENU_RANGE = 2.4;
const START_RANGE = 6;
const POINT_RANGE = 4;
const MENU_TTL = 10 * 60_000;
const VEHICLES: Record<number, { model: string; heading: number; spawns: Vec3[] }> = {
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
const jobVehicles = new Map<number, number>(); // Account → Fahrzeug
const currentPoint = new Map<number, Vec3>(); // Account → Punkt
const inProgress = new Set<number>();

const n = (v: unknown) => Number(v ?? 0);
const asArr = (v: Vec3) => [v.x, v.y, v.z];

export async function loadJobs(q: Queryable = db()): Promise<void> {
  const points = await q.query('SELECT `jobID`, `x`, `y`, `z` FROM `job_position`');
  for (const r of await q.query('SELECT * FROM `jobs`')) {
    const id = n(r.jobID);
    const job: Job = {
      id, name: String(r.name ?? ''), pos: { x: n(r.x), y: n(r.y), z: n(r.z) }, r: n(r.r), ped: String(r.ped ?? ''), animDict: String(r.animDict ?? ''),
      animName: String(r.animName ?? ''), money: n(r.money), needVeh: Boolean(n(r.needVeh)), time: n(r.workTime),
      points: points.filter((p) => n(p.jobID) === id).map((p) => ({ x: n(p.x), y: n(p.y), z: n(p.z) })),
    };
    jobs.set(id, job);
    if (job.ped && typeof CreatePed === 'function') createWorldPed(GetHashKey(job.ped), job.pos, job.r);
  }
  log.info(`${jobs.size} Jobs geladen`);
}

export const jobById = (id: number) => jobs.get(id);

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
  expectCallback(p, 'nativeUI_startJob', MENU_TTL);
  expectCallback(p, 'nativeUI_stopJob', MENU_TTL);
  p.triggerEvent(
    'window_show',
    'NativeUI',
    JSON.stringify({
      windowTitle: job.name,
      options: [
        { id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' },
        { id: 1, title: 'Job starten', description: 'Den Job starten!', function: 'nativeUI_startJob' },
        { id: 2, title: 'Job beenden', description: 'Den Job beenden!', function: 'nativeUI_stopJob' },
      ],
    }),
  );
  return true;
}

function deleteJobVehicle(accountId: number): void {
  const veh = jobVehicles.get(accountId);
  if (veh === undefined) return;
  jobVehicles.delete(accountId);
  removeSpecialVehicle(veh);
}

function spawnJobVehicle(p: IvPlayer, c: Character, jobId: number): boolean {
  const def = VEHICLES[jobId];
  if (!def) return true;
  const occupied = (pos: Vec3) =>
    (GetAllVehicles() as number[]).some((v) => {
      const [x, y, z] = GetEntityCoords(v);
      return dist({ x: x!, y: y!, z: z! }, pos) < 2;
    });
  const spawn = def.spawns.find((s) => !occupied(s));
  if (!spawn) {
    notify(p, 'red', 'Arbeit', 'Es ist kein Parkplatz frei!');
    return false;
  }
  deleteJobVehicle(c.accountId);
  const veh = CreateVehicleServerSetter(GetHashKey(def.model), spawnType(def.model, 0), spawn.x, spawn.y, spawn.z, def.heading);
  if (!veh) return false;
  SetVehicleColours(veh, 0, 0);
  SetVehicleNumberPlateText(veh, 'JOB');
  addSpecialVehicle({ entity: veh, id: JOB_VEHICLE_ID, accountId: c.accountId, locked: true, engine: false, info: `ID: ${p.id} Name: Biff`, lockLabel: 'Job-Fahrzeug' });
  jobVehicles.set(c.accountId, veh);
  return true;
}

export function startJob(p: IvPlayer, c: Character, random: () => number = Math.random): void {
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
  deleteJobVehicle(c.accountId);
  c.inJob = false;
  currentPoint.delete(c.accountId);
  p.triggerEvent('job_stop');
  p.triggerEvent('window_close', 'NativeUI');
  notify(p, 'red', 'Arbeit', 'Du hast den Job beendet!');
}

/* ---------- Arbeitspunkt ---------- */

export function checkPoint(p: IvPlayer, c: Character, random: () => number = Math.random): void {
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
      if (num >= 93 && num <= 97) {
        notify(p, 'green', 'Arbeit', 'Du hast etwas Geld im Müll gefunden!');
        c.inv.addItem(120, 1);
      }
      if (num >= 98) {
        notify(p, 'green', 'Arbeit', 'Du hast etwas Geld im Müll gefunden!');
        c.inv.addItem(119, 1);
      }
    }
    c.workedMoney = roundMoney(c.workedMoney + job.money);
    notify(p, 'green', 'Arbeit', 'Du hast die Stelle abgearbeitet!');
    nextPoint(p, c, job, 'job_next', random);
  }, job.time * 1000);
}

/* ---------- Anmeldung ---------- */

export function registerJobs(): void {
  onPressE('job', pressEJob);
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
    deleteJobVehicle(c.accountId);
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
  jobVehicles.clear();
  currentPoint.clear();
  inProgress.clear();
}
export const jobVehicleOf = (accountId: number) => jobVehicles.get(accountId);
export const currentJobPoint = (accountId: number) => currentPoint.get(accountId);
