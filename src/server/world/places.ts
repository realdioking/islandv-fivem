import type { Character } from '../character/character';
import type { Queryable, Row } from '../core/db';
import { db } from '../core/db';
import { emitAll } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { addBlip, createWorldObject } from '../core/world-entities';
import { onPressE } from '../keypress/press-e';
import { onPressL, PressLOrder } from '../keypress/press-l';
import { dbNum as n } from '../core/db-values';
import { logDoorAccess } from './door-access-log';
import { mayUseFractionLock } from '../../shared/fractions';
import { isLeader, lockRankOk } from '../fraction/access-rights';
import { FOOT_ONLY, VEHICLE_JUMP_RANGE, jumpVehicle, vehicleOf } from './vehicle-jump';

/**
 * WRL-03 Jumppoints, Jumppoints mit IPL, Blips, Map-Objekte und Peds
 * (Handler/JumpPoint, Load/LoadJumppoint.cs, LoadBlips.cs, LoadMapobjects.cs, LoadPeds.cs, PressE „Jumppoint“ /
 * „JumppointIPL“, PressL „Jumppoint“, PlayerConnected ped_show).
 *
 * Abweichungen mit Grund (KNOWN_ISSUES):
 * - BUG-68: L an einem Fraktions-Jumppoint schaltete das Schloss für jedes Fraktionsmitglied um – auch für fremde
 *   Fraktionen, dann ohne Meldung und ohne Speichern. Fremde konnten so Türen anderer Fraktionen still öffnen. Jetzt
 *   nur die eigene Fraktion.
 * - Peds bleiben wie im Bestand clientseitig (eingefroren, unverwundbar); der Server schickt die Liste beim
 *   Login-Bildschirm.
 * - `reset_locked_on_start` wird geladen, aber wie im Bestand nicht ausgewertet (Bestand: nie benutzt).
 */
const log = createLogger('world');

/** Vorgaben wie in V127 */
const BREAK_ITEM_DEFAULT = 65;
const BREAK_SECONDS_DEFAULT = 60;
const JUMP_RANGE = 1.5;
const JUMP_LOCK_RANGE = 3;
const IPL_RANGE = 2;

export interface JumpPoint {
  id: number;
  a: Vec3;
  b: Vec3;
  fractionId: number;
  locked: boolean;
  resetLockedOnStart: boolean;
  /** ELEVATOR 19.12.2026: Aufzugsnummer (gleich = gekoppelt), null = einzeln */
  elevator: number | null;
  /** Stockwerknamen der Enden A/B ('' = automatisch) */
  floorA: string;
  floorB: string;
  /** JUMPVEH 19.12.2026: mit Fahrzeug nutzbar */
  vehicle: boolean;
  /** Ankunftsrichtung für Fahrzeuge an Ende A/B (null = Fahrtrichtung beibehalten) */
  headingA: number | null;
  headingB: number | null;
  /** JUMPBREAK: Werkzeug zum Aufbrechen (65 Dietrich, 66 Schweißbrenner, 0 = nicht aufbrechbar) und Dauer */
  breakItem: number;
  breakSeconds: number;
  description: string;
}
export interface IplJumpPoint {
  a: Vec3;
  b: Vec3;
  ipl: string;
}
export interface WorldPed {
  model: string;
  x: number;
  y: number;
  z: number;
  r: number;
}

let jumpPoints: JumpPoint[] = [];
let iplPoints: IplJumpPoint[] = [];
let peds: WorldPed[] = [];
/** map_objects.id → Objekt-Entity (13.12.2026: für /buildmove und /buildremove ohne Neustart) */
const mapObjects = new Map<number, number>();
const heading = (v: unknown): number | null => (v === null || v === undefined ? null : n(v));
const v3 = (x: unknown, y: unknown, z: unknown): Vec3 => ({ x: n(x), y: n(y), z: n(z) });

export const jumpPointList = () => jumpPoints;
/** Für Tests */
export function setPlaces(j: JumpPoint[], i: IplJumpPoint[] = [], p: WorldPed[] = []): void {
  jumpPoints = j;
  iplPoints = i;
  peds = p;
}

