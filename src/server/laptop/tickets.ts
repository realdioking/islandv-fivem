import { characters, characterOf, type Character } from '../character/character';
import { command, joinFrom } from '../chat/registry';
import { logAdmin } from '../admin/log';
import { teamRecipients } from '../admin/commands/shared';
import { addSupportCall, removeSupportCallsOfTicket } from '../admin/support';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { scaledSetting, SECONDS_MS } from '../core/tuning';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { can } from '../core/rights';
import { arg, cleanText } from '../../shared/validation';
import { formatGermanDateTime } from '../../shared/datetime';
import { SUPPORT_RIGHTS, TICKET_RIGHTS, setStoredTicketAction, startSupportChat, teleportAdminTo } from './support';
import { closeSupportChatsOfTicket, deliverTicketReplyToChat, markOpenTicket, pushTicketMessage } from './support-chat';
import {
  TICKET_FILTERS,
  TICKET_LIMITS,
  TICKET_STATUS_LABEL,
  addTicketMessage,
  assignTicket,
  getTicket,
  insertTicket,
  isTicketStatus,
  listTickets,
  openTicketOf,
  releaseTicket,
  setTicketStatus,
  ticketMessages,
  ticketsOf,
  type Ticket,
  type TicketFilter,
  type TicketMessage,
  type TicketStatus,
} from './ticket-store';

/**
 * Support-Ticketsystem im Support-Laptop (Betreiberwunsch 12.12.2026).
 *
 * - /support legt ein gespeichertes Ticket an (Status „offen“). Hat der Account schon ein nicht erledigtes Ticket,
 *   wird der Text diesem Ticket als neue Nachricht angehängt (kein Ticket-Spam). Discord-Webhook und Team-Hinweis
 *   bleiben wie im Bestand (chat/commands-player.ts).
 * - Team (Recht support.use): Liste mit Statusfilter und Suche, Verlauf, Übernehmen/Abgeben, Status
 *   offen / in Bearbeitung / erledigt, Antworten an den Spieler, Teleport zur Ticket-Position, Support-Chat.
 * - Interne Notizen nur mit Recht support.ticketNotes; Tickets anderer Teammitglieder übernehmen/abgeben/beantworten/
 *   Status ändern nur mit support.ticketOverride (Eingriffe landen im Admin-Log).
 * - Spieler: Benachrichtigung bei Antwort, Übernahme und Statuswechsel (wenn online); /ticket zeigt eigene Tickets,
 *   /ticket <id> den Verlauf (so sieht man auch Antworten, die offline kamen), /ticket <id> <text> antwortet.
 *
 * - 12.12.2026 (Prüfung): Statuswechsel atomar mit Bearbeiter-Bedingung; „offen“ löst die Zuweisung; ohne Datenbank
 *   bekommt das Team den Anfragetext (Live-Anfrage ohne Ticket); die Legacy-Events der Live-Liste nutzen runTicketAction.
 *
 * - 13.12.2026 (Support-Chat, laptop/support-chat.ts): Ein Chat aus der Ticketansicht ist mit dem Ticket verknüpft –
 *   Chatzeilen beider Seiten landen im Verlauf und erscheinen live in offenen Ticketansichten; App-Antworten erscheinen
 *   beim Spieler im Chat. Chat starten zählt wie Antworten (eigenes/freies Ticket oder Override, freies wird übernommen).
 *
 * Alle Rechte werden serverseitig geprüft; Texte werden bereinigt und gekürzt (cleanText), Abfragen sind parametrisiert.
 */
const log = createLogger('laptop-tickets');

/** Rechte support.ticketNotes / support.ticketOverride – seit 12.12.2026 in laptop/support.ts definiert (Live-Liste prüft sie mit) */
export { TICKET_RIGHTS };

