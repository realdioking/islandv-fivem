import { stateCrossView } from './state-cross';
import { hasMemberRight } from '../fraction/member-rights';
import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { medicCallById, medicCalls, removeMedicCall } from '../death/medic-calls';
import { registerLaptopInvites } from './invites';
import { RUNDMELDUNG_MAX_TEXT, sendNotification } from './rundmeldung';
import { Fraction } from '../../shared/fractions';
import {
  DENIED,
  LEAD_RANK,
  executorName,
  fractionMemberList,
  fractionOverview,
  fullName,
  inviteMember,
  kickMember,
  markAccepted,
  num,
  notMember,
  offlineCharacter,
  onlineCharacterIn,
  serviceCallData,
  type ServiceCallData,
} from './staff';

/**
 * PLY-11 Laptop – SAMD/LSMC (RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs). Notrufe: death/medic-calls.ts (Var.medicCalls).
 * Streifen (laptop_lsmc_streifen*) biegt der Client auf die zentralen Events (laptop/streifen.ts) um.
 *
 * Abweichungen mit Grund:
 * - SICHERHEIT removeRequest: Keine Rechteprüfung – jeder Spieler konnte jeden angenommenen LSMC-Notruf löschen und
 *   allen Medics eine „abgeschlossen“-Meldung mit beliebigem (vom Client gesendetem) Namen schicken, auch ohne
 *   existierenden Notruf. Jetzt dieselbe Berechtigung wie beim Annehmen (SAMD oder Feldmedic von SAPD/FIB/DOJ/Army),
 *   der Notruf muss existieren, und der Name kommt aus dem Notruf.
 * - SICHERHEIT kick/uprank/downrank: Das Ziel wurde nie auf die Fraktion geprüft – SAMD-Leitung konnte online wie
 *   offline Mitglieder jeder Fraktion (LSPD, FIB, Gangs …) kündigen (inkl. Fraktionssperre) bzw. deren Rang ändern.
 *   Jetzt nur Mitglieder des SAMD. Kündigen nur bei niedrigerem Rang (Bestand: auch Gleichrangige inkl. sich selbst).
 * - BUG downrank (offline): Senkte bis Rang 0, online nur bis Rang 1 – jetzt einheitlich bis Rang 1.
 * - BUG addMember: Die Einladung ist serverseitig gemerkt (invites.ts), die Annahme mit fremder ID ist nicht möglich.
 * - SQL parametrisiert (Bestand: Stringverkettung).
 */
const LSMC = 1;
/** Feldmedics dieser Fraktionen dürfen LSMC-Notrufe sehen und bearbeiten */
const FMEDIC_FRACTIONS = [2, 3, 6, 7];

const hasCallAccess = (c: Character) => c.fractionId === LSMC || (c.fmedic && FMEDIC_FRACTIONS.includes(c.fractionId));

/** laptop_lsmc_homeActive: SAMD, oder FIB/DOJ ab Rang 10 */
export function lsmcHome(p: IvPlayer, c: Character): void {
  const own = c.fractionId === LSMC;
  const cross = ((c.fractionId === Fraction.FIB || c.fractionId === Fraction.DOJ) && c.fracRank >= LEAD_RANK) || stateCrossView(c, LSMC);
  if (!own && !cross) return;
  p.triggerEvent('laptop_lsmc_setHomeActiveData', JSON.stringify(fractionOverview(LSMC)));
}

export function lsmcServiceList(c: Character): ServiceCallData[] {
  if (!hasCallAccess(c)) return [];
  return medicCalls().map((call) => serviceCallData(call, call.reason));
}
/** laptop_lsmc_servicesActive */
export function lsmcServices(p: IvPlayer, c: Character): void {
  p.triggerEvent('laptop_lsmc_setServiceActive', JSON.stringify(lsmcServiceList(c)));
}

/** Audit 12.12.2026: Notrufzugang wie hasCallAccess (Feldmedic nur der berechtigten Fraktionen) und im Dienst */
const canHandleCalls = (c: Character) => hasCallAccess(c) && c.duty;
const medicsOnline = () => [...characters.values()].filter(canHandleCalls);

