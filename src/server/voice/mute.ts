import { characterOf } from '../character/character';
import { command, joinFrom, tryInt } from '../chat/registry';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { adminLevel } from '../core/permissions';
import { players, type IvPlayer } from '../core/player';
import { can, defineRight } from '../core/rights';
import { allowSelfTarget } from '../core/self-target';
import { RateLimiter } from '../../shared/ratelimit';
import { fullName, resolveJailTarget } from '../admin/jail';
import { logAdmin } from '../admin/log';
import { canTarget, TARGET_DENIED } from '../admin/target';

/**
 * VOICE 14.12.2026 – Mikrofon stummschalten (Betreiberwunsch): Taste (Standard F1, unter Einstellungen →
 * Tastenbelegung → FiveM änderbar) und /mute schalten um.
 *
 * Serverseitig erzwungen: Der Server hält den Zustand und setzt den Mumble-Mute des Spielers (MumbleSetPlayerMuted –
 * der Mumble-Server nimmt dann keine Sprache mehr von ihm an: weder Nähe noch Funk noch Telefon). Ein Client kann das
 * nicht umgehen; ein selbst gesendetes Event ändert nur den Serverzustand, den der Server ohnehin kennt.
 * Stumm sind außerdem Tote und unsichtbare Admins (/spy) – alle Gründe zusammen ergeben den Mumble-Mute.
 * Der eigene Mute übersteht Reichweitenwechsel und wird beim Einloggen eines Charakters (Relog) zurückgesetzt.
 *
 * RIGHTS/Team-Mute (Welle 4, 14.12.2026, Betreiberwunsch): zusätzlicher Grund „team“ – /vmute, /vunmute, /vmutes (Recht
 * `voice.teammute`, Standard ab Rang 1, im /rechte-Panel einstellbar).
 * - Je ACCOUNT gespeichert (`voice_team_mute`, V085), nicht je Charakter: ein Charakterwechsel hebt ihn nicht auf; er gilt
 *   über Relog/Reconnect bis zum Ablauf. Ablaufzeit rechnet die DB (NOW()/DATE_ADD), Restzeit kommt beim Login aus der DB.
 * - F1 / /mute heben ihn nicht auf (eigener Mute und Team-Mute sind getrennte Gründe).
 * - Ende automatisch per Zeitgeber je stummgeschaltetem Spieler (kein Dauer-Tick), Aufhebung per /vunmute.
 * - Ziel darf nicht gleich- oder höherrangig sein (wie /kick, /warn: admin/target canTarget); aufheben darf nur, wer
 *   mindestens den Rang des Stummschaltenden hat.
 * - HUD: stats_voiceMuted(stumm, Team-Restsekunden) – das zweite Argument nur, solange ein Team-Mute aktiv ist.
 */
const log = createLogger('voice-mute');

export const TEAM_MUTE_RIGHT = defineRight({ key: 'voice.teammute', label: '/vmute, /vunmute, /vmutes – Spieler im Voice stummschalten (Team)', category: 'Voice', minRank: 1 });
/** längste Team-Stummschaltung: 7 Tage (setTimeout-Grenze ~24 Tage, längere Sperren sind Sache von /tban) */
export const TEAM_MUTE_MAX_MINUTES = 10_080;
export const TEAM_MUTE_REASON_MAX = 200;
/** /vmute, /vunmute: höchstens 6 je Minute und Admin (Bucket 6, 1 Token je 10 s) */
const teamMuteLimiter = new RateLimiter(6, 0.1);

const selfMuted = new Set<number>();
/** zuletzt an Mumble gemeldeter Zustand je Spieler (nur bei Änderung setzen) */
const lastMuted = new Map<number, boolean>();
const lastToggle = new Map<number, number>();
/** Mindestabstand zwischen zwei Umschaltungen (Tastenprellen, Spam) */
export const MUTE_TOGGLE_COOLDOWN_MS = 300;
let clock = (): number => Date.now();

export interface TeamMute {
  /** Zeile in voice_team_mute */
  id: number;
  /** Ende (Serveruhr, ms) */
  until: number;
  reason: string;
  adminRank: number;
}
/** aktive Team-Mutes der Online-Spieler (Spieler-ID → Eintrag) */
const teamMutes = new Map<number, TeamMute>();
const teamTimers = new Map<number, ReturnType<typeof setTimeout>>();

