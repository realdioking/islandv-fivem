import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { allowSelfTarget } from '../core/self-target';
import { defineSetting } from '../core/server-settings';
import { endCivilduty, endDutyStatus } from './core';
import { LEADER_RANK } from './member-rights';
import { rankName } from '../interaction/documents';
import { insertMail } from '../records/index';
import { Fraction, PUBLIC_SERVICE_FRACTIONS } from '../../shared/fractions';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import { formatSuspensionDate, isSuspended, isUnlimitedSuspension, suspensionPhrase, unlimitedSuspensionDate } from '../../shared/suspension';

/**
 * Suspendierung von Beamten durch das FIB (Betreiberwunsch 13.12.2026): „FIB Agents sollen ab R10+ andere Beamte über
 * Verwaltung suspendieren können … wenn suspendiert wird, wird man außer Dienst gesetzt und kann solange nicht in den
 * Dienst.“
 *
 * Bestand (LaptopFIBEvent.laptop_fib_setSuspend): FIB ab Rang 10 setzt `characters.suspend` (Enddatum) für Mitglieder
 * der Staatsfraktionen über den Verwalten-Tab der jeweiligen Fraktions-App; Dienst/Spezialdienst prüfen das Datum.
 * Dieses Modul ist der gemeinsame Kern für beide Wege (alter Verwalten-Tab und neuer Abschnitt „Suspendierungen“ in der
 * FIB-Verwaltung, laptop/fib-suspension.ts) und für /unsuspend:
 *
 * - Berechtigt: FIB ab Mindestrang (Einstellung `fib.suspendMinRank`, Standard 10 wie im Bestand), selbst nicht
 *   suspendiert (ein suspendierter Leiter könnte sonst sich über einen Kollegen „freikaufen“ oder weiter sanktionieren).
 * - Ziele („andere Beamte“): Mitglieder des öffentlichen Dienstes (SAMD, SAPD, FIB, DMV, DOJ, Army = die Apps, die den
 *   Suspendieren-Knopf im Bestand anbieten; Weazel News ist keine Behörde). FIB-Mitglieder nur mit niedrigerem Rang als
 *   der Handelnde (Bestand) – die FIB-Leitung kann sich also nicht gegenseitig nach oben suspendieren. Nie man selbst
 *   (Ausnahme: Testserver-Selbstziel, core/self-target.ts allowSelfTarget).
 *   Admins sind im Bestand nicht geschützt und bleiben es nicht (Admins im Admindienst sind ohnehin nicht im Dienst).
 * - Wirkung: sofort außer Dienst über endDutyStatus (Dienstwaffen-Satz sichern/wechseln wie beim Abmelden, Leitstelle,
 *   Megafon – Fehlerrunde 12.12.2026 „Dienstwaffen bei Suspendierung“), Spezialdienst und Zivildienst (Undercover) enden
 *   ebenfalls. Offline: Dienst-Flags in der DB auf 0. Dienstantritt ist gesperrt über alle Wege (Dienstpunkt,
 *   Spezialdienst, Zivildienst-Punkt, /dienst, /specialdienst, /sf), siehe shared/suspension.ts.
 * - Dauer: Enddatum oder unbefristet (bis zur Aufhebung, Sentinel 9999-12-31, shared/suspension.ts).
 * - Grund: Pflicht im neuen Abschnitt; der alte Verwalten-Tab der anderen Apps hat kein Grundfeld (dort optional).
 * - Protokoll: `log_suspension` (V060, Aufbewahrung wie Sanktionen 90 Tage), Grund/Aussteller zusätzlich am Charakter
 *   (`suspend_reason`, `suspend_by_id`, `suspend_by_name`, `suspend_at`) für die Liste der Suspendierten.
 * - Benachrichtigung: Betroffener (online sofort, offline beim nächsten Login), Leitung (ab Rang 10) seiner Fraktion.
 */
const log = createLogger('suspension');

export const S_SUSPEND_MIN_RANK = defineSetting({
  key: 'fib.suspendMinRank',
  label: 'FIB: Mindestrang zum Suspendieren von Beamten',
  category: 'Laptop',
  hint: 'Bestand 10 (FIB-Leitung). Gilt für die FIB-Verwaltung und den Suspendieren-Knopf in den anderen Staats-Apps.',
  type: 'int',
  default: 10,
  min: 1,
  max: 12,
});

