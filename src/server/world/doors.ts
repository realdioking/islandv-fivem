import { stopAnimation } from '../character/animation';
import { characterOf, characters, type Character } from '../character/character';
import type { Queryable, Row } from '../core/db';
import { db } from '../core/db';
import { emitAll } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer, type Vec3 } from '../core/player';
import { houseById } from '../housing/houses';
import { registerItemUse } from '../inventory/use/registry';
import { canStartUse, startTimedUse } from '../inventory/use/common';
import { onPressL, PressLOrder } from '../keypress/press-l';
import { can, defineRights } from '../core/rights';
import { distance3 as dist3 } from '../../shared/math';
import { dbNum as n } from '../core/db-values';
import { Fraction, mayUseFractionLock, STATE_FRACTIONS } from '../../shared/fractions';
import { logDoorAccess, registerDoorAccessLog, type DoorAccessAction } from './door-access-log';
import { defineSetting } from '../core/server-settings';
import { MINUTES_MS, scaledSetting } from '../core/tuning';
import { isLeader, lockRankOk } from '../fraction/access-rights';
import { raiseSecurityAlarm } from '../crime/security-alarm';

const R = defineRights('Türen', {
  fractionDoors: { key: 'tueren.fraktion', label: 'Fraktionstüren auf-/abschließen (SAPD/FIB immer, übrige im Admindienst)', minRank: 5 },
});

/**
 * WRL-03 Türen (Handler/Door, Load/LoadDoor.cs, Objects/Doors.cs, PressL „TÜREN“, ItemTools Item 65 Dietrich / 66 Schweißbrenner).
 * Die Türzustände liegen auf dem Server; der Client setzt sie über das Türsystem (Client `modules/doors.ts`).
 *
 * Abweichungen mit Grund (KNOWN_ISSUES):
 * - BUG-69: Nach dem Aufbrechen einer Tür blieb `itemUse` gesetzt – der Charakter konnte bis zum nächsten Abbruch
 *   nichts mehr benutzen. Die Tür bei (-2956.87, 484.46) schloss sich nach einer Stunde nur im Speicher wieder ab,
 *   ohne die Clients zu benachrichtigen. Beides behoben.
 */
const log = createLogger('doors');

const GROUP_RADIUS = 5;
/**
 * DOUBLEDOOR 19.12.2026 (Betreiber: „doppel türen (also wenn türen nebeneinander sind) sollen die funktion haben das sie
 * gemeinsam auf und abgeschlossen werden und nicht einzeln“): Türflügel, die höchstens so weit auseinander liegen
 * (waagerecht, Höhenunterschied < 2 m), gehören zu einer Doppeltür und wechseln ihren Zustand immer gemeinsam –
 * beim Auf-/Abschließen, Aufbrechen und Wiederverschließen. Nur Flügel derselben Fraktion bzw. desselben Hauses oder
 * Flügel ohne Fraktion (0, sonst von niemandem bedienbar) – nie die Tür einer fremden Fraktion, die zufällig daneben liegt.
 */
const DOUBLE_DOOR_RADIUS = 3;
const ITEM_LOCKPICK = 65;
const ITEM_TORCH = 66;
const LOCKPICK_RANGE = 1.5;
const TORCH_RANGE = 2.5;
const SECURITY_FRACTIONS: ReadonlySet<number> = new Set<number>(STATE_FRACTIONS);
const RELOCK_DOOR: Vec3 = { x: -2956.8687, y: 484.45926, z: 15.6753 };
/* 13.12.2026 (Betreiberwunsch): Türsystem-Zeiten live über /settings (Kategorie „Türen“) */
const RELOCK_MS = scaledSetting('doors.relockMinutes', 'Geknackte Tür (Wiederverschluss-Tür) schließt wieder nach', 'Türen', MINUTES_MS, 60 * 60_000, { min: 1, max: 1440 });
const S_LOCKPICK_BREAK = defineSetting({ key: 'doors.lockpickBreakPercent', label: 'Tür knacken: Dietrich geht kaputt (%)', category: 'Türen', type: 'int', default: 70, min: 0, max: 100 });
const S_TORCH_BREAK = defineSetting({ key: 'doors.torchBreakPercent', label: 'Tür aufschweißen: Schweißgerät wird verbraucht (%)', category: 'Türen', type: 'int', default: 80, min: 0, max: 100 });
const S_FREE_MIN = defineSetting({ key: 'doors.cuffFreeMinSeconds', label: 'Gefesselte befreien (Dietrich): Dauer mindestens (Sekunden)', category: 'Türen', type: 'int', default: 31, min: 1, max: 600 });
const S_FREE_RANDOM = defineSetting({ key: 'doors.cuffFreeRandomSeconds', label: 'Gefesselte befreien: Zufallszuschlag (Sekunden, 0 … Wert−1)', category: 'Türen', type: 'int', default: 29, min: 1, max: 600, hint: 'Standard 31–59 s' });