export const isSelfMuted = (p: IvPlayer): boolean => selfMuted.has(p.id);

/** Aktiver Team-Mute des Spielers (abgelaufene zählen nicht) */
export function teamMuteOf(p: IvPlayer): TeamMute | undefined {
  const m = teamMutes.get(p.id);
  return m && m.until > clock() ? m : undefined;
}
export const isTeamMuted = (p: IvPlayer): boolean => teamMuteOf(p) !== undefined;
/** verbleibende ganze Minuten (aufgerundet) */
export const teamMuteMinutesLeft = (m: TeamMute): number => Math.max(1, Math.ceil((m.until - clock()) / 60_000));

/** Soll der Spieler stumm sein? tot, /spy, selbst oder vom Team stummgeschaltet */
export function desiredMute(p: IvPlayer): boolean {
  return p.serverShared('dead') === true || p.serverShared('spy') === true || selfMuted.has(p.id) || isTeamMuted(p);
}

/**
 * Mumble-Mute angleichen. Gesetzt wird bei jeder Änderung; ein gewünschter Mute wird zusätzlich erneut gesetzt, falls
 * Mumble ihn verloren hat (z. B. nach einem Voice-Reconnect). Ein fremder Mute (pma /muteply) wird nicht aufgehoben,
 * solange sich an unseren Gründen nichts ändert.
 */
export function applyMute(p: IvPlayer): void {
  const muted = desiredMute(p);
  if (typeof MumbleSetPlayerMuted !== 'function') return;
  if (lastMuted.get(p.id) !== muted) {
    lastMuted.set(p.id, muted);
    MumbleSetPlayerMuted(p.id, muted);
    return;
  }
  if (muted && typeof MumbleIsPlayerMuted === 'function' && !MumbleIsPlayerMuted(p.id)) MumbleSetPlayerMuted(p.id, true);
}

function show(p: IvPlayer): void {
  const team = teamMuteOf(p);
  const on = selfMuted.has(p.id) || team !== undefined;
  p.setShared('voiceMuted', on);
  // Team-Mute: Restsekunden als zweites Argument (HUD zählt selbst herunter); ohne Team-Mute Payload wie bisher
  if (team) p.triggerEvent('stats_voiceMuted', on, Math.max(1, Math.ceil((team.until - clock()) / 1000)));
  else p.triggerEvent('stats_voiceMuted', on);
}

/** Eigenen Mute setzen (true/false) und sofort anwenden */
export function setSelfMuted(p: IvPlayer, on: boolean): void {
  if (on) selfMuted.add(p.id);
  else selfMuted.delete(p.id);
  show(p);
  applyMute(p);
}

/** Umschalten; liefert den neuen Zustand oder null (zu schnell hintereinander) */
export function toggleSelfMute(p: IvPlayer): boolean | null {
  const now = clock();
  const last = lastToggle.get(p.id);
  if (last !== undefined && now - last < MUTE_TOGGLE_COOLDOWN_MS) return null;
  lastToggle.set(p.id, now);
  const on = !selfMuted.has(p.id);
  setSelfMuted(p, on);
  return on;
}

/* ---------- Team-Mute ---------- */

function clearTeamTimer(p: IvPlayer): void {
  const t = teamTimers.get(p.id);
  if (t !== undefined) clearTimeout(t);
  teamTimers.delete(p.id);
}

/** Team-Mute für einen Online-Spieler anwenden (nach /vmute oder beim Login aus der DB) */
export function applyTeamMute(p: IvPlayer, m: TeamMute): void {
  clearTeamTimer(p);
  teamMutes.set(p.id, m);
  teamTimers.set(
    p.id,
    setTimeout(() => {
      teamTimers.delete(p.id);
      if (teamMutes.get(p.id)?.id !== m.id || players.find(p.id) !== p) return;
      endTeamMute(p);
      notify(p, 'green', 'Team', 'Deine Stummschaltung durch das Team ist abgelaufen – dein Mikrofon ist wieder frei.', 10);
    }, Math.max(0, m.until - clock())),
  );
  show(p);
  applyMute(p);
}

/** Team-Mute im Speicher beenden (Ablauf oder /vunmute) */
export function endTeamMute(p: IvPlayer): void {
  clearTeamTimer(p);
  teamMutes.delete(p.id);
  show(p);
  applyMute(p);
}

const ACTIVE = '`lifted_at` IS NULL AND `expires_at` > NOW()';

