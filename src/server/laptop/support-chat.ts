import { characters, type Character } from '../character/character';
import { findCharacterByAccountName } from '../character/lookup';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { can } from '../core/rights';
import { formatGermanDateTime } from '../../shared/datetime';
import { cleanText } from '../../shared/validation';
import { TICKET_LIMITS, addTicketMessage, type TicketMessage, type TicketMessageKind } from './ticket-store';

/**
 * Support-Chat (Betreiberwunsch 13.12.2026): „beim support ticket schreibt man ohne commands einfach in den chat –
 * dies soll in der Support-App im Chat gesynced sein“.
 *
 * Bestand (chat/chat.ts, RageMP ChatEvent.cs): Im Support-Chat geht jede Chatzeile ohne „/“ als Benachrichtigung an
 * beide Gesprächspartner – sie wurde aber nirgends gespeichert und erschien nicht in der Support-App. Ein Chat, der zu
 * einem gespeicherten Ticket gestartet wurde, schrieb also nichts ins Ticket; der Verlauf war nach dem Chat verloren.
 *
 * Jetzt merkt sich der Server beim Start, zu welchem Ticket der Chat gehört (`links`):
 * - Ticket-Chat: jede Chatzeile wird als Ticket-Nachricht gespeichert (Spieler → „player“, Teammitglied → „support“,
 *   gleiche Bereinigung/Länge wie /ticket: cleanText, 500 Zeichen) und sofort an alle Team-Ansichten geschickt, die
 *   dieses Ticket gerade geöffnet haben (Push, kein Polling). Start und Ende landen als Systemnachricht im Verlauf.
 *   Antworten aus der App („An Spieler senden“) laufen weiter über runTicketAction('reply') – dort einmal gespeichert –
 *   und erscheinen beim Spieler als Support-Chat-Zeile; sie gehen nicht zusätzlich durch diesen Chatweg (keine Doppelung).
 * - Chat ohne Ticket (Live-Anfrage ohne Ticket, Chat aus der Spielerliste): keine Speicherung (es gibt kein Ticket),
 *   aber ein Verlauf im Speicher (höchstens LIVE_LINES Zeilen) für die Support-App des Teammitglieds; dort kann es
 *   auch antworten. Der Verlauf verfällt mit dem Chatende.
 *
 * Spam-Schutz: höchstens eine Chatzeile je SUPPORT_CHAT_COOLDOWN_MS und Account (Bestand: keiner).
 * Ende (/close, App, Ticket erledigt, Verlassen des Servers) setzt beide Seiten zurück – danach gilt der normale Chat.
 */
const log = createLogger('support-chat');

/** Mindestabstand zwischen zwei Support-Chatzeilen eines Accounts (Festlegung 13.12.2026) */
export const SUPPORT_CHAT_COOLDOWN_MS = 1_500;
/** Zeilen des Verlaufs eines Chats ohne Ticket (nur Speicher, nur für die Support-App) */
export const LIVE_LINES = 50;
/** p.data-Schlüssel: Ticket, dessen Verlauf die Support-App gerade zeigt (gesetzt in laptop/tickets.ts sendDetail) */
export const OPEN_TICKET_KEY = 'supportTicketOpen';
/**
 * Recht der Support-App (= SUPPORT_RIGHTS.use in laptop/support.ts; hier als Schlüssel, damit kein Importzyklus
 * support.ts ↔ support-chat.ts entsteht – tests/laptop-tickets.test.ts prüft die Gleichheit).
 */
export const SUPPORT_USE_RIGHT = 'support.use';

interface ChatLink {
  /** gespeichertes Ticket oder null (Chat ohne Ticket) */
  ticketId: number | null;
  role: 'player' | 'support';
  partnerAccountId: number;
}
export interface LiveChatLine {
  from: string;
  /** true = vom Teammitglied */
  team: boolean;
  text: string;
  time: string;
}

const links = new Map<number, ChatLink>();
/** Verlauf der Chats ohne Ticket, Schlüssel: Account des Teammitglieds */
const transcripts = new Map<number, LiveChatLine[]>();
const lastLine = new Map<number, number>();

const nameOf = (c: Character) => `${c.firstname} ${c.lastname}`;
const acc = (c: Character) => c.player.accountName ?? '';
const clock = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

export const CHAT_STARTED = 'Der Chat wurde gestartet! Anworten per normalem Chat! Mit /close kann der Chat beendet werden!';

/** Ticket, zu dem der Chat dieses Charakters gehört (null = kein Ticket bzw. kein Chat) */
export function supportChatTicketOf(c: Character): number | null {
  return c.supportChat ? (links.get(c.accountId)?.ticketId ?? null) : null;
}

/**
 * Chat zwischen Teammitglied und Spieler(n) starten. Bricht ab (false, Meldung an das Teammitglied), wenn eine Seite
 * schon in einem Chat ist. `accName` = Account des Spielers (Bestand: supportAccountName des Teammitglieds).
 */