/** Höchstdauer einer befristeten Suspendierung in Stunden (365 Tage); länger = unbefristet wählen */
export const MAX_SUSPEND_HOURS = 24 * 365;
export const REASON_MIN = 3;
export const REASON_MAX = 255;
const NAME_MAX = 64;
const SUSPENDABLE = new Set(PUBLIC_SERVICE_FRACTIONS);

export const FRACTION_LABEL: Readonly<Record<number, string>> = { 1: 'SAMD', 2: 'SAPD', 3: 'FIB', 4: 'DMV', 6: 'DOJ', 7: 'Army' };
export const fractionLabel = (id: number): string => FRACTION_LABEL[id] ?? (id > 0 ? `Fraktion ${id}` : 'keine Fraktion');

export const MSG = {
  denied: 'Du bist dazu nicht berechtigt!',
  selfSuspended: 'Du bist selbst suspendiert und kannst keine Suspendierungen verwalten!',
  self: 'Du kannst dich nicht selbst suspendieren!',
  rank: 'Du kannst keine Person mit gleichem oder höherem Rang suspendieren!',
  notFound: 'Spieler nicht gefunden!',
  notOfficer: 'Nur Beamte des öffentlichen Dienstes (SAMD, SAPD, FIB, DMV, DOJ, Army) können suspendiert werden!',
  reason: `Bitte einen Grund angeben (${REASON_MIN}–${REASON_MAX} Zeichen)!`,
  duration: `Ungültige Dauer (1–${MAX_SUSPEND_HOURS} Stunden oder unbefristet)!`,
  notSuspended: 'Diese Person ist nicht suspendiert.',
} as const;

export type SuspensionSource = 'fib' | 'app' | 'admin';

/** Handelnder (Beamter oder Admin) für Protokoll und Meldungen */
export interface SuspensionActor {
  characterId: number;
  accountId: number;
  name: string;
}

/** Ziel – online (Charakter im Speicher, maßgeblich) oder aus der DB */
export interface SuspensionTarget {
  characterId: number;
  name: string;
  fractionId: number;
  fracRank: number;
  suspend: Date | null;
  online: Character | null;
}

const fullName = (c: { firstname: string; lastname: string }) => `${c.firstname} ${c.lastname}`;
const num = (v: unknown) => (v === null || v === undefined || Number.isNaN(Number(v)) ? 0 : Number(v));
export const onlineByCharacterId = (id: number): Character | undefined => [...characters.values()].find((c) => c.characterId === id);
export const actorOf = (c: Character): SuspensionActor => ({ characterId: c.characterId, accountId: c.accountId, name: fullName(c) });

/** FIB ab Mindestrang (ohne Prüfung der eigenen Suspendierung) – z. B. zum Ansehen */
export const isSuspendRank = (c: Pick<Character, 'fractionId' | 'fracRank'>): boolean => c.fractionId === Fraction.FIB && c.fracRank >= S_SUSPEND_MIN_RANK.get();

/**
 * Darf Suspendierungen setzen/aufheben (FIB, Mindestrang, selbst nicht suspendiert) – sonst Fehlertext.
 * `selfOnTestServer`: Ziel ist man selbst und der Testserver-Selbstziel-Schalter (core/self-target.ts) ist an –
 * dann darf ein selbst Suspendierter seine eigene Suspendierung bearbeiten (sonst sperrte er sich beim Testen aus).
 */
export function suspendRightError(c: Pick<Character, 'fractionId' | 'fracRank' | 'suspend'>, selfOnTestServer = false): string | null {
  if (!isSuspendRank(c)) return MSG.denied;
  if (isSuspended(c) && !selfOnTestServer) return MSG.selfSuspended;
  return null;
}
export const canSuspendOfficers = (c: Pick<Character, 'fractionId' | 'fracRank' | 'suspend'>): boolean => suspendRightError(c) === null;
/** Ziel ist man selbst und Selbst-Ziel ist erlaubt (nur Testserver) */
export const isAllowedSelfSuspension = (actor: Pick<Character, 'characterId'>, characterId: number): boolean => actor.characterId === characterId && allowSelfTarget();

