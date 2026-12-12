import { characterOf, characters, type Character } from '../character/character';
import { db, type Row } from '../core/db';
import { onClient } from '../core/events';
import { logFractionActivity } from '../core/gamelog';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { capExemptRank, isFmedicCapReached } from '../fraction/core';
import { arg } from '../../shared/validation';
import { toDbDateTime } from '../../shared/datetime';
import { registerLaptopInvites, sendFractionInvite } from './invites';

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
export const BAD_FRACTION_MIN = 11;
const LEAD_RANK = 10;
const DENIED = 'Du bist dazu nicht berechtigt!';

const fullName = (c: { firstname: string; lastname: string }) => `${c.firstname} ${c.lastname}`;
const n = (v: unknown) => (v === null || v === undefined || Number.isNaN(Number(v)) ? 0 : Number(v));
const bool = (v: unknown) => v === true || Number(v) === 1;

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
  phone: number;
  funkChannel: string;
}
export async function darknetOverview(c: Character): Promise<{ total: number; online: number; members: BadfracMemberData[] }> {
  const members: BadfracMemberData[] = [];
  let total = 0;
  if (c.fractionId >= BAD_FRACTION_MIN) {
    const add = (o: Character, rank: number) => members.push({ id: o.characterId, name: fullName(o), phone: o.phoneNumber, rank, funkChannel: funkStatus(o) });
    for (const o of characters.values()) {
      if (o.fractionId !== c.fractionId) continue;
      if (c.fractionId === 32) {
        if (o.aduty) continue;
        // Fraktion 32: Nicht-Leitung sieht nur den eigenen Rang
        add(o, c.fracRank < LEAD_RANK ? (o.characterId === c.characterId ? c.fracRank : 0) : o.fracRank);
      } else add(o, o.fracRank);
    }
    const [r] = await db().query('SELECT COUNT(*) AS n FROM `characters` WHERE `fractionID` = ?', [c.fractionId]);
    total = n(r?.n);
  }
  return { total, online: members.length, members };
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
const memberEntry = (e: { id: number; name: string; accountID: number; number: number; rank: number; fmedic: boolean; online: boolean }): MemberListData => ({
  rank: e.rank,
  rankname: null,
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
    const showRanks = !(c.fractionId === 32 && c.fracRank < LEAD_RANK);
    for (const o of characters.values()) {
      if (o.fractionId !== c.fractionId) continue;
      members.push(memberEntry({ id: o.characterId, name: fullName(o), accountID: o.accountId, number: o.phoneNumber, rank: showRanks ? o.fracRank : 0, fmedic: o.fmedic, online: true }));
    }
    const rows = await db().query('SELECT `id`, `account_id`, `firstname`, `lastname`, `fracRank`, `phoneNumber`, `fmedic` FROM `characters` WHERE `fractionID` = ?', [c.fractionId]);
    for (const r of rows) {
      const id = n(r.id);
      if (members.some((m) => m.id === id)) continue;
      members.push(
        memberEntry({ id, name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`, accountID: n(r.account_id), number: n(r.phoneNumber), rank: showRanks ? n(r.fracRank) : 0, fmedic: bool(r.fmedic), online: false }),
      );
    }
    const byName = (a: MemberListData, b: MemberListData) => a.name.localeCompare(b.name, 'de');
    members = showRanks ? members.sort((a, b) => b.rank - a.rank || byName(a, b)) : members.sort(byName);
  }
  return { rank: c.fracRank, currentCharacterId: 0, swatchief: false, hrtchief: false, sfchief: false, secrservchief: false, members };
}

const isLead = (c: Character) => c.fractionId >= BAD_FRACTION_MIN && c.fracRank >= LEAD_RANK;

export function addMember(p: IvPlayer, c: Character, playerName: string): void {
  if (!isLead(c)) return; // Nur Leitung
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

/** Offline-Mitglied (Bestand: erster Charakter des Accounts) */
async function offlineCharacter(accountId: number, columns: string): Promise<Row | undefined> {
  const [r] = await db().query(`SELECT ${columns} FROM \`characters\` WHERE \`account_id\` = ? LIMIT 1`, [accountId]);
  return r;
}

export async function kickMember(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  if (!isLead(c)) return notify(p, 'red', 'Berechtigung', DENIED);
  const sperre = new Date(Date.now() + 7 * 86_400_000);
  const t = characters.get(accountId);
  if (t) {
    if (c.fractionId !== t.fractionId || t.fracRank >= c.fracRank) return notify(p, 'red', 'Berechtigung', DENIED);
    logFractionActivity(t.characterId, false, t.fractionId);
    t.frakSperre = sperre;
    t.fractionId = 0;
    t.duty = false;
    t.fmedic = false;
    t.fracRank = 0;
    notify(p, 'red', 'Kündigung', `Du hast ${fullName(t)} gekündigt!`);
    notify(t.player, 'red', 'Kündigung', `Du wurdest von ${fullName(c)} gekündigt!`);
    await db().execute('UPDATE `characters` SET `fractionID` = NULL, `fracRank` = 0, `duty` = 0, `fmedic` = 0, `frakSperre` = ? WHERE `id` = ?', [toDbDateTime(sperre), t.characterId]);
    return;
  }
  const r = await offlineCharacter(accountId, '`id`, `firstname`, `lastname`, `fractionID`, `fracRank`');
  if (!r) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
  if (n(r.fractionID) !== c.fractionId || n(r.fracRank) >= c.fracRank) return notify(p, 'red', 'Berechtigung', DENIED);
  const charId = n(r.id);
  logFractionActivity(charId, false, c.fractionId);
  // Bedingung auf die Fraktion: zwischen Abfrage und Update nicht anderswo eingetreten
  await db().execute('UPDATE `characters` SET `fractionID` = NULL, `fracRank` = 0, `duty` = 0, `fmedic` = 0, `frakSperre` = ? WHERE `id` = ? AND `fractionID` = ?', [
    toDbDateTime(sperre),
    charId,
    c.fractionId,
  ]);
  notify(p, 'red', 'Kündigung', `Du hast ${String(r.firstname ?? '')} ${String(r.lastname ?? '')} gekündigt!`);
  p.triggerEvent('laptop_darknet_setManageActive', JSON.stringify(await darknetManage(c)));
}

export function downrank(p: IvPlayer, c: Character, accountId: number): void {
  if (!isLead(c)) return notify(p, 'red', 'Berechtigung', DENIED);
  const t = characters.get(accountId);
  if (!t || t.fractionId !== c.fractionId) return;
  if (t.fracRank <= 11 && t.fracRank > 1) {
    if (t.fracRank >= c.fracRank) return notify(p, 'red', 'Berechtigung', DENIED);
    t.fracRank--;
    notify(p, 'red', 'Rangänderung', `Du hast den Rang von ${fullName(t)} geändert!`);
  } else notify(p, 'red', 'Berechtigung', DENIED);
}

export function uprank(p: IvPlayer, c: Character, accountId: number): void {
  if (!isLead(c)) return notify(p, 'red', 'Berechtigung', DENIED);
  const t = characters.get(accountId);
  if (!t || t.fractionId !== c.fractionId) return;
  if (t.fracRank + 1 >= c.fracRank) return notify(p, 'red', 'Berechtigung', DENIED);
  t.fracRank++;
  notify(p, 'green', 'Rangänderung', `Du hast den Rang von ${fullName(t)} geändert!`);
}

const fmedicText = (name: string, on: boolean) => `Du hast ${name}${on ? ' zu Feldmedic hinzugefügt!' : ' als Feldmedic entfernt!'}`;

export async function toggleFmedic(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  const allowed = c.fractionId >= BAD_FRACTION_MIN && c.fracRank >= 11;
  const t = characters.get(accountId);
  if (t) {
    if (!allowed || t.fractionId !== c.fractionId) return notify(p, 'red', 'Berechtigung', DENIED);
    if (!t.fmedic && !capExemptRank(c) && (await isFmedicCapReached(t.fractionId, accountId))) return notify(p, 'red', 'Cap erreicht', 'Das FMEDIC-Cap ist bereits erreicht!');
    t.fmedic = !t.fmedic;
    notify(p, 'red', 'Rangänderung', fmedicText(fullName(t), t.fmedic));
    notify(t.player, 'red', 'Rangänderung', t.fmedic ? 'Du bist nun Feldmedic!' : 'Du bist als Feldmedic entfernt worden!');
    await db().execute('UPDATE `characters` SET `fmedic` = ? WHERE `id` = ?', [t.fmedic ? 1 : 0, t.characterId]);
    return;
  }
  const r = await offlineCharacter(accountId, '`id`, `fmedic`, `firstname`, `lastname`, `fractionID`');
  if (!r) return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
  if (!allowed || n(r.fractionID) !== c.fractionId) return notify(p, 'red', 'Berechtigung', DENIED);
  const next = !bool(r.fmedic);
  if (next && !capExemptRank(c) && (await isFmedicCapReached(c.fractionId, accountId))) return notify(p, 'red', 'Cap erreicht', 'Das FMEDIC-Cap ist bereits erreicht!');
  await db().execute('UPDATE `characters` SET `fmedic` = ? WHERE `id` = ? AND `fractionID` = ?', [next ? 1 : 0, n(r.id), c.fractionId]);
  notify(p, 'red', 'Rangänderung', fmedicText(`${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`, next));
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
