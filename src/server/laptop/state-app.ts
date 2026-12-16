import { addSuspensionDetails, isSuspendRank, SUSPEND_DETAIL_COLUMNS } from '../fraction/suspension';
import { inviteLevelError, kickSperre } from '../fraction/recruit';
import { inviteCapError } from '../fraction/member-cap';
import { stateCrossView } from './state-cross';
import { characterOf, characters, type Character } from '../character/character';
import { db, type Row } from '../core/db';
import { onClient } from '../core/events';
import { logFractionActivity } from '../core/gamelog';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { capExemptRank, isFmedicCapReached, releaseFractionRoles } from '../fraction/core';
import { rankName } from '../interaction/documents';
import { actorOf, fractionCodename, releaseServiceIdentity, SPECIAL_UNIT_TITLE } from '../fraction/service-identity';
import { onServiceCallsChanged, serviceCalls, serviceCallsChanged } from '../phone/service';
import { isArmyPatrolActive, onPatrolClearanceChanged } from '../fraction/army-patrol';
import { arg } from '../../shared/validation';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import * as akte from './akte';
import { registerLaptopInvites, sendFractionInvite } from './invites';
import { searchVehicle } from './kennzeichen';
import { acceptLspdCall, closeLspdCall, lspdCallList, offlineMember, onlineMember, prisonList, toggleUnitMember } from './lspd';
import { canManageUnitMembers } from '../fraction/special-unit';
import { changeMemberRank, denyManage, notMember } from './staff';
import { logService, staffTools } from '../fraction/service-log';
import * as rundmeldung from './rundmeldung';
import { memberRight } from '../fraction/member-rights';
import { manageFlags, RIGHT_FMEDIC, RIGHT_MEMBER_INVITE, RIGHT_MEMBER_KICK, RIGHT_MEMBER_RANK } from './management-rights';
import { dbNum as n, dbBool as bool } from '../core/db-values';

/**
 * PLY-11 Laptop – gemeinsame Logik der Staatsfraktions-Apps GOV/DOJ (LaptopDojEvent.cs, Präfix "GOVERMENT",
 * Fraktion 6) und U.S. Army (LaptopArmyEvent.cs, Präfix "army", Fraktion 7). Beide C#-Dateien sind bis auf
 * Fraktions-ID, Präfix, Chief-Flag (secrservchief/sfchief), Notrufliste (govCalls/armyCalls), GTF-Texte und den
 * Specialduty-Filter der Übersicht (nur Army) Zeile für Zeile gleich; deshalb eine Implementierung mit Konfiguration.
 *
 * Abweichungen vom Bestand (mit Grund):
 * - SICHERHEIT kick: Keine Prüfung der eigenen Fraktion. Online durfte jede Leitung (Rang ≥ 10) irgendeiner Fraktion
 *   Mitglieder der eigenen Fraktion über diesen Endpunkt kündigen; offline gab es gar keinen Fraktionsvergleich –
 *   jeder Spieler mit Rang ≥ 10 (auch Gangs) konnte jeden Offline-Spieler jeder Fraktion mit gleichem oder
 *   niedrigerem Rang per Account-ID entlassen. Jetzt: nur Leitung der App-Fraktion, Ziel in derselben Fraktion und
 *   mit niedrigerem Rang (wie die UI: `rank > member.rank`; Bestand Server: auch gleicher Rang). Offline-Update mit
 *   Fraktionsbedingung.
 * - SICHERHEIT gtf: Keine Fraktionsprüfung – jeder Spieler mit Rang ≥ 11 (oder dem Chief-Flag) irgendeiner Fraktion
 *   konnte jedem Spieler (online/offline, jeder Fraktion) GTF geben/nehmen. Jetzt nur innerhalb der App-Fraktion.
 *   Zusätzlich das GTF-Cap wie im LSPD/FIB-Laptop (Betreiberentscheidung: gilt nur für Ausführende unter Rang 10).
 * - SICHERHEIT removeRequest: Keine Fraktionsprüfung, und die Abschlussmeldung ging auch ohne existierenden Notruf mit
 *   dem vom Client gelieferten Namen an alle Fraktionsmitglieder (beliebiger Text, Spam). Jetzt nur App-Fraktion,
 *   nur existierende angenommene Notrufe, Name aus dem gespeicherten Notruf.
 * - BUG: Die Akte-Events (extra_detailActive, extra_createcaseActive, requestParagraph, giveCrime, saveDetails,
 *   removeCrime, removeLicense, extendLicenseBan; seit 12.12.2026 auch banLicense, liftLicenseBan) sendet die UI (GOVERMENT.vue/ARMY.vue über AKTE.vue), der Client
 *   leitet sie weiter, im Bestand gab es dafür aber keinen Server-Handler (Akte-Details öffneten nie). Jetzt
 *   registriert und an akte.ts delegiert (dort: Fraktion des Präfixes + Dienst).
 * - BUG prisonActive (KNOWN_ISSUES BUG-04): GOVERMENT.vue/ARMY.vue haben einen Häftlings-Tab, goverment.js/army.js
 *   leiten `laptop_<Präfix>_prisonActive` weiter und erwarten `laptop_<Präfix>_setPrisonActive` – der Bestand hatte
 *   dafür keinen Server-Handler (Tab blieb leer). Jetzt wie im LSPD-Laptop (lspd.ts prisonList: Online-Häftlinge,
 *   Restzeit in HE), nur für Mitglieder der App-Fraktion (laptopPermissions.js zeigt Fremdfraktionen den Tab nicht).
 * - BUG fmedic (KNOWN_ISSUES BUG-04): goverment.js/army.js leiten `laptop_<Präfix>_fmedic(accountID)` weiter, ein
 *   Server-Handler fehlte. Jetzt wie laptop_lspd_fmedic (LaptopLSPDEvent.cs): Ausführender ab Rang 11 der
 *   App-Fraktion, Ziel in derselben Fraktion, FMEDIC-Cap mit Ausnahme der Leitung ab Rang 10 (Betreiberentscheidung
 *   OPEN-L1, capExemptRank), Texte 1:1 aus dem LSPD-Handler. Die Verwaltungsliste liefert dafür jetzt den echten
 *   `fmedic`-Wert (vorher fest false).
 * - SQL parametrisiert (Bestand: Stringverkettung).
 */