export async function loadSuspensionTarget(characterId: number): Promise<SuspensionTarget | null> {
  const t = onlineByCharacterId(characterId);
  if (t) return { characterId, name: fullName(t), fractionId: t.fractionId, fracRank: t.fracRank, suspend: t.suspend, online: t };
  const [r] = await db().query('SELECT `firstname`, `lastname`, `fractionID`, `fracRank`, `suspend` FROM `characters` WHERE `id` = ? LIMIT 1', [characterId]);
  if (!r) return null;
  return {
    characterId,
    name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim(),
    fractionId: num(r.fractionID),
    fracRank: num(r.fracRank),
    suspend: parseDbDate(r.suspend),
    online: null,
  };
}

/**
 * Zielprüfung. Aufheben ist auch für ehemalige Beamte erlaubt (Suspendierung bleibt am Charakter, z. B. nach Kündigung),
 * der Rangschutz innerhalb des FIB gilt in beide Richtungen.
 */
export function targetError(actor: Pick<Character, 'characterId' | 'fracRank'>, t: SuspensionTarget, lifting: boolean): string | null {
  const self = t.characterId === actor.characterId;
  if (self && !allowSelfTarget()) return MSG.self;
  if (!lifting && !SUSPENDABLE.has(t.fractionId)) return MSG.notOfficer;
  if (self) return null; // Testserver: eigener Rang ist nie „höher“
  if (t.fractionId === Fraction.FIB && t.fracRank >= actor.fracRank) return MSG.rank;
  return null;
}

/** Bereinigter Grund oder null, wenn ungültig. `required = false`: leer erlaubt (→ '') */
export function cleanReason(raw: string, required: boolean): string | null {
  const s = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (s === '') return required ? null : '';
  if (s.length < REASON_MIN || s.length > REASON_MAX) return null;
  return s;
}

/** Ende aus Stunden: 0 = unbefristet, sonst 1–MAX_SUSPEND_HOURS; ungültig → null */
export function untilFromHours(hours: number, now: number = Date.now()): Date | null {
  if (!Number.isInteger(hours) || hours < 0 || hours > MAX_SUSPEND_HOURS) return null;
  return hours === 0 ? unlimitedSuspensionDate() : new Date(now + hours * 3_600_000);
}

function writeLog(action: 'suspend' | 'lift', t: SuspensionTarget, until: Date | null, reason: string, actor: SuspensionActor, source: SuspensionSource): void {
  db()
    .execute(
      'INSERT INTO `log_suspension` (`action`, `target_character_id`, `target_name`, `target_fraction_id`, `target_rank`, `until_at`, `unlimited`, `reason`, `actor_character_id`, `actor_account_id`, `actor_name`, `source`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        action,
        t.characterId,
        t.name.slice(0, NAME_MAX),
        t.fractionId,
        t.fracRank,
        until ? toDbDateTime(until) : null,
        until && isUnlimitedSuspension(until) ? 1 : 0,
        reason.slice(0, REASON_MAX),
        actor.characterId,
        actor.accountId,
        actor.name.slice(0, NAME_MAX),
        source,
      ],
    )
    .catch((e) => log.error('Eintrag ins Suspendierungsprotokoll fehlgeschlagen', e));
}

/** Leitung (ab Rang 10) der Fraktion des Ziels informieren – ohne Handelnden und Ziel */
function notifyLeadership(t: SuspensionTarget, actor: SuspensionActor, text: string): void {
  if (t.fractionId <= 0) return;
  for (const o of characters.values()) {
    if (o.fractionId !== t.fractionId || o.fracRank < LEADER_RANK) continue;
    if (o.characterId === actor.characterId || o.characterId === t.characterId) continue;
    notify(o.player, 'orange', 'Suspendierung', text);
  }
}

const targetLabel = (t: SuspensionTarget) => (t.fractionId > 0 && FRACTION_LABEL[t.fractionId] ? `${rankName(t.fractionId, t.fracRank)} ${t.name} (${fractionLabel(t.fractionId)})` : t.name);

/* ------------------------------------------------------------------ */
/*  E-Mails (Betreiberwunsch 13.12.2026)                                */
/* ------------------------------------------------------------------ */

/** Die Laptop-/Handy-E-Mail-App zeigt den Text als HTML (v-html) – Eingaben (Grund, Namen) deshalb maskieren */
export const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

const MAIL_SENDER_FIB = 'Federal Investigation Bureau';
const MAIL_SENDER_TEAM = 'IslandV-Verwaltung';

/**
 * Empfänger der Leitungs-Mail: Mitglieder der Zielfraktion ab Rang 10, online (Speicher maßgeblich) und offline (DB).
 * Ohne Betroffenen (bekommt eine eigene Mail) und ohne Handelnden (hat die Bestätigung im Laptop).
 */