/** Mindestabstand zwischen zwei /support bzw. /ticket-Nachrichten eines Accounts */
export const SUPPORT_COOLDOWN_MS = 30_000;
export const TICKET_REPLY_COOLDOWN_MS = 10_000;
/** 13.12.2026: Abstand zwischen zwei /ticket-Nachrichten als Einstellung (Standard wie bisher) */
const ticketReplyCooldownMs = scaledSetting('support.ticketReplyCooldownSeconds', 'Support: Abstand zwischen zwei /ticket-Nachrichten je Account', 'Support', SECONDS_MS, TICKET_REPLY_COOLDOWN_MS, { min: 0, max: 600 }, '0 = ohne Abstand');
/** 13.12.2026: Abstand zwischen zwei /support-Anfragen als Einstellung (Standard wie bisher; genutzt in chat/commands-player.ts) */
export const supportRequestCooldownMs = scaledSetting('support.requestCooldownSeconds', 'Support: Abstand zwischen zwei /support-Anfragen je Account', 'Support', SECONDS_MS, SUPPORT_COOLDOWN_MS, { min: 0, max: 3600 }, '0 = ohne Abstand');
/** Ab diesem Teamlevel kommt der Hinweis „Neue Supportanfrage“ (Bestand: adminLevel >= 4 && toggleChat) */
const NOTIFY_LEVEL = 4;

const cooldowns = new Map<string, number>();
/** Restwartezeit in Sekunden (0 = frei); setzt die Sperre, wenn frei */
export function takeCooldown(kind: 'support' | 'ticket', accountId: number, ms: number, now = Date.now()): number {
  const key = `${kind}:${accountId}`;
  const until = cooldowns.get(key) ?? 0;
  if (until > now) return Math.ceil((until - now) / 1000);
  cooldowns.set(key, now + ms);
  // abgelaufene Einträge aufräumen, damit die Map nicht wächst
  if (cooldowns.size > 512) for (const [k, t] of cooldowns) if (t <= now) cooldowns.delete(k);
  return 0;
}
export function clearTicketCooldowns(): void {
  cooldowns.clear();
}

/**
 * OPS 13.12.2026 (ops/support-context.ts): Zustand des Spielers beim Erstellen/Ergänzen eines Tickets festhalten und in
 * der Ticketansicht zeigen. Als Setter, damit dieses Modul nicht von ops abhängt; ohne Anmeldung passiert nichts.
 */