export interface Door {
  id: number;
  name: string;
  hashId: number;
  objectName: string;
  locked: boolean;
  x: number;
  y: number;
  z: number;
  fractionId: number;
  distance: number;
  breakable: boolean;
  breaktime: number;
  itemId: number;
  isHouseDoor: boolean;
  houseId: number;
}

const doors = new Map<number, Door>();
const b = (v: unknown) => Boolean(n(v));
const pos = (d: Door): Vec3 => ({ x: d.x, y: d.y, z: d.z });

export const doorById = (id: number) => doors.get(id);

export function newDoor(r: Row): Door {
  return {
    id: n(r.id),
    name: String(r.name ?? ''),
    hashId: n(r.hashID),
    objectName: String(r.objectName ?? ''),
    locked: b(r.locked),
    x: n(r.x),
    y: n(r.y),
    z: n(r.z),
    fractionId: n(r.fraction_id),
    distance: n(r.distance),
    breakable: b(r.breakable),
    breaktime: n(r.breaktime),
    itemId: n(r.itemID),
    isHouseDoor: b(r.isHouseDoor),
    houseId: n(r.houseID),
  };
}

/** Für Tests */
export function setDoors(list: Door[]): void {
  doors.clear();
  for (const d of list) doors.set(d.id, d);
}

export async function loadDoors(q: Queryable): Promise<void> {
  doors.clear();
  for (const r of await q.query('SELECT * FROM `doors`')) doors.set(n(r.id), newDoor(r));
  log.info(`Türen geladen (${doors.size})`);
}

/** doorData (Objects/Doors.cs) */
const doorData = (d: Door) => ({ id: d.id, hashID: d.hashId, objectName: d.objectName, locked: d.locked, name: d.name, x: d.x, y: d.y, z: d.z });
export function broadcastDoors(list: Door[]): void {
  if (list.length > 0) emitAll('door_changedata', JSON.stringify(list.map(doorData)));
}
async function saveState(d: Door): Promise<void> {
  await db().execute('UPDATE `doors` SET `locked` = ? WHERE `id` = ?', [d.locked ? 1 : 0, d.id]);
}
/**
 * DOORSTATE 19.12.2026 (Betreiber: „wenn doors oder jumppoints offen sind sollen sie nach server restart offen bleiben“):
 * Jeder Zustandswechsel wird gespeichert – bisher nur L, nicht Aufbrechen, Wiederverschließen und Asservatenkammer.
 * Beim Start lädt loadDoors den gespeicherten Zustand.
 */
function setDoorsLocked(list: readonly Door[], locked: boolean): void {
  for (const d of list) d.locked = locked;
  broadcastDoors([...list]);
  Promise.all(list.map(saveState)).catch((e) => log.error('Türzustand speichern', e));
}

