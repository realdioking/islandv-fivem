import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queryable, Row, SqlParam } from '../src/server/core/db';

/** Routenjobs Trucker (7), Lieferfahrer (8), Busfahrer (9) – 12.12.2026. Ablauf, Bezahlung und Serverprüfungen. */
const handlers = new Map<string, ((...a: unknown[]) => unknown)[]>();
const emitted: { target: unknown; name: string; args: unknown[] }[] = [];
const coords = new Map<number, number[]>();
const inVeh = new Map<number, number>();
const deleted: number[] = [];
const vehicles: { ent: number; model: number }[] = [];
let nextObj = 1000;
const hash = (s: string) => [...s.toLowerCase()].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7);

const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, [...(handlers.get(n) ?? []), f]),
  emitNet: (name: string, target: unknown, ...args: unknown[]) => emitted.push({ target, name, args }),
  GetConvar: (_n: string, fb: string) => fb,
  GetPlayerPed: (src: string) => Number(src),
  GetPlayerName: (src: string) => 'Spieler' + src,
  GetEntityCoords: (e: number) => coords.get(e) ?? [0, 0, 0],
  SetEntityCoords: (e: number, x: number, y: number, z: number) => coords.set(e, [x, y, z]),
  GetEntityHeading: () => 0,
  GetEntityHealth: () => 200,
  GetPlayerRoutingBucket: () => 0,
  GetVehiclePedIsIn: (ped: number) => inVeh.get(ped) ?? 0,
  GetPedInVehicleSeat: (veh: number) => [...inVeh.entries()].find(([, v]) => v === veh)?.[0] ?? 0,
  GetAllVehicles: () => vehicles.filter((v) => !deleted.includes(v.ent)).map((v) => v.ent),
  DoesEntityExist: (e: number) => e > 0 && !deleted.includes(e),
  DeleteEntity: (e: number) => deleted.push(e),
  GetHashKey: hash,
  CreateVehicleServerSetter: (model: number, _t: string, x: number, y: number, z: number) => {
    const ent = nextObj++;
    vehicles.push({ ent, model });
    coords.set(ent, [x, y, z]);
    return ent;
  },
  SetVehicleColours: () => undefined,
  SetVehicleNumberPlateText: () => undefined,
  SetVehicleDoorsLocked: () => undefined,
  NetworkGetNetworkIdFromEntity: (e: number) => e,
  CancelEvent: () => undefined,
  Player: () => ({ state: { set: () => undefined } }),
  Entity: () => ({ state: { set: () => undefined } }),
  source: 0,
});
vi.mock('../src/server/core/timers', () => ({ every: () => undefined, after: () => undefined }));

const fakeDb: Queryable = {
  async query<T extends Row = Row>(): Promise<T[]> {
    return [];
  },
  async execute(_sql: string, _params: readonly SqlParam[] = []) {
    return { affectedRows: 1, insertId: 0 };
  },
};

type Ch = import('../src/server/character/character').Character;
let J: typeof import('../src/server/economy/jobs');
let R: typeof import('../src/server/economy/route-jobs');
let D: typeof import('../src/server/economy/route-jobs-data');
let JC: typeof import('../src/server/economy/job-common');
let SV: typeof import('../src/server/vehicles/special');
let SS: typeof import('../src/server/core/server-settings');
let a: Ch;
const to = (src: number, name: string) => emitted.filter((e) => e.target === src && e.name === name);
const notes = (src: number) => to(src, 'notification_send').map((e) => (JSON.parse(String(e.args[0])) as { text: string }).text);
const at = (src: number, p: { x: number; y: number; z: number }) => coords.set(src, [p.x, p.y, p.z]);
const putVeh = (ent: number, p: { x: number; y: number; z: number }) => coords.set(ent, [p.x, p.y, p.z]);
const seq = (...v: number[]) => {
  let i = 0;
  return () => v[i++ % v.length]!;
};
const lastPoint = () => {
  const ev = [...emitted].reverse().find((e) => e.target === 1 && (e.name === 'job_start' || e.name === 'job_next'));
  return ev?.args[0] as number[];
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const dbm = await import('../src/server/core/db');
  dbm.setDb(fakeDb as unknown as import('../src/server/core/db').Database);
  J = await import('../src/server/economy/jobs');
  R = await import('../src/server/economy/route-jobs');
  D = await import('../src/server/economy/route-jobs-data');
  JC = await import('../src/server/economy/job-common');
  SV = await import('../src/server/vehicles/special');
  SS = await import('../src/server/core/server-settings');
  const chars = await import('../src/server/character/character');
  const { players } = await import('../src/server/core/player');
  const p = players.get(1);
  p.accountId = 10;
  a = new chars.Character(p, 10, 100);
  a.loaded = true;
  a.online = true;
  chars.characters.set(10, a);
});

