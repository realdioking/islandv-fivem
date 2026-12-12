import { stateCrossView } from './state-cross';
import { characterOf, characters, type Character } from '../character/character';
import { db, type Row } from '../core/db';
import { onClient } from '../core/events';
import { logFractionActivity } from '../core/gamelog';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { world } from '../core/world';
import { capExemptRank, isFmedicCapReached, isGtfCapReached } from '../fraction/core';
import { rankName } from '../interaction/documents';
import { serviceCalls } from '../phone/service';
import { arg } from '../../shared/validation';
import { parseDbDate, toDbDateTime } from '../../shared/datetime';
import * as akte from './akte';
import { registerLaptopInvites, sendFractionInvite } from './invites';
import { searchVehicle } from './kennzeichen';
import { prisonList } from './lspd';
import * as rundmeldung from './rundmeldung';
import { dbNum as n, dbBool as bool } from '../core/db-values';
import { Fraction } from '../../shared/fractions';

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
const GTF_RANK = 11;
/** laptop_lspd_fmedic: Feldmedic vergeben/entziehen ab Rang 11 */
const FMEDIC_RANK = 11;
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
    const codename = ({ 2: c.swatcn, 3: c.hrtcn, 6: c.secrservcn, 7: c.sfcn } as Record<number, string | undefined>)[c.fractionId];
    if (codename) return codename;
    return ({ 2: 'SWAT Officer', 3: 'HRT Agent', 6: 'Secret Service Beamter', 7: 'Special Forces Soldat' } as Record<number, string>)[c.fractionId] ?? 'Special Unit';
  }
  return `${rankName(c.fractionId, c.fracRank)} ${c.firstname} ${c.lastname}`;
}

/** Frakssperre nach Kündigung (≤ 7 Tage dabei → 7 Tage, ≤ 14 Tage → 3 Tage, sonst keine) */
export function kickSperre(rank: number, frakInvite: Date | null, now = new Date()): Date | null {
  if (rank <= 0 || !frakInvite) return null;
  const days = (now.getTime() - frakInvite.getTime()) / 86_400_000;
  if (days <= 7) return new Date(now.getTime() + 7 * 86_400_000);
  if (days > 7 && days <= 14) return new Date(now.getTime() + 3 * 86_400_000);
  return null;
}

