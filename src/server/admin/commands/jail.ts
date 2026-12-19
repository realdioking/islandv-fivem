import { characterOf } from '../../character/character';
import { announceAll, notify } from '../../core/notify';
import type { IvPlayer } from '../../core/player';
import { command, tryInt } from '../../chat/registry';
import { rpName } from '../../character/lookup';
import {
  CheckpointPrison,
  fullName,
  type JailTarget,
  releaseFromAdminJail,
  releaseFromCheckpointPrison,
  resolveJailTarget,
  sendToAdminJail,
  sendToCheckpointPrison,
} from '../jail';
import { logAdmin } from '../log';
import { canTarget, TARGET_DENIED } from '../target';
import { can, defineRights } from '../../core/rights';

export const JAIL_RIGHTS = defineRights('Knast', {
  ajail: { label: '/ajail – Spieler in den Admin-Knast stecken', minRank: 4 },
  uajail: { label: '/uajail – Spieler aus dem Admin-Knast holen', minRank: 4 },
  cpjail: { label: '/cpjail – Spieler ins Checkpoint-Prison stecken', minRank: 4 },
  ucpjail: { label: '/ucpjail – Spieler aus dem Checkpoint-Prison holen', minRank: 4 },
});

const R = JAIL_RIGHTS;

/** ADM-01 – /ajail, /uajail, /cpjail, /ucpjail (ChatEvent.cs). Logik in `admin/jail.ts`. */

const NO_RIGHTS = 'Du hast keine Berechtigung für diesen Befehl!';
const NOT_FOUND = 'Spieler/Account nicht gefunden!';
const denied = (p: IvPlayer, right: string) => !can(p, right) && (notify(p, 'red', 'Fehler', NO_RIGHTS), true);

/** Grund in Originalschreibweise; der Bestand nahm checkWord (kleingeschrieben) – KNOWN_ISSUES BUG-26. */
const reasonFrom = (words: readonly string[], from: number) => words.slice(from).join(' ');