beforeEach(() => {
  emitted.length = 0;
  vehicles.length = 0;
  deleted.length = 0;
  inVeh.clear();
  J.resetJobState();
  SV.clearSpecialVehicles();
  SS.resetSettingValues();
  Object.assign(a, { inJob: false, jobId: 0, task: 0, dead: false, itemUse: false, workedMoney: 0, truck: true, car: true, transport: true });
});

/** Nach Ablauf der Arbeitszeit */
const finishWork = (seconds: number) => vi.advanceTimersByTime(seconds * 1000 + 10);

describe('Trucker', () => {
  it('Start nur am Depot mit LKW-Lizenz; Zugmaschine + Anhänger dahinter; Checkpoint mit Radius', () => {
    a.jobId = D.TRUCKER_JOB;
    at(1, { x: 0, y: 0, z: 0 });
    J.startJob(a.player, a, () => 0);
    expect(a.inJob).toBe(false);
    at(1, D.TRUCKER.depot);
    a.truck = false;
    J.startJob(a.player, a, () => 0);
    expect(a.inJob).toBe(false);
    expect(notes(1).at(-1)).toBe('Du brauchst eine LKW Lizenz!');
    a.truck = true;
    J.startJob(a.player, a, () => 0);
    expect(a.inJob).toBe(true);
    const truck = JC.jobVehicleOf(a.accountId)!;
    const trailer = JC.jobTrailerOf(a.accountId)!;
    expect(SV.specialVehicleOf(truck)?.id).toBe(JC.JOB_VEHICLE_ID);
    const s = D.TRUCKER.vehicle.spawns[0]!;
    // Heading 90 (Blick nach Westen): Anhänger 11 m östlich
    const [tx, ty] = coords.get(trailer)!;
    expect(tx).toBeCloseTo(s.x + 11, 5);
    expect(ty).toBeCloseTo(s.y, 5);
    expect(lastPoint()).toEqual([D.TRUCKER_TARGETS[0]!.x, D.TRUCKER_TARGETS[0]!.y, D.TRUCKER_TARGETS[0]!.z, D.TRUCKER.radius]);
    expect(to(1, 'job_trailer')[0]!.args).toEqual([truck, trailer]);
  });

  it('Lieferung: Mindestzeit, eigenes Fahrzeug am Steuer, Anhänger muss ankommen; Lohn nach Luftlinie; dann Rückfracht', () => {
    a.jobId = D.TRUCKER_JOB;
    at(1, D.TRUCKER.depot);
    J.startJob(a.player, a, () => 0);
    const truck = JC.jobVehicleOf(a.accountId)!;
    const trailer = JC.jobTrailerOf(a.accountId)!;
    const target = D.TRUCKER_TARGETS[0]!;
    // Teleport: sofort am Ziel im Truck mit Anhänger → zu schnell
    at(1, target);
    inVeh.set(1, truck);
    putVeh(trailer, target);
    J.checkPoint(a.player, a);
    expect(notes(1).at(-1)).toBe('Das ging zu schnell – dieser Stopp zählt noch nicht!');
    expect(to(1, 'job_retry')).toHaveLength(1);
    expect(a.workedMoney).toBe(0);
    // Fahrzeit vergeht (Luftlinie ÷ 70 km/h, Trucker-Einstellung)
    vi.advanceTimersByTime(R.minLegMs(D.TRUCKER_DEPOT_DROP, target, R.maxSpeedKmhFor(D.TRUCKER_JOB)) + 1000);
    // ohne Fahrzeug
    inVeh.delete(1);
    J.checkPoint(a.player, a);
    expect(notes(1).at(-1)).toBe('Du musst mit deinem Jobfahrzeug hier sein!');
    // fremdes Fahrzeug
    inVeh.set(1, 4242);
    J.checkPoint(a.player, a);
    expect(notes(1).at(-1)).toBe('Du musst mit deinem Jobfahrzeug hier sein!');
    // Anhänger zurückgelassen
    inVeh.set(1, truck);
    putVeh(trailer, D.TRUCKER_DEPOT_DROP);
    J.checkPoint(a.player, a);
    expect(notes(1).at(-1)).toBe('Der Anhänger muss mit ankommen!');
    // außerhalb des Radius
    at(1, { ...target, x: target.x + D.TRUCKER.radius + 1 });
    putVeh(trailer, target);
    J.checkPoint(a.player, a);
    expect(a.workedMoney).toBe(0);
    // korrekt
    at(1, target);
    J.checkPoint(a.player, a);
    J.checkPoint(a.player, a); // läuft schon – ignoriert
    expect(to(1, 'player_jobfreeze').map((e) => e.args[0])).toEqual([true]);
    finishWork(D.TRUCKER.workTime);
    const expected = R.truckerPay(D.TRUCKER_DEPOT_DROP, target);
    expect(expected).toBe(Math.round((Math.hypot(target.x - D.TRUCKER_DEPOT_DROP.x, target.y - D.TRUCKER_DEPOT_DROP.y, target.z - D.TRUCKER_DEPOT_DROP.z) / 1000) * 80));
    expect(a.workedMoney).toBe(expected);
    expect(lastPoint().slice(0, 3)).toEqual([D.TRUCKER_DEPOT_DROP.x, D.TRUCKER_DEPOT_DROP.y, D.TRUCKER_DEPOT_DROP.z]);
    expect(R.routeStateOf(a.accountId)?.leg).toBe('depot');
  });

  it('Satz aus den Einstellungen; Abbruch zahlt nicht; Job beenden löscht Zugmaschine und Anhänger', async () => {
    await SS.setSetting(fakeDb, 'jobs.trucker.payPerKm', 100, 1);
    a.jobId = D.TRUCKER_JOB;
    at(1, D.TRUCKER.depot);
    J.startJob(a.player, a, seq(0.99));
    const truck = JC.jobVehicleOf(a.accountId)!;
    const trailer = JC.jobTrailerOf(a.accountId)!;
    const target = D.TRUCKER_TARGETS.at(-1)!;
    vi.advanceTimersByTime(R.minLegMs(D.TRUCKER_DEPOT_DROP, target, R.maxSpeedKmhFor(D.TRUCKER_JOB)) + 1000);
    at(1, target);
    inVeh.set(1, truck);
    putVeh(trailer, target);
    J.checkPoint(a.player, a);
    a.task += 1; // z. B. andere Aktion bricht ab
    finishWork(D.TRUCKER.workTime);
    expect(a.workedMoney).toBe(0);
    J.checkPoint(a.player, a);
    finishWork(D.TRUCKER.workTime);
    expect(a.workedMoney).toBe(R.truckerPay(D.TRUCKER_DEPOT_DROP, target, 100));
    J.stopJob(a.player, a);
    expect(deleted).toEqual(expect.arrayContaining([truck, trailer]));
    expect(R.routeStateOf(a.accountId)).toBeUndefined();
    expect(to(1, 'job_stop')).toHaveLength(1);
  });
});

