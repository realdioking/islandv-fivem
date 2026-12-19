import { logAdmin } from '../admin/log';
import { characterOf, type Character } from '../character/character';
import { rpLabel } from '../character/lookup';
import { command, joinFrom, tryInt } from '../chat/registry';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { can, defineRights } from '../core/rights';
import { onPressE } from '../keypress/press-e';
import { onPressL, PressLOrder } from '../keypress/press-l';
import { distance3 } from '../../shared/math';
import { logDoorAccess } from './door-access-log';
import { isCoupled, jumpPointList, mayLockJump, type JumpPoint } from './places';
import { FOOT_ONLY, VEHICLE_JUMP_RANGE, jumpVehicle, vehicleOf } from './vehicle-jump';

/**
 * ELEVATOR 19.12.2026 (Betreiber: „ich möchte eine elevator funktion, bau das in jumppoint mit ein das man jumppoints
 * miteinander koppeln kann, wenn welche miteinander verbunden sind mäßig soll sich nativeui öffnen auf welchen stockwerk
 * man möchte, wenn ein jumppoint alleine ist dann soll die nativeui nicht kommen sondern direkt tpn“).
 *
 * Aufbau: Jumppoints mit gleicher Aufzugsnummer (`jumppoint.elevator`, V126) bilden einen Aufzug. Jedes Ende (A/B)
 * eines gekoppelten Jumppoints ist ein Haltepunkt; Enden, die höchstens FLOOR_MERGE auseinander liegen, sind dasselbe
 * Stockwerk (z. B. die Lobby, an der mehrere Jumppoints beginnen). E an einem Stockwerk → NativeUI mit allen anderen
 * Stockwerken, von unten nach oben sortiert. Einzelne Jumppoints springen wie bisher direkt (places.ts).
 *
 * Schloss: Ein Stockwerk ist abgeschlossen, wenn alle Jumppoints, die dort enden, abgeschlossen sind – so wie ein
 * einzelner Jumppoint in beide Richtungen sperrt. L an einem Stockwerk schaltet die dort endenden Jumppoints, die der
 * Spieler bedienen darf (Fraktion + LOCKACCESS). Der Zustand steht in `jumppoint.locked` und bleibt über Neustarts.
 *
 * Fahrzeuge (JUMPVEH): Im Fahrzeug zählen nur Stockwerke, an denen ein Jumppoint mit `vehicle` = 1 endet (Autoaufzug).
 *
 * Sicherheit: Die Menüauswahl kommt nur als Index; der Server merkt sich je Spieler die angebotenen Ziele und prüft bei
 * der Auswahl erneut Standort, Kopplung und Schloss.
 */
const R = defineRights('Aufzüge', {
  manage: { key: 'places.elevator', label: '/aufzug – Jumppoints zu Aufzügen koppeln, Stockwerke benennen', minRank: 6 },
});

export const FLOOR_MERGE = 3;
const USE_RANGE = 1.5;
const LOCK_RANGE = 3;
const NEAR_RANGE = 30;
export const MAX_FLOORS = 20;
const NAME_MAX = 40;

export interface Floor {
  pos: Vec3;
  name: string;
  ends: { j: JumpPoint; end: 'a' | 'b' }[];
}

const endPos = (e: { j: JumpPoint; end: 'a' | 'b' }) => (e.end === 'a' ? e.j.a : e.j.b);
const endName = (e: { j: JumpPoint; end: 'a' | 'b' }) => (e.end === 'a' ? e.j.floorA : e.j.floorB);

export const elevatorMembers = (elevator: number, list = jumpPointList()) => list.filter((j) => j.elevator === elevator);

/** Stockwerke eines Aufzugs, von unten nach oben; ohne Namen „Ebene n“ */
export function elevatorFloors(elevator: number, list = jumpPointList()): Floor[] {
  const floors: Floor[] = [];
  for (const j of elevatorMembers(elevator, list)) {
    for (const end of ['a', 'b'] as const) {
      const e = { j, end };
      const at = floors.find((f) => distance3(f.pos, endPos(e)) <= FLOOR_MERGE);
      if (at) at.ends.push(e);
      else floors.push({ pos: endPos(e), name: '', ends: [e] });
    }
  }
  floors.sort((x, y) => x.pos.z - y.pos.z);
  floors.forEach((f, i) => {
    f.name = f.ends.map(endName).find((s) => s.trim() !== '') ?? `Ebene ${i + 1}`;
  });
  return floors;
}

