import { characters, type Character } from '../character/character';
import { ADMIN_JAIL_POS, JAIL_DIMENSION } from '../character/lifecycle';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { announceAll, notify } from '../core/notify';
import { adminLevel } from '../core/permissions';
import type { IvPlayer, Vec3 } from '../core/player';
import { every } from '../core/timers';
import { arg } from '../../shared/validation';
import { toDbDateTime } from '../../shared/datetime';
import { command, rpName } from '../chat/registry';
import { logAdmin } from './log';

/**
 * ADM-01 – Admin-Knast und Checkpoint-Prison.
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

const dist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const fullName = (c: Character) => `${c.firstname} ${c.lastname}`;
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/** Ziel aus Account- oder Namensmodus (online), sonst DB-Treffer (offline). */
interface JailTarget {
  online?: Character;
  accountId: number;
  displayName: string;
}

function findOnlineTarget(accountMode: boolean, a: string, b: string): Character | undefined {
  for (const c of characters.values()) {
    if (accountMode) {
      if ((c.player.accountName ?? '').toLowerCase() === a.toLowerCase()) return c;
    } else if (c.firstname.toLowerCase() === a.toLowerCase() && c.lastname.toLowerCase() === b.toLowerCase()) return c;
  }
  return undefined;
}

async function findOfflineTarget(accountMode: boolean, a: string, b: string, extraWhere = ''): Promise<JailTarget | null> {
  const rows = accountMode
    ? await db().query(`SELECT a.id, c.firstname, c.lastname FROM account a LEFT JOIN characters c ON a.id = c.account_id WHERE a.username = ?${extraWhere} LIMIT 1`, [a])
    : await db().query(
        `SELECT a.id, c.firstname, c.lastname FROM account a INNER JOIN characters c ON a.id = c.account_id WHERE c.firstname = ? AND c.lastname = ?${extraWhere} LIMIT 1`,
        [a, b],
      );
  const r = rows[0];
  if (!r) return null;
  let displayName = `${r.firstname ?? ''} ${r.lastname ?? ''}`;
  if (displayName.trim() === '') displayName = accountMode ? a : `${a} ${b}`;
  return { accountId: Number(r.id), displayName };
}

/* ---------- Checkpoint-Prison: Client starten ---------- */

function startCpjailClient(c: Character): void {
  const positions = CheckpointPrison.checkpointPositions.slice(0, c.cpjailCheckpointsTotal).map((v) => [v.x, v.y, v.z]);
  c.player.triggerEvent('cpjail_start', c.cpjailCheckpointsTotal, JSON.stringify(positions), CheckpointPrison.checkpointRadius, JAIL_DIMENSION);
}

function releaseCpjail(c: Character): void {
  c.cpjail = false;
  c.cpjailCheckpointsTotal = 0;
  c.cpjailCheckpointsDone = 0;
  c.cpjailReason = null;
  c.cpjailOldX = 0;
  c.cpjailOldY = 0;
  c.cpjailOldZ = 0;
  c.cpjailLastCheckpointTime = null;
}

