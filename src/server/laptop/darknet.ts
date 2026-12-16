import { characterOf, characters, type Character } from '../character/character';
import { hooks } from '../core/hooks';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { logFractionActivity } from '../core/gamelog';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { capExemptRank, isFmedicCapReached, releaseFractionRoles } from '../fraction/core';
import { arg } from '../../shared/validation';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import { inviteCapError, memberCap } from '../fraction/member-cap';
import { inviteLevelError, kickSperre } from '../fraction/recruit';
import { actorOf, releaseServiceIdentity } from '../fraction/service-identity';
import { BAD_FRACTION_MIN } from '../../shared/fractions';
import { registerLaptopInvites, sendFractionInvite } from './invites';
import { changeMemberRank, notMember, offlineCharacter, onlineCharacterIn } from './staff';
import { dbNum as n, dbBool as bool } from '../core/db-values';
import { gangStaffTools } from '../fraction/org-activity';
import { logService } from '../fraction/service-log';
import { rankName } from '../fraction/rank-name-store';
import { memberRight, type MemberRight } from '../fraction/member-rights';
import { manageFlags, RANK_HIDDEN_FRACTION, RIGHT_FMEDIC, RIGHT_MEMBER_INVITE, RIGHT_MEMBER_KICK, RIGHT_MEMBER_RANK, RIGHT_MEMBER_RANKS_VIEW } from './management-rights';

/**
 * PLY-11 Laptop – DARKNET (RemoteEvent/Laptop/Apps/LaptopDarknetEvent.cs): Mitgliederverwaltung der Gangs (Fraktion ≥ 11).
 *
 * Abweichungen mit Grund:
 * - SICHERHEIT kick: Der Bestand prüfte keinen Rang – jedes Mitglied konnte (online) jedes andere Mitglied der eigenen
 *   Fraktion kündigen; offline gab es gar keine Prüfung: jeder Spieler (auch ohne Fraktion) konnte jeden Offline-Spieler
 *   jeder Fraktion (auch LSPD/FIB) per Account-ID entlassen und mit 7 Tagen Fraktionssperre belegen. Jetzt: nur
 *   Gang-Leitung (Fraktion ≥ 11, Rang ≥ 10), Ziel in derselben Fraktion und mit niedrigerem Rang (wie die UI).
 * - SICHERHEIT up-/downrank: Ohne Prüfung der eigenen Fraktion – Staatsfraktions-Leitungen (Rang ≥ 10) konnten über
 *   diese Events Ränge in ihrer Staatsfraktion ändern. Jetzt nur Fraktion ≥ 11. Downrank verlangt jetzt einen
 *   niedrigeren Rang als den eigenen (Bestand: auch gleichrangige Leitung, UI: nur niedrigere).
 * - SICHERHEIT fmedic: Keine Fraktionsprüfung – jedes Mitglied ab Rang 11 irgendeiner Fraktion konnte jedem Spieler
 *   (online/offline) Feldmedic geben oder nehmen. Jetzt nur eigene Gang (Fraktion ≥ 11, Rang ≥ 11), Ziel in derselben
 *   Fraktion; das FMEDIC-Cap gilt nur für Ausführende unter Rang 10 (capExemptRank) – da hier Rang 11 Pflicht ist, greift es wie im Original nie.
 * - SICHERHEIT addMember: Einladungen werden serverseitig gemerkt (siehe invites.ts).
 * - BUG kick (online): `duty`/`fmedic` wurden nur im Speicher zurückgesetzt, nicht in der Datenbank – nach dem Neuladen
 *   war der Gekündigte weiter Feldmedic. Jetzt wie beim Offline-Kick auch in der Datenbank.
 * - BUG manageActive: `fmedic` fehlte in der Liste (immer false) – der FMEDIC-Knopf zeigte nie den echten Zustand.
 * - SQL parametrisiert (Bestand: Stringverkettung).
 */
export { BAD_FRACTION_MIN }; // 13.12.2026: zentral in shared/fractions.ts (isBadFraction)
const DENIED = 'Du bist dazu nicht berechtigt!';

const fullName = (c: { firstname: string; lastname: string }) => `${c.firstname} ${c.lastname}`;