/** Liegen zwei Türflügel als Doppeltür nebeneinander? Haustüren nur mit Flügeln desselben Hauses. */
function isLeafPair(a: Door, o: Door): boolean {
  if (a.id === o.id) return false;
  if ((a.isHouseDoor || o.isHouseDoor) && (a.houseId !== o.houseId || a.isHouseDoor !== o.isHouseDoor)) return false;
  if (a.fractionId !== o.fractionId && a.fractionId !== 0 && o.fractionId !== 0) return false;
  return Math.hypot(a.x - o.x, a.y - o.y) <= DOUBLE_DOOR_RADIUS && Math.abs(a.z - o.z) < 2;
}
/** Tür(en) samt den Flügeln ihrer Doppeltüren (ohne Doppelte) */
export function withDoubleLeaves(list: readonly Door[]): Door[] {
  const out = new Map(list.map((d) => [d.id, d]));
  for (const d of list) for (const o of doors.values()) if (isLeafPair(d, o)) out.set(o.id, o);
  return [...out.values()];
}

/** Doors.change für alle Türen im Umkreis – nur im Speicher und an die Clients (Asservatenkammer, FRA-03) */
export function lockDoorsNear(center: Vec3, radius: number): void {
  setDoorsLocked(withDoubleLeaves([...doors.values()].filter((d) => dist3(pos(d), center) <= radius)), true);
}

/** Schweißbrenner ohne Tür: Szenario-Trigger (FRA-03, ItemTools-Reihenfolge Labor → Tür → Szenario) */
type TorchFallback = (p: IvPlayer, c: Character) => void | Promise<void>;
let torchFallback: TorchFallback | null = null;
export function setTorchFallback(fn: TorchFallback): void {
  torchFallback = fn;
}

/** PressLEvent.CanInteractWithDoor */
export function canInteract(c: Character, p: IvPlayer, d: Door): boolean {
  const admin = can(p, R.fractionDoors);
  if (d.fractionId === -2) {
    if (!d.isHouseDoor) return false;
    const h = houseById(d.houseId);
    if (!h) return false;
    return h.ownerCharacterId === c.characterId || h.keys.has(c.characterId);
  }
  if (d.fractionId === 99) return c.inv.hasItem(321) && c.fractionId === 12;
  // LOCKACCESS 19.12.2026: gegenseitiger Zugriff der Staatsfraktionen und auf SAMD-Türen (shared/fractions.ts LOCK_ACCESS)
  // RANKACCESS 19.12.2026: im öffentlichen Dienst erst ab der Rangschwelle der eigenen Fraktion (Vorgabe Rang 1)
  const member = mayUseFractionLock(d.fractionId, c.fractionId, isLeader(c)) && lockRankOk(c);
  if (d.fractionId === Fraction.SAPD || d.fractionId === Fraction.FIB) return member || admin;
  if (d.fractionId !== 0) return member || (admin && c.aduty);
  return false;
}

/**
 * Fraktion, der eine Tür fürs Zugangsprotokoll gehört (13.12.2026): Türen mit Fraktion 99 öffnet nur Fraktion 12
 * (canInteract) – ihre Leitung sieht sie. Haustüren (-2) und freie Türen (0) werden nicht protokolliert.
 */
export const doorLogFraction = (d: Door): number => (d.fractionId === 99 ? 12 : d.isHouseDoor ? 0 : d.fractionId);
function logDoors(c: Character, list: readonly Door[], action: DoorAccessAction): void {
  logDoorAccess(c, list.map((d) => ({ kind: 'door' as const, targetId: d.id, name: d.name, fractionId: doorLogFraction(d) })), action);
}

/** PressL: alle Türen im 5-m-Umkreis mit gleicher Berechtigung zusammen schalten, eine Meldung */
export async function pressLDoors(p: IvPlayer, c: Character): Promise<boolean> {
  for (const d of doors.values()) {
    if (p.distanceTo(pos(d)) > d.distance || !canInteract(c, p, d)) continue;
    const group = withDoubleLeaves([...doors.values()].filter((o) => dist3(pos(o), pos(d)) <= GROUP_RADIUS && canInteract(c, p, o)));
    const state = !d.locked;
    for (const o of group) o.locked = state;
    notify(p, 'yellow', 'Information', `Du hast die Tür ${state ? 'abgeschlossen!' : 'aufgeschlossen!'}`);
    broadcastDoors(group);
    logDoors(c, group, state ? 'lock' : 'unlock');
    await Promise.all(group.map(saveState));
    return true;
  }
  return false;
}