/** CpjailEvent.cpjail_checkpointReached – inkl. Sicherheitsbann bei Teleport-Tempo. */
export async function checkpointReached(c: Character, checkpointIndex: number): Promise<void> {
  const p = c.player;
  if (!c.cpjail) return;
  if (checkpointIndex !== c.cpjailCheckpointsDone) return;
  const to = CheckpointPrison.checkpointPositions[checkpointIndex];
  if (!to) return;
  const from = c.cpjailCheckpointsDone === 0 ? CheckpointPrison.spawnPosition : CheckpointPrison.checkpointPositions[c.cpjailCheckpointsDone - 1]!;
  const distance = dist(from, to);
  const minSeconds = distance / CheckpointPrison.maxSpeedBetweenCheckpoints;

  if (c.cpjailLastCheckpointTime) {
    const elapsed = (Date.now() - c.cpjailLastCheckpointTime.getTime()) / 1000;
    const effectiveMin = Math.max(minSeconds * CheckpointPrison.banToleranceFactor, CheckpointPrison.minGraceSeconds);
    if (elapsed < effectiveMin) {
      const banReason = 'Sicherheitsban - CPP';
      await db().execute('UPDATE `account` SET `banned` = 1 WHERE `id` = ?', [c.accountId]);
      await db().execute('UPDATE `account` SET `cpjail` = 0, `cpjailCheckpointsTotal` = 0, `cpjailCheckpointsDone` = 0, `cpjailReason` = NULL WHERE `id` = ?', [c.accountId]);
      c.cpjail = false;
      c.cpjailCheckpointsTotal = 0;
      c.cpjailCheckpointsDone = 0;
      c.cpjailLastCheckpointTime = null;
      p.triggerEvent('cpjail_stop');
      // Bestand: SendChatMessage (RAGE-Chat war ausgeblendet) – hier sichtbar als Benachrichtigung
      notify(p, 'red', 'Bann', `Du wurdest gebannt! Grund: ${banReason}`);
      const name = fullName(c);
      announceAll('Administration', `${name} wurde vom System gebannt. Grund: ${banReason}`, '773f3f', 20);
      logAdmin(
        p,
        'CPP-Sicherheitsban',
        `${name} (AccID:${c.accountId}) wurde automatisch gebannt. Zu schnell zwischen Checkpoints (Elapsed:${elapsed.toFixed(1)}s, erforderlich:${effectiveMin.toFixed(1)}s, Distanz:${distance.toFixed(0)}m).`,
        true,
      );
      setTimeout(() => p.kick(`Du wurdest gebannt! Grund: ${banReason}`), 2000);
      return;
    }
  }

  c.cpjailLastCheckpointTime = new Date();
  c.cpjailCheckpointsDone++;
  await db().execute('UPDATE `account` SET `cpjailCheckpointsDone` = ? WHERE `id` = ?', [c.cpjailCheckpointsDone, c.accountId]);

  if (c.cpjailCheckpointsDone >= c.cpjailCheckpointsTotal) {
    releaseCpjail(c);
    await db().execute(
      'UPDATE `account` SET `cpjail` = 0, `cpjailCheckpointsTotal` = 0, `cpjailCheckpointsDone` = 0, `cpjailReason` = NULL, `cpjailOldX` = NULL, `cpjailOldY` = NULL, `cpjailOldZ` = NULL WHERE `id` = ?',
      [c.accountId],
    );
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
      await db().execute(
        'UPDATE `account` SET `adminJail` = 0, `adminJailTime` = NULL, `adminJailReason` = NULL, `adminJailOldX` = NULL, `adminJailOldY` = NULL, `adminJailOldZ` = NULL WHERE `id` = ?',
        [c.accountId],
      );
      notify(p, 'green', 'Admin Knast', 'Du bist aus dem Admin Knast entlassen worden!');
    } else if (p.distanceTo(ADMIN_JAIL_POS) > 100) {
      p.position = ADMIN_JAIL_POS;
      p.dimension = JAIL_DIMENSION;
      notify(p, 'red', 'Admin Knast', 'Du darfst das Gebiet nicht verlassen!');
    }
  }
  if (c.cpjail && p.distanceTo(CheckpointPrison.spawnPosition) > 500) {
    p.position = CheckpointPrison.spawnPosition;
    p.dimension = JAIL_DIMENSION;
    notify(p, 'red', 'Checkpoint Prison', 'Du darfst das Gebiet nicht verlassen!');
  }
}

/** Reason-Text: Bestand nahm checkWord (kleingeschrieben); hier die Originalschreibweise (lesbarer, gleicher Inhalt). */
const reasonFrom = (words: readonly string[], from: number) => words.slice(from).join(' ');