describe('Lieferfahrer', () => {
  it('Tour: verschiedene Stopps, zu Fuß mit Wagen in der Nähe, Lohn je Paket, Rückfahrt im Wagen mit Tourbonus', () => {
    a.jobId = D.DELIVERY_JOB;
    a.car = false;
    at(1, D.DELIVERY.depot);
    J.startJob(a.player, a);
    expect(notes(1).at(-1)).toBe('Du brauchst einen Führerschein!');
    a.car = true;
    J.startJob(a.player, a, seq(0.1, 0.5, 0.9, 0.3, 0.7));
    const van = JC.jobVehicleOf(a.accountId)!;
    const st = R.routeStateOf(a.accountId)!;
    expect(st.tour).toHaveLength(5);
    expect(new Set(st.tour.map((s) => s.name)).size).toBe(5);
    let from: { x: number; y: number; z: number } = D.DELIVERY_DEPOT_DROP;
    for (let i = 0; i < 5; i++) {
      const stop = st.tour[i]!;
      expect(lastPoint()).toEqual([stop.x, stop.y, stop.z, D.DELIVERY.radius]);
      vi.advanceTimersByTime(R.minLegMs(from, stop) + 1000);
      at(1, stop);
      putVeh(van, { ...stop, x: stop.x + D.VAN_RANGE + 5 });
      if (i === 0) {
        inVeh.set(1, van);
        J.checkPoint(a.player, a);
        expect(notes(1).at(-1)).toBe('Steig aus und bring das Paket zu Fuß!');
        inVeh.delete(1);
        J.checkPoint(a.player, a);
        expect(notes(1).at(-1)).toBe('Dein Lieferwagen steht zu weit weg!');
      }
      putVeh(van, { ...stop, x: stop.x + 10 });
      J.checkPoint(a.player, a);
      finishWork(D.DELIVERY.workTime);
      expect(a.workedMoney).toBe(120 * (i + 1));
      from = stop;
    }
    // zurück zum Depot – im Lieferwagen
    expect(lastPoint().slice(0, 3)).toEqual([D.DELIVERY_DEPOT_DROP.x, D.DELIVERY_DEPOT_DROP.y, D.DELIVERY_DEPOT_DROP.z]);
    vi.advanceTimersByTime(R.minLegMs(from, D.DELIVERY_DEPOT_DROP) + 1000);
    at(1, D.DELIVERY_DEPOT_DROP);
    J.checkPoint(a.player, a);
    expect(notes(1).at(-1)).toBe('Du musst mit deinem Jobfahrzeug hier sein!');
    inVeh.set(1, van);
    J.checkPoint(a.player, a);
    finishWork(D.DELIVERY.workTime);
    expect(a.workedMoney).toBe(5 * 120 + 100);
    // neue Tour
    expect(R.routeStateOf(a.accountId)!.tourIndex).toBe(0);
    expect(R.routeStateOf(a.accountId)!.leg).toBe('stop');
  });

  it('planTour sortiert nach dem jeweils nächsten Stopp', () => {
    const tour = R.planTour(5, seq(0.05, 0.4, 0.6, 0.8, 0.95));
    let cur: { x: number; y: number; z: number } = D.DELIVERY_DEPOT_DROP;
    const d = (p: { x: number; y: number; z: number }, q: { x: number; y: number; z: number }) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
    for (let i = 0; i < tour.length; i++) {
      for (const later of tour.slice(i + 1)) expect(d(cur, tour[i]!)).toBeLessThanOrEqual(d(cur, later));
      cur = tour[i]!;
    }
  });
});