let supportContextHook: ((p: IvPlayer, c: Character, ticketId: number) => void) | null = null;
let supportContextLoader: ((ticketId: number) => Promise<unknown>) | null = null;
export function setSupportContextHook(fn: ((p: IvPlayer, c: Character, ticketId: number) => void) | null): void {
  supportContextHook = fn;
}
export function setSupportContextLoader(fn: ((ticketId: number) => Promise<unknown>) | null): void {
  supportContextLoader = fn;
}
async function contextOf(ticketId: number): Promise<unknown> {
  if (!supportContextLoader) return null;
  try {
    return await supportContextLoader(ticketId);
  } catch (e) {
    log.warn(`Support-Kontext für Ticket #${ticketId} nicht ladbar: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

const nameOf = (c: Character) => `${c.firstname} ${c.lastname}`;
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** Online-Charakter des Ticket-Erstellers (Support ist Account-bezogen) */
const authorOnline = (t: Ticket) => characters.get(t.accountId);

function notifyAuthor(t: Ticket, color: string, text: string, seconds = 20): void {
  const a = authorOnline(t);
  if (a) notify(a.player, color, `Support #${t.id}`, text, seconds);
}

/** Hinweis an den Bearbeiter (online) – sonst an das Team ab NOTIFY_LEVEL */
function notifyTeamOf(t: Ticket, text: string, exceptAccount = 0): void {
  const assignee = t.assigneeAccountId !== null ? characters.get(t.assigneeAccountId) : undefined;
  const targets = assignee ? [assignee] : teamRecipients(NOTIFY_LEVEL);
  for (const r of targets) if (r.accountId !== exceptAccount) notify(r.player, 'pink', 'Support', text, 10);
}

/* ---------- Erstellen (/support) ---------- */

export interface SupportRequest {
  /** bereinigter Text (nicht leer) */
  text: string;
  /** „Spieler in der Nähe“ wie im Bestand */
  nearby: string;
  pos: { x: number; y: number; z: number };
  /** Text für die Live-Liste (Bestandsformat) */
  liveText: string;
}

/**
 * Speichert die Anfrage als Ticket (oder hängt sie an das offene Ticket an) und informiert Team und Spieler.
 * Liefert die Ticket-ID oder null, wenn die Datenbank nicht erreichbar war (dann wie im Bestand nur Live-Liste).
 */
export async function submitSupportRequest(p: IvPlayer, c: Character, req: SupportRequest): Promise<number | null> {
  const name = nameOf(c);
  try {
    const existing = await openTicketOf(c.accountId);
    if (existing) {
      pushMessage(existing.id, await addTicketMessage(existing.id, 'player', c.accountId, name, req.text), 'player', name, req.text);
      notifyTeamOf(existing, `Neue Nachricht zu Ticket #${existing.id} von ${name}`);
      notify(p, 'green', `Support #${existing.id}`, `Deine Nachricht wurde an dein offenes Ticket #${existing.id} angehängt.`, 10);
      supportContextHook?.(p, c, existing.id);
      return existing.id;
    }
    const id = await insertTicket({
      accountId: c.accountId,
      characterId: c.characterId,
      accountName: p.accountName ?? '',
      characterName: name,
      text: req.text,
      nearby: req.nearby,
      x: req.pos.x,
      y: req.pos.y,
      z: req.pos.z,
    });
    addSupportCall(p.accountName ?? '', name, req.liveText, req.pos.x, req.pos.y, req.pos.z, id);
    for (const r of teamRecipients(NOTIFY_LEVEL)) notify(r.player, 'pink', 'Support', `Neue Supportanfrage (#${id})`, 5);
    notify(p, 'green', `Support #${id}`, `Ticket #${id} erstellt. Antworten bekommst du hier – zurückschreiben mit /ticket ${id} [Text].`, 15);
    supportContextHook?.(p, c, id);
    return id;
  } catch (e) {
    log.error('Ticket konnte nicht gespeichert werden – nur Live-Liste', e);
    addSupportCall(p.accountName ?? '', name, req.liveText, req.pos.x, req.pos.y, req.pos.z);
    // 12.12.2026: Text mitschicken – die Anfrage gibt es nur in der Live-Liste (Support-App „Live-Anfragen“), kein Ticket
    for (const r of teamRecipients(NOTIFY_LEVEL)) notify(r.player, 'pink', 'Support', `Neue Supportanfrage (ohne Ticket) von ${name}: ${short(req.text, 200)}`, 15);
    notify(p, 'green', 'Support', 'Nachricht gesendet!', 5);
    return null;
  }
}

/* ---------- Team-App ---------- */

export interface TicketSummary {
  id: number;
  status: TicketStatus;
  statusLabel: string;
  characterName: string;
  accountName: string;
  text: string;
  assigneeAccountId: number | null;
  assigneeName: string;
  createdAt: string;
  updatedAt: string;
  online: boolean;
}

const summary = (t: Ticket): TicketSummary => ({
  id: t.id,
  status: t.status,
  statusLabel: TICKET_STATUS_LABEL[t.status],
  characterName: t.characterName,
  accountName: t.accountName,
  text: short(t.text, 140),
  assigneeAccountId: t.assigneeAccountId,
  assigneeName: t.assigneeName,
  createdAt: t.createdAt,
  updatedAt: t.updatedAt,
  online: authorOnline(t) !== undefined,
});

interface ListState {
  filter: TicketFilter;
  search: string;
}
const LIST_STATE = 'supportTicketList';

export async function sendTicketList(p: IvPlayer, state?: ListState): Promise<void> {
  const s = state ?? (p.data.get(LIST_STATE) as ListState | undefined) ?? { filter: 'active', search: '' };
  p.data.set(LIST_STATE, s);
  const tickets = await listTickets(s.filter, s.search);
  p.triggerEvent(
    'laptop_support_setData',
    'tickets',
    JSON.stringify({
      me: p.accountId ?? 0,
      filter: s.filter,
      search: s.search,
      canNotes: can(p, TICKET_RIGHTS.ticketNotes),
      canOverride: can(p, TICKET_RIGHTS.ticketOverride),
      tickets: tickets.map(summary),
    }),
  );
}

export interface TicketDetail {
  ticket: Ticket & { statusLabel: string };
  messages: TicketMessage[];
  online: boolean;
  me: number;
  canNotes: boolean;
  canOverride: boolean;
  /** OPS 13.12.2026: Spielerzustand bei der letzten /support-Anfrage (ops/support-context.ts), null = keiner */
  context: unknown;
}

export async function ticketDetail(p: IvPlayer, t: Ticket): Promise<TicketDetail> {
  const canNotes = can(p, TICKET_RIGHTS.ticketNotes);
  return {
    ticket: { ...t, statusLabel: TICKET_STATUS_LABEL[t.status] },
    messages: await ticketMessages(t.id, canNotes),
    online: authorOnline(t) !== undefined,
    me: p.accountId ?? 0,
    canNotes,
    canOverride: can(p, TICKET_RIGHTS.ticketOverride),
    context: await contextOf(t.id),
  };
}

/** Neue Spieler-/Antwortnachricht an offene Ticketansichten schicken (13.12.2026, laptop/support-chat.ts) */
function pushMessage(ticketId: number, id: number, kind: 'player' | 'support', authorName: string, text: string): void {
  pushTicketMessage(ticketId, { id, kind, authorName, text, createdAt: formatGermanDateTime(new Date()) });
}

async function sendDetail(p: IvPlayer, id: number): Promise<void> {
  const t = await getTicket(id);
  if (!t) return notify(p, 'red', 'Support', `Ticket #${id} nicht gefunden`);
  // 13.12.2026: Ziel für Live-Nachrichten (Support-Chat, /ticket) – die App zeigt jetzt dieses Ticket
  markOpenTicket(p, t.id);
  p.triggerEvent('laptop_support_setData', 'ticketDetail', JSON.stringify(await ticketDetail(p, t)));
}

export const TICKET_ACTIONS = ['claim', 'release', 'status', 'reply', 'note', 'teleport', 'chat'] as const;
export type TicketAction = (typeof TICKET_ACTIONS)[number];
const isAction = (a: string): a is TicketAction => (TICKET_ACTIONS as readonly string[]).includes(a);

/** Ergebnis einer Aktion: Fehlertext oder Erfolgsmeldung (optional) */
export type ActionResult = { error: string } | { ok: string | null };
const fail = (error: string): ActionResult => ({ error });
const ok = (msg: string | null = null): ActionResult => ({ ok: msg });

/**
 * Führt eine Ticket-Aktion aus. Rechte: support.use (Aufrufer prüft), fremde Tickets nur mit support.ticketOverride,
 * Notizen nur mit support.ticketNotes. Zuweisung/Status sind atomar (ticket-store).
 */
export async function runTicketAction(p: IvPlayer, c: Character, id: number, action: string, value: string): Promise<ActionResult> {
  if (!isAction(action)) return fail('Unbekannte Aktion');
  const t = await getTicket(id);
  if (!t) return fail(`Ticket #${id} nicht gefunden`);
  const me = c.accountId;
  const name = nameOf(c);
  const mine = t.assigneeAccountId === me;
  const free = t.assigneeAccountId === null;
  const override = can(p, TICKET_RIGHTS.ticketOverride);
  /** darf das Ticket bearbeiten (eigenes, freies oder mit Override-Recht) */
  const mayEdit = mine || free || override;
  const foreign = !mine && !free;
  const auditForeign = (what: string) => {
    if (foreign) logAdmin(p, 'Ticket', `${name}(${p.accountName ?? ''}) hat bei Ticket #${t.id} von ${t.assigneeName} ${what}.`, false, { targetAccount: t.accountId });
  };

  switch (action) {
    case 'claim': {
      if (t.status === 'done') return fail('Das Ticket ist erledigt – zuerst wieder öffnen.');
      if (mine) return fail('Das Ticket gehört dir bereits.');
      if (!mayEdit) return fail(`Das Ticket bearbeitet bereits ${t.assigneeName}.`);
      if (!(await assignTicket(t.id, me, name, override))) return fail('Das Ticket wurde inzwischen von jemand anderem übernommen.');
      auditForeign('das Ticket übernommen');
      await addTicketMessage(t.id, 'system', me, name, foreign ? `${name} hat das Ticket von ${t.assigneeName} übernommen.` : `${name} hat das Ticket übernommen.`);
      notifyAuthor(t, 'green', `Deine Supportanfrage wird jetzt von ${name} bearbeitet.`);
      if (foreign) {
        const prev = characters.get(t.assigneeAccountId!);
        if (prev) notify(prev.player, 'orange', 'Support', `${name} hat dein Ticket #${t.id} übernommen.`, 10);
      }
      for (const r of teamRecipients(NOTIFY_LEVEL)) {
        if (r.accountId !== me) notify(r.player, 'orange', 'Support', `${name}(${p.accountName ?? ''}) bearbeitet das Ticket #${t.id} von ${t.characterName}(${t.accountName})`, 15);
      }
      return ok(`Ticket #${t.id} übernommen.`);
    }
    case 'release': {
      if (free) return fail('Das Ticket ist niemandem zugewiesen.');
      if (!mine && !override) return fail('Nur der Bearbeiter kann das Ticket abgeben.');
      if (!(await releaseTicket(t.id, mine ? me : null))) return fail('Das Ticket konnte nicht abgegeben werden (inzwischen geändert?).');
      auditForeign('die Zuweisung gelöst');
      await addTicketMessage(t.id, 'system', me, name, mine ? `${name} hat das Ticket abgegeben.` : `${name} hat das Ticket von ${t.assigneeName} freigegeben.`);
      if (t.status === 'in_progress') notifyAuthor(t, 'yellow', 'Dein Ticket ist wieder offen – ein anderes Teammitglied meldet sich bei dir.');
      return ok(`Ticket #${t.id} abgegeben.`);
    }
    case 'status': {
      if (!isTicketStatus(value)) return fail('Unbekannter Status');
      if (value === t.status) return fail(`Das Ticket ist bereits „${TICKET_STATUS_LABEL[value]}“.`);
      if (!mayEdit) return fail(`Das Ticket bearbeitet ${t.assigneeName} – Status ändern darf nur der Bearbeiter.`);
      // 12.12.2026: ohne Override mit Bearbeiter-Bedingung im UPDATE (frei oder eigenes) – sonst konnte ein inzwischen
      // von jemand anderem übernommenes Ticket noch umgestellt werden (Race zwischen Lesen und Schreiben)
      const guard = override ? null : me;
      const changed = 'Status konnte nicht geändert werden – das Ticket wurde inzwischen geändert oder übernommen.';
      // „in Bearbeitung“ ohne Bearbeiter: wer den Status setzt, übernimmt das Ticket
      if (value === 'in_progress' && free) {
        if (t.status === 'done' && !(await setTicketStatus(t.id, 'open', guard))) return fail(changed);
        if (!(await assignTicket(t.id, me, name, false))) return fail('Das Ticket wurde inzwischen von jemand anderem übernommen.');
      } else if (!(await setTicketStatus(t.id, value, guard))) return fail(changed);
      auditForeign(`den Status auf „${TICKET_STATUS_LABEL[value]}“ gesetzt`);
      await addTicketMessage(t.id, 'system', me, name, `${name} hat den Status auf „${TICKET_STATUS_LABEL[value]}“ gesetzt.`);
      if (value === 'done') {
        removeSupportCallsOfTicket(t.id);
        // 13.12.2026: jeden Chat zu diesem Ticket beenden (vorher nur den des Handelnden – bei Override lief er weiter)
        for (const o of closeSupportChatsOfTicket(t.id)) notify(o.player, 'orange', 'Support', 'Der Chat wurde beendet!');
        notifyAuthor(t, 'orange', 'Dein Ticket wurde als erledigt geschlossen. Bei neuen Fragen hilft dir /support weiter.');
      } else {
        notifyAuthor(t, 'yellow', `Dein Ticket ist jetzt „${TICKET_STATUS_LABEL[value]}“.`);
      }
      return ok(`Ticket #${t.id}: ${TICKET_STATUS_LABEL[value]}`);
    }
    case 'reply': {
      const text = cleanText(value, TICKET_LIMITS.text);
      if (!text) return fail('Bitte eine Antwort eingeben.');
      if (t.status === 'done') return fail('Das Ticket ist erledigt – zuerst wieder öffnen.');
      if (!mayEdit) return fail(`Das Ticket bearbeitet ${t.assigneeName} – antworten darf nur der Bearbeiter.`);
      // Antwort auf ein freies Ticket übernimmt es (sonst antworten mehrere gleichzeitig)
      if (free && !(await assignTicket(t.id, me, name, false))) return fail('Das Ticket wurde inzwischen von jemand anderem übernommen.');
      if (free) await addTicketMessage(t.id, 'system', me, name, `${name} hat das Ticket übernommen.`);
      auditForeign('geantwortet');
      await addTicketMessage(t.id, 'support', me, name, text);
      const author = authorOnline(t);
      if (!author) return ok('Antwort gespeichert – der Spieler ist offline und sieht sie mit /ticket.');
      // 13.12.2026: läuft ein Chat zu diesem Ticket, erscheint die Antwort dort (einmal gespeichert, s. o.)
      if (deliverTicketReplyToChat(author, t.id, c, text)) return ok(null);
      notify(author.player, 'orange', `Support #${t.id}`, `${name}: ${text}`, 30);
      notify(author.player, 'grey', `Support #${t.id}`, `Antworten mit /ticket ${t.id} [Text]`, 15);
      return ok('Antwort gesendet.');
    }
    case 'note': {
      if (!can(p, TICKET_RIGHTS.ticketNotes)) return fail('Keine Berechtigung für interne Notizen.');
      const text = cleanText(value, TICKET_LIMITS.text);
      if (!text) return fail('Bitte eine Notiz eingeben.');
      await addTicketMessage(t.id, 'internal', me, name, text);
      if (t.assigneeAccountId !== null && !mine) {
        const assignee = characters.get(t.assigneeAccountId);
        if (assignee) notify(assignee.player, 'pink', 'Support', `${name} hat eine interne Notiz zu Ticket #${t.id} geschrieben.`, 10);
      }
      return ok('Notiz gespeichert.');
    }
    case 'teleport':
      return teleportAdminTo(p, c, t, `Ticket #${t.id} von ${t.characterName}(${t.accountName})`) ? ok() : fail('');
    case 'chat': {
      const author = authorOnline(t);
      if (!author) return fail('Der Spieler ist nicht online.');
      // 13.12.2026: Chatzeilen werden als Antworten gespeichert – daher dieselbe Regel wie bei „reply“
      if (t.status === 'done') return fail('Das Ticket ist erledigt – zuerst wieder öffnen.');
      if (!mayEdit) return fail(`Das Ticket bearbeitet ${t.assigneeName} – chatten darf nur der Bearbeiter.`);
      if (c.supportChat || author.supportChat) return fail('Es wurde bereits ein Chat gestartet!');
      if (free) {
        if (!(await assignTicket(t.id, me, name, false))) return fail('Das Ticket wurde inzwischen von jemand anderem übernommen.');
        await addTicketMessage(t.id, 'system', me, name, `${name} hat das Ticket übernommen.`);
      }
      auditForeign('einen Support-Chat gestartet');
      return startSupportChat(p, c, [author], t.accountName, t.id) ? ok() : fail('');
    }
  }
}

/* ---------- Spieler: /ticket ---------- */

const KIND_LABEL: Record<string, string> = { player: 'Du', support: 'Support', system: 'System' };

/** /ticket [id] [text] */
export async function playerTicketCommand(p: IvPlayer, c: Character, words: readonly string[]): Promise<void> {
  const idWord = words[1];
  if (idWord === undefined || idWord.trim() === '') {
    const own = await ticketsOf(c.accountId, 5);
    if (!own.length) return notify(p, 'grey', 'Support', 'Du hast keine Tickets. Neue Anfrage: /support [Text]', 10);
    for (const t of own) notify(p, 'grey', `Support #${t.id}`, `${TICKET_STATUS_LABEL[t.status]} · ${short(t.text, 80)}`, 15);
    notify(p, 'grey', 'Support', 'Verlauf: /ticket [Nr] · Antworten: /ticket [Nr] [Text]', 15);
    return;
  }
  const id = /^#?\d{1,9}$/.test(idWord) ? Number(idWord.replace('#', '')) : NaN;
  if (!Number.isInteger(id)) return notify(p, 'red', 'Support', 'Verwendung: /ticket [Nr] [Text]', 10);
  const t = await getTicket(id);
  // fremde Tickets wie nicht vorhanden behandeln (keine Auskunft über andere Accounts)
  if (!t || t.accountId !== c.accountId) return notify(p, 'red', 'Support', `Ticket #${id} nicht gefunden.`, 10);
  const text = cleanText(joinFrom(words, 2), TICKET_LIMITS.text);
  if (!text) {
    const msgs = (await ticketMessages(t.id, false, 4)).filter((m) => m.kind !== 'internal');
    notify(p, 'grey', `Support #${t.id}`, `Status: ${TICKET_STATUS_LABEL[t.status]}${t.assigneeName ? ` · Bearbeiter: ${t.assigneeName}` : ''}`, 20);
    for (const m of msgs) notify(p, m.kind === 'support' ? 'orange' : 'grey', `Support #${t.id}`, `${KIND_LABEL[m.kind] ?? ''}${m.kind === 'support' ? ` (${m.authorName})` : ''}: ${short(m.text, 200)}`, 25);
    return;
  }
  if (t.status === 'done') return notify(p, 'red', `Support #${t.id}`, 'Das Ticket ist erledigt. Für ein neues Anliegen: /support [Text]', 10);
  const wait = takeCooldown('ticket', c.accountId, ticketReplyCooldownMs());
  if (wait > 0) return notify(p, 'red', 'Support', `Bitte warte noch ${wait} Sekunden.`, 5);
  pushMessage(t.id, await addTicketMessage(t.id, 'player', c.accountId, nameOf(c), text), 'player', nameOf(c), text);
  notifyTeamOf(t, `Neue Nachricht zu Ticket #${t.id} von ${nameOf(c)}`);
  notify(p, 'green', `Support #${t.id}`, 'Nachricht gesendet.', 5);
}

/* ---------- Registrierung ---------- */

export function registerSupportTickets(): void {
  const team =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => Promise<void>) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c && can(p, SUPPORT_RIGHTS.use)) await fn(p, c, ...a);
    };
  // Legacy-Events der Live-Liste (laptop/support.ts) laufen bei gespeicherten Tickets über dieselbe Prüfung
  setStoredTicketAction(runTicketAction);
  const filterArg = arg.optional(arg.str(16), 'active');
  const searchArg = arg.optional(arg.str(60), '');

  onClient(
    'laptop_support_supportticketsActive',
    [filterArg, searchArg] as const,
    team(async (p, _c, filter, search) => {
      const f = (TICKET_FILTERS as readonly string[]).includes(filter) ? (filter as TicketFilter) : 'active';
      await sendTicketList(p, { filter: f, search: cleanText(search, 60) });
    }),
  );
  onClient('laptop_support_ticket_open', [arg.int(1, 2_147_483_647)] as const, team(async (p, _c, id) => sendDetail(p, id)));
  onClient(
    'laptop_support_ticket_action',
    [arg.int(1, 2_147_483_647), arg.str(16, 1), arg.optional(arg.str(TICKET_LIMITS.text * 2), '')] as const,
    team(async (p, c, id, action, value) => {
      let result: ActionResult;
      try {
        result = await runTicketAction(p, c, id, action, value);
      } catch (e) {
        log.error(`Ticket-Aktion ${action} (#${id}) fehlgeschlagen`, e);
        result = fail('Aktion fehlgeschlagen');
      }
      if ('error' in result) {
        if (result.error) notify(p, 'red', 'Support', result.error);
      } else if (result.ok) notify(p, 'green', 'Support', result.ok);
      await sendDetail(p, id);
      await sendTicketList(p);
    }),
  );

  command('/ticket', async ({ p, c, words }) => {
    try {
      await playerTicketCommand(p, c, words);
    } catch (e) {
      log.error('/ticket fehlgeschlagen', e);
      notify(p, 'red', 'Support', 'Das Ticketsystem ist gerade nicht erreichbar.', 10);
    }
  });
}