export function registerJail(): void {
  // /ajail [Vorname] [Nachname] ODER [Accountname] [Minuten] [Grund] (Level 4+)
  command('/ajail', async ({ p, words, check }) => {
    if (adminLevel(p) < 4) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    if (check.length < 4) return notify(p, 'red', 'Syntax', 'Benutzung: /ajail [Vorname] [Nachname] ODER [Accountname] [Zeit in Minuten] [Grund]');
    const accountMode = /^[+-]?\d+$/.test(check[2]!);
    const timeStr = accountMode ? check[2]! : check[3]!;
    const timeMinutes = /^[+-]?\d+$/.test(timeStr) ? Number(timeStr) : NaN;
    if (!Number.isSafeInteger(timeMinutes) || timeMinutes <= 0) return notify(p, 'red', 'Fehler', 'Die Zeit muss eine positive Zahl sein!');
    const reason = reasonFrom(words, accountMode ? 3 : 4);

    const admin = characters.get(p.accountId ?? -1);
    if (!admin) return;
    const online = findOnlineTarget(accountMode, check[1]!, check[2]!);
    let target: JailTarget | null = online ? { online, accountId: online.accountId, displayName: fullName(online) } : null;
    if (!target) {
      target = await findOfflineTarget(accountMode, words[1]!, words[2] ?? '');
      if (!target) return notify(p, 'red', 'Fehler', 'Spieler/Account nicht gefunden!');
    }
    if (target.accountId <= 0) return notify(p, 'red', 'Fehler', 'Spieler/Account nicht gefunden!');

    const jailEnd = new Date(Date.now() + timeMinutes * 60_000);
    await db().execute(
      'UPDATE `account` SET `adminJail` = 1, `adminJailTime` = ?, `adminJailReason` = ?, `adminJailOldX` = NULL, `adminJailOldY` = NULL, `adminJailOldZ` = NULL WHERE `id` = ?',
      [toDbDateTime(jailEnd), reason, target.accountId],
    );
    const t = target.online;
    if (t) {
      const pos = t.player.position;
      t.adminJailOldX = pos.x;
      t.adminJailOldY = pos.y;
      t.adminJailOldZ = pos.z;
      t.adminJail = true;
      t.adminJailTime = jailEnd;
      t.adminJailReason = reason;
      t.player.position = ADMIN_JAIL_POS;
      t.player.dimension = JAIL_DIMENSION;
      await db().execute('UPDATE `account` SET `adminJailOldX` = ?, `adminJailOldY` = ?, `adminJailOldZ` = ? WHERE `id` = ?', [pos.x, pos.y, pos.z, target.accountId]);
      notify(t.player, 'red', 'Admin Knast', `Du wurdest für ${timeMinutes} Minuten in den Admin Knast geschickt! Grund: ${reason}`);
    } else {
      notify(p, 'green', 'Admin Knast', `${target.displayName} wurde für ${timeMinutes} Minuten Admin-gejailt (Offline). Beim nächsten Login spawnt er im Jail.`);
    }
    notify(p, 'green', 'Admin Knast', `${target.displayName} wurde für ${timeMinutes} Minuten in den Admin Knast geschickt!`);
    announceAll('Administration', `${rpName(admin)} hat ${target.displayName} für ${timeMinutes} Minuten ins Adminjail gesteckt! Grund: ${reason}`, '773f3f', 20);
    logAdmin(p, 'AdminJail', `${fullName(admin)} hat ${target.displayName} für ${timeMinutes} Minuten in den Admin Knast geschickt. Grund: ${reason}`, true);
  });

  // /uajail [Vorname] [Nachname] ODER [Accountname] (Level 4+)
  command('/uajail', async ({ p, words, check }) => {
    if (adminLevel(p) < 4) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    if (check.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /uajail [Vorname] [Nachname] ODER /uajail [Accountname]');
    const accountMode = check.length === 2;
    const t = findOnlineTarget(accountMode, check[1]!, check[2] ?? '');
    let accountId = t?.accountId ?? -1;
    let displayName = t ? fullName(t) : '';
    if (!t) {
      const off = await findOfflineTarget(accountMode, words[1]!, words[2] ?? '');
      if (!off) return notify(p, 'red', 'Fehler', 'Spieler/Account nicht gefunden!');
      accountId = off.accountId;
      displayName = off.displayName;
    }
    if (accountId <= 0 || (t && !t.adminJail)) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden oder nicht im Admin Knast!');

    await db().execute(
      'UPDATE `account` SET `adminJail` = 0, `adminJailTime` = NULL, `adminJailReason` = NULL, `adminJailOldX` = NULL, `adminJailOldY` = NULL, `adminJailOldZ` = NULL WHERE `id` = ?',
      [accountId],
    );
    if (t) {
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
    notify(p, 'green', 'Admin Knast', `${displayName} wurde aus dem Admin Knast entlassen!`);
    const admin = characters.get(p.accountId ?? -1);
    if (admin) logAdmin(p, 'UnAdminJail', `${fullName(admin)} hat ${displayName} aus dem Admin Knast entlassen.`, true);
  });

  // /cpjail [Vorname] [Nachname] ODER [Accountname] [Anzahl Checkpoints] [Grund] (Level 4+)
  command('/cpjail', async ({ p, words, check }) => {
    if (adminLevel(p) < 4) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    if (check.length < 4) return notify(p, 'red', 'Syntax', 'Benutzung: /cpjail [Vorname] [Nachname] ODER [Accountname] [Anzahl Checkpoints] [Grund]');
    const max = CheckpointPrison.checkpointPositions.length;
    const accountMode = /^[+-]?\d+$/.test(check[2]!);
    if (!accountMode && check.length < 5) return notify(p, 'red', 'Syntax', 'Benutzung: /cpjail [Vorname] [Nachname] [Anzahl Checkpoints] [Grund]');
    const countStr = accountMode ? check[2]! : check[3]!;
    const count = /^[+-]?\d+$/.test(countStr) ? Number(countStr) : NaN;
    if (!Number.isSafeInteger(count) || count < 1 || count > max) return notify(p, 'red', 'Fehler', `Ungültige Checkpoint-Anzahl (1-${max})!`);
    const reason = reasonFrom(words, accountMode ? 3 : 4);
    const t = findOnlineTarget(accountMode, check[1]!, check[2]!);

    const admin = characters.get(p.accountId ?? -1);
    if (!admin) return;
    let accountId = t?.accountId ?? -1;
    let displayName = t ? fullName(t) : '';
    if (t) {
      if (t.adminJail || t.cpjail) return notify(p, 'red', 'Fehler', 'Der Spieler ist bereits im Admin- oder Checkpoint-Jail!');
    } else {
      const off = await findOfflineTarget(accountMode, words[1]!, words[2] ?? '');
      if (!off) return notify(p, 'red', 'Fehler', 'Spieler/Account nicht gefunden!');
      accountId = off.accountId;
      displayName = off.displayName;
    }
    if (accountId <= 0) return notify(p, 'red', 'Fehler', 'Spieler/Account nicht gefunden!');

    const old = t ? t.player.position : null;
    await db().execute(
      'UPDATE `account` SET `cpjail` = 1, `cpjailCheckpointsTotal` = ?, `cpjailCheckpointsDone` = 0, `cpjailReason` = ?, `cpjailOldX` = ?, `cpjailOldY` = ?, `cpjailOldZ` = ? WHERE `id` = ?',
      [count, reason, old ? round4(old.x) : null, old ? round4(old.y) : null, old ? round4(old.z) : null, accountId],
    );
    const adminName = rpName(admin);
    if (t && old) {
      t.cpjailOldX = old.x;
      t.cpjailOldY = old.y;
      t.cpjailOldZ = old.z;
      t.cpjail = true;
      t.cpjailCheckpointsTotal = count;
      t.cpjailCheckpointsDone = 0;
      t.cpjailReason = reason;
      t.player.position = CheckpointPrison.spawnPosition;
      t.player.dimension = JAIL_DIMENSION;
      t.cpjailLastCheckpointTime = new Date();
      startCpjailClient(t);
      notify(t.player, 'red', 'Checkpoint Prison', `Dir wurden ${count} Checkpoints aufgedonert! Grund: ${reason}`);
    } else {
      notify(p, 'green', 'Checkpoint Prison', `${displayName} wurde für ${count} Checkpoints in das Checkpoint Prison geschickt (Offline). Beim nächsten Login spawnt er dort.`);
    }
    notify(p, 'green', 'Checkpoint Prison', `${displayName} wurde von ${adminName} in das Checkpoint Prison geschickt (${count} Checkpoints)!`);
    announceAll('Administration', `${adminName} hat ${displayName} für ${count} Checkpoints in das Checkpoint Prison geschickt! Grund: ${reason}`, '773f3f', 20);
    logAdmin(p, 'CPJail', `${fullName(admin)} hat ${displayName} für ${count} Checkpoints in das Checkpoint Prison geschickt. Grund: ${reason}`, true);
  });

  // /ucpjail [Vorname] [Nachname] ODER [Accountname] (Level 4+)
  command('/ucpjail', async ({ p, words, check }) => {
    if (adminLevel(p) < 4) return notify(p, 'red', 'Fehler', 'Du hast keine Berechtigung für diesen Befehl!');
    if (check.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /ucpjail [Vorname] [Nachname] ODER /ucpjail [Accountname]');
    const accountMode = check.length === 2;
    const t = findOnlineTarget(accountMode, check[1]!, check[2] ?? '');
    let accountId = t?.accountId ?? -1;
    let displayName = t ? fullName(t) : '';
    if (!t) {
      const off = await findOfflineTarget(accountMode, words[1]!, words[2] ?? '', ' AND a.cpjail = 1');
      if (!off) return notify(p, 'red', 'Fehler', 'Spieler/Account nicht gefunden oder nicht in der Checkpoint Prison!');
      accountId = off.accountId;
      displayName = off.displayName;
    } else if (!t.cpjail) {
      return notify(p, 'red', 'Fehler', 'Spieler ist nicht in der Checkpoint Prison!');
    }
    await db().execute(
      'UPDATE `account` SET `cpjail` = 0, `cpjailCheckpointsTotal` = 0, `cpjailCheckpointsDone` = 0, `cpjailReason` = NULL, `cpjailOldX` = NULL, `cpjailOldY` = NULL, `cpjailOldZ` = NULL WHERE `id` = ?',
      [accountId],
    );
    if (t) {
      releaseCpjail(t);
      t.player.triggerEvent('cpjail_stop');
      t.player.position = CheckpointPrison.releasePosition;
      t.player.dimension = 0;
      notify(t.player, 'green', 'Checkpoint Prison', 'Du wurdest aus der Checkpoint Prison entlassen!');
    }
    notify(p, 'green', 'Checkpoint Prison', `${displayName} wurde aus der Checkpoint Prison entlassen!`);
    const admin = characters.get(p.accountId ?? -1);
    if (admin) logAdmin(p, 'UnCPJail', `${fullName(admin)} hat ${displayName} aus der Checkpoint Prison entlassen.`, true);
  });

  onClient('cpjail_checkpointReached', [arg.int()] as const, async (p, index) => {
    const c = characters.get(p.accountId ?? -1);
    if (c) await checkpointReached(c, index);
  });

  // LoginEvent: Checkpoint-Prison nach dem Spawn fortsetzen (Admin-Knast hat Vorrang, siehe lifecycle.ts)
  hooks.characterSpawned.add('cpjail', (p: IvPlayer) => {
    const c = characters.get(p.accountId ?? -1);
    if (!c || c.adminJail || !c.cpjail || c.cpjailCheckpointsTotal <= 0) return;
    p.position = CheckpointPrison.spawnPosition;
    p.dimension = JAIL_DIMENSION;
    c.cpjailLastCheckpointTime = new Date();
    startCpjailClient(c);
    p.triggerEvent('cpjail_nextCheckpoint', c.cpjailCheckpointsDone, c.cpjailCheckpointsTotal);
    notify(p, 'red', 'Checkpoint Prison', `Du bist noch in der Checkpoint Prison! ${c.cpjailCheckpointsDone}/${c.cpjailCheckpointsTotal} Checkpoints. Grund: ${c.cpjailReason ?? ''}`);
  });

  every('jailCheck', 1000, async () => {
    for (const c of [...characters.values()]) await jailTick(c);
  });
}