const DENIED = 'Du bist dazu nicht berechtigt!';
const LEAD_RANK = 10;
const ACCOUNT_ID = arg.int(0, 2_147_483_647);
const ID = arg.int(-2_147_483_648, 2_147_483_647);

export interface StateAppConfig {
  /** Event-Präfix wie im Bestand ("GOVERMENT" bzw. "army") */
  prefix: string;
  fractionId: number;
  /** Fraktionen mit Übersichts-Zugriff ab Rang 10 */
  crossFractions: readonly number[];
  /** Army: Spezialdienst aus der Übersicht ausblenden */
  hideSpecialduty: boolean;
  /** Chief-Flag für GTF (DOJ: secrservchief, Army: sfchief) */
  chief: 'secrservchief' | 'sfchief';
  callKind: 'gov' | 'army';
  gtfText: { added: string; removed: string; targetOn: string; targetOff: string };
  /**
   * ARMYPAT 14.12.2026 (nur Army): Streifendienst-Freigabe in der Übersicht anzeigen; bei aktiver Freigabe zusätzlich die
   * Leitstellen-Notrufe des PD (Tag „(SAPD)“) in der Notrufliste – annehmen/beenden im Dienst wie SAPD/FIB.
   */
  patrol?: boolean;
}

const fullName = (c: { firstname: string; lastname: string }) => `${c.firstname} ${c.lastname}`;
const pad = (x: number) => String(x).padStart(2, '0');

