import { stopAnimation } from '../character/animation';
import { characterOf, characters, type Character } from '../character/character';
import { findCharacterByAccountName, rpLabel, rpName } from '../character/lookup';
import { logAdmin } from '../admin/log';
import { teamRecipients } from '../admin/commands/shared';
import { removeLiveSupportCallsOf, supportCalls, type SupportCall } from '../admin/support';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { announceAll, notify } from '../core/notify';
import { adminLevel } from '../core/permissions';
import { isConnected, type IvPlayer } from '../core/player';
import { removeMedicCallsOf } from '../death/medic-calls';
import { forgetLastHit } from '../weapons/damage';
import { arg } from '../../shared/validation';
import { can, defineRights } from '../core/rights';
import { closeSupportChat, openSupportChat, sendSupportChatState, supportChatAppLine } from './support-chat';

/**
 * PLY-11 Laptop – Support-Computer (RemoteEvent/Laptop/Apps/LaptopSupportEvent.cs, Handler/Laptop/Service/SupportCallHandler.cs).
 * Die Ticketliste (Var.supportCalls) liegt schon in src/server/admin/support.ts (gefüllt von /support) und wird hier genutzt.
 *
 * Abweichungen mit Grund:
 * - SICHERHEIT: acceptTicket, chat, teleport (Ticket), removeTicket und die drei Listen hatten keine Rechteprüfung – jeder
 *   Spieler konnte Tickets schließen, sich zu Ticket-Positionen teleportieren, Support-Chats öffnen und Accountnamen/
 *   Voice-IDs aller Spieler abrufen. Jetzt ab Teamlevel 3 (Mindestlevel, ab dem die App im Laptop erscheint).
 * - BUG: removeTicket entfernte das Ticket nur, wenn der Ersteller online war (Löschung lag in der Namensschleife) –
 *   Tickets von Spielern, die den Server verlassen hatten, blieben für immer stehen. Jetzt wird immer entfernt.
 * - BUG: Kick/Bann schickten die Server-Ansage einmal pro Spieler (n-fach) und auch, wenn der Account nicht online war
 *   (mit leerem Namen). Jetzt genau einmal und nur, wenn der Spieler gefunden wurde.
 * - Bann: `account.banned` per Account-ID statt `username LIKE '…'` (LIKE mit `_`/`%` traf andere Accounts).
 * - Revive: zusätzlich offene LSMC-Rufe des Spielers entfernen und den letzten Treffer vergessen (wie die Behandlung).
 *
 * 12.12.2026 (Ticketsystem, laptop/tickets.ts): Live-Einträge mit `ticketId` schreiben Annehmen (→ übernommen,
 * „in Bearbeitung“) und Beenden (→ „erledigt“) ins gespeicherte Ticket mit. Teleport und Chat sind als
 * teleportAdminTo/startSupportChat herausgelöst und werden von der Ticket-App mitbenutzt.
 *
 * 12.12.2026 (Prüfung): Die Legacy-Events acceptTicket/chat/teleport/removeTicket laufen bei gespeicherten Tickets über
 * runTicketAction (eigenes/freies Ticket oder support.ticketOverride, Admin-Log) und bei reinen Live-Einträgen über
 * dieselbe Regel (mayEditLive). Annehmen meldet erst nach erfolgreicher Übernahme; ein laufender Chat des
 * Teammitglieds wird nicht mehr überschrieben; Live-Einträge ohne Ticket fallen beim Verlassen des Spielers weg.
 */