/** Aktiven Team-Mute eines Accounts aus der DB laden (Restzeit rechnet die DB → keine Zeitzonenfrage) */
async function activeTeamMute(accountId: number): Promise<(TeamMute & { remainingS: number }) | null> {
  const rows = await db().query<{ id: number; reason: string; admin_rank: number; remaining: number }>(
    `SELECT \`id\`, \`reason\`, \`admin_rank\`, TIMESTAMPDIFF(SECOND, NOW(), \`expires_at\`) AS \`remaining\` FROM \`voice_team_mute\` WHERE \`account_id\` = ? AND ${ACTIVE} ORDER BY \`expires_at\` DESC LIMIT 1`,
    [accountId],
  );
  const r = rows[0];
  const remainingS = Number(r?.remaining ?? 0);
  if (!r || !(remainingS > 0)) return null;
  return { id: Number(r.id), until: clock() + remainingS * 1000, reason: String(r.reason), adminRank: Number(r.admin_rank) || 0, remainingS };
}

/** Beim Login (Charakter geladen): aktiven Team-Mute des Accounts wiederherstellen */
export async function restoreTeamMute(p: IvPlayer): Promise<void> {
  if (p.accountId === null) return;
  try {
    const m = await activeTeamMute(p.accountId);
    if (!m || players.find(p.id) !== p) return;
    applyTeamMute(p, m);
    notify(p, 'red', 'Team', `Du bist noch ${teamMuteMinutesLeft(m)} Minuten vom Team stummgeschaltet. Grund: ${m.reason}`, 15);
  } catch (e) {
    log.error(`Team-Mute für Account ${p.accountId} konnte nicht geladen werden`, e);
  }
}

interface MuteTarget {
  accountId: number;
  displayName: string;
  online?: IvPlayer;
}

/** Ziel: Spieler-ID (online), Accountname (ein Wort) oder Vorname Nachname – online oder offline (wie /warn) */
async function resolveTarget(words: readonly string[]): Promise<MuteTarget | null> {
  const id = words.length === 1 ? tryInt(words[0]) : null;
  if (id !== null) {
    const p = players.find(id);
    if (!p || p.accountId === null) return null;
    const c = characterOf(p);
    return { accountId: p.accountId, displayName: c ? fullName(c) : p.accountName ?? `ID ${id}`, online: p };
  }
  const t = await resolveJailTarget(words.length === 1, words[0]!, words[1] ?? '');
  if (!t) return null;
  return { accountId: t.accountId, displayName: t.displayName, online: t.online?.player ?? players.byAccount(t.accountId) };
}

/**
 * /vmute-Argumente zerlegen: `<ID|Accountname> <Minuten> <Grund>` oder `<Vorname> <Nachname> <Minuten> <Grund>`.
 * Die Minutenangabe steht an Position 2 oder 3; der Grund ist der Rest (Pflicht).
 */
export function parseVmute(words: readonly string[]): { target: string[]; minutes: number; reason: string } | null {
  for (const at of [2, 3]) {
    const minutes = tryInt(words[at]);
    if (minutes === null) continue;
    const reason = joinFrom(words, at + 1).trim();
    if (!reason) return null;
    return { target: words.slice(1, at) as string[], minutes, reason };
  }
  return null;
}

function adminName(p: IvPlayer): string {
  const c = characterOf(p);
  return c ? fullName(c) : p.accountName ?? '';
}

const NO_RIGHTS = 'Du hast keine Berechtigung für diesen Befehl!';
const VMUTE_USAGE = 'Benutzung: /vmute [Spieler-ID | Accountname | Vorname Nachname] [Minuten] [Grund]';
const VUNMUTE_USAGE = 'Benutzung: /vunmute [Spieler-ID | Accountname | Vorname Nachname]';