/** DateTime.ToString("dd-MM-yyyy HH:mm:ss") */
export const formatCallTime = (d: Date) =>
  `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
/** DateTime.ToString("yyyy-MM-dd HH:mm") */
const formatSuspend = (d: Date) => toDbDateTime(d).slice(0, 16);

/** Funk-Anzeige des Bestands (DOJ/Army): fehlt, −1 oder 0 → "Aus", sonst Kanal */
export function funkStatus(c: Character): string {
  const raw = c.player.serverShared('funkKanal');
  const kanal = raw === undefined || raw === null ? -1 : Number(raw);
  if (!Number.isFinite(kanal) || kanal === -1 || kanal === 0) return 'Aus';
  return String(kanal);
}

/** Name/Codename des Ausführenden (acceptRequest/removeRequest – mit eigenen Ersatznamen im Spezialdienst) */
export function dispatchName(c: Character): string {
  if (c.specialduty) {
    const codename = fractionCodename(c); // 13.12.2026: gemeinsame Quelle (fraction/service-identity.ts)
    if (codename) return codename;
    return SPECIAL_UNIT_TITLE[c.fractionId] ?? 'Special Unit';
  }
  return `${rankName(c.fractionId, c.fracRank)} ${c.firstname} ${c.lastname}`;
}


const RESET_SQL =
  "UPDATE `characters` SET `fractionID` = NULL, `fracRank` = 0, `duty` = 0, `gtf` = 0, `fmedic` = 0, `specialduty` = 0, `swatchief` = 0, `hrtchief` = 0, `sfchief` = 0, `secrservchief` = 0";
/** Dienstnummer/Codenamen gibt releaseServiceIdentity in derselben Transaktion frei (13.12.2026, mit Protokoll) */

export function createStateApp(cfg: StateAppConfig) {
  const F = cfg.fractionId;
  const ev = (name: string) => `laptop_${cfg.prefix}_${name}`;
  const members = () => [...characters.values()].filter((o) => o.fractionId === F);

  /* ---------- Übersicht ---------- */
  function overview(c: Character) {
    const isOwn = c.fractionId === F;
    const cross = (cfg.crossFractions.includes(c.fractionId) && c.fracRank >= LEAD_RANK) || stateCrossView(c, F);
    if (!isOwn && !cross) return null;
    const officers: Record<string, unknown>[] = [];
    let duty = 0;
    let offduty = 0;
    for (const t of characters.values()) {
      if (t.aduty || (cfg.hideSpecialduty && t.specialduty)) continue;
      if (t.fractionId !== F) continue;
      officers.push({
        id: t.dienstnummer,
        dutyrank: null,
        name: fullName(t),
        rank: t.fracRank,
        rankname: rankName(t.fractionId, t.fracRank),
        phone: t.phoneNumber,
        duty: t.duty,
        codename: null,
        funkChannel: funkStatus(t),
      });
      if (t.duty) duty++;
      else offduty++;
    }
    const leit = [...characters.values()].find((o) => o.fractionId === F && o.duty && o.isLeitstelle);
    return { duty, specialduty: 0, offduty, officers, leitstelle: leit ? fullName(leit) : null }; // STREIFENDEFCON 16.12.2026: DEFCON und Army-Streifendienst nur noch in der Streifen-App (Übersicht)

  }
  function homeActive(p: IvPlayer, c: Character): void {
    const data = overview(c);
    if (data) p.triggerEvent(ev('setHomeActiveData'), JSON.stringify(data));
  }

  /* ---------- Verwaltung ---------- */
  async function manageData(c: Character) {
    let list: Record<string, unknown>[] = [];
    const entry = (e: { id: number; name: string; accountID: number; number: number; rank: number; gtf: boolean; fmedic: boolean; online: boolean; suspend: string | null }) => ({
      rank: e.rank,
      rankname: rankName(F, e.rank) || null, // RANKNAMES 15.12.2026
      dutyrank: null,
      name: e.name,
      id: e.id,
      number: e.number,
      codename: null,
      accountID: e.accountID,
      gtf: e.gtf,
      fmedic: e.fmedic,
      civilduty: false,
      duty: false,
      specialduty: false,
      online: e.online,
      suspend: e.suspend,
    });
    const now = Date.now();
    for (const o of members()) {
      const suspend = o.suspend && o.suspend.getTime() > now ? formatSuspend(o.suspend) : null;
      list.push(entry({ id: o.characterId, name: fullName(o), accountID: o.accountId, number: o.phoneNumber, rank: o.fracRank, gtf: o.gtf, fmedic: o.fmedic, online: true, suspend }));
    }
    const rows = await db().query(`SELECT \`id\`, \`account_id\`, \`firstname\`, \`lastname\`, \`fracRank\`, \`phoneNumber\`, \`gtf\`, \`fmedic\`, ${SUSPEND_DETAIL_COLUMNS}\`suspend\` FROM \`characters\` WHERE \`fractionID\` = ?`, [F]);
    for (const r of rows) {
      const id = n(r.id);
      if (list.some((m) => m.id === id)) continue;
      const sd = parseDbDate(r.suspend);
      const suspend = sd && sd.getTime() > now ? formatSuspend(sd) : null;
      list.push(entry({ id, name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`, accountID: n(r.account_id), number: n(r.phoneNumber), rank: n(r.fracRank), gtf: bool(r.gtf), fmedic: bool(r.fmedic), online: false, suspend }));
    }
    addSuspensionDetails(c, F, list as { id: unknown; suspend: unknown }[], rows); // 13.12.2026: „suspendiert von X“ und Grund – nur für Leitung/FIB
    list = list.sort((a, b) => Number(b.rank) - Number(a.rank) || String(a.name).localeCompare(String(b.name), 'de'));
    return {
      rank: c.fracRank,
      currentCharacterId: c.characterId,
      swatchief: false,
      hrtchief: false,
      sfchief: cfg.chief === 'sfchief' ? c.sfchief : false,
      secrservchief: cfg.chief === 'secrservchief' ? c.secrservchief : false,
      /** 13.12.2026: darf Unit-Mitglieder aufnehmen/entfernen (Leitung, Chief, Commander – fraction/special-unit.ts) */
      unitManage: c.fractionId === F && canManageUnitMembers(c),
      members: list,
      /** LAPSTAFF 14.12.2026: Knöpfe „Dienstzeiten“/„Protokoll“ (nur eigene Fraktion; der Server prüft beim Öffnen erneut) */
      staffTools: staffTools(c, F),
      /** FRAKRECHTE 16.12.2026: Einladen/Kündigen/Rang/F-Medic/Rangrechte nach Recht (Anzeige; der Server prüft je Aktion) */
      ...manageFlags(c, F),
    };
  }
  async function manageActive(p: IvPlayer, c: Character): Promise<void> {
    const allowed = c.fractionId === F || isSuspendRank(c); // FIB ab fib.suspendMinRank (13.12.2026)
    if (!allowed) return;
    p.triggerEvent(ev('setManageActive'), JSON.stringify(await manageData(c)));
  }

  async function addMember(p: IvPlayer, c: Character, playerName: string): Promise<void> {
    if (c.fractionId !== F || !memberRight(c, RIGHT_MEMBER_INVITE)) return; // FRAKRECHTE 16.12.2026: Recht memberInvite (Vorgabe Rang 10)
    if (denyManage(p, c)) return; // Gesamtprüfung 13.12.2026: nur im Dienst, nicht suspendiert (staff.ts manageBlockError)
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
    sendFractionInvite(t, c.fractionId, c);
    logService(c, 'member_invite', '', fullName(t)); // LAPSTAFF 14.12.2026: Dienstprotokoll
    notify(p, 'green', 'Einladung', `Du hast ${playerName} eingeladen!`);
  }

  /** Audit 12.12.2026: mehrere Charaktere je Account – nur der Charakter in der App-Fraktion (wie lspd.ts) */
  const offlineByAccount = (accountId: number, columns: string): Promise<Row | undefined> => offlineMember(accountId, F, columns);

  async function kick(p: IvPlayer, c: Character, accountId: number): Promise<void> {
    if (c.fractionId !== F || !memberRight(c, RIGHT_MEMBER_KICK)) return notify(p, 'red', 'Berechtigung', DENIED); // FRAKRECHTE 16.12.2026: Recht memberKick (Vorgabe Rang 10)
    if (denyManage(p, c)) return; // Gesamtprüfung 13.12.2026: nur im Dienst, nicht suspendiert (staff.ts manageBlockError)
    const t = onlineMember(accountId, F);
    if (t) {
      if (t.fractionId !== c.fractionId || t.fracRank >= c.fracRank) return notify(p, 'red', 'Berechtigung', DENIED);
      logFractionActivity(t.characterId, false, t.fractionId);
      logService(c, 'member_kick', `Rang ${t.fracRank}`, fullName(t)); // LAPSTAFF 14.12.2026: Dienstprotokoll
      const sperre = kickSperre(F, t.fracRank, t.frakInvite);
      if (sperre) {
        t.frakSperre = sperre;
        await db().execute('UPDATE `characters` SET `frakSperre` = ? WHERE `id` = ?', [toDbDateTime(sperre), t.characterId]);
      }
      // 12.12.2026: removeWeapons vor dem Zurücksetzen der Dienstflags (wie staff.ts kickMember) – vorher traf es
      // den Zivilsatz, der aktive Dienstsatz blieb erhalten
      await t.weapons.removeAll(db());
      // Audit 12.12.2026: Leitstelle/Streifen/Fraktionskampf freigeben, solange fractionId noch die alte ist
      releaseFractionRoles(t);
      Object.assign(t, {
        fractionId: 0,
        fracRank: 0,
        duty: false,
        gtf: false,
        fmedic: false,
        specialduty: false,
        swatchief: false,
        hrtchief: false,
        secrservchief: false,
        sfchief: false,
      });
      notify(p, 'red', 'Kündigung', `Du hast ${fullName(t)} gekündigt!`);
      notify(t.player, 'red', 'Kündigung', `Du wurdest von ${fullName(c)} gekündigt!`);
      await db().transaction(async (tx) => {
        await releaseServiceIdentity({ characterId: t.characterId, fractionId: F }, actorOf(c), 'leave', tx);
        await tx.execute(`${RESET_SQL} WHERE \`id\` = ?`, [t.characterId]);
      });
      // Gesamtprüfung 13.12.2026: Liste auch nach dem Kick eines Online-Mitglieds neu senden (vorher nur offline)
      await manageActive(p, c);
      return;
    }
    const r = await offlineByAccount(accountId, '`id`, `firstname`, `lastname`, `fractionID`, `fracRank`, `frakInvite`');
    if (!r) return notMember(p, accountId);
    const rank = n(r.fracRank);
    if (n(r.fractionID) !== c.fractionId || rank >= c.fracRank) return notify(p, 'red', 'Berechtigung', DENIED);
    const charId = n(r.id);
    logFractionActivity(charId, false, F);
    const sperre = kickSperre(F, rank, parseDbDate(r.frakInvite));
    await db().transaction(async (tx) => {
      await releaseServiceIdentity({ characterId: charId, fractionId: F, expectFraction: F }, actorOf(c), 'leave', tx);
      if (sperre) await tx.execute(`${RESET_SQL}, \`frakSperre\` = ? WHERE \`id\` = ? AND \`fractionID\` = ?`, [toDbDateTime(sperre), charId, F]);
      else await tx.execute(`${RESET_SQL} WHERE \`id\` = ? AND \`fractionID\` = ?`, [charId, F]);
    });
    notify(p, 'red', 'Kündigung', `Du hast ${String(r.firstname ?? '')} ${String(r.lastname ?? '')} gekündigt!`);
    logService(c, 'member_kick', `Rang ${rank}`, `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`); // LAPSTAFF 14.12.2026
    await manageActive(p, c);
  }

  async function changeRank(p: IvPlayer, c: Character, accountId: number, up: boolean): Promise<void> {
    if (c.fractionId !== F) return;
    if (!memberRight(c, RIGHT_MEMBER_RANK)) return notify(p, 'red', 'Berechtigung', DENIED); // FRAKRECHTE 16.12.2026: Recht memberRank (Vorgabe Rang 10)
    // Audit 12.12.2026: gemeinsame Rangänderung (staff.ts) – offline jetzt ebenfalls nicht unter Rang 1
    await changeMemberRank(p, c, F, accountId, up ? 1 : -1);
    // Gesamtprüfung 13.12.2026: Liste neu senden – die App zählt den Rang nicht mehr lokal
    await manageActive(p, c);
  }

  /** 13.12.2026: gemeinsamer Weg mit LSPD/FIB (laptop/lspd.ts toggleUnitMember, fraction/special-unit.ts) – Leitung,
   *  Chief und Commander; Unit-Cap; Entfernen gibt Codename/Chief/Commander frei. Texte wie im Bestand. */
  function gtf(p: IvPlayer, c: Character, accountId: number): Promise<void> {
    return toggleUnitMember(p, c, F, accountId, {
      added: (name) => `Du hast ${name}${cfg.gtfText.added}`,
      removed: (name) => `Du hast ${name}${cfg.gtfText.removed}`,
      targetOn: cfg.gtfText.targetOn,
      targetOff: cfg.gtfText.targetOff,
    });
  }

  const fmedicCapText = 'Das FMEDIC-Cap für diese Fraction ist bereits erreicht!';
  const fmedicText = (name: string, on: boolean) => `Du hast ${name}${on ? ' zu Feldmedic hinzugefügt!' : ' als Feldmedic entfernt!'}`;
  /** laptop_<Präfix>_fmedic (Bestand: kein Handler) – Rechte, Cap und Texte wie laptop_lspd_fmedic */
  async function fmedic(p: IvPlayer, c: Character, accountId: number): Promise<void> {
    if (c.fractionId !== F) return;
    const allowed = memberRight(c, RIGHT_FMEDIC); // FRAKRECHTE 16.12.2026: Recht fmedic (Vorgabe Rang 11)
    if (allowed && denyManage(p, c)) return; // Gesamtprüfung 13.12.2026: nur im Dienst, nicht suspendiert (staff.ts manageBlockError)
    // Cap gilt nur für Ausführende unter Rang 10 (capExemptRank) – bei der Vorgabe Rang 11 also faktisch nie, wie im LSPD
    const capReached = async () => !capExemptRank(c) && (await isFmedicCapReached(F, accountId));
    const t = onlineMember(accountId, F);
    if (t) {
      if (!allowed || t.fractionId !== F) return notify(p, 'red', 'Berechtigung', DENIED);
      if (!t.fmedic && (await capReached())) return notify(p, 'red', 'Cap erreicht', fmedicCapText);
      t.fmedic = !t.fmedic;
      logService(c, 'member_unit', t.fmedic ? 'Feldmedic hinzugefügt' : 'Feldmedic entfernt', fullName(t)); // LAPSTAFF 14.12.2026
      notify(p, 'red', 'Rangänderung', fmedicText(fullName(t), t.fmedic));
      notify(t.player, 'red', 'Rangänderung', t.fmedic ? 'Du bist nun Feldmedic!' : 'Du bist als Feldmedic entfernt worden!');
      await db().execute('UPDATE `characters` SET `fmedic` = ? WHERE `id` = ?', [t.fmedic ? 1 : 0, t.characterId]);
      return;
    }
    const r = await offlineByAccount(accountId, '`id`, `fmedic`, `firstname`, `lastname`, `fractionID`');
    if (!r) return notMember(p, accountId);
    if (!allowed || n(r.fractionID) !== F) return notify(p, 'red', 'Berechtigung', DENIED);
    const next = !bool(r.fmedic);
    if (next && (await capReached())) return notify(p, 'red', 'Cap erreicht', fmedicCapText);
    await db().execute('UPDATE `characters` SET `fmedic` = ? WHERE `id` = ? AND `fractionID` = ?', [next ? 1 : 0, n(r.id), F]);
    logService(c, 'member_unit', next ? 'Feldmedic hinzugefügt' : 'Feldmedic entfernt', `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`); // LAPSTAFF 14.12.2026
    notify(p, 'red', 'Rangänderung', fmedicText(`${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`, next));
  }

  /* ---------- Häftlinge (Bestand: kein Handler, siehe Kopf) ---------- */
  function prisonActive(p: IvPlayer, c: Character): void {
    if (c.fractionId !== F) return;
    p.triggerEvent(ev('setPrisonActive'), JSON.stringify(prisonList()));
  }

  /* ---------- Notrufe ---------- */
  function servicesActive(p: IvPlayer, c: Character): void {
    const list: Record<string, unknown>[] = [];
    if (c.fractionId === F) {
      for (const call of serviceCalls(cfg.callKind).values()) {
        const acceptedBy = call.acceptedByCharacterID !== null && call.acceptedByFirstName ? `${call.acceptedByFirstName} ${call.acceptedByLastName ?? ''}` : null;
        list.push({ id: call.id, name: call.name, text: `${formatCallTime(call.time)} - ${call.text}`, phone: call.phone, x: call.x, y: call.y, z: call.z, acceptedBy, fractionTag: null });
      }
      // ARMYPAT 14.12.2026: mit Streifendienst-Freigabe auch die PD-Notrufe der Leitstelle (Tag „(SAPD)“)
      if (cfg.patrol && isArmyPatrolActive()) for (const e of lspdCallList()) list.push({ ...e });
    }
    p.triggerEvent(ev('setServiceActive'), JSON.stringify(list));
  }

  /** ARMYPAT 14.12.2026: PD-Notruf (Tag „(SAPD)“) – nur Army mit aktiver Freigabe, im Dienst (Prüfung durch den Aufrufer) */
  const isPdCall = (tag: string) => cfg.patrol === true && tag === '(SAPD)';
  function pdCallDenied(p: IvPlayer, c: Character): boolean {
    if (isArmyPatrolActive()) return false;
    notify(p, 'red', 'Streifendienst', 'Der Streifendienst ist nicht freigegeben – keine PD-Notrufe.');
    servicesActive(p, c); // Liste ohne PD-Notrufe neu senden
    return true;
  }

  function acceptRequest(p: IvPlayer, c: Character, requestId: number, tag = ''): void {
    if (c.fractionId !== F) return;
    if (!c.duty) return notify(p, 'red', 'Fehler', 'Du musst im Dienst sein!'); // Audit 12.12.2026: Notrufe nur im Dienst
    if (isPdCall(tag)) {
      if (pdCallDenied(p, c) || !acceptLspdCall(p, c, requestId)) return;
      servicesActive(p, c);
      serviceCallsChanged('lspd'); // LSPD-/FIB-/Army-Laptops aktualisieren
      return;
    }
    const call = serviceCalls(cfg.callKind).get(requestId);
    if (!call) return;
    if (call.acceptedByCharacterID !== null) return notify(p, 'red', 'Fehler', 'Dieser Notruf wurde bereits angenommen!');
    const exec = dispatchName(c);
    call.acceptedByCharacterID = c.characterId;
    call.acceptedByFirstName = exec;
    call.acceptedByLastName = '';
    logService(c, 'call_accept', '', call.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
    for (const o of members()) notify(o.player, 'green', 'Notruf angenommen', `${exec} hat den dispatch von ${call.name} angenommen!`);
    servicesActive(p, c);
  }

  function removeRequest(p: IvPlayer, c: Character, requestId: number, tag = ''): void {
    if (c.fractionId !== F) return;
    if (!c.duty) return notify(p, 'red', 'Fehler', 'Du musst im Dienst sein!'); // Audit 12.12.2026: Notrufe nur im Dienst
    if (isPdCall(tag)) {
      if (pdCallDenied(p, c) || !closeLspdCall(p, c, requestId, false)) return;
      servicesActive(p, c);
      serviceCallsChanged('lspd');
      return;
    }
    const calls = serviceCalls(cfg.callKind);
    const call = calls.get(requestId);
    if (!call) return;
    if (call.acceptedByCharacterID === null) return notify(p, 'red', 'Fehler', 'Du musst den Notruf zuerst annehmen!');
    calls.delete(requestId);
    logService(c, 'call_close', '', call.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
    const exec = dispatchName(c);
    for (const o of members()) notify(o.player, 'red', 'Abgeschlossen', `Der Notruf von ${call.name} wurde von ${exec} abgeschlossen!`);
  }

  /* ---------- Akte (Bestand: kein Handler, siehe Kopf) ---------- */
  /**
   * GOVERMENT.vue/ARMY.vue sendeten im Bestand (characterID, paragraph_id, 0) – die Kategorie (reason_id) ging verloren
   * (UI jetzt korrigiert, BUG-80; Rückfall bleibt für alte UI-Stände). Ist das dritte Argument 0, wird die Kategorie aus dem Akteneintrag selbst gelesen
   * (sonst aus dem Katalog); sonst gilt die Reihenfolge von AKTE.vue (characterID, paragraph_id, reason_id).
   */
  async function removeCrime(p: IvPlayer, c: Character, characterId: number, paragraphId: number, reasonId: number): Promise<void> {
    if (!akte.isAllowedFractionForEvent(c.fractionId, cfg.prefix) || !c.duty) return;
    let category = reasonId;
    if (category === 0) {
      const [row] = await db().query('SELECT `category` FROM `character_crime` WHERE `character_id` = ? AND `paragraph` = ? ORDER BY `id` LIMIT 1', [characterId, paragraphId]);
      if (row) category = n(row.category);
      else {
        const cat = akte.crimeParagraphs().find((x) => x.paragraph === paragraphId);
        if (!cat) return;
        category = cat.category;
      }
    }
    await akte.removeCrime(p, characterId, category, paragraphId, cfg.prefix);
  }

  /** GOVERMENT.vue/ARMY.vue reichen (id, house, belong, note) jetzt vollständig durch (BUG-80). */
  async function saveDetails(p: IvPlayer, c: Character, characterId: number, house: string, belong: string, note: string): Promise<void> {
    if (!akte.isAllowedFractionForEvent(c.fractionId, cfg.prefix) || !c.duty) return;
    await akte.saveDetails(p, characterId, house, belong, note, cfg.prefix);
  }

  function register(): void {
    registerLaptopInvites();
    const withChar =
      <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
      async (p: IvPlayer, ...a: A) => {
        const c = characterOf(p);
        if (c) await fn(p, c, ...a);
      };
    onClient(ev('homeActive'), [], withChar(homeActive));
    onClient(ev('addMember'), [arg.optional(arg.str(128), '')] as const, withChar(addMember));
    onClient(ev('kick'), [ACCOUNT_ID] as const, withChar(kick));
    onClient(ev('downrank'), [ACCOUNT_ID] as const, withChar((p, c, a: number) => changeRank(p, c, a, false)));
    onClient(ev('uprank'), [ACCOUNT_ID] as const, withChar((p, c, a: number) => changeRank(p, c, a, true)));
    onClient(ev('manageActive'), [], withChar(manageActive));
    onClient(ev('gtf'), [ACCOUNT_ID] as const, withChar(gtf));
    onClient(ev('fmedic'), [ACCOUNT_ID] as const, withChar(fmedic));
    onClient(ev('prisonActive'), [], withChar(prisonActive));
    onClient(ev('servicesActive'), [], withChar(servicesActive));
    // ARMYPAT 14.12.2026: optionaler Tag der Notrufliste („(SAPD)“ = PD-Notruf bei Streifendienst-Freigabe)
    const tag = arg.optional(arg.str(32), '');
    onClient(ev('acceptRequest'), [ID, tag] as const, withChar(acceptRequest));
    onClient(ev('removeRequest'), [ID, arg.optional(arg.str(256), ''), tag] as const, withChar((p, c, id: number, _name: string, t: string) => removeRequest(p, c, id, t)));
    if (cfg.patrol) {
      // ARMYPAT 14.12.2026: Notrufliste/Übersicht der Army im Dienst aktuell halten (wie updateAllFibMembers im FIB)
      const pushServices = () => {
        for (const o of members()) if (o.duty) servicesActive(o.player, o);
      };
      onServiceCallsChanged((kind) => {
        if (kind === 'lspd' && isArmyPatrolActive()) pushServices();
      });
      onPatrolClearanceChanged(() => pushServices()); // STREIFENDEFCON: Freigabe-Kachel entfällt, nur Einsätze neu
    }

    // Zentral: Akte, Kennzeichen, Rundmeldungen/Sperrzonen/Szenarien
    onClient(ev('searchPlayer'), [arg.optional(arg.str(128), '')] as const, (p, text) => akte.searchPlayer(p, text, cfg.prefix));
    onClient(ev('requestVehicleData'), [arg.optional(arg.str(64), '')] as const, (p, value) => searchVehicle(p, value, cfg.prefix));
    onClient(ev('sendMessage'), [arg.str(64)] as const, (p, type) => rundmeldung.sendMessage(p, type, cfg.prefix));
    onClient(ev('sendNotification'), [arg.str(rundmeldung.RUNDMELDUNG_MAX_TEXT)] as const, (p, text) => rundmeldung.sendNotification(p, text, cfg.prefix));
    onClient(ev('announceZone'), rundmeldung.ZONE_ANNOUNCE_ARGS, (p, name, radius, mx, my) => rundmeldung.announceZone(p, name, radius, cfg.prefix, mx, my));
    onClient(ev('cancelZone'), [arg.optional(arg.int(0, 2_147_483_647), 0)] as const, (p, zoneId) => rundmeldung.cancelZone(p, zoneId, cfg.prefix));
    onClient(ev('getZones'), [], (p) => rundmeldung.getZones(p, cfg.prefix));

    // Akte-Details (im Bestand ohne Handler)
    onClient(ev('extra_detailActive'), [ID] as const, (p, id) => akte.detailActive(p, id, cfg.prefix));
    onClient(ev('extra_createcaseActive'), [ID] as const, (p, id) => akte.createCaseActive(p, id, cfg.prefix));
    onClient(ev('requestParagraph'), [ID] as const, (p, cat) => akte.requestParagraph(p, cat, cfg.prefix));
    // AKTEKLAERUNG 15.12.2026: <prefix>_giveCrime abgeschaltet – Akten nur über Fälle
    onClient(
      ev('saveDetails'),
      [ID, arg.optional(arg.str(256), ''), arg.optional(arg.str(256), ''), arg.optional(arg.str(16_000), '')] as const,
      withChar(saveDetails),
    );
    onClient(ev('removeCrime'), [ID, ID, arg.optional(ID, 0)] as const, withChar(removeCrime));
    onClient(ev('removeLicense'), [ID, ID] as const, (p, id, lic) => akte.removeLicense(p, id, lic, cfg.prefix));
    onClient(ev('issueLicense'), [ID, ID] as const, (p, id, lic) => akte.issueLicenseAndRefresh(p, id, lic, cfg.prefix));
    onClient(ev('extendLicenseBan'), [ID, ID] as const, (p, id, lic) => akte.extendLicenseBan(p, id, lic, cfg.prefix));
    onClient(ev('banLicense'), [ID, ID] as const, (p, id, lic) => akte.banLicenseAndRefresh(p, id, lic, cfg.prefix));
    onClient(ev('liftLicenseBan'), [ID, ID] as const, (p, id, lic) => akte.liftLicenseBanAndRefresh(p, id, lic, cfg.prefix));
  }

  return { register, overview, manageData, homeActive, manageActive, addMember, kick, changeRank, gtf, fmedic, prisonActive, servicesActive, acceptRequest, removeRequest, removeCrime, saveDetails };
}