/** Funk-Anzeige (Bestand: SharedData funkKanal; fehlt/−1 → "Aus", 0 → "N/A", sonst Kanal) */
export function funkStatus(c: Character): string {
  const raw = c.player.serverShared('funkKanal');
  const kanal = raw === undefined || raw === null ? -1 : Number(raw);
  if (kanal === -1) return 'Aus';
  if (kanal !== 0 && Number.isFinite(kanal)) return String(kanal);
  return 'N/A';
}

export interface BadfracMemberData {
  id: number;
  name: string;
  rank: number;
  /** RANKNAMES 15.12.2026: Bezeichnung (leer, wenn der Rang verborgen ist) */
  rankname: string | null;
  phone: number;
  funkChannel: string;
}
/** memberCap (13.12.2026): Mitgliederobergrenze der Bad-Fraktionen (fraction.memberCapBad), 0 = unbegrenzt – Anzeige „x / Cap“ */
export async function darknetOverview(c: Character): Promise<{ total: number; online: number; memberCap: number; members: BadfracMemberData[] }> {
  const members: BadfracMemberData[] = [];
  let total = 0;
  if (c.fractionId >= BAD_FRACTION_MIN) {
    const add = (o: Character, rank: number, shown = true) => members.push({ id: o.characterId, name: fullName(o), phone: o.phoneNumber, rank, rankname: shown ? rankName(c.fractionId, rank) || null : null, funkChannel: funkStatus(o) });
    for (const o of characters.values()) {
      if (o.fractionId !== c.fractionId) continue;
      if (c.fractionId === RANK_HIDDEN_FRACTION) {
        if (o.aduty) continue;
        // Fraktion 32: ohne Recht memberRanksView (Vorgabe Rang 10, FRAKRECHTE 16.12.2026) nur der eigene Rang
        const shown = memberRight(c, RIGHT_MEMBER_RANKS_VIEW) || o.characterId === c.characterId;
        add(o, shown ? o.fracRank : 0, shown);
      } else add(o, o.fracRank);
    }
    const [r] = await db().query('SELECT COUNT(*) AS n FROM `characters` WHERE `fractionID` = ?', [c.fractionId]);
    total = n(r?.n);
  }
  return { total, online: members.length, memberCap: memberCap(c.fractionId), members };
}

/** memberListData (LaptopLSPDEvent.cs) – alle Felder wie von Newtonsoft serialisiert */
export interface MemberListData {
  rank: number;
  rankname: string | null;
  dutyrank: string | null;
  name: string;
  id: number;
  number: number;
  codename: string | null;
  accountID: number;
  gtf: boolean;
  fmedic: boolean;
  civilduty: boolean;
  duty: boolean;
  specialduty: boolean;
  online: boolean;
  suspend: string | null;
}
const memberEntry = (e: { id: number; name: string; accountID: number; number: number; rank: number; fmedic: boolean; online: boolean; rankname?: string | null }): MemberListData => ({
  rank: e.rank,
  rankname: e.rankname ?? null, // RANKNAMES 15.12.2026
  dutyrank: null,
  name: e.name,
  id: e.id,
  number: e.number,
  codename: null,
  accountID: e.accountID,
  gtf: false,
  fmedic: e.fmedic,
  civilduty: false,
  duty: false,
  specialduty: false,
  online: e.online,
  suspend: null,
});