/** Stockwerk mit Fahrzeug erreichbar? */
export const floorVehicle = (f: Floor): boolean => f.ends.some((e) => e.j.vehicle);
/** Ankunftsrichtung für Fahrzeuge (erste gesetzte der hier endenden Jumppoints) */
const floorHeading = (f: Floor): number | null => f.ends.filter((e) => e.j.vehicle).map((e) => (e.end === 'a' ? e.j.headingA : e.j.headingB)).find((h) => h !== null) ?? null;

export const floorLocked = (f: Floor): boolean => f.ends.every((e) => e.j.locked);

/** Stockwerk eines gekoppelten Aufzugs, an dem der Spieler steht */
export function floorAt(p: IvPlayer, range: number): { elevator: number; floors: Floor[]; here: Floor } | null {
  for (const j of jumpPointList()) {
    if (!isCoupled(j) || j.elevator === null) continue;
    if (p.distanceTo(j.a) > range && p.distanceTo(j.b) > range) continue;
    const floors = elevatorFloors(j.elevator);
    const here = floors.find((f) => f.ends.some((e) => p.distanceTo(endPos(e)) <= range));
    if (here) return { elevator: j.elevator, floors, here };
  }
  return null;
}

/** Je Spieler die zuletzt angebotenen Ziele (Index = Menüeintrag) */
const offers = new Map<number, { elevator: number; from: Vec3; targets: Vec3[]; vehicle: number }>();