export async function leadershipRecipients(t: SuspensionTarget, actor: SuspensionActor): Promise<{ characterId: number; name: string }[]> {
  if (t.fractionId <= 0) return [];
  const out = new Map<number, string>();
  const rows = await db().query('SELECT `id`, `firstname`, `lastname` FROM `characters` WHERE `fractionID` = ? AND `fracRank` >= ?', [t.fractionId, LEADER_RANK]);
  for (const r of rows) {
    const id = num(r.id);
    const o = onlineByCharacterId(id);
    if (o && (o.fractionId !== t.fractionId || o.fracRank < LEADER_RANK)) continue; // online gilt der Speicher
    out.set(id, `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim());
  }
  for (const o of characters.values()) if (o.fractionId === t.fractionId && o.fracRank >= LEADER_RANK) out.set(o.characterId, fullName(o));
  out.delete(t.characterId);
  out.delete(actor.characterId);
  return [...out].map(([characterId, name]) => ({ characterId, name }));
}

/**
 * Mail an den Betroffenen und an die Leitung seiner Fraktion: Grund, Dauer/Ende, Aussteller, Zeitpunkt.
 * Gespeichert in character_emails (records/index.ts insertMail) – offline Empfänger lesen sie beim nächsten Öffnen.
 * Fehler werden nur geloggt: Die Suspendierung selbst ist bereits wirksam.
 */
export async function sendSuspensionMails(kind: 'suspend' | 'lift', t: SuspensionTarget, until: Date | null, reason: string, actor: SuspensionActor, source: SuspensionSource, now: Date = new Date()): Promise<void> {
  try {
    const sender = source === 'admin' ? MAIL_SENDER_TEAM : MAIL_SENDER_FIB;
    const by = escapeHtml(source === 'admin' ? `Team (${actor.name})` : actor.name);
    const name = escapeHtml(t.name);
    const fraction = escapeHtml(fractionLabel(t.fractionId));
    const when = formatSuspensionDate(now);
    const duration = until ? (isUnlimitedSuspension(until) ? 'unbefristet (bis zur Aufhebung)' : `bis ${formatSuspensionDate(until)} Uhr`) : '';
    const reasonLine = `<p><strong>Grund:</strong> ${reason ? escapeHtml(reason) : 'ohne Angabe'}</p>`;
    const facts =
      kind === 'suspend'
        ? `<p><strong>Dauer:</strong> ${duration}</p>${reasonLine}<p><strong>Suspendiert durch:</strong> ${by}</p><p><strong>Zeitpunkt:</strong> ${when} Uhr</p>`
        : `${t.suspend ? `<p><strong>Bisher suspendiert:</strong> ${isUnlimitedSuspension(t.suspend) ? 'unbefristet' : `bis ${formatSuspensionDate(t.suspend)} Uhr`}</p>` : ''}${reasonLine}<p><strong>Aufgehoben durch:</strong> ${by}</p><p><strong>Zeitpunkt:</strong> ${when} Uhr</p>`;
    const closing = `<p>Mit freundlichen Grüßen<br>${sender}</p>`;

    const ownSubject = kind === 'suspend' ? 'Suspendierung vom Dienst' : 'Aufhebung Ihrer Suspendierung';
    const ownIntro =
      kind === 'suspend'
        ? `<p>Sie wurden als Beamter (${fraction}) vom Dienst suspendiert. Bis zum Ende der Suspendierung können Sie keinen Dienst, Spezialdienst oder Zivildienst antreten.</p>`
        : '<p>Ihre Suspendierung wurde aufgehoben. Sie können wieder in den Dienst gehen.</p>';
    await insertMail(t.characterId, sender, ownSubject, `<p>Hallo ${name},</p>${ownIntro}${facts}${closing}`, 0, 0, 0);

    const leadSubject = kind === 'suspend' ? `Suspendierung: ${t.name}` : `Suspendierung aufgehoben: ${t.name}`;
    const leadIntro =
      kind === 'suspend'
        ? `<p>${escapeHtml(targetLabel(t))} wurde vom Dienst suspendiert und außer Dienst gesetzt.</p>`
        : `<p>Die Suspendierung von ${escapeHtml(targetLabel(t))} wurde aufgehoben.</p>`;
    for (const r of await leadershipRecipients(t, actor)) {
      await insertMail(r.characterId, sender, leadSubject.slice(0, 120), `<p>Hallo ${escapeHtml(r.name)},</p>${leadIntro}${facts}${closing}`, 0, 0, 0);
    }
  } catch (e) {
    log.error('Suspendierungs-E-Mails konnten nicht gesendet werden', e);
  }
}

/**
 * Suspendierung setzen (Prüfungen macht der Aufrufer). Reihenfolge: Speicher → Dienst beenden (Waffensatz) → DB →
 * Protokoll → Meldungen. Gibt die Meldung an den Handelnden zurück.
 */
export async function applySuspension(t: SuspensionTarget, until: Date, reason: string, actor: SuspensionActor, source: SuspensionSource): Promise<string> {
  const o = t.online;
  if (o) {
    o.suspend = until;
    // 12.12.2026: Dienst wie beim Abmelden beenden (Waffensatz-Wechsel, Leitstelle/Megafon) – vorher Dienstwaffen-Dupe
    await endDutyStatus(o, { duty: true, specialduty: true });
    if (o.civildutyActive) {
      endCivilduty(o);
      await db().execute('UPDATE `characters` SET `civilduty_active` = 0 WHERE `id` = ?', [t.characterId]);
    }
    if (o.player.exists) {
      notify(o.player, 'red', 'Suspendierung', `Du bist ${suspensionPhrase(until)} suspendiert und darfst keinen Dienst/Spezialdienst gehen.`);
      if (reason) notify(o.player, 'red', 'Suspendierung', `Grund: ${reason}`);
    }
  }
  await db().execute(
    'UPDATE `characters` SET `suspend` = ?, `suspend_reason` = ?, `suspend_by_id` = ?, `suspend_by_name` = ?, `suspend_at` = ? WHERE `id` = ?',
    [toDbDateTime(until), reason || null, actor.characterId, actor.name.slice(0, NAME_MAX), toDbDateTime(new Date()), t.characterId],
  );
  // Offline: Dienst in der DB beenden (der Waffensatz wird beim Laden nach dem Dienst-Flag gewählt)
  if (!o) await db().execute('UPDATE `characters` SET `duty` = 0, `specialduty` = 0, `civilduty_active` = 0 WHERE `id` = ?', [t.characterId]);
  writeLog('suspend', t, until, reason, actor, source);
  notifyLeadership(t, actor, `${actor.name} (FIB) hat ${targetLabel(t)} ${suspensionPhrase(until)} suspendiert.${reason ? ` Grund: ${reason}` : ''}`);
  await sendSuspensionMails('suspend', t, until, reason, actor, source);
  return isUnlimitedSuspension(until) ? 'Suspendierung wurde unbefristet gesetzt.' : `Suspendierung wurde bis ${formatSuspensionDate(until)} gesetzt.`;
}

/** Suspendierung aufheben (Prüfungen macht der Aufrufer) */
export async function liftSuspension(t: SuspensionTarget, reason: string, actor: SuspensionActor, source: SuspensionSource): Promise<void> {
  const o = t.online;
  if (o) {
    o.suspend = null;
    if (o.player.exists) notify(o.player, 'green', 'Suspendierung', 'Deine Suspendierung wurde aufgehoben.');
  }
  await db().execute('UPDATE `characters` SET `suspend` = NULL, `suspend_reason` = NULL, `suspend_by_id` = NULL, `suspend_by_name` = NULL, `suspend_at` = NULL WHERE `id` = ?', [
    t.characterId,
  ]);
  writeLog('lift', t, null, reason, actor, source);
  const by = source === 'admin' ? 'Das Team' : `${actor.name} (FIB)`;
  notifyLeadership(t, actor, `${by} hat die Suspendierung von ${targetLabel(t)} aufgehoben.${reason ? ` Grund: ${reason}` : ''}`);
  await sendSuspensionMails('lift', t, null, reason, actor, source);
}

/* ------------------------------------------------------------------ */
/*  Mitgliederlisten der Staats-Laptops (Betreiberwunsch 13.12.2026)    */
/* ------------------------------------------------------------------ */

/** Wer in den Mitgliederlisten Aussteller und Grund sieht: Leitung der Fraktion (ab Rang 10) und FIB ab Mindestrang */
export const canSeeSuspensionDetails = (viewer: Pick<Character, 'fractionId' | 'fracRank'>, fractionId: number): boolean =>
  isSuspendRank(viewer) || (viewer.fractionId === fractionId && viewer.fracRank >= LEADER_RANK);

/** Zusatzspalten für die SELECTs der Mitgliederlisten (vor `suspend` einsetzen) */
export const SUSPEND_DETAIL_COLUMNS = '`suspend_reason`, `suspend_by_name`, ';

/**
 * Ergänzt aktiv Suspendierte um `suspendBy` und `suspendReason` (aus der DB-Zeile; die DB wird bei jeder Änderung
 * sofort geschrieben, gilt also auch für Online-Mitglieder). Nur für Berechtigte; sonst bleiben die Felder weg.
 */
export function addSuspensionDetails(viewer: Pick<Character, 'fractionId' | 'fracRank'>, fractionId: number, members: { id: unknown; suspend: unknown }[], rows: readonly Record<string, unknown>[]): void {
  if (!canSeeSuspensionDetails(viewer, fractionId)) return;
  const byId = new Map(rows.map((r) => [num(r.id), r]));
  for (const m of members) {
    if (!m.suspend) continue;
    const r = byId.get(num(m.id));
    Object.assign(m, { suspendBy: r?.suspend_by_name ? String(r.suspend_by_name) : null, suspendReason: r?.suspend_reason ? String(r.suspend_reason) : null });
  }
}

/* ------------------------------------------------------------------ */
/*  Listen für die FIB-Verwaltung                                       */
/* ------------------------------------------------------------------ */

export interface SuspendedEntry {
  id: number;
  name: string;
  fraction: string;
  rank: number;
  online: boolean;
  /** "dd.MM.yyyy HH:mm" oder "unbefristet" */
  until: string;
  reason: string;
  by: string;
  since: string;
  /** Darf der Betrachter aufheben (Rangschutz FIB) */
  canLift: boolean;
}

export interface OfficerEntry {
  id: number;
  name: string;
  fraction: string;
  rank: number;
  online: boolean;
  suspended: boolean;
  until: string;
  /** Darf der Betrachter suspendieren (Ziel-/Rangprüfung) */
  canSuspend: boolean;
}

const untilText = (d: Date) => (isUnlimitedSuspension(d) ? 'unbefristet' : formatSuspensionDate(d));

/** Alle aktiv Suspendierten (Fraktion/Rang online aus dem Speicher), sortiert nach Ende */
export async function suspendedList(viewer: Pick<Character, 'characterId' | 'fracRank'>, now: Date = new Date()): Promise<SuspendedEntry[]> {
  const rows = await db().query(
    'SELECT `id`, `firstname`, `lastname`, `fractionID`, `fracRank`, `suspend`, `suspend_reason`, `suspend_by_name`, `suspend_at` FROM `characters` WHERE `suspend` > ? ORDER BY `suspend` ASC LIMIT 200',
    [toDbDateTime(now)],
  );
  const list: SuspendedEntry[] = [];
  for (const r of rows) {
    const id = num(r.id);
    const o = onlineByCharacterId(id);
    const until = o ? o.suspend : parseDbDate(r.suspend);
    if (!until || until.getTime() <= now.getTime()) continue; // online bereits aufgehoben
    const t: SuspensionTarget = {
      characterId: id,
      name: o ? fullName(o) : `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim(),
      fractionId: o ? o.fractionId : num(r.fractionID),
      fracRank: o ? o.fracRank : num(r.fracRank),
      suspend: until,
      online: o ?? null,
    };
    const since = parseDbDate(r.suspend_at);
    list.push({
      id,
      name: t.name,
      fraction: fractionLabel(t.fractionId),
      rank: t.fracRank,
      online: !!o,
      until: untilText(until),
      reason: String(r.suspend_reason ?? ''),
      by: String(r.suspend_by_name ?? ''),
      since: since ? formatSuspensionDate(since) : '',
      canLift: targetError(viewer, t, true) === null,
    });
  }
  return list;
}

