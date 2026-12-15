import { addSuspensionDetails, isSuspendRank, SUSPEND_DETAIL_COLUMNS } from '../fraction/suspension';
import { hooks } from '../core/hooks';
import { stateCrossView } from './state-cross';
import { characterOf, characters, type Character } from '../character/character';
import { db, type Row } from '../core/db';
import { onClient } from '../core/events';
import { logFractionActivity } from '../core/gamelog';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { world } from '../core/world';
import { capExemptRank, endCivilduty, isFmedicCapReached, isGtfCapReached, releaseFractionRoles } from '../fraction/core';
import { rankName } from '../interaction/documents';
import { announceRankChange } from '../fraction/rank-names';
import { serviceCalls, serviceCallsChanged, type ServiceCall } from '../phone/service';
import { arg } from '../../shared/validation';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import * as akte from './akte';
import type { MemberListData } from './darknet';
import { registerLaptopInvites, sendFractionInvite } from './invites';
import { searchVehicle } from './kennzeichen';
import * as rund from './rundmeldung';
import { Fraction } from '../../shared/fractions';
import { inviteLevelError, kickSperre, rankLevelError } from '../fraction/recruit';
import { inviteCapError } from '../fraction/member-cap';
import { actorOf, fractionCodename, releaseServiceIdentity, SPECIAL_UNIT_TITLE } from '../fraction/service-identity';
import { canManageUnitMembers, setUnitMembership } from '../fraction/special-unit';
import { denyManage, notMember } from './staff';
import { logService, staffTools } from '../fraction/service-log';
import { clearanceView, isArmyPatrolResponder, setManualClearance, type PatrolClearanceView } from '../fraction/army-patrol';
import { canSetDefconInApp } from '../fraction/defcon';

/**
 * PLY-11 Laptop – LSPD/SAPD (RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs).
 * Enthält außerdem die mit dem FIB-Laptop (fib.ts) geteilten Bausteine der Staatsfraktions-Verwaltung
 * (Mitgliederliste, Kick, Up-/Downrank, GTF, FMEDIC, Einladen) und der Dispatch-Liste.
 *
 * Nicht hier registriert (Client biegt um, siehe src/client/modules/laptop.ts): laptop_lspd_streifenActive und
 * laptop_lspd_streifen_* (→ laptop_streifen_*), laptop_lspd_einsatzActive (→ laptop_einsatz_loadFor).
 *
 * Abweichungen mit Grund:
 * - SICHERHEIT Mitgliederverwaltung (kick/uprank/downrank/gtf/fmedic): Das Ziel wurde nur per Account-ID gesucht, ohne
 *   Prüfung der Fraktion – die LSPD-Leitung konnte Mitglieder jeder Fraktion (online wie offline) kündigen, befördern,
 *   degradieren oder ihnen SWAT/Feldmedic geben. Jetzt nur Mitglieder der eigenen Fraktion (online: Fraktion im
 *   Speicher, offline: `account_id` UND `fractionID`, Update zusätzlich mit `AND fractionID = ?`).
 * - SICHERHEIT kick: Gleichrangige (inkl. sich selbst) konnten gekündigt werden; jetzt nur niedrigere Ränge (wie die UI).
 * - SICHERHEIT saveDetails: Der eigene LSPD-Handler prüfte weder Fraktion noch Dienst (jeder Spieler konnte jede Akte
 *   überschreiben, Offline-Pfad per String-SQL). Jetzt Delegation an akte.saveDetails (gleiches Verhalten, mit Prüfung).
 * - SICHERHEIT removeRequest: Keine Fraktionsprüfung, und die Abschlussmeldung an alle LSPD/FIB/Spezialdienstler
 *   enthielt den vom Client gelieferten Namen – auch für nicht existierende Notrufe (beliebiger Text an alle Beamten).
 *   Jetzt nur LSPD, nur existierende Notrufe, Name aus dem Notruf (wie im FIB-Laptop).
 * - BUG prisonActive: Antwort ging an `laptop_lspd_prisonActive` – das ist im Client die Weiterleitung an den Server
 *   (Endlosschleife, die UI bekam nie Daten). Jetzt `laptop_lspd_setPrisonActive` → LSPD.setPrisonActive.
 * - BUG downrank (offline): Rang 1 konnte auf 0 gesetzt werden (online ist Rang 1 der niedrigste). Jetzt wie online.
 * - Kick (online) löscht wie im Bestand alle Waffen (alle Sätze, auch in der Datenbank).
 * - LspdDienstblattSync.UpdateLspdRankOnly (externe Dienstblatt-Datenbank) ist nicht portiert: Hook onLspdRankChanged.
 * - Alle Queries parametrisiert.
 */
const log = createLogger('laptop-lspd');

export const LSPD = 2;
export const FIB = 3;
export const LEAD_RANK = 10;
const DENIED = 'Du bist dazu nicht berechtigt!';
const ID = arg.int(0, 2_147_483_647);