/** laptop_lsmc_acceptRequest */
export function acceptRequest(p: IvPlayer, c: Character, requestId: number): void {
  if (!hasCallAccess(c)) return;
  // Audit 12.12.2026: Notrufe nur im Dienst annehmen (auch Feldmedics anderer Fraktionen)
  if (!c.duty) return notify(p, 'red', 'Fehler', 'Du musst im Dienst sein!');
  const call = medicCallById(requestId);
  if (!call) return;
  if (call.acceptedByCharacterID !== null) return notify(p, 'red', 'Fehler', 'Dieser Notruf wurde bereits angenommen!');
  const name = executorName(c);
  markAccepted(call, c, name);
  for (const o of medicsOnline()) notify(o.player, 'green', 'Notruf angenommen', `${name} hat den dispatch von ${call.name} angenommen!`);
  lsmcServices(p, c);
}

/** laptop_lsmc_removeRequest (der Name vom Client wird nicht mehr verwendet, siehe oben) */
export function removeRequest(p: IvPlayer, c: Character, requestId: number): void {
  if (!hasCallAccess(c)) return;
  // Audit 12.12.2026: nur im Dienst abschließen
  if (!c.duty) return notify(p, 'red', 'Fehler', 'Du musst im Dienst sein!');
  const call = medicCallById(requestId);
  if (!call) return;
  if (call.acceptedByCharacterID === null) return notify(p, 'red', 'Fehler', 'Du musst den Notruf zuerst annehmen!');
  removeMedicCall(requestId);
  const name = executorName(c);
  for (const o of medicsOnline()) notify(o.player, 'red', 'Abgeschlossen', `Der Notruf von ${call.name} wurde von ${name} abgeschlossen!`);
}

/** laptop_lsmc_addEHK: Erste-Hilfe-Schein (SAMD ab Rang 8) */
export async function addEhk(p: IvPlayer, c: Character, playerName: string): Promise<void> {
  if (c.fractionId !== LSMC || !c.duty) return; // Audit 12.12.2026: nur im Dienst
  // Phase 3: ab Rang 8 wie bisher, darunter mit Einzelrecht der Leitung
  if (!(await hasMemberRight(c, 'firstAidLicense'))) return notify(p, 'green', 'Information', 'Du darf den Schein nicht ausgestellen!');
  const wanted = playerName.toLowerCase();
  const t = [...characters.values()].find((o) => fullName(o).toLowerCase() === wanted);
  if (!t) return;
  // Betreiberentscheidung (OPEN-L3): keine Selbstausstellung
  if (t.characterId === c.characterId) return notify(p, 'red', 'Information', 'Du kannst dir den Erste-Hilfe-Schein nicht selbst ausstellen!');
  t.firstAid = true;
  await db().execute('UPDATE `characters` SET `firstAid` = 1 WHERE `id` = ?', [t.characterId]);
  notify(p, 'green', 'Information', `Du hast ${fullName(t)} den Erste-Hilfe-Schein ausgestellt!`);
  notify(t.player, 'green', 'Information', 'Du hast den Erste-Hilfe-Schein bekommen!');
}

/** laptop_lsmc_manageActive: SAMD, oder FIB ab Rang 10 */
export async function lsmcManage(p: IvPlayer, c: Character): Promise<void> {
  const own = c.fractionId === LSMC;
  const fib = c.fractionId === Fraction.FIB && c.fracRank >= LEAD_RANK;
  if (!own && !fib) return;
  p.triggerEvent('laptop_lsmc_setManageActive', JSON.stringify(await fractionMemberList(c, LSMC)));
}

export async function kick(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  await kickMember(p, c, LSMC, accountId, { fullReset: true, refresh: () => lsmcManage(p, c) });
}