const log = createLogger('laptop-support');
/** Mindest-Teamlevel der Support-App (Objects/Laptop.getData: ab 3 mit Laptop, ab 4 ohne) */
export const SUPPORT_MIN_LEVEL = 3;
export const SUPPORT_RIGHTS = defineRights('Support', {
  use: { label: 'Laptop-App Support – Tickets annehmen/bearbeiten, Spieler- und Teamliste', minRank: SUPPORT_MIN_LEVEL },
  teleportToPlayer: { label: 'Support-App – zu Spieler teleportieren (im Admindienst)', minRank: 1 },
  teleportPlayerToMe: { label: 'Support-App – Spieler zu sich holen', minRank: 1 },
  toggleChat: { label: 'Support-App – Chat mit Spieler öffnen/schließen (im Admindienst)', minRank: 1 },
  kick: { label: 'Support-App – Spieler kicken', minRank: 3 },
  ban: { label: 'Support-App – Spieler bannen', minRank: 4 },
  revive: { label: 'Support-App – Spieler wiederbeleben', minRank: 4 },
  /** 13.12.2026 (laptop/support-moneyflow.ts): Standard ab dem Level, das Tickets bearbeitet (support.use) */
  moneyflow: { label: 'Support-App – Geldfluss-Auswertung (Zu-/Abgänge je Spieler, Top-10 Zuwächse)', minRank: SUPPORT_MIN_LEVEL },
});
/**
 * Rechte des Ticketsystems (laptop/tickets.ts, dort weiter exportiert). Seit 12.12.2026 hier definiert, weil auch die
 * Live-Liste (acceptTicket/removeTicket ohne gespeichertes Ticket) support.ticketOverride prüft – Schlüssel unverändert.
 */
export const TICKET_RIGHTS = defineRights('Support', {
  ticketNotes: { label: 'Support-Tickets – interne Notizen sehen und schreiben', minRank: SUPPORT_MIN_LEVEL },
  ticketOverride: { label: 'Support-Tickets – Tickets anderer Teammitglieder übernehmen, abgeben, beantworten und Status ändern', minRank: 5 },
});

const pad = (n: number) => String(n).padStart(2, '0');
const hms = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const dmyDash = (d: Date) => `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${hms(d)}`;
const fullName = (c: Character) => `${c.firstname} ${c.lastname}`;
const acc = (p: IvPlayer) => p.accountName ?? '';

/** Ersteller eines Tickets (Bestand: Vergleich "Vorname Nachname" ohne Groß-/Kleinschreibung) */
function ticketAuthors(t: SupportCall): Character[] {
  const name = t.name.toLowerCase();
  return [...characters.values()].filter((c) => fullName(c).toLowerCase() === name);
}
/** Online-Charakter per Accountname (Eingabe getrimmt, Groß-/Kleinschreibung egal) */
const byAccount = (name: string) => findCharacterByAccountName(name.trim());

export interface SupportTicketData {
  id: number;
  charName: string;
  reason: string;
  /** gespeichertes Ticket (fehlt bei Live-Anfragen ohne Ticket – die zeigt die Support-App gesondert an) */
  ticketId?: number;
}
export function ticketList(format: 'home' | 'afterRemove'): SupportTicketData[] {
  return [...supportCalls.values()].map((s) => {
    const row: SupportTicketData = {
      id: s.id,
      charName: s.name,
      reason: format === 'home' ? `Zeitpunkt: ${hms(s.time)} - ${s.text}` : `${dmyDash(s.time)} - ${s.text}`,
    };
    if (s.ticketId !== undefined) row.ticketId = s.ticketId;
    return row;
  });
}
export function playerList() {
  return [...characters.values()].map((c) => ({ id: c.characterId, charName: fullName(c), accName: acc(c.player), voiceHash: c.teamspeakId }));
}
export function teamList() {
  const team = [...characters.values()]
    .filter((c) => adminLevel(c.player) >= 1)
    .map((c) => ({ id: c.characterId, charName: fullName(c), accName: acc(c.player), rank: adminLevel(c.player) }));
  // Bestand: Austausch-Sortierung absteigend nach Rang (gleiche Reihenfolge bei gleichem Rang wie im Original)
  for (let i = 0; i < team.length - 1; i++) {
    for (let j = i + 1; j < team.length; j++) {
      if (team[i]!.rank < team[j]!.rank) [team[i], team[j]] = [team[j]!, team[i]!];
    }
  }
  return team;
}