export function newJumpPoint(r: Row): JumpPoint {
  return {
    id: n(r.id),
    a: v3(r.x, r.y, r.z),
    b: v3(r.xx, r.yy, r.zz),
    fractionId: n(r.fractionID),
    locked: Boolean(n(r.locked)),
    resetLockedOnStart: Boolean(n(r.reset_locked_on_start, 1)),
    elevator: r.elevator === null || r.elevator === undefined ? null : n(r.elevator),
    floorA: String(r.floor_a ?? ''),
    floorB: String(r.floor_b ?? ''),
    vehicle: Boolean(n(r.vehicle)),
    headingA: heading(r.vehicle_r_a),
    headingB: heading(r.vehicle_r_b),
    breakItem: n(r.break_item, BREAK_ITEM_DEFAULT),
    breakSeconds: Math.max(1, n(r.break_seconds, BREAK_SECONDS_DEFAULT)),
    description: String(r.description ?? ''),
  };
}

/** ELEVATOR 19.12.2026: Ist der Jumppoint mit mindestens einem anderen gekoppelt? Dann übernimmt world/elevator.ts. */
export const isCoupled = (j: JumpPoint): boolean => j.elevator !== null && jumpPoints.some((o) => o !== j && o.elevator === j.elevator);
/** LOCKACCESS 19.12.2026: Darf der Charakter diesen Jumppoint auf-/abschließen? (BUG-68: nie fremde Gangs) */
export const mayLockJump = (c: Character, j: JumpPoint): boolean => j.fractionId !== -1 && mayUseFractionLock(j.fractionId, c.fractionId, isLeader(c)) && lockRankOk(c);

/** Map-Objekt-Hash aus bigint (Bestand: uint) als vorzeichenbehaftete 32-Bit-Zahl */
export const toHash = (v: number) => v | 0;

export async function loadPlaces(q: Queryable, spawn = true): Promise<void> {
  jumpPoints = (await q.query('SELECT * FROM `jumppoint`')).map(newJumpPoint);
  iplPoints = (await q.query('SELECT * FROM `jumppoint_interrior`')).map((r) => ({ a: v3(r.x, r.y, r.z), b: v3(r.xx, r.yy, r.zz), ipl: String(r.ipl ?? '') }));
  peds = (await q.query('SELECT * FROM `ped` WHERE `disabled` = 0')).map((r) => ({ model: String(r.pedName ?? ''), x: n(r.x), y: n(r.y), z: n(r.z), r: n(r.r) }));
  const blips = await q.query('SELECT * FROM `blips`');
  const objects = await q.query('SELECT * FROM `map_objects`');
  if (spawn) {
    for (const r of blips) addBlip(n(r.blipID), v3(r.x, r.y, r.z), 1.0, n(r.colorID), String(r.name ?? ''), 255, true);
    for (const r of objects) mapObjects.set(n(r.id), createWorldObject(toHash(n(r.object)), v3(r.x, r.y, r.z), n(r.r), 'Map-Objekte'));
  }
  log.info(`Jumppoints (${jumpPoints.length}), mit IPL (${iplPoints.length}), Blips (${blips.length}), Map-Objekte (${objects.length}), Peds (${peds.length}) geladen`);
}

/**
 * 13.12.2026 (Bau-Befehle ohne Neustart): ein Map-Objekt nach Anlegen/Verschieben/Löschen neu aus der Datenbank setzen.
 * Ein vorhandenes Objekt mit dieser ID wird entfernt; fehlt die Zeile (gelöscht), bleibt es entfernt.
 */
export async function refreshMapObject(q: Queryable, id: number): Promise<void> {
  const old = mapObjects.get(id);
  mapObjects.delete(id);
  if (old && DoesEntityExist(old)) DeleteEntity(old);
  const [r] = await q.query('SELECT * FROM `map_objects` WHERE `id` = ?', [id]);
  if (r) mapObjects.set(id, createWorldObject(toHash(n(r.object)), v3(r.x, r.y, r.z), n(r.r), 'Map-Objekte'));
}