const RESET_SQL =
  "UPDATE `characters` SET `fractionID` = NULL, `fracRank` = 0, `duty` = 0, `gtf` = 0, `fmedic` = 0, `specialduty` = 0, `swatchief` = 0, `swatcn` = '', `hrtchief` = 0, `hrtcn` = '', `sfchief` = 0, `sfcn` = '', `secrservchief` = 0, `secrservcn` = '', `dienstnummer` = ''";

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
    return { duty, specialduty: 0, offduty, officers, leitstelle: leit ? fullName(leit) : null, defconLevel: world.defconLevel };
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
      rankname: null,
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
    const rows = await db().query('SELECT `id`, `account_id`, `firstname`, `lastname`, `fracRank`, `phoneNumber`, `gtf`, `fmedic`, `suspend` FROM `characters` WHERE `fractionID` = ?', [F]);
    for (const r of rows) {
      const id = n(r.id);
      if (list.some((m) => m.id === id)) continue;
      const sd = parseDbDate(r.suspend);
      const suspend = sd && sd.getTime() > now ? formatSuspend(sd) : null;
      list.push(entry({ id, name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`, accountID: n(r.account_id), number: n(r.phoneNumber), rank: n(r.fracRank), gtf: bool(r.gtf), fmedic: bool(r.fmedic), online: false, suspend }));
    }
    list = list.sort((a, b) => Number(b.rank) - Number(a.rank) || String(a.name).localeCompare(String(b.name), 'de'));
    return {
      rank: c.fracRank,
      currentCharacterId: c.characterId,
      swatchief: false,
      hrtchief: false,
      sfchief: cfg.chief === 'sfchief' ? c.sfchief : false,
      secrservchief: cfg.chief === 'secrservchief' ? c.secrservchief : false,
      members: list,
    };
  }
  async function manageActive(p: IvPlayer, c: Character): Promise<void> {
    const allowed = c.fractionId === F || (c.fractionId === Fraction.FIB && c.fracRank >= LEAD_RANK);
    if (!allowed) return;
    p.triggerEvent(ev('setManageActive'), JSON.stringify(await manageData(c)));
  }

  function addMember(p: IvPlayer, c: Character, playerName: string): void {
    if (c.fractionId !== F || c.fracRank < LEAD_RANK) return; // Nur Leitung
    const wanted = playerName.toLowerCase();
    const t = [...characters.values()].find((o) => fullName(o).toLowerCase() === wanted);
    if (!t) return;
    if (t.level < 7) return notify(p, 'red', 'Einladung', 'Die Person kann derzeit nicht eingestellt werden!');
    if (t.fractionId !== 0) return notify(p, 'red', 'Einladung', 'Die Person ist bereits wo eingestellt!');
    if (t.frakSperre && t.frakSperre.getTime() > Date.now()) {
      const days = Math.floor((t.frakSperre.getTime() - Date.now()) / 86_400_000);
      return notify(p, 'red', 'Einladung', `Der Spieler kann erst in ${days} Tagen wieder eingeladen werden!`);
    }
    sendFractionInvite(t, c.fractionId);
    notify(p, 'green', 'Einladung', `Du hast ${playerName} eingeladen!`);
  }

  const offlineByAccount = async (accountId: number, columns: string): Promise<Row | undefined> =>
    (await db().query(`SELECT ${columns} FROM \`characters\` WHERE \`account_id\` = ? LIMIT 1`, [accountId]))[0];

  async function kick(p: IvPlayer, c: Character, accountId: number): Promise<void> {
    if (c.fractionId !== F || c.fracRank < LEAD_RANK) return notify(p, 'red', 'Berechtigung', DENIED);
    const t = characters.get(accountId);
    if (t) {
      if (t.fractionId !== c.fractionId || t.fracRank >= c.fracRank) return notify(p, 'red', 'Berechtigung', DENIED);
      logFractionActivity(t.characterId, false, t.fractionId);
      const sperre = kickSperre(t.fracRank, t.frakInvite);
      if (sperre) {
        t.frakSperre = sperre;
        await db().execute('UPDATE `characters` SET `frakSperre` = ? WHERE `id` = ?', [toDbDateTime(sperre), t.characterId]);
      }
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
        swatcn: '',
        hrtcn: '',
        sfcn: '',
        secrservcn: '',
        dienstnummer: '',
      });
      await t.weapons.removeAll(db());
      notify(p, 'red', 'Kündigung', `Du hast ${fullName(t)} gekündigt!`);
      notify(t.player, 'red', 'Kündigung', `Du wurdest von ${fullName(c)} gekündigt!`);
      await db().execute(`${RESET_SQL} WHERE \`id\` = ?`, [t.characterId]);
      return;
    }
    const r = await offlineByAccount(accountId, '`id`, `firstname`, `lastname`, `fractionID`, `fracRank`, `frakInvite`');
    if (!r) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
    const rank = n(r.fracRank);
    if (n(r.fractionID) !== c.fractionId || rank >= c.fracRank) return notify(p, 'red', 'Berechtigung', DENIED);
    const charId = n(r.id);
    logFractionActivity(charId, false, F);
    const sperre = kickSperre(rank, parseDbDate(r.frakInvite));
    if (sperre) await db().execute(`${RESET_SQL}, \`frakSperre\` = ? WHERE \`id\` = ? AND \`fractionID\` = ?`, [toDbDateTime(sperre), charId, F]);
    else await db().execute(`${RESET_SQL} WHERE \`id\` = ? AND \`fractionID\` = ?`, [charId, F]);
    notify(p, 'red', 'Kündigung', `Du hast ${String(r.firstname ?? '')} ${String(r.lastname ?? '')} gekündigt!`);
    await manageActive(p, c);
  }

  async function changeRank(p: IvPlayer, c: Character, accountId: number, up: boolean): Promise<void> {
    if (c.fractionId !== F) return;
    if (c.fracRank < LEAD_RANK) return notify(p, 'red', 'Berechtigung', DENIED);
    const color = up ? 'green' : 'red';
    const blocked = (rank: number) => (up ? rank + 1 >= c.fracRank : rank >= c.fracRank);
    const t = characters.get(accountId);
    if (t) {
      if (t.fractionId !== c.fractionId || blocked(t.fracRank)) return notify(p, 'red', 'Berechtigung', DENIED);
      // Bestand: online nur bis Rang 1 herunter (offline bis 0)
      if (!up && t.fracRank <= 1) return;
      t.fracRank += up ? 1 : -1;
      notify(p, color, 'Rangänderung', `Du hast den Rang von ${fullName(t)} geändert!`);
      notify(t.player, color, 'Rangänderung', `Dein Rang wurde von ${fullName(c)} geändert!`);
      await db().execute('UPDATE `characters` SET `fracRank` = ? WHERE `id` = ?', [t.fracRank, t.characterId]);
      return;
    }
    const r = await offlineByAccount(accountId, '`id`, `fracRank`, `firstname`, `lastname`, `fractionID`');
    if (!r) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
    const rank = n(r.fracRank);
    if (n(r.fractionID) !== c.fractionId || blocked(rank)) return notify(p, 'red', 'Berechtigung', DENIED);
    if (!up && rank <= 0) return;
    await db().execute('UPDATE `characters` SET `fracRank` = ? WHERE `id` = ? AND `fractionID` = ?', [rank + (up ? 1 : -1), n(r.id), F]);
    notify(p, color, 'Rangänderung', `Du hast den Rang von ${String(r.firstname ?? '')} ${String(r.lastname ?? '')} geändert!`);
  }

  const capText = 'Das GTF-Cap für diese Fraction ist bereits erreicht!';
  async function gtf(p: IvPlayer, c: Character, accountId: number): Promise<void> {
    const allowed = c.fractionId === F && (c.fracRank >= GTF_RANK || c[cfg.chief]);
    const capReached = async () => !capExemptRank(c) && (await isGtfCapReached(F, accountId));
    const t = characters.get(accountId);
    if (t) {
      if (!allowed || t.fractionId !== F) return notify(p, 'red', 'Berechtigung', DENIED);
      if (!t.gtf && (await capReached())) return notify(p, 'red', 'Cap erreicht', capText);
      t.gtf = !t.gtf;
      if (!t.gtf) t.specialduty = false;
      notify(p, 'red', 'Rangänderung', `Du hast ${fullName(t)}${t.gtf ? cfg.gtfText.added : cfg.gtfText.removed}`);
      notify(t.player, 'red', 'Rangänderung', t.gtf ? cfg.gtfText.targetOn : cfg.gtfText.targetOff);
      if (t.gtf) await db().execute('UPDATE `characters` SET `gtf` = 1 WHERE `id` = ?', [t.characterId]);
      else await db().execute('UPDATE `characters` SET `gtf` = 0, `specialduty` = 0 WHERE `id` = ?', [t.characterId]);
      return;
    }
    const r = await offlineByAccount(accountId, '`id`, `gtf`, `firstname`, `lastname`, `fractionID`');
    if (!r) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
    if (!allowed || n(r.fractionID) !== F) return notify(p, 'red', 'Berechtigung', DENIED);
    const next = !bool(r.gtf);
    if (next && (await capReached())) return notify(p, 'red', 'Cap erreicht', capText);
    if (next) await db().execute('UPDATE `characters` SET `gtf` = 1 WHERE `id` = ? AND `fractionID` = ?', [n(r.id), F]);
    else await db().execute('UPDATE `characters` SET `gtf` = 0, `specialduty` = 0 WHERE `id` = ? AND `fractionID` = ?', [n(r.id), F]);
    notify(p, 'red', 'Rangänderung', `Du hast ${String(r.firstname ?? '')} ${String(r.lastname ?? '')}${next ? cfg.gtfText.added : cfg.gtfText.removed}`);
  }

  const fmedicCapText = 'Das FMEDIC-Cap für diese Fraction ist bereits erreicht!';
  const fmedicText = (name: string, on: boolean) => `Du hast ${name}${on ? ' zu Feldmedic hinzugefügt!' : ' als Feldmedic entfernt!'}`;
  /** laptop_<Präfix>_fmedic (Bestand: kein Handler) – Rechte, Cap und Texte wie laptop_lspd_fmedic */
  async function fmedic(p: IvPlayer, c: Character, accountId: number): Promise<void> {
    if (c.fractionId !== F) return;
    const allowed = c.fracRank >= FMEDIC_RANK;
    // Cap gilt nur für Ausführende unter Rang 10 (capExemptRank) – bei Mindestrang 11 also faktisch nie, wie im LSPD
    const capReached = async () => !capExemptRank(c) && (await isFmedicCapReached(F, accountId));
    const t = characters.get(accountId);
    if (t) {
      if (!allowed || t.fractionId !== F) return notify(p, 'red', 'Berechtigung', DENIED);
      if (!t.fmedic && (await capReached())) return notify(p, 'red', 'Cap erreicht', fmedicCapText);
      t.fmedic = !t.fmedic;
      notify(p, 'red', 'Rangänderung', fmedicText(fullName(t), t.fmedic));
      notify(t.player, 'red', 'Rangänderung', t.fmedic ? 'Du bist nun Feldmedic!' : 'Du bist als Feldmedic entfernt worden!');
      await db().execute('UPDATE `characters` SET `fmedic` = ? WHERE `id` = ?', [t.fmedic ? 1 : 0, t.characterId]);
      return;
    }
    const r = await offlineByAccount(accountId, '`id`, `fmedic`, `firstname`, `lastname`, `fractionID`');
    if (!r) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
    if (!allowed || n(r.fractionID) !== F) return notify(p, 'red', 'Berechtigung', DENIED);
    const next = !bool(r.fmedic);
    if (next && (await capReached())) return notify(p, 'red', 'Cap erreicht', fmedicCapText);
    await db().execute('UPDATE `characters` SET `fmedic` = ? WHERE `id` = ? AND `fractionID` = ?', [next ? 1 : 0, n(r.id), F]);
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
    }
    p.triggerEvent(ev('setServiceActive'), JSON.stringify(list));
  }

  function acceptRequest(p: IvPlayer, c: Character, requestId: number): void {
    if (c.fractionId !== F) return;
    const call = serviceCalls(cfg.callKind).get(requestId);
    if (!call) return;
    if (call.acceptedByCharacterID !== null) return notify(p, 'red', 'Fehler', 'Dieser Notruf wurde bereits angenommen!');
    const exec = dispatchName(c);
    call.acceptedByCharacterID = c.characterId;
    call.acceptedByFirstName = exec;
    call.acceptedByLastName = '';
    for (const o of members()) notify(o.player, 'green', 'Notruf angenommen', `${exec} hat den dispatch von ${call.name} angenommen!`);
    servicesActive(p, c);
  }

  function removeRequest(p: IvPlayer, c: Character, requestId: number): void {
    if (c.fractionId !== F) return;
    const calls = serviceCalls(cfg.callKind);
    const call = calls.get(requestId);
    if (!call) return;
    if (call.acceptedByCharacterID === null) return notify(p, 'red', 'Fehler', 'Du musst den Notruf zuerst annehmen!');
    calls.delete(requestId);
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
    onClient(ev('acceptRequest'), [ID] as const, withChar(acceptRequest));
    onClient(ev('removeRequest'), [ID, arg.optional(arg.str(256), '')] as const, withChar((p, c, id: number) => removeRequest(p, c, id)));

    // Zentral: Akte, Kennzeichen, Rundmeldungen/Sperrzonen/Szenarien
    onClient(ev('searchPlayer'), [arg.optional(arg.str(128), '')] as const, (p, text) => akte.searchPlayer(p, text, cfg.prefix));
    onClient(ev('requestVehicleData'), [arg.optional(arg.str(64), '')] as const, (p, value) => searchVehicle(p, value, cfg.prefix));
    onClient(ev('sendMessage'), [arg.str(64)] as const, (p, type) => rundmeldung.sendMessage(p, type, cfg.prefix));
    onClient(ev('sendNotification'), [arg.str(rundmeldung.RUNDMELDUNG_MAX_TEXT)] as const, (p, text) => rundmeldung.sendNotification(p, text, cfg.prefix));
    onClient(ev('announceZone'), [arg.str(rundmeldung.ZONE_NAME_MAX), arg.int(0, 100_000)] as const, (p, name, radius) => rundmeldung.announceZone(p, name, radius, cfg.prefix));
    onClient(ev('cancelZone'), [arg.optional(arg.int(0, 2_147_483_647), 0)] as const, (p, zoneId) => rundmeldung.cancelZone(p, zoneId, cfg.prefix));
    onClient(ev('getZones'), [], (p) => rundmeldung.getZones(p, cfg.prefix));

    // Akte-Details (im Bestand ohne Handler)
    onClient(ev('extra_detailActive'), [ID] as const, (p, id) => akte.detailActive(p, id, cfg.prefix));
    onClient(ev('extra_createcaseActive'), [ID] as const, (p, id) => akte.createCaseActive(p, id, cfg.prefix));
    onClient(ev('requestParagraph'), [ID] as const, (p, cat) => akte.requestParagraph(p, cat, cfg.prefix));
    onClient(ev('giveCrime'), [ID, arg.str(65_536)] as const, (p, id, data) => akte.giveCrime(p, id, data, cfg.prefix));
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