export const fullName = (c: { firstname: string; lastname: string }) => `${c.firstname} ${c.lastname}`;
export const num = (v: unknown) => (v === null || v === undefined || Number.isNaN(Number(v)) ? 0 : Number(v));
export const bool = (v: unknown) => v === true || Number(v) === 1;
const rowName = (r: Row) => `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`;
const two = (n: number) => String(n).padStart(2, '0');
/** DateTime.ToString("yyyy-MM-dd HH:mm") */
export const fmtSuspend = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
/** DateTime.ToString("dd-MM-yyyy HH:mm:ss") */
export const fmtCallTime = (d: Date) => `${two(d.getDate())}-${two(d.getMonth() + 1)}-${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;

/* ------------------------------------------------------------------ */
/*  Hooks                                                               */
/* ------------------------------------------------------------------ */

type RankListener = (characterId: number, rank: number) => void | Promise<void>;
const rankListeners: RankListener[] = [];
/** LspdDienstblattSync.UpdateLspdRankOnly (externe Dienstblatt-DB, nicht portiert) – nach jeder LSPD-Rangänderung im Laptop */
export function onLspdRankChanged(fn: RankListener): void {
  rankListeners.push(fn);
}
function rankChanged(characterId: number, rank: number): void {
  for (const fn of rankListeners) {
    Promise.resolve()
      .then(() => fn(characterId, rank))
      .catch((e) => log.error('Dienstblatt-Sync fehlgeschlagen', e));
  }
}

/* ------------------------------------------------------------------ */
/*  Gemeinsame JSON-Formen                                              */
/* ------------------------------------------------------------------ */

/** memberData (Übersicht) */
export interface MemberData {
  id: string;
  dutyrank: string | null;
  name: string;
  rank: number;
  rankname: string;
  phone: number;
  duty: boolean;
  codename: string | null;
  funkChannel: string;
}
/** overviewData */
export interface OverviewData {
  duty: number;
  specialduty: number;
  offduty: number;
  officers: MemberData[];
  leitstelle: string | null;
  defconLevel: number;
  /** ARMYPAT 14.12.2026: Streifendienst-Freigabe der Army (Anzeige; Knopf für SAPD/FIB ab Rang 8) */
  patrolClearance?: PatrolClearanceView;
  /** DEFCON per Laptop 14.12.2026: Betrachter darf die Stufe in der Kachel ausrufen (fraction/defcon.ts canSetDefcon) */
  canSetDefcon?: boolean;
}
/** serviceCallData */
export interface ServiceCallData {
  id: number;
  name: string;
  text: string;
  phone: string;
  x: number;
  y: number;
  z: number;
  acceptedBy: string | null;
  fractionTag: string;
}
/** jailedPersonData */
export interface JailedPersonData {
  id: number;
  name: string;
  time: number;
}

/** Funk: SharedData funkKanal; fehlt, −1 oder 0 → "Aus" */
export function funkStatus(c: Character): string {
  const raw = c.player.serverShared('funkKanal');
  const kanal = raw === undefined || raw === null ? -1 : Number(raw);
  return kanal !== -1 && kanal !== 0 && Number.isFinite(kanal) ? String(kanal) : 'Aus';
}

export function officerEntry(t: Character): MemberData {
  return {
    id: t.dienstnummer,
    dutyrank: null,
    name: fullName(t),
    rank: t.fracRank,
    rankname: rankName(t.fractionId, t.fracRank),
    phone: t.phoneNumber,
    duty: t.duty,
    codename: null,
    funkChannel: funkStatus(t),
  };
}

/** Leitsteller der Fraktion (im Dienst, isLeitstelle) */
export function leitstelleName(fractionId: number): string | null {
  const l = [...characters.values()].find((o) => o.fractionId === fractionId && o.duty && o.isLeitstelle);
  return l ? fullName(l) : null;
}

/** Notruf-Eintrag für die Liste (acceptedBy wie C#: "{First} {Last}", null bleibt leer) */
export function callEntry(
  call: Pick<ServiceCall, 'id' | 'name' | 'phone' | 'x' | 'y' | 'z'> & {
    time?: Date;
    acceptedByCharacterID?: number | null;
    acceptedByFirstName?: string | null;
    acceptedByLastName?: string | null;
  },
  text: string,
  fractionTag: string,
): ServiceCallData {
  const acceptedBy =
    call.acceptedByCharacterID !== null && call.acceptedByCharacterID !== undefined && call.acceptedByFirstName
      ? `${call.acceptedByFirstName} ${call.acceptedByLastName ?? ''}`
      : null;
  return {
    id: call.id,
    name: call.name,
    text: `${call.time ? fmtCallTime(call.time) : ''} - ${text}`,
    phone: String(call.phone),
    x: call.x,
    y: call.y,
    z: call.z,
    acceptedBy,
    fractionTag,
  };
}
export const lspdCallList = (): ServiceCallData[] => [...serviceCalls('lspd').values()].map((c) => callEntry(c, c.text, '(SAPD)'));

/** Name/Codename des Ausführenden (Annahme/Abschluss eines Notrufs). `plainFallback`: FIB-Abschluss nutzt Rang+Name statt "Special Unit". */
export function dispatchExecutorName(c: Character, plainFallback = false): string {
  const plain = `${rankName(c.fractionId, c.fracRank)} ${c.firstname} ${c.lastname}`;
  if (!c.specialduty) return plain;
  // 13.12.2026: gemeinsame Quelle (fraction/service-identity.ts)
  const codename = fractionCodename(c);
  if (codename) return codename;
  return SPECIAL_UNIT_TITLE[c.fractionId] ?? (plainFallback ? plain : 'Special Unit');
}

/** Notruf annehmen (LSPD- und FIB-Laptop identisch) */
export function acceptLspdCall(p: IvPlayer, c: Character, requestId: number): boolean {
  const call = serviceCalls('lspd').get(requestId);
  if (!call) return false;
  if (call.acceptedByCharacterID !== null && call.acceptedByCharacterID !== undefined) {
    notify(p, 'red', 'Fehler', 'Dieser Notruf wurde bereits angenommen!');
    return false;
  }
  const executor = dispatchExecutorName(c);
  call.acceptedByCharacterID = c.characterId;
  call.acceptedByFirstName = executor;
  call.acceptedByLastName = '';
  logService(c, 'call_accept', 'PD-Notruf', call.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
  for (const o of characters.values()) {
    // ARMYPAT 14.12.2026: Army im Dienst mit Streifendienst-Freigabe erhält die PD-Meldungen der Leitstelle mit
    if (o.fractionId === LSPD || o.fractionId === FIB || isArmyPatrolResponder(o)) notify(o.player, 'green', 'Notruf angenommen', `${executor} hat den dispatch von ${call.name} angenommen!`);
  }
  return true;
}

/** Notruf abschließen (nur angenommene) */
export function closeLspdCall(p: IvPlayer, c: Character, requestId: number, plainFallback: boolean): boolean {
  const call = serviceCalls('lspd').get(requestId);
  if (!call) return false;
  if (call.acceptedByCharacterID === null || call.acceptedByCharacterID === undefined) {
    notify(p, 'red', 'Fehler', 'Du musst den Notruf zuerst annehmen!');
    return false;
  }
  const executor = dispatchExecutorName(c, plainFallback);
  const creator = call.name;
  serviceCalls('lspd').delete(requestId);
  logService(c, 'call_close', 'PD-Notruf', creator); // LAPSTAFF 14.12.2026: Dienstprotokoll
  for (const o of characters.values()) {
    // ARMYPAT 14.12.2026: Army im Dienst mit Streifendienst-Freigabe ebenfalls
    if (o.fractionId === LSPD || o.fractionId === FIB || o.specialduty || isArmyPatrolResponder(o)) notify(o.player, 'green', 'Dispatch abgeschlossen', `${executor} hat den dispatch von ${creator} abgeschlossen.`);
  }
  return true;
}

/** Häftlinge (online, inPrison) – Zeit in HE = prisonTime / 60 (Bestand: Ganzzahldivision) */
export function prisonList(): JailedPersonData[] {
  const list: JailedPersonData[] = [];
  let i = 0;
  for (const o of characters.values()) {
    if (!o.inPrison) continue;
    list.push({ id: i, name: fullName(o), time: Math.trunc(o.prisonTime / 60) });
    i++;
  }
  return list;
}

/* ------------------------------------------------------------------ */
/*  Gemeinsame Mitgliederverwaltung (LSPD/FIB)                          */
/* ------------------------------------------------------------------ */

export interface StateFractionConfig {
  fractionId: number;
  /** Antwort-Event der Verwaltungsliste */
  manageEvent: string;
  /** SWAT / HRT */
  unit: string;
  chief: (c: Character) => boolean;
  /** FIB: Zivildienst beim Kick zurücksetzen */
  civilduty: boolean;
  /** FIB: "bereits im niedrigsten Rang" melden (LSPD still) */
  floorMessage: boolean;
  /** Cap-Text FMEDIC */
  fmedicCapText: string;
  /** Nach Rangänderung (LSPD: Dienstblatt) */
  onRank?: (characterId: number, rank: number) => void;
}

const deny = (p: IvPlayer) => notify(p, 'red', 'Berechtigung', DENIED);

/** Online-Mitglied der Fraktion zu dieser Account-ID */
export function onlineMember(accountId: number, fractionId: number): Character | undefined {
  const t = characters.get(accountId);
  return t && t.fractionId === fractionId ? t : undefined;
}
/** Offline-Mitglied: Charakter des Accounts in dieser Fraktion */
export async function offlineMember(accountId: number, fractionId: number, columns: string): Promise<Row | undefined> {
  const [r] = await db().query(`SELECT ${columns} FROM \`characters\` WHERE \`account_id\` = ? AND \`fractionID\` = ? LIMIT 1`, [accountId, fractionId]);
  return r;
}