export function registerJailCommands(): void {
  // /ajail [Vorname] [Nachname] ODER [Accountname] [Minuten] [Grund] (Level 4+)
  command('/ajail', async ({ p, words, check }) => {
    if (denied(p, R.ajail)) return;
    if (check.length < 4) return notify(p, 'red', 'Syntax', 'Benutzung: /ajail [Vorname] [Nachname] ODER [Accountname] [Zeit in Minuten] [Grund]');
    const accountMode = tryInt(check[2]) !== null;
    const minutes = tryInt(accountMode ? check[2] : check[3]);
    if (minutes === null || minutes <= 0) return notify(p, 'red', 'Fehler', 'Die Zeit muss eine positive Zahl sein!');
    const reason = reasonFrom(words, accountMode ? 3 : 4);
    const target = await resolveJailTarget(accountMode, words[1]!, words[2] ?? '');
    if (!target || target.accountId <= 0) return notify(p, 'red', 'Fehler', NOT_FOUND);
    await adminJailAction(p, target, minutes, reason);
  });

  // /uajail [Vorname] [Nachname] ODER [Accountname] (Level 4+)
  command('/uajail', async ({ p, words, check }) => {
    if (denied(p, R.uajail)) return;
    if (check.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /uajail [Vorname] [Nachname] ODER /uajail [Accountname]');
    const target = await resolveJailTarget(check.length === 2, words[1]!, words[2] ?? '');
    if (!target) return notify(p, 'red', 'Fehler', NOT_FOUND);
    if (target.accountId <= 0 || (target.online && !target.online.adminJail)) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden oder nicht im Admin Knast!');

    await adminUnjailAction(p, target);
  });

  // /cpjail [Vorname] [Nachname] ODER [Accountname] [Anzahl Checkpoints] [Grund] (Level 4+)
  command('/cpjail', async ({ p, words, check }) => {
    if (denied(p, R.cpjail)) return;
    if (check.length < 4) return notify(p, 'red', 'Syntax', 'Benutzung: /cpjail [Vorname] [Nachname] ODER [Accountname] [Anzahl Checkpoints] [Grund]');
    const max = CheckpointPrison.checkpointPositions.length;
    const accountMode = tryInt(check[2]) !== null;
    if (!accountMode && check.length < 5) return notify(p, 'red', 'Syntax', 'Benutzung: /cpjail [Vorname] [Nachname] [Anzahl Checkpoints] [Grund]');
    const count = tryInt(accountMode ? check[2] : check[3]);
    if (count === null || count < 1 || count > max) return notify(p, 'red', 'Fehler', `Ungültige Checkpoint-Anzahl (1-${max})!`);
    const reason = reasonFrom(words, accountMode ? 3 : 4);
    const target = await resolveJailTarget(accountMode, words[1]!, words[2] ?? '');
    if (!target) return notify(p, 'red', 'Fehler', NOT_FOUND);
    await checkpointJailAction(p, target, count, reason);
  });

  // /ucpjail [Vorname] [Nachname] ODER [Accountname] (Level 4+)
  command('/ucpjail', async ({ p, words, check }) => {
    if (denied(p, R.ucpjail)) return;
    if (check.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /ucpjail [Vorname] [Nachname] ODER /ucpjail [Accountname]');
    const target = await resolveJailTarget(check.length === 2, words[1]!, words[2] ?? '', true);
    if (!target) return notify(p, 'red', 'Fehler', 'Spieler/Account nicht gefunden oder nicht in der Checkpoint Prison!');
    if (target.online && !target.online.cpjail) return notify(p, 'red', 'Fehler', 'Spieler ist nicht in der Checkpoint Prison!');

    await checkpointUnjailAction(p, target);
  });
}

/** ADMPANEL 19.12.2026: gemeinsam für /uajail und das Adminpanel im Support-Laptop (Recht prüft der Aufrufer) */
export async function adminUnjailAction(p: IvPlayer, target: JailTarget): Promise<void> {
  await releaseFromAdminJail(target);
  notify(p, 'green', 'Admin Knast', `${target.displayName} wurde aus dem Admin Knast entlassen!`);
  const admin = characterOf(p);
  if (admin) logAdmin(p, 'UnAdminJail', `${fullName(admin)} hat ${target.displayName} aus dem Admin Knast entlassen.`, true);
}

/** ADMPANEL 19.12.2026: gemeinsam für /ucpjail und das Adminpanel im Support-Laptop (Recht prüft der Aufrufer) */
export async function checkpointUnjailAction(p: IvPlayer, target: JailTarget): Promise<void> {
  await releaseFromCheckpointPrison(target);
  notify(p, 'green', 'Checkpoint Prison', `${target.displayName} wurde aus der Checkpoint Prison entlassen!`);
  const admin = characterOf(p);
  if (admin) logAdmin(p, 'UnCPJail', `${fullName(admin)} hat ${target.displayName} aus der Checkpoint Prison entlassen.`, true);
}

/** Admin-Knast (Rechte prüft der Aufrufer). Gemeinsam für /ajail und das Spielerfenster im Support-Laptop. */
export async function adminJailAction(p: IvPlayer, target: JailTarget, minutes: number, reason: string): Promise<void> {
  const admin = characterOf(p);
  if (!admin) return;
  // Audit 12.12.2026: wie Kick/Bann nur gegen niedrigere Ränge
  if (!(await canTarget(p, target.accountId))) return notify(p, 'red', 'Admin Knast', TARGET_DENIED);
  await sendToAdminJail(target, minutes, reason);
  if (!target.online) notify(p, 'green', 'Admin Knast', `${target.displayName} wurde für ${minutes} Minuten Admin-gejailt (Offline). Beim nächsten Login spawnt er im Jail.`);
  notify(p, 'green', 'Admin Knast', `${target.displayName} wurde für ${minutes} Minuten in den Admin Knast geschickt!`);
  announceAll('Administration', `${rpName(admin)} hat ${target.displayName} für ${minutes} Minuten ins Adminjail gesteckt! Grund: ${reason}`, '773f3f', 20);
  logAdmin(p, 'AdminJail', `${fullName(admin)} hat ${target.displayName} für ${minutes} Minuten in den Admin Knast geschickt. Grund: ${reason}`, true, { targetAccount: target.accountId });
}

/** Checkpoint-Prison (Rechte prüft der Aufrufer). Liefert Fehlertext oder null. */
export async function checkpointJailAction(p: IvPlayer, target: JailTarget, count: number, reason: string): Promise<string | null> {
  const admin = characterOf(p);
  if (!admin) return 'Kein Charakter';
  const max = CheckpointPrison.checkpointPositions.length;
  if (!Number.isInteger(count) || count < 1 || count > max) return notify(p, 'red', 'Fehler', `Ungültige Checkpoint-Anzahl (1-${max})!`), 'Anzahl';
  if (target.online && (target.online.adminJail || target.online.cpjail)) return notify(p, 'red', 'Fehler', 'Der Spieler ist bereits im Admin- oder Checkpoint-Jail!'), 'bereits';
  if (target.accountId <= 0) return notify(p, 'red', 'Fehler', NOT_FOUND), 'nicht gefunden';
  if (!(await canTarget(p, target.accountId))) return notify(p, 'red', 'Checkpoint Prison', TARGET_DENIED), 'Rang';
  await sendToCheckpointPrison(target, count, reason);
  const adminName = rpName(admin);
  if (!target.online) notify(p, 'green', 'Checkpoint Prison', `${target.displayName} wurde für ${count} Checkpoints in das Checkpoint Prison geschickt (Offline). Beim nächsten Login spawnt er dort.`);
  notify(p, 'green', 'Checkpoint Prison', `${target.displayName} wurde von ${adminName} in das Checkpoint Prison geschickt (${count} Checkpoints)!`);
  announceAll('Administration', `${adminName} hat ${target.displayName} für ${count} Checkpoints in das Checkpoint Prison geschickt! Grund: ${reason}`, '773f3f', 20);
  logAdmin(p, 'CPJail', `${fullName(admin)} hat ${target.displayName} für ${count} Checkpoints in das Checkpoint Prison geschickt. Grund: ${reason}`, true, { targetAccount: target.accountId });
  return null;
}