export async function darknetManage(c: Character) {
  let members: MemberListData[] = [];
  if (c.fractionId >= BAD_FRACTION_MIN) {
    const showRanks = c.fractionId !== RANK_HIDDEN_FRACTION || memberRight(c, RIGHT_MEMBER_RANKS_VIEW); // FRAKRECHTE 16.12.2026
    for (const o of characters.values()) {
      if (o.fractionId !== c.fractionId) continue;
      members.push(memberEntry({ id: o.characterId, name: fullName(o), accountID: o.accountId, number: o.phoneNumber, rank: showRanks ? o.fracRank : 0, rankname: showRanks ? rankName(c.fractionId, o.fracRank) || null : null, fmedic: o.fmedic, online: true }));
    }
    const rows = await db().query('SELECT `id`, `account_id`, `firstname`, `lastname`, `fracRank`, `phoneNumber`, `fmedic` FROM `characters` WHERE `fractionID` = ?', [c.fractionId]);
    for (const r of rows) {
      const id = n(r.id);
      if (members.some((m) => m.id === id)) continue;
      members.push(
        memberEntry({ id, name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`, accountID: n(r.account_id), number: n(r.phoneNumber), rank: showRanks ? n(r.fracRank) : 0, rankname: showRanks ? rankName(c.fractionId, n(r.fracRank)) || null : null, fmedic: bool(r.fmedic), online: false }),
      );
    }
    const byName = (a: MemberListData, b: MemberListData) => a.name.localeCompare(b.name, 'de');
    members = showRanks ? members.sort((a, b) => b.rank - a.rank || byName(a, b)) : members.sort(byName);
  }
  // ORGACT 14.12.2026: eigene Charakter-ID (Knopf „Aktivität“ beim eigenen Namen) und Knöpfe Aktivität/Protokoll (vorher fest 0)
  // FRAKRECHTE 16.12.2026: Einladen/Kündigen/Rang/F-Medic/Rangrechte nach Recht (Anzeige; der Server prüft je Aktion)
  const flags = manageFlags(c, c.fractionId >= BAD_FRACTION_MIN ? c.fractionId : -1);
  return { rank: c.fracRank, currentCharacterId: c.characterId, swatchief: false, hrtchief: false, sfchief: false, secrservchief: false, members, staffTools: gangStaffTools(c), ...flags };
}

/** FRAKRECHTE 16.12.2026: Gang-Verwaltung nach Recht (Vorgaben = bisherige Leitung ab Rang 10) statt fest isLead */
const canManage = (c: Character, right: MemberRight) => c.fractionId >= BAD_FRACTION_MIN && memberRight(c, right);

export async function addMember(p: IvPlayer, c: Character, playerName: string): Promise<void> {
  if (!canManage(c, RIGHT_MEMBER_INVITE)) return; // Recht memberInvite
  const wanted = playerName.toLowerCase();
  const t = [...characters.values()].find((o) => fullName(o).toLowerCase() === wanted);
  if (!t) return;
  // 13.12.2026: Mindest-Visum zentral (Rekrut ab Visum 3, vorher fest Level 7)
  const levelError = inviteLevelError(c.fractionId, t.level, fullName(t));
  if (levelError) return notify(p, 'red', 'Einladung', levelError);
  if (t.fractionId !== 0) return notify(p, 'red', 'Einladung', 'Die Person ist bereits wo eingestellt!');
  if (t.frakSperre && t.frakSperre.getTime() > Date.now()) {
    const days = Math.floor((t.frakSperre.getTime() - Date.now()) / 86_400_000);
    return notify(p, 'red', 'Einladung', `Der Spieler kann erst in ${days} Tagen wieder eingeladen werden!`);
  }
  // 13.12.2026: Mitglieder-Cap (fraction/member-cap.ts) – Vorprüfung; verbindlich geprüft wird beim Annehmen
  const capError = await inviteCapError(c.fractionId);
  if (capError) return notify(p, 'red', 'Einladung', capError);
  sendFractionInvite(t, c.fractionId, c); // Mindest-Visum und Cap werden beim Annehmen erneut geprüft
  logService(c, 'member_invite', '', fullName(t)); // ORGACT 14.12.2026: Protokoll der Gang-Leitung
  notify(p, 'green', 'Einladung', `Du hast ${playerName} eingeladen!`);
}


export async function kickMember(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  if (!canManage(c, RIGHT_MEMBER_KICK)) return notify(p, 'red', 'Berechtigung', DENIED); // Recht memberKick
  const t = onlineCharacterIn(accountId, c.fractionId); // Audit 12.12.2026: mehrere Charaktere je Account
  if (t) {
    if (c.fractionId !== t.fractionId || t.fracRank >= c.fracRank) return notify(p, 'red', 'Berechtigung', DENIED);
    logFractionActivity(t.characterId, false, t.fractionId);
    // Betreiberwunsch 12.12.2026: gestaffelte Sperre wie alle Fraktionen (vorher pauschal 7 Tage)
    const sperre = kickSperre(t.fractionId, t.fracRank, t.frakInvite);
    releaseFractionRoles(t);
    if (sperre) t.frakSperre = sperre;
    const left = t.fractionId;
    const rankBefore = t.fracRank; // ORGACT 14.12.2026: für das Protokoll
    t.fractionId = 0;
    t.duty = false;
    if (t.online) void hooks.fractionChanged.run(t.player); // ADMINTAG2
    t.fmedic = false;
    t.fracRank = 0;
    notify(p, 'red', 'Kündigung', `Du hast ${fullName(t)} gekündigt!`);
    logService(c, 'member_kick', `Rang ${rankBefore}`, fullName(t)); // ORGACT 14.12.2026: Protokoll der Gang-Leitung
    notify(t.player, 'red', 'Kündigung', `Du wurdest von ${fullName(c)} gekündigt!`);
    // 13.12.2026: jedes Verlassen gibt Dienstnummer/Codenamen frei (Betreiber „egal wie“) – zentraler Weg, in Bad-
    // Fraktionen normalerweise leer (dann nur eine Abfrage)
    await db().transaction(async (tx) => {
      await releaseServiceIdentity({ characterId: t.characterId, fractionId: left }, actorOf(c), 'leave', tx);
      await tx.execute(`UPDATE \`characters\` SET \`fractionID\` = NULL, \`fracRank\` = 0, \`duty\` = 0, \`fmedic\` = 0${sperre ? ', \`frakSperre\` = ?' : ''} WHERE \`id\` = ?`, [
        ...(sperre ? [toDbDateTime(sperre)] : []),
        t.characterId,
      ]);
    });
    // Gesamtprüfung 13.12.2026: Liste auch nach dem Kick eines Online-Mitglieds neu senden (vorher nur offline)
    p.triggerEvent('laptop_darknet_setManageActive', JSON.stringify(await darknetManage(c)));
    return;
  }
  const r = await offlineCharacter(accountId, '`id`, `firstname`, `lastname`, `fractionID`, `fracRank`, `frakInvite`', c.fractionId);
  if (!r) return notMember(p, accountId);
  if (n(r.fractionID) !== c.fractionId || n(r.fracRank) >= c.fracRank) return notify(p, 'red', 'Berechtigung', DENIED);
  const charId = n(r.id);
  logFractionActivity(charId, false, c.fractionId);
  const sperre = kickSperre(c.fractionId, n(r.fracRank), parseDbDate(r.frakInvite));
  // Bedingung auf die Fraktion: zwischen Abfrage und Update nicht anderswo eingetreten
  await db().transaction(async (tx) => {
    await releaseServiceIdentity({ characterId: charId, fractionId: c.fractionId, expectFraction: c.fractionId }, actorOf(c), 'leave', tx);
    await tx.execute(`UPDATE \`characters\` SET \`fractionID\` = NULL, \`fracRank\` = 0, \`duty\` = 0, \`fmedic\` = 0${sperre ? ', \`frakSperre\` = ?' : ''} WHERE \`id\` = ? AND \`fractionID\` = ?`, [
      ...(sperre ? [toDbDateTime(sperre)] : []),
      charId,
      c.fractionId,
    ]);
  });
  notify(p, 'red', 'Kündigung', `Du hast ${String(r.firstname ?? '')} ${String(r.lastname ?? '')} gekündigt!`);
  logService(c, 'member_kick', `Rang ${n(r.fracRank)}`, `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`); // ORGACT 14.12.2026: Protokoll der Gang-Leitung
  p.triggerEvent('laptop_darknet_setManageActive', JSON.stringify(await darknetManage(c)));
}

/** laptop_darknet_downrank – 12.12.2026: gespeichert (vorher nur im laufenden Server), auch offline */
export async function downrank(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  if (!canManage(c, RIGHT_MEMBER_RANK)) return notify(p, 'red', 'Berechtigung', DENIED); // Recht memberRank
  await changeMemberRank(p, c, c.fractionId, accountId, -1);
  // Gesamtprüfung 13.12.2026: Liste neu senden – die App zählt den Rang nicht mehr lokal
  p.triggerEvent('laptop_darknet_setManageActive', JSON.stringify(await darknetManage(c)));
}

/** laptop_darknet_uprank – 12.12.2026: gespeichert, auch offline */
export async function uprank(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  if (!canManage(c, RIGHT_MEMBER_RANK)) return notify(p, 'red', 'Berechtigung', DENIED); // Recht memberRank
  await changeMemberRank(p, c, c.fractionId, accountId, 1);
  // Gesamtprüfung 13.12.2026: Liste neu senden – die App zählt den Rang nicht mehr lokal
  p.triggerEvent('laptop_darknet_setManageActive', JSON.stringify(await darknetManage(c)));
}

const fmedicText = (name: string, on: boolean) => `Du hast ${name}${on ? ' zu Feldmedic hinzugefügt!' : ' als Feldmedic entfernt!'}`;

export async function toggleFmedic(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  const allowed = canManage(c, RIGHT_FMEDIC); // FRAKRECHTE 16.12.2026: Recht fmedic (Vorgabe Rang 11)
  const t = onlineCharacterIn(accountId, c.fractionId); // Audit 12.12.2026: mehrere Charaktere je Account
  if (t) {
    if (!allowed || t.fractionId !== c.fractionId) return notify(p, 'red', 'Berechtigung', DENIED);
    if (!t.fmedic && !capExemptRank(c) && (await isFmedicCapReached(t.fractionId, accountId))) return notify(p, 'red', 'Cap erreicht', 'Das FMEDIC-Cap ist bereits erreicht!');
    t.fmedic = !t.fmedic;
    notify(p, 'red', 'Rangänderung', fmedicText(fullName(t), t.fmedic));
    notify(t.player, 'red', 'Rangänderung', t.fmedic ? 'Du bist nun Feldmedic!' : 'Du bist als Feldmedic entfernt worden!');
    await db().execute('UPDATE `characters` SET `fmedic` = ? WHERE `id` = ?', [t.fmedic ? 1 : 0, t.characterId]);
    logService(c, 'member_fmedic', t.fmedic ? 'vergeben' : 'entzogen', fullName(t)); // ORGACT 14.12.2026: Protokoll der Gang-Leitung
    return;
  }
  const r = await offlineCharacter(accountId, '`id`, `fmedic`, `firstname`, `lastname`, `fractionID`', c.fractionId);
  if (!r) return notMember(p, accountId);
  if (!allowed || n(r.fractionID) !== c.fractionId) return notify(p, 'red', 'Berechtigung', DENIED);
  const next = !bool(r.fmedic);
  if (next && !capExemptRank(c) && (await isFmedicCapReached(c.fractionId, accountId))) return notify(p, 'red', 'Cap erreicht', 'Das FMEDIC-Cap ist bereits erreicht!');
  await db().execute('UPDATE `characters` SET `fmedic` = ? WHERE `id` = ? AND `fractionID` = ?', [next ? 1 : 0, n(r.id), c.fractionId]);
  notify(p, 'red', 'Rangänderung', fmedicText(`${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`, next));
  logService(c, 'member_fmedic', next ? 'vergeben' : 'entzogen', `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`); // ORGACT 14.12.2026
}

export function registerLaptopDarknet(): void {
  registerLaptopInvites();
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  const accountId = arg.int(0, 2_147_483_647);
  onClient('laptop_darknet_homeActive', [], withChar(async (p, c) => p.triggerEvent('laptop_darknet_setOverview', JSON.stringify(await darknetOverview(c)))));
  onClient('laptop_darknet_manageActive', [], withChar(async (p, c) => p.triggerEvent('laptop_darknet_setManageActive', JSON.stringify(await darknetManage(c)))));
  onClient('laptop_darknet_addMember', [arg.optional(arg.str(128), '')] as const, withChar(addMember));
  onClient('laptop_darknet_kick', [accountId] as const, withChar(kickMember));
  onClient('laptop_darknet_downrank', [accountId] as const, withChar(downrank));
  onClient('laptop_darknet_uprank', [accountId] as const, withChar(uprank));
  onClient('laptop_darknet_fmedic', [accountId] as const, withChar(toggleFmedic));
}