/* ---------- Tickets ---------- */

/**
 * Aktion am gespeicherten Ticket (12.12.2026). laptop/tickets.ts setzt hier beim Registrieren runTicketAction ein –
 * so laufen die Legacy-Events (acceptTicket, chat, teleport, removeTicket) über dieselbe Prüfung (eigenes/freies
 * Ticket oder support.ticketOverride, Admin-Log bei Eingriffen), ohne Importzyklus support.ts ↔ tickets.ts.
 */
export type StoredTicketAction = (
  p: IvPlayer,
  c: Character,
  ticketId: number,
  action: 'claim' | 'status' | 'teleport' | 'chat',
  value: string,
) => Promise<{ error: string } | { ok: string | null }>;
let storedTicketAction: StoredTicketAction | null = null;
export function setStoredTicketAction(fn: StoredTicketAction | null): void {
  storedTicketAction = fn;
}

/** Führt die Aktion am gespeicherten Ticket aus und meldet das Ergebnis; true bei Erfolg */
async function runStored(p: IvPlayer, c: Character, ticketId: number, action: Parameters<StoredTicketAction>[3], value = ''): Promise<boolean> {
  if (!storedTicketAction) {
    notify(p, 'red', 'Support', 'Das Ticketsystem ist gerade nicht verfügbar.');
    return false;
  }
  let result: Awaited<ReturnType<StoredTicketAction>>;
  try {
    result = await storedTicketAction(p, c, ticketId, action, value);
  } catch (e) {
    log.error(`Ticket-Aktion ${action} (#${ticketId}) über die Live-Liste fehlgeschlagen`, e);
    result = { error: 'Aktion fehlgeschlagen' };
  }
  if ('error' in result) {
    if (result.error) notify(p, 'red', 'Support', result.error);
    return false;
  }
  if (result.ok) notify(p, 'green', 'Support', result.ok);
  return true;
}

/**
 * Live-Eintrag ohne gespeichertes Ticket: dieselbe Regel wie runTicketAction – frei, eigenes oder mit
 * support.ticketOverride; Eingriffe in fremde Einträge landen im Admin-Log. Liefert false (mit Meldung) bei Verbot.
 */
function mayEditLive(p: IvPlayer, c: Character, t: SupportCall, what: string): boolean {
  if (t.workerAccountId === undefined || t.workerAccountId === c.accountId) return true;
  if (!can(p, TICKET_RIGHTS.ticketOverride)) {
    notify(p, 'red', 'Support', `Das Ticket bearbeitet bereits ${t.worker}.`);
    return false;
  }
  logAdmin(p, 'Ticket', `${fullName(c)}(${acc(p)}) hat bei der Live-Anfrage von ${t.name}(${t.accname}) (Bearbeiter ${t.worker}) ${what}.`, false);
  return true;
}

/** Bearbeiter im Live-Eintrag setzen (Textpräfix wie im Bestand, bei Übernahme ersetzt statt doppelt) */
function setLiveWorker(t: SupportCall, c: Character): void {
  const name = fullName(c);
  if (t.worker === '') t.text = `Bearbeiter: ${name} - ${t.text}`;
  else if (t.worker !== name) t.text = t.text.replace(`Bearbeiter: ${t.worker} - `, `Bearbeiter: ${name} - `);
  t.worker = name;
  t.workerAccountId = c.accountId;
}