/** LIKE-Muster mit maskierten Platzhaltern */
const likePattern = (s: string) => `%${s.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
export const SEARCH_MIN = 2;
const SEARCH_LIMIT = 25;

/** Beamte (öffentlicher Dienst) nach Namen – online aus dem Speicher (Fraktion/Rang aktuell), sonst DB */
export async function searchOfficers(viewer: Pick<Character, 'characterId' | 'fracRank'>, query: string, now: number = Date.now()): Promise<OfficerEntry[]> {
  const q = query.replace(/\s+/g, ' ').trim().toLowerCase();
  if (q.length < SEARCH_MIN) return [];
  const ids = [...SUSPENDABLE];
  const rows = await db().query(
    `SELECT \`id\`, \`firstname\`, \`lastname\`, \`fractionID\`, \`fracRank\`, \`suspend\` FROM \`characters\` WHERE \`fractionID\` IN (${ids.map(() => '?').join(', ')}) AND CONCAT(\`firstname\`, ' ', \`lastname\`) LIKE ? ORDER BY \`lastname\`, \`firstname\` LIMIT ${SEARCH_LIMIT}`,
    [...ids, likePattern(q)],
  );
  const byId = new Map<number, SuspensionTarget>();
  for (const r of rows) {
    const id = num(r.id);
    byId.set(id, { characterId: id, name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`.trim(), fractionId: num(r.fractionID), fracRank: num(r.fracRank), suspend: parseDbDate(r.suspend), online: null });
  }
  // Online-Charaktere: Speicher ist maßgeblich (/sf ändert die Fraktion nur im Speicher)
  for (const o of characters.values()) {
    if (!o.loaded) continue;
    if (!byId.has(o.characterId) && !fullName(o).toLowerCase().includes(q)) continue;
    byId.set(o.characterId, { characterId: o.characterId, name: fullName(o), fractionId: o.fractionId, fracRank: o.fracRank, suspend: o.suspend, online: o });
  }
  const list: OfficerEntry[] = [];
  for (const t of byId.values()) {
    if (!SUSPENDABLE.has(t.fractionId)) continue;
    const suspended = t.suspend !== null && t.suspend.getTime() > now;
    list.push({
      id: t.characterId,
      name: t.name,
      fraction: fractionLabel(t.fractionId),
      rank: t.fracRank,
      online: !!t.online,
      suspended,
      until: suspended ? untilText(t.suspend!) : '',
      canSuspend: targetError(viewer, t, false) === null,
    });
  }
  list.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return list.slice(0, SEARCH_LIMIT);
}

export interface SuspensionLogEntry {
  time: string;
  action: 'suspend' | 'lift';
  target: string;
  fraction: string;
  until: string;
  reason: string;
  actor: string;
}

/** Letzte Einträge des Protokolls (für die FIB-Verwaltung) */
export async function recentSuspensionLog(limit: number): Promise<SuspensionLogEntry[]> {
  const rows = await db().query(
    'SELECT `created_at`, `action`, `target_name`, `target_fraction_id`, `until_at`, `unlimited`, `reason`, `actor_name`, `source` FROM `log_suspension` ORDER BY `created_at` DESC, `id` DESC LIMIT ?',
    [limit],
  );
  return rows.map((r) => {
    const t = parseDbDate(r.created_at);
    const u = parseDbDate(r.until_at);
    return {
      time: t ? formatSuspensionDate(t) : '',
      action: String(r.action) === 'lift' ? 'lift' : 'suspend',
      target: String(r.target_name ?? ''),
      fraction: fractionLabel(num(r.target_fraction_id)),
      until: num(r.unlimited) === 1 ? 'unbefristet' : u ? formatSuspensionDate(u) : '',
      reason: String(r.reason ?? ''),
      actor: String(r.source) === 'admin' ? `Team (${String(r.actor_name ?? '')})` : String(r.actor_name ?? ''),
    };
  });
}

/* ------------------------------------------------------------------ */
/*  Login-Hinweis                                                       */
/* ------------------------------------------------------------------ */

/** Offline Suspendierte erfahren es beim nächsten Login (mit Grund) */
export function registerSuspensionLoginNotice(): void {
  hooks.characterLoaded.add('suspension-notice', async (p) => {
    const c = characterOf(p);
    if (!c || !isSuspended(c)) return;
    let reason = '';
    try {
      const [r] = await db().query('SELECT `suspend_reason` FROM `characters` WHERE `id` = ? LIMIT 1', [c.characterId]);
      reason = String(r?.suspend_reason ?? '');
    } catch (e) {
      log.error('Suspendierungsgrund konnte nicht gelesen werden', e);
    }
    notify(p, 'red', 'Suspendierung', `Du bist ${suspensionPhrase(c.suspend!)} suspendiert und darfst keinen Dienst/Spezialdienst gehen.${reason ? ` Grund: ${reason}` : ''}`);
  });
}