/** Verwaltungsliste (memberSettings) */
export async function manageData(c: Character, fractionId: number, withCivilduty: boolean) {
  let members: MemberListData[] = [];
  const entry = (e: Partial<MemberListData> & Pick<MemberListData, 'id' | 'name' | 'accountID' | 'number' | 'rank' | 'online'>): MemberListData => ({
    rank: e.rank,
    rankname: e.rankname ?? null,
    dutyrank: null,
    name: e.name,
    id: e.id,
    number: e.number,
    codename: null,
    accountID: e.accountID,
    gtf: e.gtf ?? false,
    fmedic: e.fmedic ?? false,
    civilduty: e.civilduty ?? false,
    duty: false,
    specialduty: false,
    online: e.online,
    suspend: e.suspend ?? null,
  });
  const now = Date.now();
  for (const o of characters.values()) {
    if (o.fractionId !== fractionId) continue;
    members.push(
      entry({
        id: o.characterId,
        name: fullName(o),
        gtf: o.gtf,
        fmedic: o.fmedic,
        civilduty: withCivilduty ? o.civilduty : false,
        accountID: o.accountId,
        number: o.phoneNumber,
        rank: o.fracRank,
        rankname: rankName(fractionId, o.fracRank),
        online: true,
        suspend: o.suspend && o.suspend.getTime() > now ? fmtSuspend(o.suspend) : null,
      }),
    );
  }
  const rows = await db().query(
    `SELECT \`id\`, \`account_id\`, \`firstname\`, \`lastname\`, \`fracRank\`, \`phoneNumber\`, \`gtf\`, \`fmedic\`, ${SUSPEND_DETAIL_COLUMNS}\`suspend\`${withCivilduty ? ', `civilduty`' : ''} FROM \`characters\` WHERE \`fractionID\` = ?`,
    [fractionId],
  );
  for (const r of rows) {
    const id = num(r.id);
    if (members.some((m) => m.id === id)) continue;
    const s = parseDbDate(r.suspend);
    members.push(
      entry({
        id,
        name: rowName(r),
        gtf: bool(r.gtf),
        fmedic: bool(r.fmedic),
        civilduty: withCivilduty ? bool(r.civilduty) : false,
        accountID: num(r.account_id),
        number: num(r.phoneNumber),
        rank: num(r.fracRank),
        rankname: rankName(fractionId, num(r.fracRank)), // RANKNAMES 15.12.2026: auch offline
        online: false,
        suspend: s && s.getTime() > now ? fmtSuspend(s) : null,
      }),
    );
  }
  // 13.12.2026: „suspendiert von X“ und Grund – nur für Leitung/FIB (fraction/suspension.ts)
  addSuspensionDetails(c, fractionId, members, rows);
  members = members.sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name, 'de'));
  return {
    rank: c.fracRank,
    currentCharacterId: c.characterId,
    swatchief: fractionId === LSPD ? c.swatchief : false,
    hrtchief: fractionId === FIB ? c.hrtchief : false,
    sfchief: false,
    secrservchief: false,
    /** 13.12.2026: darf Unit-Mitglieder aufnehmen/entfernen (Leitung, Chief, Commander – fraction/special-unit.ts) */
    unitManage: c.fractionId === fractionId && canManageUnitMembers(c),
    members,
    /** LAPSTAFF 14.12.2026: Knöpfe „Dienstzeiten“/„Protokoll“ (nur eigene Fraktion; der Server prüft beim Öffnen erneut) */
    staffTools: staffTools(c, fractionId),
  };
}