export async function acceptTicket(p: IvPlayer, c: Character, ticketId: number): Promise<void> {
  const t = supportCalls.get(ticketId);
  if (!t) return;
  // 12.12.2026: erst übernehmen, nur bei Erfolg benachrichtigen (vorher „wird bearbeitet“ auch bei gescheiterter Übernahme)
  if (t.ticketId !== undefined) {
    // Gespeichertes Ticket: Prüfung, Systemnachricht und Benachrichtigungen übernimmt runTicketAction
    if (await runStored(p, c, t.ticketId, 'claim')) setLiveWorker(t, c);
    return;
  }
  if (!mayEditLive(p, c, t, 'die Bearbeitung übernommen')) return;
  setLiveWorker(t, c);
  for (const author of ticketAuthors(t)) notify(author.player, 'green', 'Support', 'Deine Supportanfrage wird bearbeitet!');
  // BUG (Bestand): Team-Hinweis kam einmal je gefundenem Ersteller (und gar nicht, wenn er offline war) – jetzt genau einmal
  for (const r of teamRecipients(4)) {
    notify(r.player, 'orange', 'Support', `${fullName(c)}(${acc(p)}) bearbeitet das Ticket von ${t.name}(${t.accname})`, 15);
  }
}

/**
 * Support-Chat zwischen Teammitglied und den (online) Erstellern starten; `accName` = Account des Erstellers.
 * 12.12.2026: bricht ab, wenn das Teammitglied oder ein Ersteller schon in einem Chat ist (vorher wurde der laufende
 * Chat des Teammitglieds überschrieben – der alte Gesprächspartner blieb im Chatmodus hängen). Liefert true bei Start.
 * 13.12.2026: `ticketId` verknüpft den Chat mit dem gespeicherten Ticket – Chatzeilen landen dann im Ticketverlauf und
 * live in der Support-App (laptop/support-chat.ts); null = Chat ohne Ticket (Verlauf nur in der App).
 */
export function startSupportChat(_p: IvPlayer, c: Character, authors: readonly Character[], accName: string, ticketId: number | null = null): boolean {
  return openSupportChat(c, authors, accName, ticketId);
}

export async function startTicketChat(p: IvPlayer, c: Character, ticketId: number): Promise<void> {
  const t = supportCalls.get(ticketId);
  if (!t) return;
  // 12.12.2026: gespeichertes Ticket über runTicketAction (gleiche Prüfung wie in der Ticket-App)
  if (t.ticketId !== undefined) {
    await runStored(p, c, t.ticketId, 'chat');
    return;
  }
  startSupportChat(p, c, ticketAuthors(t), t.accname);
}

/** Teleport des Teammitglieds an eine Ticket-Position (nur im Admindienst), alte Position wird gemerkt */
export function teleportAdminTo(p: IvPlayer, c: Character, pos: { x: number; y: number; z: number }, label: string): boolean {
  // Audit 12.12.2026: Teleport nur im Admindienst
  if (!c.aduty) {
    notify(p, 'red', 'Support', 'Du bist nicht im Admindienst!');
    return false;
  }
  c.supportLocation = p.position;
  p.position = { x: pos.x, y: pos.y, z: pos.z };
  logAdmin(p, 'Teleport', `${rpLabel(c)} hat sich zu ${label} teleportiert!`, true);
  return true;
}

export async function teleportToTicket(p: IvPlayer, c: Character, ticketId: number): Promise<void> {
  if (!c.aduty) return notify(p, 'red', 'Support', 'Du bist nicht im Admindienst!');
  const t = supportCalls.get(ticketId);
  if (!t) return;
  // 12.12.2026: gespeichertes Ticket über runTicketAction (gleiche Prüfung wie in der Ticket-App)
  if (t.ticketId !== undefined) {
    await runStored(p, c, t.ticketId, 'teleport');
    return;
  }
  teleportAdminTo(p, c, t, `${t.name}(${t.accname})`);
}

/**
 * Chat beenden (Bestandstexte). 13.12.2026: über closeSupportChat – setzt auch einen anderen Gesprächspartner von
 * `other` zurück (vorher blieb er im Chatmodus hängen) und schreibt bei Ticket-Chats das Ende in den Verlauf.
 */
export function endChat(_p: IvPlayer, c: Character, other: Character): void {
  const affected = new Set<Character>([...closeSupportChat(c), ...(other.supportChat ? closeSupportChat(other) : [other])]);
  for (const o of affected) notify(o.player, 'orange', 'Support', 'Der Chat wurde beendet!');
}