export function elevatorMenu(all: readonly Floor[], here: Floor, inVehicle = false) {
  const floors = inVehicle ? all.filter((f) => f === here || floorVehicle(f)) : all;
  const options: { id: number; title: string; description: string; function: string }[] = [{ id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' }];
  const targets: Vec3[] = [];
  for (const f of [...floors].reverse()) {
    const id = options.length;
    if (f === here) {
      options.push({ id, title: `${f.name} (hier)`, description: 'Du bist auf diesem Stockwerk.', function: 'nativeUI_close' });
    } else if (floorLocked(f)) {
      options.push({ id, title: `${f.name} – abgeschlossen`, description: 'Dieses Stockwerk ist abgeschlossen.', function: 'nativeUI_close' });
    } else if (targets.length < MAX_FLOORS) {
      options.push({ id, title: f.name, description: `Zu „${f.name}“ fahren`, function: `elevator_floor_${targets.length}` });
      targets.push(f.pos);
    }
  }
  return { menu: { windowTitle: 'Aufzug', options }, targets };
}

function pressEElevator(p: IvPlayer): boolean {
  const veh = vehicleOf(p);
  // Im Fahrzeug gilt der größere Abstand nur an Stockwerken, die für Fahrzeuge freigegeben sind
  const near = veh ? floorAt(p, VEHICLE_JUMP_RANGE) : null;
  const at = near && floorVehicle(near.here) ? near : floorAt(p, USE_RANGE);
  if (!at) return false;
  if (veh && !floorVehicle(at.here)) {
    notify(p, 'red', 'Aufzug', FOOT_ONLY);
    return true;
  }
  if (floorLocked(at.here)) {
    notify(p, 'red', 'Aufzug', 'Der Aufzug ist hier abgeschlossen!');
    return true;
  }
  const { menu, targets } = elevatorMenu(at.floors, at.here, veh !== 0);
  offers.set(p.id, { elevator: at.elevator, from: at.here.pos, targets, vehicle: veh });
  p.triggerEvent('window_show', 'NativeUI', JSON.stringify(menu));
  p.triggerEvent('chat_disable');
  return true;
}

/** Auswahl eines Stockwerks: alles erneut prüfen, dann springen */
export function chooseFloor(p: IvPlayer, c: Character, index: number): string | null {
  const offer = offers.get(p.id);
  offers.delete(p.id);
  const target = offer?.targets[index];
  if (!offer || !target) return null;
  const veh = vehicleOf(p);
  if (veh !== offer.vehicle) return 'Ein- oder Aussteigen hat die Fahrt abgebrochen.';
  if (p.distanceTo(offer.from) > (veh ? VEHICLE_JUMP_RANGE : USE_RANGE) + 1) return 'Du stehst nicht mehr am Aufzug.';
  const floors = elevatorFloors(offer.elevator);
  const from = floors.find((f) => distance3(f.pos, offer.from) <= FLOOR_MERGE);
  const to = floors.find((f) => distance3(f.pos, target) <= FLOOR_MERGE);
  if (!from || !to || from === to) return 'Dieses Stockwerk gibt es nicht mehr.';
  if (floorLocked(from) || floorLocked(to)) return 'Dieses Stockwerk ist abgeschlossen.';
  if (veh) {
    if (!floorVehicle(from) || !floorVehicle(to)) return FOOT_ONLY;
    return jumpVehicle(p, veh, to.pos, floorHeading(to)) ?? '';
  }
  p.position = to.pos;
  c.exitHouseAndJumppoint();
  c.shortFreeze();
  return '';
}

async function pressLElevator(p: IvPlayer, c: Character): Promise<boolean> {
  if (c.fractionId < 1) return false;
  const at = floorAt(p, LOCK_RANGE);
  if (!at) return false;
  const mine = [...new Set(at.here.ends.map((e) => e.j))].filter((j) => mayLockJump(c, j));
  if (mine.length === 0) return false;
  const state = !mine[0]!.locked;
  for (const j of mine) j.locked = state;
  notify(p, 'yellow', 'Aufzug', `${at.here.name}: ${state ? 'abgeschlossen!' : 'aufgeschlossen!'}`);
  await Promise.all(mine.map((j) => db().execute('UPDATE `jumppoint` SET `locked` = ? WHERE `id` = ?', [state ? 1 : 0, j.id])));
  logDoorAccess(c, mine.map((j) => ({ kind: 'jumppoint' as const, targetId: j.id, name: `Aufzug ${at.elevator} · ${at.here.name}`, fractionId: j.fractionId })), state ? 'lock' : 'unlock');
  return true;
}

/* ---------- Admin ---------- */
const USAGE = '/aufzug nah | koppeln <ID> <ID> … | loesen <ID> | name <Stockwerk> | liste';
const describeJump = (j: JumpPoint) => `${j.id}${j.description ? ` „${j.description}“` : ''}${j.elevator !== null ? ` [Aufzug ${j.elevator}]` : ''}`;

export async function couple(ids: readonly number[]): Promise<{ error: string } | { elevator: number }> {
  const list = jumpPointList();
  const picked = ids.map((id) => list.find((j) => j.id === id));
  if (ids.length < 2 || picked.some((j) => !j)) return { error: 'Mindestens zwei vorhandene Jumppoint-IDs angeben (siehe /aufzug nah).' };
  const js = picked as JumpPoint[];
  const existing = [...new Set(js.map((j) => j.elevator).filter((e): e is number => e !== null))];
  const elevator = existing.length ? Math.min(...existing) : Math.max(0, ...list.map((j) => j.elevator ?? 0)) + 1;
  // bestehende Aufzüge der gewählten Jumppoints gehen im Ziel-Aufzug auf
  const members = list.filter((j) => js.includes(j) || (j.elevator !== null && existing.includes(j.elevator)));
  if (elevatorFloors(elevator, members.map((j) => ({ ...j, elevator }))).length > MAX_FLOORS + 1) return { error: `Höchstens ${MAX_FLOORS + 1} Stockwerke je Aufzug.` };
  for (const j of members) j.elevator = elevator;
  await db().execute(`UPDATE \`jumppoint\` SET \`elevator\` = ? WHERE \`id\` IN (${members.map(() => '?').join(', ')})`, [elevator, ...members.map((j) => j.id)]);
  return { elevator };
}

export function registerElevators(): void {
  onPressE('elevator', pressEElevator);
  onPressL('elevator', pressLElevator, PressLOrder.Jumppoint);
  for (let i = 0; i < MAX_FLOORS; i++) {
    onClient(`elevator_floor_${i}`, [], (p) => {
      const c = characterOf(p);
      if (!c) return;
      const err = chooseFloor(p, c, i);
      if (err) notify(p, 'red', 'Aufzug', err);
    });
  }
  hooks.playerLeaving.add('elevator', (p) => {
    offers.delete(p.id);
  });

  command('/aufzug', async ({ p, c, check, words }) => {
    if (!can(p, R.manage)) return;
    const say = (ok: boolean, t: string) => notify(p, ok ? 'green' : 'red', 'Aufzug', t, 15);
    const [, action = ''] = check;
    try {
      if (action === 'nah') {
        const near = jumpPointList().filter((j) => p.distanceTo(j.a) <= NEAR_RANGE || p.distanceTo(j.b) <= NEAR_RANGE);
        return say(true, near.length ? near.map(describeJump).join(' · ') : `Keine Jumppoints im Umkreis von ${NEAR_RANGE} m.`);
      }
      if (action === 'koppeln') {
        const ids = check.slice(2).map(tryInt).filter((v): v is number => v !== null);
        const r = await couple(ids);
        if ('error' in r) return say(false, r.error);
        logAdmin(p, 'Aufzug', `${rpLabel(c)} hat Jumppoints ${ids.join(', ')} zu Aufzug ${r.elevator} gekoppelt`);
        return say(true, `Aufzug ${r.elevator}: ${elevatorFloors(r.elevator).map((f) => f.name).join(', ')}. Stockwerke benennen: dort hinstellen und /aufzug name <Name>.`);
      }
      if (action === 'loesen' || action === 'lösen') {
        const id = tryInt(check[2]);
        const j = jumpPointList().find((x) => x.id === id);
        if (!j || j.elevator === null) return say(false, '/aufzug loesen <ID> (gekoppelter Jumppoint)');
        j.elevator = null;
        await db().execute('UPDATE `jumppoint` SET `elevator` = NULL WHERE `id` = ?', [j.id]);
        logAdmin(p, 'Aufzug', `${rpLabel(c)} hat Jumppoint ${j.id} aus dem Aufzug gelöst`);
        return say(true, `Jumppoint ${j.id} springt wieder direkt.`);
      }
      if (action === 'name') {
        const name = joinFrom(words, 2).replace(/[<>]/g, '').trim().slice(0, NAME_MAX);
        const at = floorAt(p, USE_RANGE + 0.5);
        if (!at || !name) return say(false, '/aufzug name <Stockwerk> – an einem Stockwerk eines gekoppelten Aufzugs');
        for (const e of at.here.ends) {
          if (e.end === 'a') e.j.floorA = name;
          else e.j.floorB = name;
          await db().execute(`UPDATE \`jumppoint\` SET \`${e.end === 'a' ? 'floor_a' : 'floor_b'}\` = ? WHERE \`id\` = ?`, [name, e.j.id]);
        }
        logAdmin(p, 'Aufzug', `${rpLabel(c)} hat ein Stockwerk von Aufzug ${at.elevator} „${name}“ genannt`);
        return say(true, `Stockwerk heißt jetzt „${name}“.`);
      }
      if (action === 'liste') {
        const ids = [...new Set(jumpPointList().map((j) => j.elevator).filter((e): e is number => e !== null))].sort((x, y) => x - y);
        return say(
          true,
          ids.length ? ids.map((e) => `Aufzug ${e}: JP ${elevatorMembers(e).map((j) => j.id).join(', ')} (${elevatorFloors(e).map((f) => f.name).join(', ')})`).join(' · ') : 'Noch keine Aufzüge.',
        );
      }
      say(false, USAGE);
    } catch (e) {
      say(false, 'Speichern fehlgeschlagen.');
      throw e;
    }
  });
}