/** 13.12.2026: Peds neu laden und allen Clients schicken (der Client ersetzt seine Liste bei ped_set vollständig). */
export async function reloadPeds(q: Queryable): Promise<void> {
  peds = (await q.query('SELECT * FROM `ped` WHERE `disabled` = 0')).map((r) => ({ model: String(r.pedName ?? ''), x: n(r.x), y: n(r.y), z: n(r.z), r: n(r.r) }));
  emitAll('ped_set', JSON.stringify(peds));
}

/* ---------- E ---------- */
function pressEJump(p: IvPlayer, c: Character): boolean {
  const veh = vehicleOf(p);
  for (const j of jumpPoints) {
    if (isCoupled(j)) continue; // Aufzug: Stockwerk-Menü in elevator.ts
    const range = veh && j.vehicle ? VEHICLE_JUMP_RANGE : JUMP_RANGE;
    const toA = p.distanceTo(j.a);
    const toB = p.distanceTo(j.b);
    if (Math.min(toA, toB) > range) continue;
    const atA = toA <= toB;
    if (veh && !j.vehicle) {
      notify(p, 'red', 'Jumppoint', FOOT_ONLY);
      return true;
    }
    if (j.locked) {
      notify(p, 'red', 'Tür', 'Die Tür ist abgeschlossen!');
      return true;
    }
    if (veh) {
      const err = jumpVehicle(p, veh, atA ? j.b : j.a, atA ? j.headingB : j.headingA);
      if (err) notify(p, 'red', 'Jumppoint', err);
      return true;
    }
    p.position = atA ? j.b : j.a;
    c.exitHouseAndJumppoint();
    c.shortFreeze();
    return true;
  }
  return false;
}

function pressEIpl(p: IvPlayer, c: Character): boolean {
  for (const j of iplPoints) {
    if (p.distanceTo(j.a) <= IPL_RANGE) {
      p.triggerEvent('house_setIPL', j.ipl);
      p.position = j.b;
      c.exitHouseAndJumppoint();
      c.inInterior = true;
      c.shortFreeze();
      return true;
    }
    if (p.distanceTo(j.b) <= IPL_RANGE) {
      p.position = j.a;
      c.exitHouseAndJumppoint();
      c.inInterior = false;
      c.shortFreeze();
      return true;
    }
  }
  return false;
}

/* ---------- L ---------- */
export async function pressLJump(p: IvPlayer, c: Character): Promise<boolean> {
  if (c.fractionId < 1) return false;
  for (const j of jumpPoints) {
    if (isCoupled(j) || !mayLockJump(c, j)) continue; // BUG-68, LOCKACCESS; Aufzüge schließt elevator.ts
    if (p.distanceTo(j.a) > JUMP_LOCK_RANGE && p.distanceTo(j.b) > JUMP_LOCK_RANGE) continue;
    j.locked = !j.locked;
    notify(p, 'yellow', 'Tür', j.locked ? 'Die Tür wurde abgeschlossen!' : 'Die Tür wurde aufgeschlossen!');
    await db().execute('UPDATE `jumppoint` SET `locked` = ? WHERE `id` = ?', [j.locked ? 1 : 0, j.id]);
    // 13.12.2026: Zugangsprotokoll für die Fraktionsleitung (/tuerlog)
    logDoorAccess(c, [{ kind: 'jumppoint', targetId: j.id, name: `Jumppoint ${j.id}`, fractionId: j.fractionId }], j.locked ? 'lock' : 'unlock');
    return true;
  }
  return false;
}

export function registerPlaces(): void {
  onPressE('jumppoint', pressEJump);
  onPressE('jumppointIpl', pressEIpl);
  onPressL('jumppoint', pressLJump, PressLOrder.Jumppoint);
  hooks.loginScreen.add('peds', (p) => {
    p.triggerEvent('ped_set', JSON.stringify(peds));
  });
}