export async function removeTicket(p: IvPlayer, c: Character, ticketId: number): Promise<void> {
  const t = supportCalls.get(ticketId);
  if (t) await closeLive(p, c, t);
  p.triggerEvent('laptop_support_setData', 'ticket', JSON.stringify(ticketList('afterRemove')));
}

/**
 * 12.12.2026 (SICHERHEIT): Schließen prüfte nur support.use – jedes Teammitglied konnte fremde Tickets ohne
 * support.ticketOverride und ohne Admin-Log beenden. Gespeicherte Tickets laufen jetzt über runTicketAction (Status
 * „erledigt“: Prüfung, Systemnachricht, Spieler-Hinweis, Live-Eintrag entfernen), reine Live-Einträge über mayEditLive.
 */
async function closeLive(p: IvPlayer, c: Character, t: SupportCall): Promise<void> {
  if (t.ticketId !== undefined) {
    if (!(await runStored(p, c, t.ticketId, 'status', 'done'))) return;
    supportCalls.delete(t.id);
  } else {
    if (!mayEditLive(p, c, t, 'die Anfrage geschlossen')) return;
    supportCalls.delete(t.id);
    for (const author of ticketAuthors(t)) {
      notify(author.player, 'orange', 'Support', 'Dein Ticket wurde geschlossen', 10);
      if (c.supportChat) endChat(p, c, author);
    }
  }
  // BUG (Bestand): Team-Hinweis kam einmal je gefundenem Ersteller – jetzt genau einmal
  for (const r of teamRecipients(4)) {
    notify(r.player, 'orange', 'Support', `${fullName(c)}(${acc(p)}) hat das Ticket von ${t.name}(${t.accname}) geschlossen!`, 15);
  }
}

/* ---------- Spieler ---------- */
export function teleportToPlayer(p: IvPlayer, c: Character, accName: string): void {
  if (!can(p, SUPPORT_RIGHTS.teleportToPlayer) || !c.aduty) return;
  const t = byAccount(accName);
  if (!t) return;
  c.supportLocation = p.position;
  const tp = t.player.position;
  p.position = { x: tp.x + 1, y: tp.y, z: tp.z };
  p.dimension = t.player.dimension;
  notify(p, 'yellow', 'Teleport', `Du hast dich zu ${fullName(t)}(${accName}) teleportiert!`);
  notify(t.player, 'purple', 'Teleport', `${acc(p)} hat sich zu dir teleportiert!`);
  logAdmin(p, 'Teleport', `${rpLabel(c)} hat sich zu ${rpLabel(t)} teleportiert!`, true);
}

export function teleportPlayerToMe(p: IvPlayer, c: Character, accName: string): void {
  if (!can(p, SUPPORT_RIGHTS.teleportPlayerToMe)) return;
  const t = byAccount(accName);
  if (!t || !c.aduty) return;
  t.player.position = p.position;
  t.player.dimension = p.dimension;
  notify(p, 'purple', 'Teleport', `Du hast ${rpLabel(t)} zu dir teleportiert!`);
  notify(t.player, 'purple', 'Teleport', `${acc(p)} hat dich zu sich teleportiert!`);
  logAdmin(p, 'Teleport', `${rpLabel(c)} hat ${rpLabel(t)} zu sich teleportiert!`, true);
}

export function toggleChat(p: IvPlayer, c: Character, accName: string): void {
  if (!can(p, SUPPORT_RIGHTS.toggleChat) || !c.aduty) return;
  const t = byAccount(accName);
  if (!t) return;
  if (t.supportChat) {
    endChat(p, c, t);
    return;
  }
  // 13.12.2026: Chat aus der Spielerliste ist kein Ticket-Chat (Verlauf nur in der Support-App, keine Speicherung)
  openSupportChat(c, [t], accName, null);
}

const reasonOrDefault = (r: string) => (r.trim().length === 0 ? 'Kein Grund angegeben' : r);

