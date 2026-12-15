import { characterOf, characters, type Character } from '../character/character';
import { db, type Row } from '../core/db';
import { onClient } from '../core/events';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { arg } from '../../shared/validation';
import { funkStatus } from './darknet';
import { registerLaptopInvites, sendCompanyInvite } from './invites';
import { dbNum as n, dbBool as bool } from '../core/db-values';
import { businessStaffTools } from '../fraction/org-activity';
import { logBusinessAction } from '../fraction/service-log';

/**
 * PLY-11 Laptop – COMPANY (RemoteEvent/Laptop/Apps/LaptopCompanyEvent.cs): Mitgliederverwaltung eines Unternehmens.
 *
 * Das Business-System (ECO-05, Handler/Business/BusinessHandler.cs mit Var.business und dem Mitglieder-Cache
 * `business.member`) ist noch nicht portiert. Die App liest und schreibt deshalb direkt `business` und
 * `business_member` (BusinessHandler.updateMember/removeMember sind reine UPDATE/DELETE darauf). Hält ECO-05 später einen
 * Speicher-Cache der Mitglieder, muss es diese Funktionen nutzen oder den Cache über `onBusinessMemberChanged` nachziehen.
 *
 * Abweichungen mit Grund:
 * - SICHERHEIT addMember: Die Annahme (yesNo_companyInvite) nahm die Unternehmens-ID vom Client – jeder konnte jedem
 *   Unternehmen beitreten. Einladungen werden jetzt serverseitig gemerkt (invites.ts).
 * - BUG uprank: Ein Manager (coOwner) wurde beim „Rang +“ zum Mitarbeiter herabgestuft (keiner der Zweige traf, beide
 *   Flags wurden false). Jetzt bleibt der Manager unverändert (höchster vergebbarer Rang).
 * - Wo der Bestand mit KeyNotFoundException abbrach (Mitglied fehlt in business.member), passiert jetzt ebenfalls
 *   nichts; Online-Mitglieder ohne Mitgliedseintrag werden in der Verwaltungsliste übersprungen statt die Liste
 *   komplett abzubrechen.
 * - Entfernen per `businessID` UND `memberCharacterID` (Bestand: nur memberCharacterID).
 * - SQL parametrisiert (Bestand: Stringverkettung).
 */
const DENIED = 'Du bist dazu nicht berechtigt!';
const fullName = (c: { firstname: string; lastname: string }) => `${c.firstname} ${c.lastname}`;

export interface BusinessMember {
  owner: boolean;
  coOwner: boolean;
  bankPermission: boolean;
}
type MemberListener = (businessId: number, characterId: number, member: BusinessMember | null) => void;
const listeners: MemberListener[] = [];
/** ECO-05: Änderungen an business_member (null = entfernt) */
export function onBusinessMemberChanged(fn: MemberListener): void {
  listeners.push(fn);
}
export const emitBusinessMemberChanged = (b: number, ch: number, m: BusinessMember | null) => listeners.forEach((fn) => fn(b, ch, m));
const changed = emitBusinessMemberChanged;

async function businessExists(id: number): Promise<boolean> {
  if (id <= 0) return false;
  return (await db().query('SELECT `id` FROM `business` WHERE `id` = ? LIMIT 1', [id])).length > 0;
}
async function members(businessId: number): Promise<Map<number, BusinessMember>> {
  const rows = await db().query('SELECT `memberCharacterID`, `owner`, `coOwner`, `bankPermission` FROM `business_member` WHERE `businessID` = ?', [businessId]);
  return new Map(rows.map((r: Row) => [n(r.memberCharacterID), { owner: bool(r.owner), coOwner: bool(r.coOwner), bankPermission: bool(r.bankPermission) }]));
}
export async function member(businessId: number, characterId: number): Promise<BusinessMember | undefined> {
  const [r] = await db().query('SELECT `owner`, `coOwner`, `bankPermission` FROM `business_member` WHERE `businessID` = ? AND `memberCharacterID` = ? LIMIT 1', [businessId, characterId]);
  return r ? { owner: bool(r.owner), coOwner: bool(r.coOwner), bankPermission: bool(r.bankPermission) } : undefined;
}
/** BusinessHandler.updateMember */
async function updateMember(businessId: number, characterId: number, m: BusinessMember): Promise<void> {
  await db().execute('UPDATE `business_member` SET `owner` = ?, `coOwner` = ?, `bankPermission` = ? WHERE `businessID` = ? AND `memberCharacterID` = ?', [
    m.owner ? 1 : 0,
    m.coOwner ? 1 : 0,
    m.bankPermission ? 1 : 0,
    businessId,
    characterId,
  ]);
  changed(businessId, characterId, m);
}
/** BusinessHandler.removeMember + characters zurücksetzen */
export async function removeMember(businessId: number, characterId: number): Promise<void> {
  await db().execute('DELETE FROM `business_member` WHERE `businessID` = ? AND `memberCharacterID` = ?', [businessId, characterId]);
  await db().execute('UPDATE `characters` SET `inBusiness` = 0, `businessID` = NULL WHERE `id` = ?', [characterId]);
  changed(businessId, characterId, null);
}