describe('Busfahrer', () => {
  it('Start nur mit Personenbeförderungsschein (Betreiber 13.12.2026), LKW-Lizenz reicht nicht', () => {
    a.jobId = D.BUS_JOB;
    at(1, D.BUS.depot);
    a.transport = false;
    J.startJob(a.player, a);
    expect(a.inJob).toBe(false);
    expect(notes(1).at(-1)).toBe('Du brauchst einen Personenbeförderungsschein!');
    a.transport = true;
  });
  it('Linie in fester Reihenfolge, Lohn je Haltestelle, nach der letzten wieder die erste', () => {
    a.jobId = D.BUS_JOB;
    at(1, D.BUS.depot);
    J.startJob(a.player, a);
    const bus = JC.jobVehicleOf(a.accountId)!;
    inVeh.set(1, bus);
    let from: { x: number; y: number; z: number } = D.BUS.depot;
    for (let i = 0; i < D.BUS_LINE.length; i++) {
      const stop = D.BUS_LINE[i]!;
      expect(lastPoint()).toEqual([stop.x, stop.y, stop.z, D.BUS.radius]);
      vi.advanceTimersByTime(R.minLegMs(from, stop) + 1000);
      at(1, stop);
      J.checkPoint(a.player, a);
      finishWork(D.BUS.workTime);
      expect(a.workedMoney).toBe(48 * (i + 1));
      from = stop;
    }
    expect(lastPoint().slice(0, 3)).toEqual([D.BUS_LINE[0]!.x, D.BUS_LINE[0]!.y, D.BUS_LINE[0]!.z]);
  });

  it('Checkpoint eines anderen Jobs zählt nicht; E am Depot öffnet das Menü nur für den eigenen Job', () => {
    a.jobId = D.BUS_JOB;
    at(1, D.BUS.depot);
    expect(R.pressERouteJob(a.player, a)).toBe(true);
    a.jobId = D.TRUCKER_JOB;
    expect(R.pressERouteJob(a.player, a)).toBe(false);
    a.jobId = D.BUS_JOB;
    J.startJob(a.player, a);
    a.jobId = 2; // Job gewechselt, Zustand bleibt – darf nicht über den Müllmann-Pfad zahlen
    J.checkPoint(a.player, a);
    expect(a.workedMoney).toBe(0);
  });
});