export function kickPlayer(p: IvPlayer, c: Character, accName: string, reasonIn: string): void {
  if (!can(p, SUPPORT_RIGHTS.kick)) return;
  const reason = reasonOrDefault(reasonIn);
  const t = byAccount(accName);
  if (!t) return;
  const { firstname, lastname } = t;
  const forum = acc(t.player);
  const targetLabel = rpLabel(t);
  t.player.kick('Du wurdest gekickt!');
  notify(p, 'red', 'Kick', `Du hast ${forum} gekickt!`);
  logAdmin(p, 'Kick', `${rpLabel(c)} hat ${targetLabel} gekickt!`, true);
  announceAll('KICK', `Der Spieler ${firstname} ${lastname} wurde von ${acc(p)} vom Server Gekickt! Grund: ${reason}`, '773f3f', 20);
  for (const r of teamRecipients(3)) notify(r.player, 'red', 'Kick', `${rpLabel(c)} hat ${firstname} ${lastname}(${forum}) gekickt!`, 15);
}

export async function banPlayer(p: IvPlayer, c: Character, accName: string, reasonIn: string): Promise<void> {
  if (!can(p, SUPPORT_RIGHTS.ban)) return;
  const reason = reasonOrDefault(reasonIn);
  const t = byAccount(accName);
  if (!t) return;
  // 13.12.2026: nie sich selbst dauerhaft bannen (wie /ban und Zeitbann) – auch nicht auf dem Testserver
  if (t.accountId === p.accountId) return notify(p, 'red', 'Bann', 'Du kannst dich nicht selbst bannen!');
  const { firstname, lastname } = t;
  const forum = acc(t.player);
  await db().execute('UPDATE `account` SET `banned` = 1 WHERE `id` = ?', [t.accountId]);
  notify(p, 'red', 'Bann', `Du hast ${forum} gebannt!`);
  logAdmin(p, 'Kick', `${rpLabel(c)} hat ${rpLabel(t)} gebannt!`, true);
  t.player.dimension = 100;
  // Bestand: SendChatMessage("Du wurdest gebannt!") (Chat war ausgeblendet) + GTA-Feed "BANN" – wie /ban
  notify(t.player, 'red', 'Bann', 'BANN');
  const target = t.player;
  setTimeout(() => isConnected(target) && target.kick('Du wurdest gebannt!'), 10_000);
  announceAll('BANN', `Der Spieler ${firstname} ${lastname} wurde von ${rpName(c)} vom Server Gebannt! Grund: ${reason}`, '773f3f', 20);
  for (const r of teamRecipients(1)) notify(r.player, 'red', 'Bann', `${rpLabel(c)} hat ${firstname} ${lastname}(${forum}) gebannt!`, 15);
}

export function revivePlayer(p: IvPlayer, c: Character, accName: string): void {
  if (!can(p, SUPPORT_RIGHTS.revive)) return;
  const t = byAccount(accName);
  if (!t) return;
  const tp = t.player;
  t.dead = false;
  t.revived = false;
  t.respawn = false;
  t.deathTime = 0;
  t.respawnTime = 0;
  tp.setHealth(100);
  t.health = 100;
  t.foodLevel = 100;
  t.thirstLevel = 100;
  notify(p, 'green', 'Admin', `${acc(tp)} wurde wiederbelebt!`);
  notify(tp, 'green', 'Leben', 'Dir wurde eine neue Chance gewährt!');
  logAdmin(p, 'Revive', `${rpLabel(c)} hat ${rpLabel(t)} wiederbelebt!`, true);
  stopAnimation(t);
  tp.setShared('dead', false);
  tp.setShared('stabilisiert', false);
  tp.setShared('player_freeze', false);
  tp.triggerEvent('player_setDeath', false);
  tp.triggerEvent('death_godmode', false);
  tp.triggerEvent('window_force', 'Deathscreen');
  tp.triggerEvent('mouse_set', false);
  t.itemUse = false;
  removeMedicCallsOf(t);
  forgetLastHit(t);
}