export function openSupportChat(team: Character, players: readonly Character[], accName: string, ticketId: number | null): boolean {
  if (players.length === 0) return false;
  if (team.supportChat || players.some((a) => a.supportChat)) {
    notify(team.player, 'red', 'Support', 'Es wurde bereits ein Chat gestartet!');
    return false;
  }
  for (const player of players) {
    notify(player.player, 'orange', 'Support', CHAT_STARTED, 20);
    notify(team.player, 'orange', 'Support', CHAT_STARTED, 20);
    player.supportChat = true;
    team.supportChat = true;
    team.supportAccountName = accName;
    player.supportAccountName = acc(team);
    links.set(player.accountId, { ticketId, role: 'player', partnerAccountId: team.accountId });
    links.set(team.accountId, { ticketId, role: 'support', partnerAccountId: player.accountId });
  }
  if (ticketId === null) transcripts.set(team.accountId, []);
  else storeSystem(ticketId, team, `${nameOf(team)} hat einen Support-Chat mit ${players.map(nameOf).join(', ')} gestartet.`);
  sendSupportChatState(team);
  return true;
}

/** Gesprächspartner (online): über die Verknüpfung, sonst wie im Bestand über den Accountnamen */
function partnerOf(c: Character): Character | undefined {
  const l = links.get(c.accountId);
  if (l) return characters.get(l.partnerAccountId);
  return c.supportAccountName ? findCharacterByAccountName(c.supportAccountName) : undefined;
}

/**
 * Chat dieses Charakters beenden – setzt ihn und alle Gesprächspartner zurück (auch wenn der Partner offline ist;
 * vorher blieb das Teammitglied bei /close mit Offline-Partner für immer im Chatmodus und konnte keine Befehle nutzen).
 * Liefert alle zurückgesetzten Charaktere (für die Benachrichtigung durch den Aufrufer).
 */
export function closeSupportChat(c: Character): Character[] {
  const affected = new Set<Character>([c]);
  // Verknüpfung nur gültig, solange der Chat läuft (Flags können auch direkt zurückgesetzt worden sein)
  if (!c.supportChat) links.delete(c.accountId);
  const own = links.get(c.accountId);
  const partner = partnerOf(c);
  if (partner?.supportChat) affected.add(partner);
  const accName = acc(c);
  for (const o of characters.values()) {
    if (o === c || !o.supportChat) continue;
    const l = links.get(o.accountId);
    if (l ? l.partnerAccountId === c.accountId : accName !== '' && o.supportAccountName === accName) affected.add(o);
  }
  let ticketId: number | null = own?.ticketId ?? null;
  for (const o of affected) {
    const l = links.get(o.accountId);
    if (ticketId === null && l?.ticketId !== undefined) ticketId = l.ticketId;
    o.supportChat = false;
    o.supportAccountName = '';
    links.delete(o.accountId);
    lastLine.delete(o.accountId);
    if (transcripts.delete(o.accountId) || l?.role === 'support') sendSupportChatState(o);
  }
  if (ticketId !== null) storeSystem(ticketId, c, `Support-Chat beendet (${nameOf(c)}).`);
  return [...affected];
}

/** Alle Chats eines Tickets beenden (Ticket erledigt) – liefert die zurückgesetzten Charaktere */
export function closeSupportChatsOfTicket(ticketId: number): Character[] {
  for (const [accountId, l] of links) {
    if (l.ticketId !== ticketId) continue;
    const c = characters.get(accountId);
    if (c?.supportChat) return closeSupportChat(c);
    links.delete(accountId);
  }
  return [];
}

/** Restwartezeit in ms (0 = frei); setzt die Sperre, wenn frei */
function takeLineCooldown(accountId: number, now: number): number {
  const last = lastLine.get(accountId) ?? 0;
  if (now - last < SUPPORT_CHAT_COOLDOWN_MS) return SUPPORT_CHAT_COOLDOWN_MS - (now - last);
  lastLine.set(accountId, now);
  return 0;
}

/**
 * Chatzeile im Support-Chat (normaler Chat ohne „/“ oder Eingabe in der Support-App bei Chats ohne Ticket):
 * an beide Partner (Bestandsformat „Account: Text“), bei Ticket-Chats speichern und in offene Ticket-Ansichten pushen,
 * bei Chats ohne Ticket in den Verlauf der App des Teammitglieds.
 */
export async function supportChatLine(c: Character, raw: string, now = Date.now()): Promise<void> {
  const text = cleanText(raw, TICKET_LIMITS.text);
  if (!text) return;
  const partner = partnerOf(c);
  if (!partner || !partner.supportChat) {
    notify(c.player, 'red', 'Support Chat', 'Dein Gesprächspartner ist nicht mehr im Chat. Mit /close beendest du den Chat.', 10);
    return;
  }
  if (takeLineCooldown(c.accountId, now) > 0) {
    notify(c.player, 'red', 'Support Chat', 'Bitte nicht so schnell schreiben.', 3);
    return;
  }
  const line = `${acc(c)}: ${text}`;
  notify(partner.player, 'purple', 'Support Chat', line, 60);
  notify(c.player, 'purple', 'Support Chat', line, 60);

  const link = links.get(c.accountId);
  if (!link) return; // Chat ohne Verknüpfung (nur Flags gesetzt) – wie im Bestand nur weiterleiten
  const team = link.role === 'support' ? c : partner;
  if (link.ticketId !== null) {
    await storeAndPush(link.ticketId, link.role === 'support' ? 'support' : 'player', c, text, team);
    return;
  }
  const lines = transcripts.get(team.accountId) ?? [];
  lines.push({ from: acc(c), team: c === team, text, time: clock(new Date(now)) });
  if (lines.length > LIVE_LINES) lines.splice(0, lines.length - LIVE_LINES);
  transcripts.set(team.accountId, lines);
  sendSupportChatState(team);
}