export async function companyOverview(c: Character) {
  const list: { id: number; name: string; phone: number; funkChannel: string }[] = [];
  let total = 0;
  if (c.inBusiness) {
    for (const o of characters.values()) {
      if (o.aduty || o.businessId !== c.businessId) continue;
      list.push({ id: o.characterId, name: fullName(o), phone: o.phoneNumber, funkChannel: funkStatus(o) });
    }
    const [r] = await db().query('SELECT COUNT(*) AS n FROM `business_member` WHERE `businessID` = ?', [c.businessId]);
    total = n(r?.n);
  }
  return { total, online: list.length, members: list };
}

/** Eigene Mitgliedschaft (nur im Unternehmen, Unternehmen existiert, Mitgliedseintrag vorhanden) */
async function self(c: Character): Promise<BusinessMember | undefined> {
  if (!c.inBusiness || !(await businessExists(c.businessId))) return undefined;
  return member(c.businessId, c.characterId);
}

export async function addMember(p: IvPlayer, c: Character, playerName: string): Promise<void> {
  const me = await self(c);
  if (!me || (!me.coOwner && !me.owner)) return;
  const wanted = playerName.toLowerCase();
  const t = [...characters.values()].find((o) => fullName(o).toLowerCase() === wanted);
  if (!t) return;
  if (t.inBusiness) return notify(p, 'red', 'Einladung', 'Die Person ist bereits in einem Unternehmen!');
  sendCompanyInvite(t, c.businessId);
  logBusinessAction(c, 'member_invite', '', fullName(t)); // ORGACT 14.12.2026: Protokoll der Unternehmensleitung
  notify(p, 'green', 'Einladung', `Du hast ${playerName} eingeladen!`);
}