/** Mitglied einladen (nur Leitung) */
export async function addMember(p: IvPlayer, c: Character, playerName: string, fractionId: number): Promise<void> {
  if (c.fractionId !== fractionId || c.fracRank < LEAD_RANK) return;
  if (denyManage(p, c)) return; // Gesamtprüfung 13.12.2026: nur im Dienst, nicht suspendiert (staff.ts manageBlockError)
  const wanted = playerName.toLowerCase();
  const t = [...characters.values()].find((o) => fullName(o).toLowerCase() === wanted);
  if (!t) return;
  if (t.fractionId !== 0) return notify(p, 'red', 'Einladung', 'Die Person ist bereits in einer Fraktion!');
  // 13.12.2026: Mindest-Visum zentral (Rekrut ab Visum 3, vorher fest Level 4)
  const levelError = inviteLevelError(c.fractionId, t.level, fullName(t));
  if (levelError) return notify(p, 'red', 'Einladung', levelError);
  if (t.frakSperre && t.frakSperre.getTime() > Date.now()) {
    const days = Math.floor((t.frakSperre.getTime() - Date.now()) / 86_400_000);
    return notify(p, 'red', 'Einladung', `Der Spieler kann erst in ${days} Tagen wieder eingeladen werden!`);
  }
  // 13.12.2026: Mitglieder-Cap (fraction/member-cap.ts) – Vorprüfung; verbindlich geprüft wird beim Annehmen
  const capError = await inviteCapError(c.fractionId);
  if (capError) return notify(p, 'red', 'Einladung', capError);
  sendFractionInvite(t, c.fractionId, c);
  logService(c, 'member_invite', '', fullName(t)); // LAPSTAFF 14.12.2026: Dienstprotokoll
  notify(p, 'green', 'Einladung', `Du hast ${playerName} eingeladen!`);
}


const KICK_RESET =
  "`fractionID` = NULL, `fracRank` = 0, `duty` = 0, `gtf` = 0, `fmedic` = 0, `specialduty` = 0, `swatchief` = 0, `hrtchief` = 0, `sfchief` = 0, `secrservchief` = 0";
const KICK_RESET_CIVIL = ', `civilduty` = 0, `civilduty_active` = 0, `civilduty_firstname` = NULL, `civilduty_lastname` = NULL';

/** removeWeapons des Bestands: alle Waffen (alle Sätze) weg, auch in der Datenbank */
async function wipeWeapons(t: Character): Promise<void> {
  await t.weapons.removeAll(db());
  for (const s of Object.values(t.weapons.sets)) s.clear();
  await db().execute('DELETE FROM `character_weapons` WHERE `character_id` = ?', [t.characterId]);
}

export async function kick(p: IvPlayer, c: Character, accountId: number, cfg: StateFractionConfig, refresh: () => Promise<void>): Promise<void> {
  if (c.fractionId !== cfg.fractionId) return;
  if (c.fracRank >= LEAD_RANK && denyManage(p, c)) return; // Gesamtprüfung 13.12.2026: nur im Dienst, nicht suspendiert (staff.ts manageBlockError)
  const t = onlineMember(accountId, cfg.fractionId);
  if (t) {
    if (c.fracRank < LEAD_RANK || t.fracRank >= c.fracRank) return deny(p);
    logFractionActivity(t.characterId, false, t.fractionId);
    logService(c, 'member_kick', `Rang ${t.fracRank}`, fullName(t)); // LAPSTAFF 14.12.2026: Dienstprotokoll
    const sperre = kickSperre(cfg.fractionId, t.fracRank, t.frakInvite);
    if (sperre) t.frakSperre = sperre;
    releaseFractionRoles(t);
    t.fractionId = 0;
    t.fracRank = 0;
    if (t.online) void hooks.fractionChanged.run(t.player); // ADMINTAG2
    t.duty = false;
    t.gtf = false;
    t.fmedic = false;
    t.specialduty = false;
    t.swatchief = false;
    t.hrtchief = false;
    t.secrservchief = false;
    t.sfchief = false;
    if (cfg.civilduty) {
      t.civilduty = false;
      endCivilduty(t);
    }
    await wipeWeapons(t);
    notify(p, 'red', 'Kündigung', `Du hast ${fullName(t)} gekündigt!`);
    notify(t.player, 'red', 'Kündigung', `Du wurdest von ${fullName(c)} gekündigt!`);
    // 13.12.2026: Dienstnummer/Codename über den zentralen Weg freigeben (Speicher + DB + log_service_number)
    await db().transaction(async (tx) => {
      await releaseServiceIdentity({ characterId: t.characterId, fractionId: cfg.fractionId }, actorOf(c), 'leave', tx);
      await tx.execute(`UPDATE \`characters\` SET ${KICK_RESET}${cfg.civilduty ? KICK_RESET_CIVIL : ''}${sperre ? ', `frakSperre` = ?' : ''} WHERE \`id\` = ?`, [
        ...(sperre ? [toDbDateTime(sperre)] : []),
        t.characterId,
      ]);
    });
    // Gesamtprüfung 13.12.2026: Liste auch nach dem Kick eines Online-Mitglieds neu senden (vorher nur offline)
    await refresh();
    return;
  }
  const r = await offlineMember(accountId, cfg.fractionId, '`id`, `firstname`, `lastname`, `fracRank`, `frakInvite`');
  if (!r) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
  const rank = num(r.fracRank);
  if (c.fracRank < LEAD_RANK || rank >= c.fracRank) return deny(p);
  const charId = num(r.id);
  logFractionActivity(charId, false, cfg.fractionId);
  const sperre = kickSperre(cfg.fractionId, rank, parseDbDate(r.frakInvite));
  await db().transaction(async (tx) => {
    await releaseServiceIdentity({ characterId: charId, fractionId: cfg.fractionId, expectFraction: cfg.fractionId }, actorOf(c), 'leave', tx);
    await tx.execute(
      `UPDATE \`characters\` SET ${KICK_RESET}${cfg.civilduty ? KICK_RESET_CIVIL : ''}${sperre ? ', `frakSperre` = ?' : ''} WHERE \`id\` = ? AND \`fractionID\` = ?`,
      [...(sperre ? [toDbDateTime(sperre)] : []), charId, cfg.fractionId],
    );
  });
  notify(p, 'red', 'Kündigung', `Du hast ${rowName(r)} gekündigt!`);
  logService(c, 'member_kick', `Rang ${rank}`, rowName(r)); // LAPSTAFF 14.12.2026: Dienstprotokoll
  await refresh();
}