/**
 * Antwort aus der Ticket-App (runTicketAction 'reply', dort schon gespeichert) beim Spieler als Chatzeile zeigen,
 * wenn er gerade im Chat zu diesem Ticket ist. Liefert true, wenn so zugestellt (sonst klassische Benachrichtigung).
 */
export function deliverTicketReplyToChat(author: Character, ticketId: number, replier: Character, text: string): boolean {
  if (!author.supportChat || links.get(author.accountId)?.ticketId !== ticketId) return false;
  const line = `${acc(replier)}: ${text}`;
  notify(author.player, 'purple', 'Support Chat', line, 60);
  const partner = partnerOf(author);
  if (partner && partner !== author) notify(partner.player, 'purple', 'Support Chat', line, 60);
  if (partner !== replier) notify(replier.player, 'purple', 'Support Chat', line, 60);
  return true;
}

/** Nachricht ins Ticket schreiben und an alle Team-Ansichten mit diesem offenen Ticket schicken */
async function storeAndPush(ticketId: number, kind: TicketMessageKind, author: Character, text: string, errorTo?: Character): Promise<void> {
  let id: number;
  try {
    id = await addTicketMessage(ticketId, kind, author.accountId, nameOf(author), text);
  } catch (e) {
    log.error(`Support-Chat-Nachricht zu Ticket #${ticketId} konnte nicht gespeichert werden`, e);
    if (errorTo) notify(errorTo.player, 'red', 'Support', `Die Chatnachricht konnte nicht im Ticket #${ticketId} gespeichert werden.`, 10);
    return;
  }
  pushTicketMessage(ticketId, { id, kind, authorName: nameOf(author), text, createdAt: formatGermanDateTime(new Date()) });
}

function storeSystem(ticketId: number, author: Character, text: string): void {
  void storeAndPush(ticketId, 'system', author, text);
}

/** Push an alle Teammitglieder, deren Support-App gerade dieses Ticket zeigt (interne Notizen laufen hier nie durch) */
export function pushTicketMessage(ticketId: number, message: TicketMessage): void {
  if (message.kind === 'internal') return;
  const payload = JSON.stringify({ ticketId, message });
  for (const viewer of characters.values()) {
    const p = viewer.player;
    if (p.data.get(OPEN_TICKET_KEY) === ticketId && can(p, SUPPORT_USE_RIGHT)) p.triggerEvent('laptop_support_setData', 'ticketMessage', payload);
  }
}

/** Merkt, welches Ticket die Support-App des Spielers zeigt (Ziel der Pushes) */
export function markOpenTicket(p: IvPlayer, ticketId: number): void {
  p.data.set(OPEN_TICKET_KEY, ticketId);
}

/** Zustand des laufenden Chats an die Support-App des Teammitglieds (null = kein Chat) */
export function sendSupportChatState(team: Character): void {
  const p = team.player;
  const link = links.get(team.accountId);
  if (!team.supportChat || !link || link.role !== 'support' || !can(p, SUPPORT_USE_RIGHT)) {
    p.triggerEvent('laptop_support_setData', 'liveChat', 'null');
    return;
  }
  const partner = characters.get(link.partnerAccountId);
  p.triggerEvent(
    'laptop_support_setData',
    'liveChat',
    JSON.stringify({
      ticketId: link.ticketId,
      partnerName: partner ? nameOf(partner) : team.supportAccountName,
      partnerAccount: team.supportAccountName,
      lines: link.ticketId === null ? (transcripts.get(team.accountId) ?? []) : [],
    }),
  );
}

/** Eingabe in der Support-App bei einem Chat ohne Ticket (Ticket-Chats antworten über „An Spieler senden“) */
export async function supportChatAppLine(c: Character, raw: string): Promise<void> {
  const link = links.get(c.accountId);
  if (!c.supportChat || !link || link.role !== 'support') {
    notify(c.player, 'red', 'Support', 'Du hast keinen laufenden Support-Chat.', 5);
    sendSupportChatState(c);
    return;
  }
  if (link.ticketId !== null) {
    notify(c.player, 'red', 'Support', `Antworten zu Ticket #${link.ticketId} bitte über die Ticketansicht senden.`, 8);
    return;
  }
  await supportChatLine(c, raw);
}

/** Nur für Tests: alle Verknüpfungen, Verläufe und Sperren löschen */
export function clearSupportChatState(): void {
  links.clear();
  transcripts.clear();
  lastLine.clear();
}
