import { addSuspensionDetails, SUSPEND_DETAIL_COLUMNS } from '../fraction/suspension';
import { hooks } from '../core/hooks';
import { inviteLevelError, kickSperre, rankLevelError } from '../fraction/recruit';
import { inviteCapError } from '../fraction/member-cap';
import { characters, type Character } from '../character/character';
import { db, type Row } from '../core/db';
import { logFractionActivity } from '../core/gamelog';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { rankName } from '../interaction/documents';
import { announceRankChange } from '../fraction/rank-names';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import { PUBLIC_SERVICE_FRACTIONS } from '../../shared/fractions';
import { isSuspended, suspensionPhrase } from '../../shared/suspension';
import { sendFractionInvite } from './invites';
import { releaseFractionRoles } from '../fraction/core';
import { actorOf, fractionCodename, releaseServiceIdentity, SPECIAL_UNIT_TITLE } from '../fraction/service-identity';
import { logService, staffTools } from '../fraction/service-log';
import { manageFlags, RIGHT_MEMBER_INVITE, RIGHT_MEMBER_KICK } from './management-rights';
import { memberRight } from '../fraction/member-rights';

/**
 * PLY-11 Laptop – gemeinsame Bausteine der Dienst-Apps SAMD (lsmc.ts), DMV (driving.ts) und Special Units (special.ts):
 * JSON-Formen aus LaptopLSPDEvent.cs (memberData, overviewData, memberListData, memberSettings, serviceCallData –
 * Feldnamen und -reihenfolge wie von Newtonsoft serialisiert, inkl. null/0/false für nicht gesetzte Eigenschaften),
 * Ausführenden-Namen der Notruf-Annahme und die Mitgliederverwaltung (Einladen, Kündigen) der Staatsfraktionen.
 */
export const LEAD_RANK = 10;
export const DENIED = 'Du bist dazu nicht berechtigt!';
const DAY = 86_400_000;

export const fullName = (c: { firstname: string; lastname: string }) => `${c.firstname} ${c.lastname}`;
export const num = (v: unknown) => (v === null || v === undefined || Number.isNaN(Number(v)) ? 0 : Number(v));
export const truthy = (v: unknown) => v === true || Number(v) === 1;
const two = (n: number) => String(n).padStart(2, '0');