/* ---------- Aufbrechen ---------- */
function doorFor(p: IvPlayer, itemId: number, range: number): Door | undefined {
  // 19.12.2026: nur abgeschlossene Türen – an einer offenen gibt es nichts aufzubrechen (und keinen Alarm)
  return [...doors.values()].find((d) => d.locked && p.distanceTo(pos(d)) <= range && d.itemId === itemId);
}

/** JUMPBREAK 19.12.2026: weiteres Ziel neben den Türen (Jumppoints, world/jumppoint-break.ts) */
export interface BreakTarget {
  name: string;
  /** Standort für den Notruf */
  at: Vec3;
  seconds: number;
  isLocked: () => boolean;
  /** Öffnen; optional die Fraktionen, deren Mitglieder zusätzlich zum PD benachrichtigt werden */
  open: () => ReadonlySet<number> | undefined;
}
type BreakTargetFinder = (p: IvPlayer, itemId: number, range: number) => BreakTarget | null;
let otherTarget: BreakTargetFinder = () => null;
export function registerBreakTarget(fn: BreakTargetFinder): void {
  otherTarget = fn;
}
function breakTargetFor(p: IvPlayer, itemId: number, range: number): BreakTarget | null {
  const door = doorFor(p, itemId, range);
  if (!door) return otherTarget(p, itemId, range);
  return {
    name: door.name || (door.isHouseDoor ? `Haus Nr. ${door.houseId}` : `Tür ${door.id}`),
    at: pos(door),
    seconds: door.breaktime,
    isLocked: () => door.locked,
    open: () => {
      const leaves = withDoubleLeaves([door]);
      setDoorsLocked(leaves, false);
      if (itemId === ITEM_LOCKPICK && dist3(pos(door), RELOCK_DOOR) <= 5) setTimeout(() => setDoorsLocked(leaves, true), RELOCK_MS());
      if (itemId === ITEM_LOCKPICK && SECURITY_FRACTIONS.has(door.fractionId)) return SECURITY_FRACTIONS;
      return undefined;
    },
  };
}

/**
 * 12.12.2026 (Fahrzeugdiebstahl, vehicles/theft.ts): Hat der Dietrich hier ein Tür-, Jumppoint- oder Fessel-Ziel? Dann behält das
 * bisherige Verhalten (Tür aufbrechen / Person befreien) Vorrang vor dem Fahrzeug.
 */
export function lockpickHasDoorOrCuffTarget(p: IvPlayer, c: Character): boolean {
  if (breakTargetFor(p, ITEM_LOCKPICK, LOCKPICK_RANGE)) return true;
  for (const o of characters.values()) if (o !== c && o.loaded && o.policeCuffed && p.distanceTo(o.player.position) < 2) return true;
  return false;
}

function finishUse(c: Character): void {
  c.itemUse = false;
  stopAnimation(c);
  c.player.triggerEvent('progress_visible', false);
}

function breakOpen(c: Character, itemId: number, t: BreakTarget, consumeChance: number): void {
  startTimedUse(c, itemId, {
    dict: 'amb@medic@standing@kneel@base',
    anim: 'base',
    ms: t.seconds * 1000,
    freeze: true,
    done: () => {
      finishUse(c);
      if (!t.isLocked()) return notify(c.player, 'yellow', 'Inventar', 'Das Schloss ist bereits offen.');
      // Bestand: das Werkzeug geht nur mit der angegebenen Wahrscheinlichkeit kaputt, das Schloss öffnet immer
      if (Math.random() < consumeChance) c.inv.takeItem(itemId, 1);
      const staff = t.open();
      notify(c.player, 'green', 'Inventar', 'Schloss geknackt!');
      // SECALARM 19.12.2026: Notruf an das PD erst nach erfolgreichem Aufbrechen
      const alerted = new Set(raiseSecurityAlarm(t.name, t.at));
      // Bestand: an Türen der Staatsfraktionen auch deren übrige Mitglieder benachrichtigen (ohne doppelte Meldung)
      if (!staff) return;
      for (const o of characters.values()) {
        if (o.loaded && staff.has(o.fractionId) && !alerted.has(o)) notify(o.player, 'red', 'Security Breach', `Es wurde ein Sicherheitsvorfall bei ${t.name} gemeldet!`);
      }
    },
  });
}

