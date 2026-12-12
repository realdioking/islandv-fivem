import { stopAnimation } from '../character/animation';
import { characterOf, characters, type Character } from '../character/character';
import { findCharacterByAccountName, rpLabel, rpName } from '../character/lookup';
import { logAdmin } from '../admin/log';
import { teamRecipients } from '../admin/commands/shared';
import { supportCalls, type SupportCall } from '../admin/support';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { createLogger } from '../core/logger';
import { announceAll, notify } from '../core/notify';
import { adminLevel } from '../core/permissions';
import { isConnected, type IvPlayer } from '../core/player';
import { removeMedicCallsOf } from '../death/medic-calls';
import { forgetLastHit } from '../weapons/damage';
import { arg } from '../../shared/validation';
import { can, defineRights } from '../core/rights';
import { addTicketMessage, assignTicket, setTicketStatus } from './ticket-store';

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
});
const CHAT_STARTED = 'Der Chat wurde gestartet! Anworten per normalem Chat! Mit /close kann der Chat beendet werden!';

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
}
export function ticketList(format: 'home' | 'afterRemove'): SupportTicketData[] {
  return [...supportCalls.values()].map((s) => ({
    id: s.id,
    charName: s.name,
    reason: format === 'home' ? `Zeitpunkt: ${hms(s.time)} - ${s.text}` : `${dmyDash(s.time)} - ${s.text}`,
  }));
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
export async function acceptTicket(p: IvPlayer, c: Character, ticketId: number): Promise<void> {
  const t = supportCalls.get(ticketId);
  if (!t) return;
  for (const author of ticketAuthors(t)) {
    notify(author.player, 'green', 'Support', 'Deine Supportanfrage wird bearbeitet!');
    if (t.worker === '') {
      t.worker = fullName(c);
      t.text = `Bearbeiter: ${t.worker} - ${t.text}`;
    }
    for (const r of teamRecipients(4)) {
      notify(r.player, 'orange', 'Support', `${fullName(c)}(${acc(p)}) bearbeitet das Ticket von ${t.name}(${t.accname})`, 15);
    }
  }
  // Gespeichertes Ticket: nur übernehmen, wenn es noch niemandem (oder schon diesem Teammitglied) gehört
  if (t.ticketId !== undefined && (await assignTicket(t.ticketId, c.accountId, fullName(c), false))) {
    await addTicketMessage(t.ticketId, 'system', c.accountId, fullName(c), `${fullName(c)} hat das Ticket übernommen.`);
  }
}

/** Support-Chat zwischen Teammitglied und den (online) Erstellern starten; `accName` = Account des Erstellers */
export function startSupportChat(p: IvPlayer, c: Character, authors: readonly Character[], accName: string): void {
  for (const author of authors) {
    if (author.supportChat) {
      notify(p, 'red', 'Support', 'Es wurde bereits ein Chat gestartet!');
      return;
    }
    notify(author.player, 'orange', 'Support', CHAT_STARTED, 20);
    notify(p, 'orange', 'Support', CHAT_STARTED, 20);
    author.supportChat = true;
    c.supportChat = true;
    c.supportAccountName = accName;
    author.supportAccountName = acc(p);
  }
}

export function startTicketChat(p: IvPlayer, c: Character, ticketId: number): void {
  const t = supportCalls.get(ticketId);
  if (!t) return;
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

export function teleportToTicket(p: IvPlayer, c: Character, ticketId: number): void {
  if (!c.aduty) return notify(p, 'red', 'Support', 'Du bist nicht im Admindienst!');
  const t = supportCalls.get(ticketId);
  if (!t) return;
  teleportAdminTo(p, c, t, `${t.name}(${t.accname})`);
}

export function endChat(p: IvPlayer, c: Character, other: Character): void {
  notify(other.player, 'orange', 'Support', 'Der Chat wurde beendet!');
  notify(p, 'orange', 'Support', 'Der Chat wurde beendet!');
  other.supportChat = false;
  c.supportChat = false;
  c.supportAccountName = '';
  other.supportAccountName = '';
}

export async function removeTicket(p: IvPlayer, c: Character, ticketId: number): Promise<void> {
  const t = supportCalls.get(ticketId);
  if (t) {
    for (const author of ticketAuthors(t)) {
      notify(author.player, 'orange', 'Support', 'Dein Ticket wurde geschlossen', 10);
      for (const r of teamRecipients(4)) {
        notify(r.player, 'orange', 'Support', `${fullName(c)}(${acc(p)}) hat das Ticket von ${t.name}(${t.accname}) geschlossen!`, 15);
      }
      if (c.supportChat) endChat(p, c, author);
    }
    supportCalls.delete(t.id);
    if (t.ticketId !== undefined && (await setTicketStatus(t.ticketId, 'done'))) {
      await addTicketMessage(t.ticketId, 'system', c.accountId, fullName(c), `${fullName(c)} hat das Ticket als erledigt geschlossen.`);
    }
  }
  p.triggerEvent('laptop_support_setData', 'ticket', JSON.stringify(ticketList('afterRemove')));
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
  if (c.supportChat) {
    notify(p, 'red', 'Support', 'Es wurde bereits ein Chat gestartet!');
    return;
  }
  notify(t.player, 'orange', 'Support', CHAT_STARTED, 20);
  notify(p, 'orange', 'Support', CHAT_STARTED, 20);
  t.supportChat = true;
  c.supportChat = true;
  c.supportAccountName = accName;
  t.supportAccountName = acc(p);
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

  onClient('laptop_support_supporthomeActive', [], team((p) => p.triggerEvent('laptop_support_setData', 'ticket', JSON.stringify(ticketList('home')))));
  onClient('laptop_support_supportplayerlistActive', [], team((p) => p.triggerEvent('laptop_support_setData', 'player', JSON.stringify(playerList()))));
  onClient('laptop_support_supportteamActive', [], team((p) => p.triggerEvent('laptop_support_setData', 'team', JSON.stringify(teamList()))));
}