/* ---------- Registrierung ---------- */
export function registerLaptopSupport(): void {
  /** Charakter geladen und Teamlevel der App (SEC: Bestand ohne Prüfung) */
  const team =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c && can(p, SUPPORT_RIGHTS.use)) await fn(p, c, ...a);
    };
  /** Charakter geladen; Rechte prüft der Handler wie im Original selbst */
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  const ticket = arg.int(0, 2_147_483_647);
  /** Accountname: leer/nur Leerzeichen → Bestand bricht ab */
  const account = arg.optional(arg.str(64), '');
  const reason = arg.optional(arg.str(256), '');
  const withAccount =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, name: string, ...a: A) => unknown) =>
    (p: IvPlayer, c: Character, name: string, ...a: A) =>
      name.trim().length === 0 ? undefined : fn(p, c, name, ...a);

  onClient('laptop_support_acceptTicket', [ticket] as const, team(acceptTicket));
  onClient('laptop_support_chat', [ticket] as const, team(startTicketChat));
  onClient('laptop_support_teleport', [ticket] as const, team(teleportToTicket));
  onClient('laptop_support_removeTicket', [ticket] as const, team(removeTicket));
  onClient('laptop_support_teleport_player', [account] as const, withChar(withAccount(teleportToPlayer)));
  onClient('laptop_support_teleport_player_to_me', [account] as const, withChar(withAccount(teleportPlayerToMe)));
  onClient('laptop_support_toggle_chat', [account] as const, withChar(withAccount(toggleChat)));
  onClient('laptop_support_kick', [account, reason] as const, withChar(withAccount(kickPlayer)));
  onClient(
    'laptop_support_ban',
    [account, reason] as const,
    withChar(
      withAccount(async (p, c, name, r: string) => {
        await banPlayer(p, c, name, r).catch((e) => log.error('Bann fehlgeschlagen', e));
      }),
    ),
  );
  onClient('laptop_support_revive', [account] as const, withChar(withAccount(revivePlayer)));

  onClient(
    'laptop_support_supporthomeActive',
    [],
    team((p, c) => {
      // 13.12.2026: laufenden Support-Chat in der App anzeigen (laptop/support-chat.ts)
      sendSupportChatState(c);
      p.triggerEvent('laptop_support_setData', 'ticket', JSON.stringify(ticketList('home')));
    }),
  );
  // 13.12.2026 (Support-Chat in der App): Zeile bei Chats ohne Ticket senden, Chat aus der App beenden
  onClient('laptop_support_chat_send', [arg.str(1000)] as const, team((_p, c, text: string) => supportChatAppLine(c, text)));
  onClient(
    'laptop_support_chat_end',
    [],
    team((_p, c) => {
      if (!c.supportChat) return sendSupportChatState(c);
      for (const o of closeSupportChat(c)) notify(o.player, 'orange', 'Support', 'Der Chat wurde beendet!');
    }),
  );
  onClient('laptop_support_supportplayerlistActive', [], team((p) => p.triggerEvent('laptop_support_setData', 'player', JSON.stringify(playerList()))));
  onClient('laptop_support_supportteamActive', [], team((p) => p.triggerEvent('laptop_support_setData', 'team', JSON.stringify(teamList()))));

  // 12.12.2026: Live-Anfragen ohne gespeichertes Ticket beim Verlassen entfernen (sonst nie aufgeräumt)
  hooks.playerLeaving.add('laptop-support-live', (p) => removeLiveSupportCallsOf(p.accountName ?? ''));
  // 13.12.2026: Support-Chat beim Verlassen beenden – vorher blieb der Gesprächspartner im Chatmodus (alle Befehle gesperrt)
  hooks.playerLeaving.add('laptop-support-chat', (p) => {
    const c = characterOf(p);
    if (!c?.supportChat) return;
    for (const o of closeSupportChat(c)) {
      if (o !== c) notify(o.player, 'orange', 'Support', 'Der Chat wurde beendet – dein Gesprächspartner hat den Server verlassen.');
    }
  });
}