/**
 * 13.12.2026 – Ist das Ziel am Ende der 30–59 s noch befreibar? Bisher wurde nur beim Start geprüft: wer inzwischen von der
 * Polizei entfesselt, weggetragen, ausgeloggt oder auf einen anderen Charakter gewechselt war, wurde trotzdem „befreit“
 * (Fesselzustand eines neuen Charakters zurückgesetzt, Dietrich verbraucht).
 */
export function cuffTargetStillValid(p: IvPlayer, t: Character): boolean {
  return t.loaded && isConnected(t.player) && characterOf(t.player) === t && t.policeCuffed && p.distanceTo(t.player.position) < 2;
}

/** Item 65 ohne Tür: nächste von der Polizei gefesselte Person (< 2 m) befreien */
function freeCuffed(p: IvPlayer, c: Character): void {
  let target: Character | undefined;
  let best = Infinity;
  for (const o of characters.values()) {
    if (o === c || !o.loaded || !o.policeCuffed) continue;
    const dd = p.distanceTo(o.player.position);
    if (dd < 2 && dd < best) {
      best = dd;
      target = o;
    }
  }
  if (!target) return;
  const t = target;
  const secs = S_FREE_MIN.get() + Math.floor(Math.random() * S_FREE_RANDOM.get());
  startTimedUse(c, ITEM_LOCKPICK, {
    dict: 'amb@medic@standing@kneel@base',
    anim: 'base',
    ms: secs * 1000,
    freeze: true,
    done: () => {
      if (!cuffTargetStillValid(p, t)) {
        // Abbruch ohne Verbrauch des Dietrichs: es wurde nichts aufgeschlossen
        finishUse(c);
        p.triggerEvent('player_freeze', false);
        notify(p, 'red', 'Fesseln', 'Die Person ist nicht mehr in deiner Nähe oder nicht mehr gefesselt.');
        return;
      }
      c.inv.takeItem(ITEM_LOCKPICK, 1);
      finishUse(c);
      p.triggerEvent('player_freeze', false);
      notify(p, 'green', 'Fesseln', 'Du hast die Person freigesetzt!');
      notify(t.player, 'green', 'Fesseln', 'Du wurdest befreit!');
      t.policeCuffed = false;
      t.cuffed = false;
      stopAnimation(t);
      t.player.triggerEvent('player_setCuffed', false);
      t.player.triggerEvent('player_freeze', false);
    },
  });
}

export function registerDoors(): void {
  onPressL('doors', pressLDoors, PressLOrder.Doors);
  registerDoorAccessLog();
  hooks.loginScreen.add('doors', (p) => {
    p.triggerEvent('door_setdata', JSON.stringify([...doors.values()].map(doorData)));
  });
  registerItemUse(ITEM_LOCKPICK, (p, c) => {
    if (!canStartUse(c)) return;
    const lock = breakTargetFor(p, ITEM_LOCKPICK, LOCKPICK_RANGE);
    if (lock) return breakOpen(c, ITEM_LOCKPICK, lock, S_LOCKPICK_BREAK.get() / 100);
    freeCuffed(p, c);
  });
  // Schweißbrenner: Labor und Szenarien hängen sich als Abfangen davor (inventory/use/registry.ts)
  registerItemUse(ITEM_TORCH, (p, c) => {
    if (!canStartUse(c)) return;
    const lock = breakTargetFor(p, ITEM_TORCH, TORCH_RANGE);
    if (lock) breakOpen(c, ITEM_TORCH, lock, S_TORCH_BREAK.get() / 100);
    else return torchFallback?.(p, c);
  });
}