export async function teamMuteCommand(p: IvPlayer, words: readonly string[]): Promise<void> {
  if (!can(p, TEAM_MUTE_RIGHT)) return notify(p, 'red', 'Fehler', NO_RIGHTS);
  const args = parseVmute(words);
  if (!args) return notify(p, 'red', 'Syntax', VMUTE_USAGE);
  if (args.minutes < 1 || args.minutes > TEAM_MUTE_MAX_MINUTES) return notify(p, 'red', 'Fehler', `Dauer 1–${TEAM_MUTE_MAX_MINUTES} Minuten!`);
  if (args.reason.length > TEAM_MUTE_REASON_MAX) return notify(p, 'red', 'Fehler', `Der Grund darf höchstens ${TEAM_MUTE_REASON_MAX} Zeichen lang sein!`);
  if (!teamMuteLimiter.take(`${p.id}:vmute`)) return notify(p, 'red', 'Fehler', 'Bitte warte kurz, bevor du weitere Spieler stummschaltest.');
  const t = await resolveTarget(args.target);
  if (!t) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
  if (t.accountId === p.accountId && !allowSelfTarget()) return notify(p, 'red', 'Fehler', 'Du kannst dich nicht selbst stummschalten!');
  if (!(await canTarget(p, t.accountId))) return notify(p, 'red', 'Fehler', TARGET_DENIED);
  const existing = await activeTeamMute(t.accountId);
  if (existing) return notify(p, 'red', 'Fehler', `${t.displayName} ist bereits ${teamMuteMinutesLeft(existing)} Minuten stummgeschaltet (erst /vunmute).`);
  const rank = adminLevel(p);
  const res = await db().execute(
    'INSERT INTO `voice_team_mute` (`account_id`, `admin_account`, `admin_rank`, `reason`, `minutes`, `expires_at`) VALUES (?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))',
    [t.accountId, p.accountId, rank, args.reason, args.minutes, args.minutes],
  );
  if (t.online) {
    applyTeamMute(t.online, { id: Number(res.insertId), until: clock() + args.minutes * 60_000, reason: args.reason, adminRank: rank });
    notify(t.online, 'red', 'Team', `Du wurdest vom Team für ${args.minutes} Minuten im Voice stummgeschaltet. Grund: ${args.reason}`, 20);
  }
  notify(p, 'green', 'Team', `${t.displayName} ist ${args.minutes} Minuten im Voice stummgeschaltet${t.online ? '' : ' (offline – gilt ab dem nächsten Login bis zum Ablauf)'}.`);
  logAdmin(p, 'Voice-Mute', `${adminName(p)} hat ${t.displayName} (Acc ${t.accountId}) für ${args.minutes} Minuten im Voice stummgeschaltet. Grund: ${args.reason}`, true, {
    targetAccount: t.accountId,
    after: { minutes: args.minutes, reason: args.reason },
  });
}

export async function teamUnmuteCommand(p: IvPlayer, words: readonly string[]): Promise<void> {
  if (!can(p, TEAM_MUTE_RIGHT)) return notify(p, 'red', 'Fehler', NO_RIGHTS);
  const target = words.slice(1).filter(Boolean);
  if (target.length < 1 || target.length > 2) return notify(p, 'red', 'Syntax', VUNMUTE_USAGE);
  if (!teamMuteLimiter.take(`${p.id}:vmute`)) return notify(p, 'red', 'Fehler', 'Bitte warte kurz.');
  const t = await resolveTarget(target);
  if (!t) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
  const m = await activeTeamMute(t.accountId);
  if (!m) return notify(p, 'red', 'Fehler', `${t.displayName} ist nicht vom Team stummgeschaltet.`);
  const rank = adminLevel(p);
  if (rank < 8 && rank < m.adminRank) return notify(p, 'red', 'Fehler', 'Diese Stummschaltung kann nur ein gleich- oder höherrangiges Teammitglied aufheben!');
  await db().execute(`UPDATE \`voice_team_mute\` SET \`lifted_at\` = NOW(), \`lifted_by\` = ? WHERE \`account_id\` = ? AND ${ACTIVE}`, [p.accountId, t.accountId]);
  if (t.online) {
    endTeamMute(t.online);
    notify(t.online, 'green', 'Team', 'Deine Stummschaltung durch das Team wurde aufgehoben.', 10);
  }
  notify(p, 'green', 'Team', `Stummschaltung von ${t.displayName} aufgehoben.`);
  logAdmin(p, 'Voice-Mute', `${adminName(p)} hat die Voice-Stummschaltung von ${t.displayName} (Acc ${t.accountId}) aufgehoben (Grund war: ${m.reason}).`, true, {
    targetAccount: t.accountId,
    before: { remainingMinutes: Math.ceil(m.remainingS / 60), reason: m.reason },
  });
}

