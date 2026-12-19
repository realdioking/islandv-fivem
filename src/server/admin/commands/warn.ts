import { allowSelfTarget } from '../../core/self-target';
import { characterOf } from '../../character/character';
import { command, joinFrom, tryInt } from '../../chat/registry';
import { db } from '../../core/db';
import { announceAll, notify } from '../../core/notify';
import type { IvPlayer } from '../../core/player';
import { can, defineRight } from '../../core/rights';
import { defineSetting } from '../../core/server-settings';
import { formatGermanDateTime, toDbDateTime } from '../../../shared/datetime';
import { fullName, resolveJailTarget, takeJailTarget, type JailTarget } from '../jail';
import { logAdmin } from '../log';
import { teamRecipients } from './shared';
import { canTarget, TARGET_DENIED } from '../target';
import { actorLabel, logActor, type AdminActor } from '../actor';

/**
 * Phase 1c – Verwarnungen und Zeitbann (Betreiberwunsch 12.12.2026).
 * Bestand: `account.warns` wurde nie benutzt, `account.timeban` beim Verbinden geprüft (auth/accounts.ts
 * evaluateBan), aber von keinem Befehl gesetzt. Jetzt:
 * - /warn Vorname Nachname Grund (Rang 3+) – Verwarnung mit Grund, Spieler wird informiert; `account.warns` = Anzahl aktiver
 * - /warns Vorname Nachname | Accountname (Rang 3+) – Verwarnungen anzeigen
 * - /unwarn ID (Rang 4+) – Verwarnung zurücknehmen (bleibt mit Vermerk gespeichert)
 * - /tban Vorname Nachname Stunden Grund (Rang 4+, 1–8760 h) – Zeitbann; Ablauf prüft der Login wie bisher
 * Keine automatische Strafe ab einer Warn-Anzahl (Betreiberentscheidung: keine Auto-Banns); das Team wird ab 3 aktiven
 * Verwarnungen nur informiert.
 */
const R = {
  warn: defineRight({ key: 'moderation.warn', label: '/warn – Spieler verwarnen', category: 'Moderation', minRank: 3 }),
  warns: defineRight({ key: 'moderation.warns', label: '/warns – Verwarnungen ansehen', category: 'Moderation', minRank: 3 }),
  unwarn: defineRight({ key: 'moderation.unwarn', label: '/unwarn – Verwarnung zurücknehmen', category: 'Moderation', minRank: 4 }),
  tban: defineRight({ key: 'moderation.tban', label: '/tban – Zeitbann (Stunden)', category: 'Moderation', minRank: 4 }),
};
export const WARN_RIGHTS = R;
export const WARN_TEAM_NOTICE = 3;
/** 13.12.2026: ab wie vielen aktiven Verwarnungen das Team informiert wird – live über /settings */
const S_WARN_TEAM_NOTICE = defineSetting({ key: 'moderation.warnTeamNotice', label: 'Team informieren ab aktiven Verwarnungen', category: 'Moderation', type: 'int', default: WARN_TEAM_NOTICE, min: 1, max: 100, hint: 'keine automatische Strafe' });
export const MAX_TBAN_HOURS = 8760;
const NO_RIGHTS = 'Du hast keine Berechtigung für diesen Befehl!';

function adminName(p: IvPlayer): string {
  const c = characterOf(p);
  return c ? fullName(c) : p.accountName ?? '';
}

async function syncWarnCount(accountId: number): Promise<number> {
  const rows = await db().query<{ n: number }>('SELECT COUNT(*) AS `n` FROM `account_warn` WHERE `account_id` = ? AND `revoked_at` IS NULL', [accountId]);
  const n = Number(rows[0]?.n ?? 0);
  await db().execute('UPDATE `account` SET `warns` = ? WHERE `id` = ?', [n, accountId]);
  return n;
}

/** Verwarnen (Rechte prüft der Aufrufer) – /warn und Support-Laptop */
export async function warnAction(p: IvPlayer, t: JailTarget, reason: string): Promise<void> {
  const r = await warnAs({ accountId: p.accountId ?? 0, name: p.accountName ?? '', adminLevel: 0, subject: { rankId: 0, roles: [] }, player: p }, t, reason);
  notify(p, r.ok ? 'green' : 'red', r.ok ? 'Verwarnung' : 'Fehler', r.text);
}

/**
 * ACPEDIT 18.12.2026: Kern von /warn für ingame und Web-ACP (Rechte prüft der Aufrufer).
 * Ingame wird der Zielschutz wie bisher über den Spieler bestimmt, im ACP über den Account-Rang.
 */