describe('Prüfung 12.12.2026: Teleport-Schutz und Anhänger', () => {
  it('Höchstgeschwindigkeit: Standard 80 km/h, Trucker eigene Einstellung 70 km/h', async () => {
    expect(R.maxSpeedKmhFor(D.BUS_JOB)).toBe(80);
    expect(R.maxSpeedKmhFor(D.DELIVERY_JOB)).toBe(80);
    expect(R.maxSpeedKmhFor(D.TRUCKER_JOB)).toBe(70);
    expect(R.minLegMs({ x: 0, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 })).toBeCloseTo(45_000, 5);
    await SS.setSetting(fakeDb, 'jobs.trucker.maxSpeedKmh', 60, 1);
    expect(R.maxSpeedKmhFor(D.TRUCKER_JOB)).toBe(60);
  });

  it('implausibleJump: ab dem Dreifachen der Höchstgeschwindigkeit zwischen zwei Abtastungen', () => {
    const o = { x: 0, y: 0, z: 0 };
    // 80 km/h × 3 = 66,67 m/s → in 10 s höchstens 666,7 m
    expect(R.implausibleJump(o, { x: 660, y: 0, z: 0 }, 10_000, 80)).toBe(false);
    expect(R.implausibleJump(o, { x: 700, y: 0, z: 0 }, 10_000, 80)).toBe(true);
    expect(R.implausibleJump(o, { x: 700, y: 0, z: 0 }, 0, 80)).toBe(false);
  });

  it('Teleport mit Zugmaschine: Abschnitt ungültig (kein Lohn, Warnung), nächster ehrlicher Abschnitt zahlt wieder', () => {
    a.jobId = D.TRUCKER_JOB;
    at(1, D.TRUCKER.depot);
    J.startJob(a.player, a, () => 0);
    const truck = JC.jobVehicleOf(a.accountId)!;
    const trailer = JC.jobTrailerOf(a.accountId)!;
    const target = D.TRUCKER_TARGETS[0]!;
    // Sprung zum Ziel innerhalb einer Abtastung
    vi.advanceTimersByTime(R.SAMPLE_MS);
    putVeh(truck, target);
    putVeh(trailer, target);
    R.sampleRouteVehicles();
    expect(R.routeStateOf(a.accountId)!.invalid).toBe(true);
    // Mindestzeit absitzen und melden → Stopp zählt, aber ohne Lohn
    vi.advanceTimersByTime(R.minLegMs(D.TRUCKER_DEPOT_DROP, target, R.maxSpeedKmhFor(D.TRUCKER_JOB)) + 1000);
    at(1, target);
    inVeh.set(1, truck);
    J.checkPoint(a.player, a);
    finishWork(D.TRUCKER.workTime);
    expect(a.workedMoney).toBe(0);
    expect(notes(1)).toContain('Diese Fahrt war nicht plausibel – für diesen Stopp gibt es keinen Lohn.');
    const st = R.routeStateOf(a.accountId)!;
    expect(st.leg).toBe('depot');
    expect(st.invalid).toBe(false);
    // Rückfahrt ehrlich: je Abtastung 150 m (54 km/h) bis zum Hafen
    const steps = Math.ceil(Math.hypot(target.x - D.TRUCKER_DEPOT_DROP.x, target.y - D.TRUCKER_DEPOT_DROP.y) / 150);
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      const pos = { x: target.x + (D.TRUCKER_DEPOT_DROP.x - target.x) * f, y: target.y + (D.TRUCKER_DEPOT_DROP.y - target.y) * f, z: D.TRUCKER_DEPOT_DROP.z };
      vi.advanceTimersByTime(R.SAMPLE_MS);
      putVeh(truck, pos);
      putVeh(trailer, pos);
      R.sampleRouteVehicles();
    }
    expect(R.routeStateOf(a.accountId)!.invalid).toBe(false);
    at(1, D.TRUCKER_DEPOT_DROP);
    J.checkPoint(a.player, a);
    finishWork(D.TRUCKER.workTime);
    expect(a.workedMoney).toBe(R.truckerPay(target, D.TRUCKER_DEPOT_DROP));
  });

  it('Anhänger ist abgeschlossenes Sonderfahrzeug des Accounts und wird mit der gelöschten Zugmaschine aufgeräumt', () => {
    a.jobId = D.TRUCKER_JOB;
    at(1, D.TRUCKER.depot);
    J.startJob(a.player, a, () => 0);
    const truck = JC.jobVehicleOf(a.accountId)!;
    const trailer = JC.jobTrailerOf(a.accountId)!;
    expect(SV.specialVehicleOf(trailer)).toEqual(expect.objectContaining({ id: JC.JOB_VEHICLE_ID, accountId: a.accountId, locked: true }));
    // Menü/Tankstelle finden weiterhin die Zugmaschine
    expect(SV.ownSpecialVehicle(a.accountId, JC.JOB_VEHICLE_ID)?.entity).toBe(truck);
    deleted.push(truck); // z. B. vom Admin gelöscht
    R.sampleRouteVehicles();
    expect(deleted).toContain(trailer);
    expect(JC.jobTrailerOf(a.accountId)).toBeUndefined();
    expect(SV.specialVehicleOf(trailer)).toBeUndefined();
  });
});