export async function downrank(p: IvPlayer, c: Character, accountId: number, cfg: StateFractionConfig): Promise<void> {
  if (c.fractionId !== cfg.fractionId) return;
  if (c.fracRank < LEAD_RANK) return deny(p);
  if (denyManage(p, c)) return; // Gesamtprüfung 13.12.2026: nur im Dienst, nicht suspendiert (staff.ts manageBlockError)
  const floor = () => {
    if (cfg.floorMessage) notify(p, 'red', 'Fehler', 'Der Spieler ist bereits im niedrigsten Rang!');
  };
  const t = onlineMember(accountId, cfg.fractionId);
  if (t) {
    if (t.fracRank >= c.fracRank) return deny(p);
    if (t.fracRank <= 1) return floor();
    t.fracRank--;
    logService(c, 'member_rank_down', `Rang ${t.fracRank + 1} → ${t.fracRank}`, fullName(t)); // LAPSTAFF 14.12.2026
    await db().execute('UPDATE `characters` SET `fracRank` = ? WHERE `id` = ?', [t.fracRank, t.characterId]);
    cfg.onRank?.(t.characterId, t.fracRank);
    // RANKNAMES 15.12.2026: Meldung mit Rangbezeichnung an Ausführenden, Betroffenen und Fraktion
    announceRankChange({ fractionId: cfg.fractionId, characterId: t.characterId, name: fullName(t), oldRank: t.fracRank + 1, newRank: t.fracRank, by: c });
    return;
  }
  const r = await offlineMember(accountId, cfg.fractionId, '`id`, `fracRank`, `firstname`, `lastname`');
  if (!r) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
  const rank = num(r.fracRank);
  if (rank >= c.fracRank) return deny(p);
  if (rank <= 1) return floor();
  const charId = num(r.id);
  await db().execute('UPDATE `characters` SET `fracRank` = ? WHERE `id` = ? AND `fractionID` = ?', [rank - 1, charId, cfg.fractionId]);
  cfg.onRank?.(charId, rank - 1);
  logService(c, 'member_rank_down', `Rang ${rank} → ${rank - 1}`, rowName(r)); // LAPSTAFF 14.12.2026
  announceRankChange({ fractionId: cfg.fractionId, characterId: charId, name: rowName(r), oldRank: rank, newRank: rank - 1, by: c });
}

export async function uprank(p: IvPlayer, c: Character, accountId: number, cfg: StateFractionConfig): Promise<void> {
  if (c.fractionId !== cfg.fractionId) return;
  if (c.fracRank < LEAD_RANK) return deny(p);
  if (denyManage(p, c)) return; // Gesamtprüfung 13.12.2026: nur im Dienst, nicht suspendiert (staff.ts manageBlockError)
  const t = onlineMember(accountId, cfg.fractionId);
  if (t) {
    if (t.fracRank + 1 >= c.fracRank) return deny(p);
    // 13.12.2026: Beförderung (z. B. Rekrut → Rang 1) nur mit Mindest-Visum (fraction/recruit.ts), auch offline unten
    const levelError = rankLevelError(cfg.fractionId, t.fracRank + 1, t.level, fullName(t));
    if (levelError) return notify(p, 'red', 'Rangänderung', levelError);
    t.fracRank++;
    logService(c, 'member_rank_up', `Rang ${t.fracRank - 1} → ${t.fracRank}`, fullName(t)); // LAPSTAFF 14.12.2026
    await db().execute('UPDATE `characters` SET `fracRank` = ? WHERE `id` = ?', [t.fracRank, t.characterId]);
    cfg.onRank?.(t.characterId, t.fracRank);
    // RANKNAMES 15.12.2026: Meldung mit Rangbezeichnung an Ausführenden, Betroffenen und Fraktion
    announceRankChange({ fractionId: cfg.fractionId, characterId: t.characterId, name: fullName(t), oldRank: t.fracRank - 1, newRank: t.fracRank, by: c });
    return;
  }
  const r = await offlineMember(accountId, cfg.fractionId, '`id`, `fracRank`, `firstname`, `lastname`, `level`');
  if (!r) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
  const rank = num(r.fracRank);
  if (rank + 1 >= c.fracRank) return deny(p);
  const offlineLevelError = rankLevelError(cfg.fractionId, rank + 1, num(r.level), rowName(r));
  if (offlineLevelError) return notify(p, 'red', 'Rangänderung', offlineLevelError);
  const charId = num(r.id);
  await db().execute('UPDATE `characters` SET `fracRank` = ? WHERE `id` = ? AND `fractionID` = ?', [rank + 1, charId, cfg.fractionId]);
  cfg.onRank?.(charId, rank + 1);
  logService(c, 'member_rank_up', `Rang ${rank} → ${rank + 1}`, rowName(r)); // LAPSTAFF 14.12.2026
  announceRankChange({ fractionId: cfg.fractionId, characterId: charId, name: rowName(r), oldRank: rank, newRank: rank + 1, by: c });
}

