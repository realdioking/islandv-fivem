import { characterOf, characters, type Character } from '../character/character';
import { findCharacter, rpName } from '../character/lookup';
import { ADMIN_JAIL_POS, JAIL_DIMENSION } from '../character/lifecycle';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { announceAll, notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { every } from '../core/timers';
import { KeyedJobs } from '../core/tick-clock';
import { createLogger } from '../core/logger';
import { arg } from '../../shared/validation';
import { toDbDateTime } from '../../shared/datetime';
import { logAdmin } from './log';
import { distance3 as dist } from '../../shared/math';

/**
 * ADM-01 – Admin-Knast und Checkpoint-Prison (Logik). Die Chatbefehle stehen in `commands/jail.ts`.
 * Quellen: ChatEvent.cs (/ajail, /uajail, /cpjail, /ucpjail), Objects/CheckpointPrison.cs,
 * RemoteEvent/Cpjail/CpjailEvent.cs, CharacterHandler.checkTime (Jail-Teil), LoginEvent (cpjail beim Einloggen).
 */
export const CheckpointPrison = {
  spawnPosition: { x: 1179.3035, y: 300.84534, z: 81.99084 },
  checkpointPositions: [
    { x: 1089.8354, y: 148.75365, z: 81.85287 },
    { x: 990.1771, y: -16.698734, z: 81.85234 },
    { x: 1019.311, y: -84.65059, z: 81.854065 },
    { x: 1106.1736, y: -65.76234, z: 81.85898 },
    { x: 1191.1659, y: 70.961296, z: 81.86551 },
    { x: 1274.0007, y: 212.6698, z: 81.89116 },
    { x: 1240.317, y: 282.32764, z: 81.86226 },
    { x: 1168.787, y: 276.02313, z: 81.912674 },
  ] as readonly Vec3[],
  checkpointRadius: 3.0,
  releasePosition: { x: 1846.0262, y: 2584.3738, z: 45.67213 },
  maxSpeedBetweenCheckpoints: 6.0,
  minGraceSeconds: 5,
  banToleranceFactor: 0.15,
} as const;


export const fullName = (c: Character) => `${c.firstname} ${c.lastname}`;
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/* ---------- Ziel ermitteln ---------- */

/** Ziel eines Knast-Befehls: online (Charakter) oder nur in der Datenbank. */
export interface JailTarget {
  online?: Character;
  accountId: number;
  displayName: string;
}

/**
 * Online zuerst, sonst Datenbank (Account- oder Namensmodus wie im Bestand).
 * `onlyIfCpjail` grenzt die Offline-Suche wie bei /ucpjail auf Accounts im Checkpoint-Prison ein.
 */
export async function resolveJailTarget(accountMode: boolean, first: string, last: string, onlyIfCpjail = false): Promise<JailTarget | null> {
  const online = findCharacter(accountMode, first, last);
  if (online) return { online, accountId: online.accountId, displayName: fullName(online) };
  const extra = onlyIfCpjail ? ' AND a.cpjail = 1' : '';
  const rows = accountMode
    ? await db().query(`SELECT a.id, c.firstname, c.lastname FROM account a LEFT JOIN characters c ON a.id = c.account_id WHERE a.username = ?${extra} LIMIT 1`, [first])
    : await db().query(`SELECT a.id, c.firstname, c.lastname FROM account a INNER JOIN characters c ON a.id = c.account_id WHERE c.firstname = ? AND c.lastname = ?${extra} LIMIT 1`, [first, last]);
  const r = rows[0];
  if (!r) return null;
  let displayName = `${r.firstname ?? ''} ${r.lastname ?? ''}`;
  if (displayName.trim() === '') displayName = accountMode ? first : `${first} ${last}`;
  return { accountId: Number(r.id), displayName };
}

/**
 * PLAYERARG 16.12.2026: Ziel ab words[start] – erst „Vorname Nachname“, dann „Accountname“ (online oder DB). `used`
 * = belegte Wörter, die weiteren Argumente folgen danach. Für Befehle mit Argumenten nach dem Ziel (z. B. /warn, /tban),
 * bei denen die Wortzahl Name und Account nicht unterscheiden kann.
 */
export async function takeJailTarget(words: readonly string[], start = 1): Promise<{ target: JailTarget | null; used: 1 | 2 }> {
  const a = words[start] ?? '';
  const b = words[start + 1];
  if (a && b) {
    const byName = await resolveJailTarget(false, a, b);
    if (byName) return { target: byName, used: 2 };
  }
  const byAccount = a ? await resolveJailTarget(true, a, '') : null;
  return byAccount ? { target: byAccount, used: 1 } : { target: null, used: b ? 2 : 1 };
}

/* ---------- Admin-Knast ---------- */

/** Schickt in den Admin-Knast (online sofort, offline beim nächsten Login). */
export async function sendToAdminJail(target: JailTarget, minutes: number, reason: string): Promise<void> {
  const jailEnd = new Date(Date.now() + minutes * 60_000);
  await db().execute(
    'UPDATE `account` SET `adminJail` = 1, `adminJailTime` = ?, `adminJailReason` = ?, `adminJailOldX` = NULL, `adminJailOldY` = NULL, `adminJailOldZ` = NULL WHERE `id` = ?',
    [toDbDateTime(jailEnd), reason, target.accountId],
  );
  const t = target.online;
  if (!t) return;
  const pos = t.player.position;
  t.adminJailOldX = pos.x;
  t.adminJailOldY = pos.y;
  t.adminJailOldZ = pos.z;
  t.adminJail = true;
  t.adminJailTime = jailEnd;
  t.adminJailReason = reason;
  t.weapons.selectUnarmed(); // Phase 1b: im Knast unbewaffnet
  t.player.position = ADMIN_JAIL_POS;
  t.player.dimension = JAIL_DIMENSION;
  await db().execute('UPDATE `account` SET `adminJailOldX` = ?, `adminJailOldY` = ?, `adminJailOldZ` = ? WHERE `id` = ?', [pos.x, pos.y, pos.z, target.accountId]);
  notify(t.player, 'red', 'Admin Knast', `Du wurdest für ${minutes} Minuten in den Admin Knast geschickt! Grund: ${reason}`);
}

const CLEAR_ADMIN_JAIL =
  'UPDATE `account` SET `adminJail` = 0, `adminJailTime` = NULL, `adminJailReason` = NULL, `adminJailOldX` = NULL, `adminJailOldY` = NULL, `adminJailOldZ` = NULL WHERE `id` = ?';

/** Entlässt aus dem Admin-Knast. */
export async function releaseFromAdminJail(target: JailTarget): Promise<void> {
  await db().execute(CLEAR_ADMIN_JAIL, [target.accountId]);
  const t = target.online;
  if (!t) return;
  t.adminJail = false;
  t.adminJailTime = null;
  t.adminJailReason = null;
  t.adminJailOldX = 0;
  t.adminJailOldY = 0;
  t.adminJailOldZ = 0;
  t.player.position = CheckpointPrison.releasePosition;
  t.player.dimension = 0;
  notify(t.player, 'green', 'Admin Knast', 'Du wurdest aus dem Admin Knast entlassen!');
}

/* ---------- Checkpoint-Prison ---------- */

function startCpjailClient(c: Character): void {
  const positions = CheckpointPrison.checkpointPositions.slice(0, Math.min(c.cpjailCheckpointsTotal, CheckpointPrison.checkpointPositions.length)).map((v) => [v.x, v.y, v.z]);
  c.player.triggerEvent('cpjail_start', c.cpjailCheckpointsTotal, JSON.stringify(positions), CheckpointPrison.checkpointRadius, JAIL_DIMENSION);
}

function clearCpjail(c: Character): void {
  c.cpjail = false;
  c.cpjailCheckpointsTotal = 0;
  c.cpjailCheckpointsDone = 0;
  c.cpjailReason = null;
  c.cpjailOldX = 0;
  c.cpjailOldY = 0;
  c.cpjailOldZ = 0;
  c.cpjailLastCheckpointTime = null;
}

const CLEAR_CPJAIL =
  'UPDATE `account` SET `cpjail` = 0, `cpjailCheckpointsTotal` = 0, `cpjailCheckpointsDone` = 0, `cpjailReason` = NULL, `cpjailOldX` = NULL, `cpjailOldY` = NULL, `cpjailOldZ` = NULL WHERE `id` = ?';

/** Schickt ins Checkpoint-Prison (online sofort mit Parcours, offline beim nächsten Login). */
export async function sendToCheckpointPrison(target: JailTarget, count: number, reason: string): Promise<void> {
  const t = target.online;
  const old = t ? t.player.position : null;
  await db().execute(
    'UPDATE `account` SET `cpjail` = 1, `cpjailCheckpointsTotal` = ?, `cpjailCheckpointsDone` = 0, `cpjailReason` = ?, `cpjailOldX` = ?, `cpjailOldY` = ?, `cpjailOldZ` = ? WHERE `id` = ?',
    [count, reason, old ? round4(old.x) : null, old ? round4(old.y) : null, old ? round4(old.z) : null, target.accountId],
  );
  if (!t || !old) return;
  t.cpjailOldX = old.x;
  t.cpjailOldY = old.y;
  t.cpjailOldZ = old.z;
  t.cpjail = true;
  t.cpjailCheckpointsTotal = count;
  t.cpjailCheckpointsDone = 0;
  t.cpjailReason = reason;
  t.weapons.selectUnarmed(); // Phase 1b: im Prison unbewaffnet
  t.player.position = CheckpointPrison.spawnPosition;
  t.player.dimension = JAIL_DIMENSION;
  t.cpjailLastCheckpointTime = new Date();
  startCpjailClient(t);
  notify(t.player, 'red', 'Checkpoint Prison', `Dir wurden ${count} Checkpoints aufgedonert! Grund: ${reason}`);
}

/** Entlässt aus dem Checkpoint-Prison. */
export async function releaseFromCheckpointPrison(target: JailTarget): Promise<void> {
  await db().execute(CLEAR_CPJAIL, [target.accountId]);
  const t = target.online;
  if (!t) return;
  clearCpjail(t);
  t.player.triggerEvent('cpjail_stop');
  t.player.position = CheckpointPrison.releasePosition;
  t.player.dimension = 0;
  notify(t.player, 'green', 'Checkpoint Prison', 'Du wurdest aus der Checkpoint Prison entlassen!');
}

/** Phase 1b: das Anti-Cheat meldet sich hier an (vermeidet den Import-Zyklus jail ↔ anticheat) */
let cppViolation: ((c: Character, details: string) => Promise<unknown>) | undefined;
export function setCppViolationHandler(fn: (c: Character, details: string) => Promise<unknown>): void {
  cppViolation = fn;
}

/** Ausbruchsicher (Phase 1b): Mittelpunkt und Radius der Strecke inkl. Startpunkt, 40 m Rand */
const route = [CheckpointPrison.spawnPosition, ...CheckpointPrison.checkpointPositions];
const xs = route.map((v) => v.x);
const ys = route.map((v) => v.y);
export const CPP_AREA = (() => {
  const center = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  return { center, radius: Math.max(...route.map((v) => Math.hypot(v.x - center.x, v.y - center.y))) + 40 };
})();
const outsideCpp = (pos: Vec3) => Math.hypot(pos.x - CPP_AREA.center.x, pos.y - CPP_AREA.center.y) > CPP_AREA.radius;

export async function checkpointReached(c: Character, checkpointIndex: number): Promise<void> {
  const p = c.player;
  if (!c.cpjail) return;
  if (checkpointIndex !== c.cpjailCheckpointsDone) return;
  // Phase 1b: mehr Checkpoints als Streckenpunkte (Anti-Cheat-Strafen) = Runden; bis 8 wie im Bestand
  const route = CheckpointPrison.checkpointPositions.slice(0, Math.min(c.cpjailCheckpointsTotal, CheckpointPrison.checkpointPositions.length));
  const to = route[checkpointIndex % route.length];
  if (!to) return;
  // Serverseitige Positionsprüfung (Bestand vertraute dem Client – KNOWN_ISSUES SEC-24)
  if (p.dimension !== JAIL_DIMENSION || p.distanceTo(to) > CheckpointPrison.checkpointRadius + 3) return;
  const from = c.cpjailCheckpointsDone === 0 ? CheckpointPrison.spawnPosition : route[(c.cpjailCheckpointsDone - 1) % route.length]!;
  const distance = dist(from, to);
  const minSeconds = distance / CheckpointPrison.maxSpeedBetweenCheckpoints;

  if (c.cpjailLastCheckpointTime) {
    const elapsed = (Date.now() - c.cpjailLastCheckpointTime.getTime()) / 1000;
    const effectiveMin = Math.max(minSeconds * CheckpointPrison.banToleranceFactor, CheckpointPrison.minGraceSeconds);
    if (elapsed < effectiveMin) {
      // Phase 1b (ADR-019): kein automatischer Bann mehr – Fortschritt verfällt, eindeutige Erkennung im Stufenmodell
      c.cpjailCheckpointsDone = 0;
      c.cpjailLastCheckpointTime = new Date();
      await db().execute('UPDATE `account` SET `cpjailCheckpointsDone` = 0 WHERE `id` = ?', [c.accountId]);
      p.position = CheckpointPrison.spawnPosition;
      p.triggerEvent('cpjail_nextCheckpoint', 0, c.cpjailCheckpointsTotal);
      notify(p, 'red', 'Checkpoint Prison', 'Zu schnell zwischen den Checkpoints – dein Fortschritt wurde zurückgesetzt!');
      await cppViolation?.(c, `${elapsed.toFixed(1)} s statt mindestens ${effectiveMin.toFixed(1)} s für ${distance.toFixed(0)} m`);
      return;
    }
  }

  c.cpjailLastCheckpointTime = new Date();
  c.cpjailCheckpointsDone++;
  await db().execute('UPDATE `account` SET `cpjailCheckpointsDone` = ? WHERE `id` = ?', [c.cpjailCheckpointsDone, c.accountId]);

  if (c.cpjailCheckpointsDone >= c.cpjailCheckpointsTotal) {
    clearCpjail(c);
    await db().execute(CLEAR_CPJAIL, [c.accountId]);
    p.triggerEvent('cpjail_stop');
    p.position = CheckpointPrison.releasePosition;
    p.dimension = 0;
    notify(p, 'green', 'Checkpoint Prison', 'Du hast alle Checkpoints abgearbeitet und bist frei!');
  } else {
    p.triggerEvent('cpjail_nextCheckpoint', c.cpjailCheckpointsDone, c.cpjailCheckpointsTotal);
  }
}

/** CharacterHandler.checkTime (sekündlich) – nur der Jail-Teil. */
export async function jailTick(c: Character, now = new Date()): Promise<void> {
  if (!c.online || !c.loaded || c.dead) return;
  const p = c.player;
  if (c.adminJail) {
    if (c.adminJailTime && c.adminJailTime.getTime() <= now.getTime()) {
      c.adminJail = false;
      c.adminJailTime = null;
      c.adminJailReason = '';
      p.position = CheckpointPrison.releasePosition;
      p.dimension = 0;
      await db().execute(CLEAR_ADMIN_JAIL, [c.accountId]);
      notify(p, 'green', 'Admin Knast', 'Du bist aus dem Admin Knast entlassen worden!');
    } else if (p.distanceTo(ADMIN_JAIL_POS) > 100 || p.dimension !== JAIL_DIMENSION || GetVehiclePedIsIn(p.ped, false) !== 0) {
      p.position = ADMIN_JAIL_POS;
      p.dimension = JAIL_DIMENSION;
      notify(p, 'red', 'Admin Knast', 'Du darfst das Gebiet nicht verlassen!');
    }
  }
  // Phase 1b: enger Bereich um die Strecke, eigene Dimension, kein Fahrzeug (Bestand: 500 m um den Start)
  if (c.cpjail && !c.adminJail && (outsideCpp(p.position) || p.dimension !== JAIL_DIMENSION || GetVehiclePedIsIn(p.ped, false) !== 0)) {
    p.position = CheckpointPrison.spawnPosition;
    p.dimension = JAIL_DIMENSION;
    notify(p, 'red', 'Checkpoint Prison', 'Du darfst das Gebiet nicht verlassen!');
  }
}

export function registerJail(): void {
  /**
   * YesNoEvent.yesNo_adminJail – ohne Aufrufer im Bestand (KNOWN_ISSUES BUG-25): YesNo.send(…, "adminJail") wird
   * nirgends ausgelöst und die Daten ajail_time/ajail_reason/ajail_admin setzt niemand. Nach ADR-013 mitportiert.
   * `id` ist die Account-ID des Ziels (Schlüssel von Var.character).
   */
  onClient('yesNo_adminJail', [arg.int(), arg.int()] as const, async (p, id, state) => {
    if (state !== 1) return;
    const target = characters.get(id);
    if (!target) return;
    const minutes = p.data.get('ajail_time');
    const reason = p.data.get('ajail_reason');
    const admin = p.data.get('ajail_admin') as Character | undefined;
    if (typeof minutes !== 'number' || typeof reason !== 'string' || admin === undefined) return;
    const clear = () => ['ajail_time', 'ajail_reason', 'ajail_admin'].forEach((k) => p.data.delete(k));
    if (!admin || !admin.online) return clear();
    await sendToAdminJail({ online: target, accountId: target.accountId, displayName: fullName(target) }, minutes, reason);
    notify(admin.player, 'green', 'Admin Knast', `${fullName(target)} wurde für ${minutes} Minuten in den Admin Knast geschickt!`);
    announceAll('ADMIN JAIL', `${rpName(admin)} hat ${fullName(target)} für ${minutes} Minuten ins Adminjail gesteckt! Grund: ${reason}`, '773f3f', 20);
    logAdmin(admin.player, 'AdminJail', `${fullName(admin)} hat ${fullName(target)} für ${minutes} Minuten in den Admin Knast geschickt. Grund: ${reason}`, true);
    clear();
  });

  onClient('cpjail_checkpointReached', [arg.int()] as const, async (p, index) => {
    const c = characterOf(p);
    if (c) await checkpointReached(c, index);
  });

  // LoginEvent: Checkpoint-Prison nach dem Spawn fortsetzen (Admin-Knast hat Vorrang, siehe lifecycle.ts)
  hooks.characterSpawned.add('cpjail', (p: IvPlayer) => {
    const c = characterOf(p);
    if (!c || c.adminJail || !c.cpjail || c.cpjailCheckpointsTotal <= 0) return;
    p.position = CheckpointPrison.spawnPosition;
    p.dimension = JAIL_DIMENSION;
    c.cpjailLastCheckpointTime = new Date();
    startCpjailClient(c);
    p.triggerEvent('cpjail_nextCheckpoint', c.cpjailCheckpointsDone, c.cpjailCheckpointsTotal);
    notify(p, 'red', 'Checkpoint Prison', `Du bist noch in der Checkpoint Prison! ${c.cpjailCheckpointsDone}/${c.cpjailCheckpointsTotal} Checkpoints. Grund: ${c.cpjailReason ?? ''}`);
  });

  // Gesamtprüfung 13.12.2026 (Takt-Drift, Performance-Review Fund 7): Admin-Knast endet über den Zeitstempel
  // adminJailTime (keine Taktzählung); die Entlassung (DB) eines Spielers hält die Prüfung der anderen nicht mehr auf –
  // je Charakter höchstens ein laufender Job, der Takt wartet nicht darauf.
  const jailLog = createLogger('jail');
  const jobs = new KeyedJobs<number>((id, e) => jailLog.error(`Knast-Tick für Charakter ${id} fehlgeschlagen`, e));
  every('jailCheck', 1000, () => {
    for (const c of [...characters.values()]) jobs.start(c.characterId, () => jailTick(c));
  });
}