export async function warnAs(a: AdminActor, t: Pick<JailTarget, 'accountId' | 'displayName' | 'online'>, reason: string): Promise<{ ok: boolean; text: string }> {
  reason = reason.trim();
  if (!reason) return { ok: false, text: 'Bitte einen Grund angeben.' };
  if (t.accountId === a.accountId && !allowSelfTarget()) return { ok: false, text: 'Du kannst dich nicht selbst verwarnen!' };
  if (!(await canTarget(a.player ?? a, t.accountId))) return { ok: false, text: TARGET_DENIED };
  await db().execute('INSERT INTO `account_warn` (`account_id`, `admin_account`, `reason`) VALUES (?, ?, ?)', [t.accountId, a.accountId, reason.slice(0, 512)]);
  const count = await syncWarnCount(t.accountId);
  if (t.online) notify(t.online.player, 'red', 'Verwarnung', `Du wurdest verwarnt (${count}. aktive Verwarnung). Grund: ${reason}`, 20);
  const by = a.player ? adminName(a.player) : actorLabel(a);
  logActor(a, 'Verwarnung', `${by} hat ${t.displayName} (Acc ${t.accountId}) verwarnt: ${reason}`, true, { targetAccount: t.accountId, before: count - 1, after: count });
  if (count >= S_WARN_TEAM_NOTICE.get()) {
    for (const r of teamRecipients(3)) if (r.player !== a.player) notify(r.player, 'yellow', 'Verwarnung', `${t.displayName} hat jetzt ${count} aktive Verwarnungen.`, 15);
  }
  return { ok: true, text: `${t.displayName} wurde verwarnt (${count} aktiv).` };
}

export interface WarnEntry {
  id: number;
  reason: string;
  created: string;
  revoked: boolean;
  admin: string;
}
/** Letzte Verwarnungen eines Accounts (neueste zuerst) */
export async function listWarns(accountId: number, limit = 10): Promise<WarnEntry[]> {
  const rows = await db().query<{ id: number; reason: string; created_at: Date | string; revoked_at: Date | string | null; admin: string | null }>(
    'SELECT w.`id`, w.`reason`, w.`created_at`, w.`revoked_at`, a.`username` AS `admin` FROM `account_warn` w LEFT JOIN `account` a ON a.`id` = w.`admin_account` WHERE w.`account_id` = ? ORDER BY w.`id` DESC LIMIT ?',
    [accountId, limit],
  );
  return rows.map((r) => ({ id: Number(r.id), reason: String(r.reason), created: formatGermanDateTime(new Date(r.created_at)), revoked: Boolean(r.revoked_at), admin: r.admin ?? '?' }));
}

/**
 * Zeitbann setzen (gemeinsam für /tban und das Admin-Panel, 12.12.2026). Rechte prüft der Aufrufer bzw. hier erneut.
 * Liefert Fehlertext oder null.
 */
export async function tbanAction(p: IvPlayer, t: JailTarget, hours: number, reason: string): Promise<string | null> {
  if (!can(p, R.tban)) return NO_RIGHTS;
  const err = await tbanAs({ accountId: p.accountId ?? 0, name: p.accountName ?? '', adminLevel: 0, subject: { rankId: 0, roles: [] }, player: p }, t, hours, reason);
  return err;
}

/** ACPEDIT 18.12.2026: Kern von /tban für ingame und Web-ACP (Recht prüft der Aufrufer) */
export async function tbanAs(a: AdminActor, t: Pick<JailTarget, 'accountId' | 'displayName' | 'online'>, hours: number, reason: string): Promise<string | null> {
  if (!Number.isInteger(hours) || hours < 1 || hours > MAX_TBAN_HOURS) return `Dauer 1–${MAX_TBAN_HOURS} Stunden!`;
  if (!reason) return 'Bitte einen Grund angeben';
  if (t.accountId === a.accountId) return 'Du kannst dich nicht selbst bannen!';
  if (!(await canTarget(a.player ?? a, t.accountId))) return TARGET_DENIED;
  const by = a.player ? adminName(a.player) : actorLabel(a);
  const until = new Date(Date.now() + hours * 3_600_000);
  await db().execute('UPDATE `account` SET `timeban` = ? WHERE `id` = ?', [toDbDateTime(until), t.accountId]);
  const untilText = formatGermanDateTime(until);
  if (a.player) notify(a.player, 'red', 'Zeitbann', `${t.displayName} ist bis ${untilText} gebannt.`);
  logActor(a, 'Zeitbann', `${by} hat ${t.displayName} (Acc ${t.accountId}) für ${hours} h gebannt (bis ${untilText}): ${reason}`, true, { targetAccount: t.accountId, after: untilText });
  if (t.online) {
    const target = t.online.player;
    target.dimension = 100;
    notify(target, 'red', 'Bann', `Du wurdest bis ${untilText} gebannt. Grund: ${reason}`, 10);
    setTimeout(() => target.kick(`Du hast noch einen Bann! Ablauf: ${untilText}`), 10_000);
  }
  // Ansage wie /ban
  announceAll('Administration', `Der Spieler ${t.displayName} wurde von ${by} für ${hours} Stunden vom Server gebannt! Grund: ${reason}`, '773f3f', 20);
  return null;
}