const GTF_CAP = 'Das GTF-Cap für diese Fraction ist bereits erreicht!';

export interface UnitToggleText {
  added: (name: string) => string;
  removed: (name: string) => string;
  targetOn: string;
  targetOff: string;
}

/**
 * Unit-Mitgliedschaft (gtf) umschalten – gemeinsam für LSPD/FIB (toggleGtf) und GOV/Army (state-app.ts).
 * 13.12.2026 (Betreiber Special Units): berechtigt sind Leitung (Rang ≥ specialUnit.chiefAssignMinRank, Standard 10;
 * vorher fest 11), Chief und Commander der Unit der eigenen Fraktion. Aufnehmen prüft das Unit-Cap
 * (specialUnit.maxMembers, Leitung zählt nicht) in der Transaktion und zusätzlich wie bisher das Bestands-Cap
 * fraction_special_cap.gtfCap (nur für Ausführende unter Rang 10). Entfernen gibt Codename, Chief und Commander frei und
 * beendet den Spezialdienst (fraction/special-unit.ts setUnitMembership, Protokoll log_special_unit).
 */
export async function toggleUnitMember(p: IvPlayer, c: Character, fractionId: number, accountId: number, txt: UnitToggleText): Promise<void> {
  if (c.fractionId !== fractionId) return deny(p);
  if (canManageUnitMembers(c) && denyManage(p, c)) return; // Gesamtprüfung 13.12.2026: nur im Dienst, nicht suspendiert (staff.ts manageBlockError)
  const t = onlineMember(accountId, fractionId);
  let characterId: number;
  let current: boolean;
  if (t) {
    characterId = t.characterId;
    current = t.gtf;
  } else {
    const r = await offlineMember(accountId, fractionId, '`id`, `gtf`');
    if (!r) return notMember(p, accountId);
    characterId = num(r.id);
    current = bool(r.gtf);
  }
  if (!canManageUnitMembers(c)) return deny(p);
  const on = !current;
  if (on && !capExemptRank(c) && (await isGtfCapReached(fractionId, accountId))) return notify(p, 'red', 'Cap erreicht', GTF_CAP);
  const result = await setUnitMembership(actorOf(c), fractionId, characterId, on, 'laptop', { by: c });
  if (!result.ok) return notify(p, 'red', 'Fehler', result.error);
  if (!result.changed) return;
  logService(c, 'member_unit', on ? 'in die Unit aufgenommen' : 'aus der Unit entfernt', result.name); // LAPSTAFF 14.12.2026
  notify(p, 'red', 'Rangänderung', on ? txt.added(result.name) : txt.removed(result.name));
  const live = characters.get(accountId);
  if (live && live.characterId === characterId) notify(live.player, 'red', 'Rangänderung', on ? txt.targetOn : txt.targetOff);
}

/** SWAT/HRT (gtf) umschalten (LSPD/FIB) – Texte wie im Bestand */
export function toggleGtf(p: IvPlayer, c: Character, accountId: number, cfg: StateFractionConfig): Promise<void> {
  return toggleUnitMember(p, c, cfg.fractionId, accountId, {
    added: (name) => `Du hast ${name} zum ${cfg.unit} hinzugefügt!`,
    removed: (name) => `Du hast ${name} aus dem ${cfg.unit} entfernt!`,
    targetOn: `Du bist nun im ${cfg.unit}!`,
    targetOff: `Du bist aus dem ${cfg.unit} entfernt worden!`,
  });
}

/** Feldmedic umschalten: ab Rang 11; Cap nur für Ausführende unter Rang 10 (bei Rang 11 also nie – wie im Bestand) */
export async function toggleFmedic(p: IvPlayer, c: Character, accountId: number, cfg: StateFractionConfig): Promise<void> {
  if (c.fractionId !== cfg.fractionId) return;
  const allowed = c.fracRank >= 11;
  if (allowed && denyManage(p, c)) return; // Gesamtprüfung 13.12.2026: nur im Dienst, nicht suspendiert (staff.ts manageBlockError)
  const capReached = async () => !capExemptRank(c) && (await isFmedicCapReached(cfg.fractionId, accountId));
  const text = (name: string, on: boolean) => `Du hast ${name}${on ? ' zu Feldmedic hinzugefügt!' : ' als Feldmedic entfernt!'}`;
  const t = onlineMember(accountId, cfg.fractionId);
  if (t) {
    if (!allowed) return deny(p);
    if (!t.fmedic && (await capReached())) return notify(p, 'red', 'Cap erreicht', cfg.fmedicCapText);
    t.fmedic = !t.fmedic;
    logService(c, 'member_unit', t.fmedic ? 'Feldmedic hinzugefügt' : 'Feldmedic entfernt', fullName(t)); // LAPSTAFF 14.12.2026
    notify(p, 'red', 'Rangänderung', text(fullName(t), t.fmedic));
    notify(t.player, 'red', 'Rangänderung', t.fmedic ? 'Du bist nun Feldmedic!' : 'Du bist als Feldmedic entfernt worden!');
    await db().execute('UPDATE `characters` SET `fmedic` = ? WHERE `id` = ?', [t.fmedic ? 1 : 0, t.characterId]);
    return;
  }
  const r = await offlineMember(accountId, cfg.fractionId, '`id`, `fmedic`, `firstname`, `lastname`');
  if (!r) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
  if (!allowed) return deny(p);
  const current = bool(r.fmedic);
  if (!current && (await capReached())) return notify(p, 'red', 'Cap erreicht', cfg.fmedicCapText);
  const next = !current;
  await db().execute('UPDATE `characters` SET `fmedic` = ? WHERE `id` = ? AND `fractionID` = ?', [next ? 1 : 0, num(r.id), cfg.fractionId]);
  logService(c, 'member_unit', next ? 'Feldmedic hinzugefügt' : 'Feldmedic entfernt', rowName(r)); // LAPSTAFF 14.12.2026
  notify(p, 'red', 'Rangänderung', text(rowName(r), next));
}