export async function teamMuteListCommand(p: IvPlayer): Promise<void> {
  if (!can(p, TEAM_MUTE_RIGHT)) return notify(p, 'red', 'Fehler', NO_RIGHTS);
  const rows = await db().query<{ username: string | null; reason: string; admin: string | null; remaining: number }>(
    'SELECT a.`username`, m.`reason`, adm.`username` AS `admin`, TIMESTAMPDIFF(SECOND, NOW(), m.`expires_at`) AS `remaining` FROM `voice_team_mute` m ' +
      'LEFT JOIN `account` a ON a.`id` = m.`account_id` LEFT JOIN `account` adm ON adm.`id` = m.`admin_account` ' +
      'WHERE m.`lifted_at` IS NULL AND m.`expires_at` > NOW() ORDER BY m.`expires_at` LIMIT 20',
  );
  if (rows.length === 0) return notify(p, 'green', 'Team-Mutes', 'Keine aktiven Voice-Stummschaltungen.');
  notify(p, 'yellow', 'Team-Mutes', `${rows.length} aktiv${rows.length === 20 ? ' (die ersten 20)' : ''}:`, 15);
  for (const r of rows) {
    const min = Math.max(1, Math.ceil(Number(r.remaining) / 60));
    notify(p, 'red', `${r.username ?? '?'} · noch ${min} min`, `von ${r.admin ?? '?'}: ${r.reason}`, 15);
  }
}

export function registerVoiceMute(): void {
  const toggle = (p: IvPlayer): void => {
    if (!characterOf(p)) return;
    // Team-Mute kann nicht per Taste / /mute aufgehoben werden
    const team = teamMuteOf(p);
    if (team) return notify(p, 'red', 'Mikrofon', `Du bist vom Team stummgeschaltet (noch ${teamMuteMinutesLeft(team)} min). Grund: ${team.reason}`, 5);
    const on = toggleSelfMute(p);
    if (on === null) return;
    notify(p, on ? 'red' : 'green', 'Mikrofon', on ? 'Du bist stummgeschaltet.' : 'Dein Mikrofon ist wieder an.', 3);
  };
  onClient('voice_toggleMute', [], toggle);
  command('/mute', ({ p }) => toggle(p), { group: 'Allgemein', desc: 'eigenes Mikrofon stumm/an (Nähe, Funk und Telefon)' });
  command('/vmute', ({ p, words }) => teamMuteCommand(p, words), {
    group: 'Team',
    usage: '/vmute <Spieler-ID|Name> <Minuten> <Grund>',
    desc: 'Spieler im Voice stummschalten (bleibt bis zum Ablauf, auch nach Relog)',
    right: TEAM_MUTE_RIGHT,
  });
  command('/vunmute', ({ p, words }) => teamUnmuteCommand(p, words), {
    group: 'Team',
    usage: '/vunmute <Spieler-ID|Name>',
    desc: 'Voice-Stummschaltung durch das Team aufheben',
    right: TEAM_MUTE_RIGHT,
  });
  command('/vmutes', ({ p }) => teamMuteListCommand(p), { group: 'Team', usage: '/vmutes', desc: 'aktive Voice-Stummschaltungen anzeigen', right: TEAM_MUTE_RIGHT });
  // Relog: neuer Charakter startet nicht selbst-stumm; ein Team-Mute des Accounts gilt weiter (aus der DB)
  // Team-Mute im Speicher bleibt beim Charakterwechsel bestehen (gleicher Account) – kein kurzes Entstummen bis zur DB-Antwort.
  hooks.characterLoaded.add('voiceMute', (p) => {
    selfMuted.delete(p.id);
    show(p);
    applyMute(p);
    // DB-Abfrage nicht abwarten (hält die übrigen characterLoaded-Hooks nicht auf); Fehler fängt restoreTeamMute selbst
    void restoreTeamMute(p);
  });
  hooks.playerLeaving.add('voiceMute', (p) => {
    selfMuted.delete(p.id);
    lastMuted.delete(p.id);
    lastToggle.delete(p.id);
    clearTeamTimer(p);
    teamMutes.delete(p.id);
    teamMuteLimiter.clear(`${p.id}:`);
  });
}

/** Für Tests */
export function resetVoiceMute(): void {
  selfMuted.clear();
  lastMuted.clear();
  lastToggle.clear();
  for (const t of teamTimers.values()) clearTimeout(t);
  teamTimers.clear();
  teamMutes.clear();
}
/** Für Tests */
export function setMuteClock(fn?: () => number): void {
  clock = fn ?? (() => Date.now());
}