/** Ziel online (Var.character per Account-ID) oder offline aus der Datenbank */
async function resolveTarget(p: IvPlayer, c: Character, accountId: number): Promise<{ characterId: number; name: string; online?: Character } | null> {
  // Audit 12.12.2026: mehrere Charaktere je Account – online nur bei passendem Unternehmen, sonst der Charakter des
  // Accounts in diesem Unternehmen aus der Datenbank
  const t = characters.get(accountId);
  if (t && t.businessId === c.businessId) return { characterId: t.characterId, name: fullName(t), online: t };
  const [r] = await db().query('SELECT `id`, `firstname`, `lastname`, `businessID` FROM `characters` WHERE `account_id` = ? AND `businessID` = ? LIMIT 1', [
    accountId,
    c.businessId,
  ]);
  if (!r) {
    notify(p, 'red', 'Fehler', t ? 'Die Person ist nicht in deinem Unternehmen!' : 'Spieler nicht gefunden!');
    return null;
  }
  if (n(r.businessID) !== c.businessId) {
    notify(p, 'red', 'Fehler', 'Die Person ist nicht in deinem Unternehmen!');
    return null;
  }
  return { characterId: n(r.id), name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}` };
}

export async function kickMember(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  const me = await self(c);
  if (!me) return;
  if (!me.coOwner && !me.owner) return notify(p, 'red', 'Berechtigung', DENIED);
  const t = await resolveTarget(p, c, accountId);
  if (!t) return;
  const m = await member(c.businessId, t.characterId);
  if (!m) {
    if (!t.online) notify(p, 'red', 'Fehler', 'Mitglied nicht gefunden!');
    return; // online: Bestand brach mit KeyNotFoundException ab
  }
  if (m.coOwner || m.owner) return notify(p, 'red', 'Fehler', 'Du kannst Besitzer oder Manager nicht kündigen!');
  if (t.online) {
    t.online.inBusiness = false;
    t.online.businessId = 0;
  }
  await removeMember(c.businessId, t.characterId);
  notify(p, 'red', 'Kündigung', `Du hast ${t.name} gekündigt!`);
  logBusinessAction(c, 'member_kick', rankLabel(m), t.name); // ORGACT 14.12.2026: Protokoll der Unternehmensleitung
  if (t.online) notify(t.online.player, 'red', 'Kündigung', `Du wurdest von ${fullName(c)} gekündigt!`);
}

/** Rang ändern: Mitarbeiter ↔ Finanzmanager (bankPermission) ↔ Manager (coOwner); nur der Besitzer */
async function changeRank(p: IvPlayer, c: Character, accountId: number, next: (m: BusinessMember) => BusinessMember | null): Promise<void> {
  const me = await self(c);
  if (!me) return;
  if (!me.owner) return notify(p, 'red', 'Berechtigung', DENIED);
  const t = await resolveTarget(p, c, accountId);
  if (!t) return;
  const m = await member(c.businessId, t.characterId);
  if (!m) {
    if (!t.online) notify(p, 'red', 'Fehler', 'Mitglied nicht gefunden!');
    return;
  }
  if (m.owner) return;
  const updated = next(m);
  if (!updated) return;
  await updateMember(c.businessId, t.characterId, updated);
  notify(p, 'green', 'Business', `Du hast den Rang von ${t.name} geändert!`);
  // ORGACT 14.12.2026: Protokoll der Unternehmensleitung (Richtung aus der Rangfolge Mitarbeiter < Finanzmanager < Manager)
  logBusinessAction(c, rankOrder(updated) > rankOrder(m) ? 'member_rank_up' : 'member_rank_down', `${rankLabel(m)} → ${rankLabel(updated)}`, t.name);
  if (t.online) notify(t.online.player, 'yellow', 'Business', `Dein Rang wurde von ${fullName(c)} geändert!`);
}

/** Manager → Finanzmanager, Finanzmanager/Mitarbeiter → Mitarbeiter */
export const downrankOf = (m: BusinessMember): BusinessMember => ({ owner: m.owner, coOwner: false, bankPermission: m.coOwner });
/** Mitarbeiter → Finanzmanager, Finanzmanager → Manager, Manager bleibt (Bestand: wurde Mitarbeiter, BUG) */
export const uprankOf = (m: BusinessMember): BusinessMember | null => {
  if (m.coOwner) return null;
  if (m.bankPermission) return { owner: m.owner, coOwner: true, bankPermission: false };
  return { owner: m.owner, coOwner: false, bankPermission: true };
};
export const downrank = (p: IvPlayer, c: Character, accountId: number) => changeRank(p, c, accountId, downrankOf);
export const uprank = (p: IvPlayer, c: Character, accountId: number) => changeRank(p, c, accountId, uprankOf);

export const rankLabel = (m: BusinessMember) => (m.owner ? 'Besitzer' : m.coOwner ? 'Manager' : m.bankPermission ? 'Finanzmanager' : 'Mitarbeiter');
/** ORGACT 14.12.2026: Rangfolge Mitarbeiter 0 < Finanzmanager 1 < Manager 2 < Besitzer 3 (Protokoll: befördert/degradiert) */
export const rankOrder = (m: BusinessMember) => (m.owner ? 3 : m.coOwner ? 2 : m.bankPermission ? 1 : 0);

export async function companyManage(c: Character) {
  if (!(await businessExists(c.businessId))) return null;
  const all = await members(c.businessId);
  const me = all.get(c.characterId);
  if (!me) return null; // Bestand: KeyNotFoundException
  const list: { name: string; rank: string; id: number; number: number; accountID: number; characterId: number }[] = [];
  let i = 0;
  for (const o of characters.values()) {
    if (o.businessId !== c.businessId) continue;
    const m = all.get(o.characterId);
    if (!m) continue;
    // ORGACT 14.12.2026: characterId zusätzlich (id bleibt der Listenindex des Bestands) – für die Knöpfe Aktivität/Protokoll
    list.push({ name: fullName(o), rank: rankLabel(m), id: i++, number: o.phoneNumber, accountID: o.accountId, characterId: o.characterId });
  }
  // ORGACT 14.12.2026: eigene Charakter-ID und Knöpfe Aktivität/Protokoll (nur Anzeige, der Server prüft jede Abfrage)
  return { isOwner: me.owner, isCoOwner: me.coOwner, members: list, currentCharacterId: c.characterId, staffTools: businessStaffTools(me) };
}

export function registerLaptopCompany(): void {
  registerLaptopInvites();
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  const accountId = arg.int(0, 2_147_483_647);
  onClient('laptop_company_homeActive', [], withChar(async (p, c) => p.triggerEvent('laptop_company_setOverview', JSON.stringify(await companyOverview(c)))));
  onClient('laptop_company_manageActive', [], withChar(async (p, c) => {
    const data = await companyManage(c);
    if (data) p.triggerEvent('laptop_company_setManageActive', JSON.stringify(data));
  }));
  onClient('laptop_company_addMember', [arg.optional(arg.str(128), '')] as const, withChar(addMember));
  onClient('laptop_company_kick', [accountId] as const, withChar(kickMember));
  onClient('laptop_company_downrank', [accountId] as const, withChar(downrank));
  onClient('laptop_company_uprank', [accountId] as const, withChar(uprank));
}