/* ------------------------------------------------------------------ */
/*  LSPD-Handler                                                        */
/* ------------------------------------------------------------------ */

/** laptop_lspd_homeActive: LSPD oder Leitung (Rang 10+) von FIB/DOJ/Army */
export function lspdOverview(c: Character): OverviewData {
  const officers: MemberData[] = [];
  let duty = 0;
  let specialduty = 0;
  let offduty = 0;
  const allowed = c.fractionId === LSPD || ((c.fractionId === FIB || c.fractionId === Fraction.DOJ || c.fractionId === Fraction.ARMY) && c.fracRank >= LEAD_RANK) || stateCrossView(c, LSPD);
  if (allowed) {
    for (const t of characters.values()) {
      if (!t.aduty && !t.specialduty && t.fractionId === LSPD) {
        officers.push(officerEntry(t));
        if (t.duty) duty++;
        else offduty++;
      }
      if (t.fractionId === LSPD && t.specialduty) specialduty++;
    }
  }
  return { duty, specialduty, offduty, officers, leitstelle: leitstelleName(LSPD), defconLevel: world.defconLevel, patrolClearance: clearanceView(c), canSetDefcon: canSetDefconInApp(c, LSPD) }; // DEFCON per Laptop 14.12.2026; UI-Layoutprüfung 15.12.2026: nur in der eigenen Fraktions-App
}

export const LSPD_CONFIG: StateFractionConfig = {
  fractionId: LSPD,
  manageEvent: 'laptop_lspd_setManageActive',
  unit: 'SWAT',
  chief: (c) => c.swatchief,
  civilduty: false,
  floorMessage: false,
  fmedicCapText: 'Das FMEDIC-Cap für diese Fraction ist bereits erreicht!',
  onRank: rankChanged,
};

/** laptop_lspd_manageActive: LSPD oder FIB-Leitung (Suspendierung durch das FIB) */
export async function sendLspdManage(p: IvPlayer, c: Character): Promise<void> {
  const isFibManage = isSuspendRank(c); // 13.12.2026: Mindestrang fib.suspendMinRank
  if (c.fractionId !== LSPD && !isFibManage) return;
  const data = await manageData(c, LSPD, false);
  // Bestand: swatchief des Betrachters, hrtchief immer false
  p.triggerEvent('laptop_lspd_setManageActive', JSON.stringify({ ...data, swatchief: c.swatchief, hrtchief: false }));
}

export function sendLspdServices(p: IvPlayer, c: Character): void {
  p.triggerEvent('laptop_lspd_setLSPDServiceActive', JSON.stringify(c.fractionId === LSPD ? lspdCallList() : []));
}