/** ADMPANEL 19.12.2026: gemeinsam für /unwarn und das Adminpanel im Support-Laptop (Recht prüft der Aufrufer) */
export async function unwarnAction(p: IvPlayer, id: number, accountId?: number): Promise<string | null> {
  const rows = await db().query<{ account_id: number; reason: string }>('SELECT `account_id`, `reason` FROM `account_warn` WHERE `id` = ? AND `revoked_at` IS NULL', [id]);
  const w = rows[0];
  if (!w || (accountId !== undefined && Number(w.account_id) !== accountId)) return 'Keine aktive Verwarnung mit dieser ID!';
  await db().execute('UPDATE `account_warn` SET `revoked_at` = NOW(), `revoked_by` = ? WHERE `id` = ?', [p.accountId, id]);
  const count = await syncWarnCount(Number(w.account_id));
  notify(p, 'green', 'Verwarnung', `Verwarnung #${id} zurückgenommen (${count} aktiv).`);
  logAdmin(p, 'Verwarnung zurückgenommen', `${adminName(p)} hat Verwarnung #${id} (Acc ${w.account_id}, „${w.reason}“) zurückgenommen.`, true, { targetAccount: Number(w.account_id), before: count + 1, after: count });
  return null;
}

export function registerWarnCommands(): void {
  command('/warn', async ({ p, words }) => {
    if (!can(p, R.warn)) return notify(p, 'red', 'Fehler', NO_RIGHTS);
    const usage = 'Benutzung: /warn [Vorname Nachname|Accountname] [Grund]';
    if (words.length < 3) return notify(p, 'red', 'Syntax', usage);
    // PLAYERARG 16.12.2026: Name oder Accountname (vorher nur Name)
    const { target: t, used } = await takeJailTarget(words);
    if (!t) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
    const reason = joinFrom(words, 1 + used).trim();
    if (!reason) return notify(p, 'red', 'Syntax', usage);
    await warnAction(p, t, reason);
  });

  command('/warns', async ({ p, words }) => {
    if (!can(p, R.warns)) return notify(p, 'red', 'Fehler', NO_RIGHTS);
    if (words.length < 2) return notify(p, 'red', 'Syntax', 'Benutzung: /warns [Vorname] [Nachname] ODER /warns [Accountname]');
    const t = await resolveJailTarget(words.length === 2, words[1]!, words[2] ?? '');
    if (!t) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
    const rows = await listWarns(t.accountId);
    if (rows.length === 0) return notify(p, 'green', 'Verwarnungen', `${t.displayName} hat keine Verwarnungen.`);
    const active = rows.filter((r) => !r.revoked).length;
    notify(p, 'yellow', 'Verwarnungen', `${t.displayName}: ${active} aktiv (letzte ${rows.length} unten)`, 15);
    for (const r of rows) {
      notify(p, r.revoked ? 'white' : 'red', `#${r.id}${r.revoked ? ' (zurückgenommen)' : ''}`, `${r.created} von ${r.admin}: ${r.reason}`, 15);
    }
  });

  command('/unwarn', async ({ p, words }) => {
    if (!can(p, R.unwarn)) return notify(p, 'red', 'Fehler', NO_RIGHTS);
    const id = tryInt(words[1]);
    if (id === null) return notify(p, 'red', 'Syntax', 'Benutzung: /unwarn [ID] (siehe /warns)');
    const error = await unwarnAction(p, id);
    if (error) notify(p, 'red', 'Fehler', error);
  });

  command('/tban', async ({ p, words }) => {
    if (!can(p, R.tban)) return notify(p, 'red', 'Fehler', NO_RIGHTS);
    const usage = 'Benutzung: /tban [Vorname Nachname|Accountname] [Stunden] [Grund]';
    if (words.length < 4) return notify(p, 'red', 'Syntax', usage);
    // PLAYERARG 16.12.2026: Name oder Accountname (vorher nur Name)
    const { target: t, used } = await takeJailTarget(words);
    if (!t) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
    const hours = tryInt(words[1 + used]);
    const reason = joinFrom(words, 2 + used).trim();
    if (hours === null || !reason) return notify(p, 'red', 'Syntax', usage);
    if (hours < 1 || hours > MAX_TBAN_HOURS) return notify(p, 'red', 'Fehler', `Dauer 1–${MAX_TBAN_HOURS} Stunden!`);
    const err = await tbanAction(p, t, hours, reason);
    if (err) notify(p, 'red', 'Fehler', err);
  });
}