/** DateTime.ToString("dd-MM-yyyy HH:mm:ss") (Notruf-Zeitstempel) */
export const callTime = (d: Date) => `${two(d.getDate())}-${two(d.getMonth() + 1)}-${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
/** DateTime.ToString("yyyy-MM-dd HH:mm") (Suspendierung) */
export const suspendTime = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
/** DateTime-Format "dd.MM.yyyy HH:mm" */
export const shortTime = (d: Date) => `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`;

/** Funk-Anzeige der Dienst-Apps: SharedData funkKanal; fehlt, −1 oder 0 → "Aus", sonst der Kanal */
export function funkText(c: Character): string {
  const raw = c.player.serverShared('funkKanal');
  const kanal = raw === undefined || raw === null ? -1 : Number(raw);
  return kanal !== -1 && kanal !== 0 && Number.isFinite(kanal) ? String(kanal) : 'Aus';
}

/* ---------- JSON-Formen ---------- */

export interface MemberData {
  id: string;
  dutyrank: string | null;
  name: string;
  rank: number;
  rankname: string | null;
  phone: number;
  duty: boolean;
  codename: string | null;
  funkChannel: string;
}
export const memberData = (o: Partial<MemberData> & Pick<MemberData, 'id' | 'name' | 'rank' | 'phone' | 'duty' | 'funkChannel'>): MemberData => ({
  id: o.id,
  dutyrank: o.dutyrank ?? null,
  name: o.name,
  rank: o.rank,
  rankname: o.rankname ?? null,
  phone: o.phone,
  duty: o.duty,
  codename: o.codename ?? null,
  funkChannel: o.funkChannel,
});

export interface OverviewData {
  duty: number;
  specialduty: number;
  offduty: number;
  officers: MemberData[];
  leitstelle: string | null;
}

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
export const memberListData = (o: Partial<MemberListData> & Pick<MemberListData, 'rank' | 'name' | 'id' | 'number' | 'accountID' | 'online'>): MemberListData => ({
  rank: o.rank,
  rankname: o.rankname ?? null,
  dutyrank: o.dutyrank ?? null,
  name: o.name,
  id: o.id,
  number: o.number,
  codename: o.codename ?? null,
  accountID: o.accountID,
  gtf: o.gtf ?? false,
  fmedic: o.fmedic ?? false,
  civilduty: o.civilduty ?? false,
  duty: o.duty ?? false,
  specialduty: o.specialduty ?? false,
  online: o.online,
  suspend: o.suspend ?? null,
});

/** memberSettings (Reihenfolge wie die C#-Klasse) */
export const memberSettings = (rank: number, currentCharacterId: number, members: MemberListData[]) => ({
  rank,
  currentCharacterId,
  swatchief: false,
  hrtchief: false,
  sfchief: false,
  secrservchief: false,
  members,
});

export interface ServiceCallData {
  id: number;
  name: string;
  text: string;
  phone: string;
  x: number;
  y: number;
  z: number;
  acceptedBy: string | null;
  fractionTag: string | null;
}
interface CallLike {
  id: number;
  name: string;
  phone: string | null;
  x: number;
  y: number;
  z: number;
  time: Date;
  acceptedByCharacterID: number | null;
  acceptedByFirstName: string | null;
  acceptedByLastName: string | null;
}
/** serviceCallData aus einem Ruf: Text = "dd-MM-yyyy HH:mm:ss - <Text>", acceptedBy nur mit Annehmer-Namen */
export function serviceCallData(call: CallLike, text: string, fractionTag: string | null = null): ServiceCallData {
  const acceptedBy = call.acceptedByCharacterID !== null && call.acceptedByFirstName ? `${call.acceptedByFirstName} ${call.acceptedByLastName ?? ''}` : null;
  return { id: call.id, name: call.name, text: `${callTime(call.time)} - ${text}`, phone: call.phone ?? '', x: call.x, y: call.y, z: call.z, acceptedBy, fractionTag };
}

/** Annahme speichern: Annehmer-ID, Anzeigename in acceptedByFirstName, LastName leer (wie im Bestand) */
export function markAccepted(call: CallLike, c: Character, executorName: string): void {
  call.acceptedByCharacterID = c.characterId;
  call.acceptedByFirstName = executorName;
  call.acceptedByLastName = '';
  logService(c, 'call_accept', '', call.name); // LAPSTAFF 14.12.2026: Dienstprotokoll (SAMD/DMV)
}

/** Name/Codename des Ausführenden bei Notruf-Annahme/-Abschluss */
export function executorName(c: Character): string {
  if (c.specialduty) {
    const codename = fractionCodename(c); // 13.12.2026: gemeinsame Quelle (fraction/service-identity.ts)
    if (codename) return codename;
    return SPECIAL_UNIT_TITLE[c.fractionId] ?? 'Special Unit';
  }
  return `${rankName(c.fractionId, c.fracRank)} ${c.firstname} ${c.lastname}`;
}

/* ---------- Übersicht und Mitgliederliste (SAMD/DMV) ---------- */

/** homeActive der Fraktions-Apps: Mitarbeiter online (ohne Admindienst), Dienstzähler, Leitstelle, DEFCON */
export function fractionOverview(fractionId: number): OverviewData {
  const officers: MemberData[] = [];
  let duty = 0;
  let offduty = 0;
  for (const t of characters.values()) {
    if (t.aduty || t.fractionId !== fractionId) continue;
    officers.push(memberData({ id: t.dienstnummer, name: fullName(t), phone: t.phoneNumber, rank: t.fracRank, rankname: rankName(fractionId, t.fracRank) || null, duty: t.duty, funkChannel: funkText(t) })); // RANKNAMES 15.12.2026
    if (t.duty) duty++;
    else offduty++;
  }
  const ls = [...characters.values()].find((o) => o.fractionId === fractionId && o.duty && o.isLeitstelle);
  return { duty, specialduty: 0, offduty, officers, leitstelle: ls ? fullName(ls) : null }; // STREIFENDEFCON 16.12.2026: DEFCON und Army-Streifendienst nur noch in der Streifen-App (Übersicht)
}

const activeSuspend = (d: Date | null) => (d && d.getTime() > Date.now() ? suspendTime(d) : null);
/** Sortierung OrderByDescending(rank).ThenBy(name) */
export const byRankThenName = (a: MemberListData, b: MemberListData) => b.rank - a.rank || a.name.localeCompare(b.name, 'de');

/** manageActive der Fraktions-Apps: online (Speicher) + offline (DB), mit aktiver Suspendierung */
export async function fractionMemberList(c: Character, fractionId: number) {
  const members: MemberListData[] = [];
  for (const o of characters.values()) {
    if (o.fractionId !== fractionId) continue;
    members.push(memberListData({ id: o.characterId, name: fullName(o), accountID: o.accountId, number: o.phoneNumber, rank: o.fracRank, rankname: rankName(fractionId, o.fracRank) || null, online: true, suspend: activeSuspend(o.suspend) }));
  }
  const rows = await db().query(`SELECT \`id\`, \`account_id\`, \`firstname\`, \`lastname\`, \`fracRank\`, \`phoneNumber\`, ${SUSPEND_DETAIL_COLUMNS}\`suspend\` FROM \`characters\` WHERE \`fractionID\` = ?`, [fractionId]);
  for (const r of rows) {
    const id = num(r.id);
    if (members.some((m) => m.id === id)) continue;
    const sd = parseDbDate(r.suspend);
    members.push(
      memberListData({ id, name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`, accountID: num(r.account_id), number: num(r.phoneNumber), rank: num(r.fracRank), rankname: rankName(fractionId, num(r.fracRank)) || null, online: false, suspend: activeSuspend(sd) }),
    );
  }
  addSuspensionDetails(c, fractionId, members, rows); // 13.12.2026: „suspendiert von X“ und Grund – nur für Leitung/FIB
  members.sort(byRankThenName);
  // LAPSTAFF 14.12.2026: Knöpfe „Dienstzeiten“/„Protokoll“ im Verwaltungs-Tab (Anzeige; der Server prüft beim Öffnen erneut)
  // FRAKRECHTE 16.12.2026: Knöpfe Einladen/Kündigen/Rang/Rangrechte nach Recht statt fest Rang 10 (Anzeige; Server prüft je Aktion)
  return { ...memberSettings(c.fracRank, c.characterId, members), staffTools: staffTools(c, fractionId), ...manageFlags(c, fractionId) };
}

/* ---------- Mitgliederverwaltung ---------- */

const DUTY_FRACTIONS = new Set(PUBLIC_SERVICE_FRACTIONS);
export const MANAGE_TITLE = 'Verwaltung';
export const MANAGE_NEEDS_DUTY = 'Du musst im Dienst sein, um die Fraktion zu verwalten!';

/**
 * Gesamtprüfung 13.12.2026: Verwaltungsaktionen der Dienst-Apps (Einladen, Kündigen, Rang, Unit/Feldmedic, Einzelrechte,
 * Dienstnummer, Zivildienst, Suspendierung) nur im Dienst und nicht selbst suspendiert – Fehlertext oder null.
 * Die Apps sind ohnehin nur im Dienst erreichbar (laptop/core.ts laptopApps); die Handler prüften aber nur Fraktion und
 * Rang, sodass außer Dienst befindliche oder suspendierte Leitung per direktem Event weiter verwalten konnte.
 * Dienstpflicht nur für den öffentlichen Dienst (SAMD, SAPD, FIB, DMV, DOJ, Army) – Gangs/Darknet kennen keinen Dienst.
 * `selfOnTestServer`: Testserver-Selbstziel (core/self-target.ts) – die eigene Suspendierung bleibt bearbeitbar.
 */
export function manageBlockError(c: Pick<Character, 'fractionId' | 'duty' | 'suspend'>, selfOnTestServer = false): string | null {
  if (selfOnTestServer) return null;
  if (isSuspended(c)) return `Du bist ${suspensionPhrase(c.suspend!)} suspendiert und kannst die Fraktion nicht verwalten!`;
  if (DUTY_FRACTIONS.has(c.fractionId) && !c.duty) return MANAGE_NEEDS_DUTY;
  return null;
}

/** Wie manageBlockError, meldet den Grund dem Spieler; true = Aktion abbrechen */
export function denyManage(p: IvPlayer, c: Pick<Character, 'fractionId' | 'duty' | 'suspend'>, selfOnTestServer = false): boolean {
  const err = manageBlockError(c, selfOnTestServer);
  if (err) notify(p, 'red', MANAGE_TITLE, err);
  return err !== null;
}

/** addMember (Einladung, Recht memberInvite – Vorgabe ab Rang 10): Prüfungen Fraktion, Mindest-Visum (fraction/recruit.ts), Fraktionssperre */
export async function inviteMember(p: IvPlayer, c: Character, fractionId: number, playerName: string): Promise<void> {
  if (c.fractionId !== fractionId || !memberRight(c, RIGHT_MEMBER_INVITE)) return; // FRAKRECHTE 16.12.2026: Recht statt fest Rang 10
  if (denyManage(p, c)) return; // Gesamtprüfung 13.12.2026: nur im Dienst, nicht suspendiert
  const wanted = playerName.toLowerCase();
  const t = [...characters.values()].find((o) => fullName(o).toLowerCase() === wanted);
  if (!t) return;
  if (t.fractionId !== 0) return notify(p, 'red', 'Einladung', 'Die Person ist bereits in einer Fraktion!');
  // 13.12.2026: Mindest-Visum zentral (Rekrut ab Visum 3, vorher fest Level 4)
  const levelError = inviteLevelError(c.fractionId, t.level, fullName(t));
  if (levelError) return notify(p, 'red', 'Einladung', levelError);
  if (t.frakSperre && t.frakSperre.getTime() > Date.now()) {
    const days = Math.floor((t.frakSperre.getTime() - Date.now()) / DAY);
    return notify(p, 'red', 'Einladung', `Der Spieler kann erst in ${days} Tagen wieder eingeladen werden!`);
  }
  // 13.12.2026: Mitglieder-Cap (fraction/member-cap.ts) – Vorprüfung; verbindlich geprüft wird beim Annehmen
  const capError = await inviteCapError(c.fractionId);
  if (capError) return notify(p, 'red', 'Einladung', capError);
  sendFractionInvite(t, c.fractionId, c);
  logService(c, 'member_invite', '', fullName(t)); // LAPSTAFF 14.12.2026: Dienstprotokoll
  notify(p, 'green', 'Einladung', `Du hast ${playerName} eingeladen!`);
}


/**
 * Offline-Mitglied (Bestand: erster Charakter des Accounts).
 * Audit 12.12.2026: mit `fractionId` nur der Charakter des Accounts in dieser Fraktion (mehrere Charaktere je Account).
 */
export async function offlineCharacter(accountId: number, columns: string, fractionId?: number): Promise<Row | undefined> {
  if (fractionId === undefined) {
    const [r] = await db().query(`SELECT ${columns} FROM \`characters\` WHERE \`account_id\` = ? LIMIT 1`, [accountId]);
    return r;
  }
  const [r] = await db().query(`SELECT ${columns} FROM \`characters\` WHERE \`account_id\` = ? AND \`fractionID\` = ? LIMIT 1`, [accountId, fractionId]);
  return r;
}

/** Audit 12.12.2026: kein Charakter des Accounts in der Fraktion – online in anderer Fraktion → keine Berechtigung */
export function notMember(p: IvPlayer, accountId: number): void {
  if (characters.has(accountId)) notify(p, 'red', 'Berechtigung', DENIED);
  else notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
}

/** Audit 12.12.2026: Online-Charakter des Accounts nur, wenn er in dieser Fraktion ist (sonst ggf. Offline-Charakter) */
export function onlineCharacterIn(accountId: number, fractionId: number): Character | undefined {
  const t = characters.get(accountId);
  return t && t.fractionId === fractionId ? t : undefined;
}

export interface KickOptions {
  /** SAMD: zusätzlich gtf/fmedic/specialduty und Chief-Flags im Speicher zurücksetzen (wie /sf); Dienstnummer und
   *  Codenamen gibt seit 13.12.2026 immer releaseServiceIdentity frei */
  fullReset: boolean;
  /** Liste nach einem Offline-Kick neu senden */
  refresh: () => Promise<void>;
}

/**
 * kick: Recht memberKick (Vorgabe Rang ≥ 10, FRAKRECHTE 16.12.2026) in der eigenen Fraktion, Ziel in derselben
 * Fraktion mit niedrigerem Rang (Rangbeziehung bleibt fest).
 * DB: fractionID NULL, fracRank/duty/gtf/fmedic/specialduty 0 (+ frakSperre, falls fällig); Dienstnummer und Codenamen
 * gibt releaseServiceIdentity in derselben Transaktion frei (13.12.2026, mit Protokoll).
 */
export async function kickMember(p: IvPlayer, c: Character, fractionId: number, accountId: number, opts: KickOptions): Promise<void> {
  if (c.fractionId !== fractionId) return;
  const allowed = memberRight(c, RIGHT_MEMBER_KICK); // FRAKRECHTE 16.12.2026: Recht statt fest Rang 10
  if (allowed && denyManage(p, c)) return; // Gesamtprüfung 13.12.2026: nur im Dienst, nicht suspendiert
  const t = onlineCharacterIn(accountId, fractionId);
  if (t) {
    if (t.fractionId !== fractionId || !allowed || t.fracRank >= c.fracRank) return notify(p, 'red', 'Berechtigung', DENIED);
    logFractionActivity(t.characterId, false, t.fractionId);
    logService(c, 'member_kick', `Rang ${t.fracRank}`, fullName(t)); // LAPSTAFF 14.12.2026: Dienstprotokoll
    const sperre = kickSperre(fractionId, t.fracRank, t.frakInvite);
    if (sperre) t.frakSperre = sperre;
    // removeWeapons vor dem Zurücksetzen der Dienstflags: entfernt den aktiven (Dienst-)Waffensatz
    await t.weapons.removeAll(db());
    releaseFractionRoles(t);
    t.fractionId = 0;
    t.fracRank = 0;
    if (t.online) void hooks.fractionChanged.run(t.player); // ADMINTAG2
    t.duty = false;
    if (opts.fullReset) {
      t.gtf = false;
      t.fmedic = false;
      t.specialduty = false;
      t.swatchief = false;
      t.hrtchief = false;
      t.secrservchief = false;
      t.sfchief = false;
    }
    notify(p, 'red', 'Kündigung', `Du hast ${fullName(t)} gekündigt!`);
    notify(t.player, 'red', 'Kündigung', `Du wurdest von ${fullName(c)} gekündigt!`);
    await db().transaction(async (tx) => {
      await releaseServiceIdentity({ characterId: t.characterId, fractionId }, actorOf(c), 'leave', tx);
      await tx.execute(
        `UPDATE \`characters\` SET \`fractionID\` = NULL, \`fracRank\` = 0, \`duty\` = 0${opts.fullReset ? ', `gtf` = 0, `fmedic` = 0, `specialduty` = 0' : ''}${sperre ? ', `frakSperre` = ?' : ''} WHERE \`id\` = ?`,
        sperre ? [toDbDateTime(sperre), t.characterId] : [t.characterId],
      );
    });
    // Gesamtprüfung 13.12.2026: Liste auch nach dem Kick eines Online-Mitglieds neu senden (vorher nur offline)
    await opts.refresh();
    return;
  }
  const r = await offlineCharacter(accountId, '`id`, `firstname`, `lastname`, `fractionID`, `fracRank`, `frakInvite`', fractionId);
  if (!r) return notMember(p, accountId);
  const memberRank = num(r.fracRank);
  if (num(r.fractionID) !== fractionId || !allowed || memberRank >= c.fracRank) return notify(p, 'red', 'Berechtigung', DENIED);
  const charId = num(r.id);
  logFractionActivity(charId, false, fractionId);
  const sperre = kickSperre(fractionId, memberRank, parseDbDate(r.frakInvite));
  await db().transaction(async (tx) => {
    await releaseServiceIdentity({ characterId: charId, fractionId, expectFraction: fractionId }, actorOf(c), 'leave', tx);
    await tx.execute(
      `UPDATE \`characters\` SET \`fractionID\` = NULL, \`fracRank\` = 0, \`duty\` = 0${opts.fullReset ? ', `gtf` = 0, `fmedic` = 0, `specialduty` = 0' : ''}${sperre ? ', `frakSperre` = ?' : ''} WHERE \`id\` = ? AND \`fractionID\` = ?`,
      sperre ? [toDbDateTime(sperre), charId, fractionId] : [charId, fractionId],
    );
  });
  notify(p, 'red', 'Kündigung', `Du hast ${String(r.firstname ?? '')} ${String(r.lastname ?? '')} gekündigt!`);
  logService(c, 'member_kick', `Rang ${memberRank}`, `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`); // LAPSTAFF 14.12.2026
  await opts.refresh();
}

/**
 * Rang eines Mitglieds um eine Stufe ändern und speichern (online wie offline).
 * 12.12.2026: gemeinsam für LSMC, DMV und Darknet – DMV und Darknet änderten den Rang bisher nur im laufenden Server
 * (ging beim Neustart verloren, offline gar nicht), der DMV erlaubte Rang 0.
 * Regeln: Ziel in derselben Fraktion und unter dem eigenen Rang; nach oben höchstens bis eine Stufe unter dem eigenen,
 * nach unten nicht unter `minRank` (Standard 1). Die Berechtigung des Ausführenden prüft der Aufrufer
 * (FRAKRECHTE 16.12.2026: Recht memberRank aus management-rights.ts – die Rangbeziehung hier bleibt fest).
 */
export async function changeMemberRank(p: IvPlayer, c: Character, fractionId: number, accountId: number, delta: 1 | -1, minRank = 1): Promise<void> {
  if (denyManage(p, c)) return; // Gesamtprüfung 13.12.2026: nur im Dienst (öffentlicher Dienst), nicht suspendiert
  const t = onlineCharacterIn(accountId, fractionId);
  let rank: number;
  let characterId: number;
  let name: string;
  let level: number;
  if (t) {
    if (t.fractionId !== fractionId) return notify(p, 'red', 'Berechtigung', DENIED);
    ({ fracRank: rank, characterId } = t);
    name = fullName(t);
    level = t.level;
  } else {
    const r = await offlineCharacter(accountId, '`id`, `fracRank`, `firstname`, `lastname`, `fractionID`, `level`', fractionId);
    if (!r) return notMember(p, accountId);
    if (num(r.fractionID) !== fractionId) return notify(p, 'red', 'Berechtigung', DENIED);
    rank = num(r.fracRank);
    characterId = num(r.id);
    name = `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`;
    level = num(r.level);
  }
  const next = rank + delta;
  if (rank >= c.fracRank || next >= c.fracRank || next < minRank) return notify(p, 'red', 'Berechtigung', DENIED);
  // 13.12.2026: Beförderung (z. B. Rekrut → Rang 1) nur mit Mindest-Visum (Staat 4, Bad 5), online wie offline (Level aus der DB).
  // Herabstufen bleibt ohne Prüfung – es senkt den Rang nur.
  const levelError = delta > 0 ? rankLevelError(fractionId, next, level, name) : null;
  if (levelError) return notify(p, 'red', 'Rangänderung', levelError);
  await db().execute('UPDATE `characters` SET `fracRank` = ? WHERE `id` = ? AND `fractionID` = ?', [next, characterId, fractionId]);
  // Online-Wert erst nach dem Speichern setzen (und nur, wenn das Ziel noch in der Fraktion ist)
  const live = characters.get(accountId);
  if (live && live.characterId === characterId && live.fractionId === fractionId) live.fracRank = next;
  logService(c, delta > 0 ? 'member_rank_up' : 'member_rank_down', `Rang ${rank} → ${next}`, name); // LAPSTAFF 14.12.2026: Dienstprotokoll
  // RANKNAMES 15.12.2026: Meldung mit Rangbezeichnung an Ausführenden, Betroffenen und Fraktion
  announceRankChange({ fractionId, characterId, name, oldRank: rank, newRank: next, by: c });
}