export function registerLaptopLspd(): void {
  registerLaptopInvites();
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  const text = arg.optional(arg.str(1000), '');

  onClient('laptop_lspd_homeActive', [], withChar((p, c) => p.triggerEvent('laptop_lspd_setLSPDOverview', JSON.stringify(lspdOverview(c)))));
  // ARMYPAT 14.12.2026: Streifendienst-Freigabe der Army erteilen (true) / entziehen (false) – Prüfung in army-patrol.ts
  // (SAPD ab armyPatrol.manualMinRank, im Dienst, nicht suspendiert, DEFCON-Vorrang); danach Übersicht neu senden
  onClient(
    'laptop_lspd_patrolClearance',
    [arg.bool()] as const,
    withChar((p, c, on) => {
      if (c.fractionId !== LSPD) return;
      setManualClearance(c, on);
      p.triggerEvent('laptop_lspd_setLSPDOverview', JSON.stringify(lspdOverview(c)));
    }),
    { cost: 5 }, // schreibt in die Datenbank und meldet an alle Army im Dienst – kein Dauerumschalten
  );
  onClient('laptop_lspd_servicesActive', [], withChar(sendLspdServices));

  // Kennzeichen / Akte (zentral)
  onClient('laptop_lspd_requestVehicleData', [arg.optional(arg.str(64), '')] as const, (p, v) => searchVehicle(p, v, 'lspd'));
  onClient('laptop_lspd_searchActive', [arg.optional(arg.str(128), '')] as const, (p, s) => akte.searchActive(p, s, 'lspd'));
  onClient('laptop_lspd_searchPlayer', [arg.optional(arg.str(128), '')] as const, (p, s) => akte.searchPlayer(p, s, 'lspd'));
  onClient('laptop_lspd_saveDetails', [ID, arg.optional(arg.str(1000), ''), arg.optional(arg.str(1000), ''), arg.optional(arg.str(20_000), '')] as const, (p, id, h, b, n) =>
    akte.saveDetails(p, id, h, b, n, 'lspd'),
  );
  // LSPD.vue sendet (characterId, reason_id, paragraph_id) – Reihenfolge wie die Akte
  onClient('laptop_lspd_removeCrime', [ID, arg.int(), arg.int()] as const, (p, id, reasonId, paragraphId) => akte.removeCrime(p, id, reasonId, paragraphId, 'lspd'));
  onClient('laptop_lspd_removeLicense', [ID, arg.int()] as const, (p, id, l) => akte.removeLicense(p, id, l, 'lspd'));
  onClient('laptop_lspd_issueLicense', [ID, arg.int()] as const, (p, id, l) => akte.issueLicenseAndRefresh(p, id, l, 'lspd'));
  onClient('laptop_lspd_extendLicenseBan', [ID, arg.int()] as const, (p, id, l) => akte.extendLicenseBan(p, id, l, 'lspd'));
  onClient('laptop_lspd_banLicense', [ID, arg.int()] as const, (p, id, l) => akte.banLicenseAndRefresh(p, id, l, 'lspd'));
  onClient('laptop_lspd_liftLicenseBan', [ID, arg.int()] as const, (p, id, l) => akte.liftLicenseBanAndRefresh(p, id, l, 'lspd'));
  onClient('laptop_lspd_extra_detailActive', [ID] as const, (p, id) => akte.detailActive(p, id, 'lspd'));
  onClient('laptop_lspd_extra_createcaseActive', [ID] as const, (p, id) => akte.createCaseActive(p, id, 'lspd'));
  onClient('laptop_lspd_requestParagraph', [arg.int()] as const, (p, cat) => akte.requestParagraph(p, cat, 'lspd'));
  // AKTEKLAERUNG 15.12.2026: laptop_lspd_giveCrime (Einträge ohne Fall/Begründung) abgeschaltet – Akten nur über Fälle

  // Rundmeldungen (zentral)
  onClient('laptop_lspd_sendNotification', [text] as const, (p, t) => rund.sendNotification(p, t, 'lspd'));
  onClient('laptop_lspd_announceZone', rund.ZONE_ANNOUNCE_ARGS, (p, z, r, mx, my) => rund.announceZone(p, z, r, 'lspd', mx, my));
  onClient('laptop_lspd_cancelZone', [arg.optional(arg.int(), 0)] as const, (p, z) => rund.cancelZone(p, z, 'lspd'));
  onClient('laptop_lspd_getZones', [], (p) => rund.getZones(p, 'lspd'));
  onClient('laptop_lspd_sendMessage', [arg.optional(arg.str(64), '')] as const, (p, t) => rund.sendMessage(p, t, 'lspd'));

  // Notrufe
  onClient(
    'laptop_lspd_acceptRequest',
    [ID] as const,
    withChar((p, c, id) => {
      if (c.fractionId !== LSPD) return;
      if (!c.duty) return notify(p, 'red', 'Fehler', 'Du musst im Dienst sein!'); // Audit 12.12.2026: Notrufe nur im Dienst
      if (!acceptLspdCall(p, c, id)) return;
      sendLspdServices(p, c);
      // Bestand: LaptopFIBEvent.UpdateAllFIBMembers – fib.ts hängt sich an onServiceCallsChanged
      serviceCallsChanged('lspd');
    }),
  );
  onClient(
    'laptop_lspd_removeRequest',
    [ID, arg.optional(arg.str(256), '')] as const,
    withChar((p, c, id) => {
      if (c.fractionId !== LSPD) return;
      if (!c.duty) return notify(p, 'red', 'Fehler', 'Du musst im Dienst sein!'); // Audit 12.12.2026: Notrufe nur im Dienst
      if (!closeLspdCall(p, c, id, false)) return;
      // Bestand: UpdateAllFIBMembers + LaptopSpecialEvent.UpdateAllSPECIALMembers (beide über onServiceCallsChanged)
      serviceCallsChanged('lspd');
    }),
  );

  // Verwaltung
  const refresh = (p: IvPlayer, c: Character) => () => sendLspdManage(p, c);
  onClient('laptop_lspd_addMember', [arg.optional(arg.str(128), '')] as const, withChar((p, c, name) => addMember(p, c, name, LSPD)));
  onClient('laptop_lspd_manageActive', [], withChar(sendLspdManage));
  onClient('laptop_lspd_kick', [ID] as const, withChar((p, c, a) => kick(p, c, a, LSPD_CONFIG, refresh(p, c))));
  // Gesamtprüfung 13.12.2026: nach Rangänderung die Liste neu senden – die App zählt den Rang nicht mehr lokal
  onClient(
    'laptop_lspd_downrank',
    [ID] as const,
    withChar(async (p, c, a) => {
      await downrank(p, c, a, LSPD_CONFIG);
      await sendLspdManage(p, c);
    }),
  );
  onClient(
    'laptop_lspd_uprank',
    [ID] as const,
    withChar(async (p, c, a) => {
      await uprank(p, c, a, LSPD_CONFIG);
      await sendLspdManage(p, c);
    }),
  );
  onClient('laptop_lspd_gtf', [ID] as const, withChar((p, c, a) => toggleGtf(p, c, a, LSPD_CONFIG)));
  onClient('laptop_lspd_fmedic', [ID] as const, withChar((p, c, a) => toggleFmedic(p, c, a, LSPD_CONFIG)));

  // Häftlinge (Gefängnis FRA-04: Daten aus inPrison/prisonTime der Online-Charaktere)
  onClient(
    'laptop_lspd_prisonActive',
    [],
    withChar((p, c) => {
      if (c.fractionId !== LSPD) return;
      p.triggerEvent('laptop_lspd_setPrisonActive', JSON.stringify(prisonList()));
    }),
  );
}

/** LaptopLSPDEvent.CheckAndAddZwangsvollstreckung (Bestand: Weiterleitung an LaptopAkteEvent) */
export { checkAndAddZwangsvollstreckung } from './akte';