/** laptop_lsmc_downrank: Leitung; Ziel im SAMD mit niedrigerem Rang; nicht unter Rang 1 */
export async function downrank(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  if (c.fractionId !== LSMC) return;
  if (c.fracRank < LEAD_RANK) return notify(p, 'red', 'Berechtigung', DENIED);
  const t = onlineCharacterIn(accountId, LSMC); // Audit 12.12.2026: mehrere Charaktere je Account
  if (t) {
    if (t.fractionId !== LSMC || t.fracRank >= c.fracRank) return notify(p, 'red', 'Berechtigung', DENIED);
    if (t.fracRank > 1) {
      t.fracRank--;
      notify(p, 'red', 'Rangänderung', `Du hast den Rang von ${fullName(t)} geändert!`);
      notify(t.player, 'red', 'Rangänderung', `Dein Rang wurde von ${fullName(c)} geändert!`);
      await db().execute('UPDATE `characters` SET `fracRank` = ? WHERE `id` = ?', [t.fracRank, t.characterId]);
    }
    return;
  }
  const r = await offlineCharacter(accountId, '`id`, `fracRank`, `firstname`, `lastname`, `fractionID`', LSMC);
  if (!r) return notMember(p, accountId);
  const memberRank = num(r.fracRank);
  if (num(r.fractionID) !== LSMC || memberRank >= c.fracRank) return notify(p, 'red', 'Berechtigung', DENIED);
  if (memberRank > 1) {
    await db().execute('UPDATE `characters` SET `fracRank` = ? WHERE `id` = ? AND `fractionID` = ?', [memberRank - 1, num(r.id), LSMC]);
    notify(p, 'red', 'Rangänderung', `Du hast den Rang von ${String(r.firstname ?? '')} ${String(r.lastname ?? '')} geändert!`);
  }
}

/** laptop_lsmc_uprank: Leitung; neuer Rang muss unter dem eigenen bleiben */
export async function uprank(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  if (c.fractionId !== LSMC) return;
  if (c.fracRank < LEAD_RANK) return notify(p, 'red', 'Berechtigung', DENIED);
  const t = onlineCharacterIn(accountId, LSMC); // Audit 12.12.2026: mehrere Charaktere je Account
  if (t) {
    if (t.fractionId !== LSMC || t.fracRank + 1 >= c.fracRank) return notify(p, 'red', 'Berechtigung', DENIED);
    t.fracRank++;
    notify(p, 'green', 'Rangänderung', `Du hast den Rang von ${fullName(t)} geändert!`);
    notify(t.player, 'green', 'Rangänderung', `Dein Rang wurde von ${fullName(c)} geändert!`);
    await db().execute('UPDATE `characters` SET `fracRank` = ? WHERE `id` = ?', [t.fracRank, t.characterId]);
    return;
  }
  const r = await offlineCharacter(accountId, '`id`, `fracRank`, `firstname`, `lastname`, `fractionID`', LSMC);
  if (!r) return notMember(p, accountId);
  const memberRank = num(r.fracRank);
  if (num(r.fractionID) !== LSMC || memberRank + 1 >= c.fracRank) return notify(p, 'red', 'Berechtigung', DENIED);
  await db().execute('UPDATE `characters` SET `fracRank` = ? WHERE `id` = ? AND `fractionID` = ?', [memberRank + 1, num(r.id), LSMC]);
  notify(p, 'green', 'Rangänderung', `Du hast den Rang von ${String(r.firstname ?? '')} ${String(r.lastname ?? '')} geändert!`);
}

export function registerLaptopLsmc(): void {
  registerLaptopInvites();
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  const id = arg.int(0, 2_147_483_647);
  const name = arg.str(128);
  onClient('laptop_lsmc_homeActive', [], withChar(lsmcHome));
  onClient('laptop_lsmc_servicesActive', [], withChar(lsmcServices));
  onClient('laptop_lsmc_acceptRequest', [id] as const, withChar(acceptRequest));
  onClient('laptop_lsmc_removeRequest', [id, arg.optional(arg.any(), '')] as const, withChar((p, c, requestId) => removeRequest(p, c, requestId)));
  onClient('laptop_lsmc_addMember', [arg.optional(name, '')] as const, withChar((p, c, n) => inviteMember(p, c, LSMC, n)));
  onClient('laptop_lsmc_addEHK', [arg.optional(name, '')] as const, withChar(addEhk));
  onClient('laptop_lsmc_manageActive', [], withChar(lsmcManage));
  onClient('laptop_lsmc_kick', [id] as const, withChar(kick));
  onClient('laptop_lsmc_downrank', [id] as const, withChar(downrank));
  onClient('laptop_lsmc_uprank', [id] as const, withChar(uprank));
  onClient('laptop_lsmc_sendNotification', [arg.str(RUNDMELDUNG_MAX_TEXT)] as const, (p, text) => sendNotification(p, text, 'lsmc'));
}
