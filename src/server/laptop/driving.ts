import { isSuspendRank } from '../fraction/suspension';
import { allowSelfTarget } from '../core/self-target';
import { stateCrossView } from './state-cross';
import { hasMemberRight, type MemberRightKey } from '../fraction/member-rights';
import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { serviceCalls } from '../phone/service';
import { registerLaptopInvites } from './invites';
import { RUNDMELDUNG_MAX_TEXT, sendNotification } from './rundmeldung';
import { logService } from '../fraction/service-log';
import { Fraction } from '../../shared/fractions';
import {
  DENIED,
  LEAD_RANK,
  executorName,
  fractionMemberList,
  fractionOverview,
  fullName,
  inviteMember,
  changeMemberRank,
  kickMember,
  markAccepted,
  serviceCallData,
  shortTime,
  type ServiceCallData,
} from './staff';

/**
 * PLY-11 Laptop – DMV/Fahrschule (RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs). Anfragen: serviceCalls('driving')
 * (Var.drivingCalls, phone/service.ts). Streifen (laptop_driving_streifen*) biegt der Client auf laptop/streifen.ts um.
 *
 * Abweichungen mit Grund:
 * - SICHERHEIT kick: Die eigene Fraktion wurde nie geprüft – online konnte jede Leitung (Rang ≥ 10, auch Gangs) über
 *   dieses Event Mitglieder ihrer eigenen Fraktion kündigen, offline sogar jeden Spieler jeder Fraktion per Account-ID
 *   (inkl. Fraktionssperre). Jetzt nur DMV-Leitung, Ziel im DMV mit niedrigerem Rang (Bestand: auch Gleichrangige).
 * - SICHERHEIT uprank/downrank: ebenfalls ohne Prüfung der eigenen Fraktion (jede Leitung konnte die Ränge der eigenen
 *   Fraktion am Fraktions-Laptop vorbei ändern). Jetzt nur DMV. Downrank nur bei niedrigerem Rang (Bestand: auch
 *   gleichrangige Leitung).
 * - SICHERHEIT laptop_lsmv_removeRequest: Keine Rechteprüfung – jeder konnte jede angenommene Fahrschul-Anfrage löschen
 *   und allen DMV-Mitgliedern eine Meldung mit beliebigem Namen schicken (auch ohne Anfrage). Jetzt nur DMV, die
 *   Anfrage muss existieren, der Name kommt aus der Anfrage.
 * - BUG givelicense: Die Kollegen wurden vor der Rangprüfung informiert („… hat … einen Führerschein ausgestellt!“),
 *   auch wenn der Rang nicht reichte oder die Lizenz-ID unbekannt war. Jetzt erst nach erfolgreicher Ausstellung.
 * - BUG kick (online): duty und dienstnummer wurden nur im Speicher zurückgesetzt, nicht in der DB (offline schon).
 * - SQL parametrisiert (Bestand: Stringverkettung).
 */
const DRIVING = 4;

/** laptop_driving_homeActive: DMV, oder FIB/DOJ ab Rang 10 */
export function drivingHome(p: IvPlayer, c: Character): void {
  const own = c.fractionId === DRIVING;
  const cross = ((c.fractionId === Fraction.FIB || c.fractionId === Fraction.DOJ) && c.fracRank >= LEAD_RANK) || stateCrossView(c, DRIVING);
  if (!own && !cross) return;
  p.triggerEvent('laptop_driving_setHomeActive', JSON.stringify(fractionOverview(DRIVING)));
}

export function drivingServiceList(c: Character): ServiceCallData[] {
  if (c.fractionId !== DRIVING) return [];
  return [...serviceCalls('driving').values()].map((call) => serviceCallData(call, call.text));
}
/** laptop_driving_servicesActive */
export function drivingServices(p: IvPlayer, c: Character): void {
  p.triggerEvent('laptop_driving_setServiceActive', JSON.stringify(drivingServiceList(c)));
}

const dmvOnline = () => [...characters.values()].filter((o) => o.fractionId === DRIVING);

/** laptop_driving_acceptRequest */
export function acceptRequest(p: IvPlayer, c: Character, requestId: number): void {
  if (c.fractionId !== DRIVING) return;
  if (!c.duty) return notify(p, 'red', 'Fehler', 'Du musst im Dienst sein!'); // Audit 12.12.2026: Anfragen nur im Dienst
  const call = serviceCalls('driving').get(requestId);
  if (!call) return;
  if (call.acceptedByCharacterID !== null) return notify(p, 'red', 'Fehler', 'Dieser Notruf wurde bereits angenommen!');
  const name = executorName(c);
  markAccepted(call, c, name);
  for (const o of dmvOnline()) notify(o.player, 'green', 'Notruf angenommen', `${name} hat den dispatch von ${call.name} angenommen!`);
  drivingServices(p, c);
}

/** laptop_lsmv_removeRequest (der Name vom Client wird nicht mehr verwendet, siehe oben) */
export function removeRequest(p: IvPlayer, c: Character, requestId: number): void {
  if (c.fractionId !== DRIVING) return;
  if (!c.duty) return notify(p, 'red', 'Fehler', 'Du musst im Dienst sein!'); // Audit 12.12.2026: Anfragen nur im Dienst
  const calls = serviceCalls('driving');
  const call = calls.get(requestId);
  if (!call) return;
  if (call.acceptedByCharacterID === null) return notify(p, 'red', 'Fehler', 'Du musst den Notruf zuerst annehmen!');
  calls.delete(requestId);
  logService(c, 'call_close', '', call.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
  for (const o of dmvOnline()) notify(o.player, 'red', 'Abgeschlossen', `Die Anfrage von ${call.name} wurde von ${fullName(c)} abgeschlossen!`);
}

/** laptop_driving_manageActive: DMV, oder FIB ab Rang 10 */
export async function drivingManage(p: IvPlayer, c: Character): Promise<void> {
  const own = c.fractionId === DRIVING;
  const fib = isSuspendRank(c); // FIB ab fib.suspendMinRank (13.12.2026)
  if (!own && !fib) return;
  p.triggerEvent('laptop_driving_setManageActive', JSON.stringify(await fractionMemberList(c, DRIVING)));
}

export async function kick(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  await kickMember(p, c, DRIVING, accountId, { fullReset: false, refresh: () => drivingManage(p, c) });
}

/** laptop_driving_downrank – 12.12.2026: sofort gespeichert, auch offline; nicht mehr unter Rang 1 (Bestand erlaubte 0) */
export async function downrank(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  if (c.fractionId !== DRIVING) return;
  if (c.fracRank < LEAD_RANK) return notify(p, 'red', 'Berechtigung', DENIED);
  await changeMemberRank(p, c, DRIVING, accountId, -1);
  // Gesamtprüfung 13.12.2026: Liste neu senden – die App zählt den Rang nicht mehr lokal
  await drivingManage(p, c);
}

/** laptop_driving_uprank – 12.12.2026: sofort gespeichert, auch offline */
export async function uprank(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  if (c.fractionId !== DRIVING) return;
  if (c.fracRank < LEAD_RANK) return notify(p, 'red', 'Berechtigung', DENIED);
  await changeMemberRank(p, c, DRIVING, accountId, 1);
  // Gesamtprüfung 13.12.2026: Liste neu senden – die App zählt den Rang nicht mehr lokal
  await drivingManage(p, c);
}

type LicenseCol = 'car' | 'truck' | 'bike' | 'boat' | 'planeA' | 'planeB' | 'transport' | 'hunting';
type SperreCol = 'licenseSperreCar' | 'licenseSperreTruck' | 'licenseSperreBike' | 'licenseSperreBoat' | 'licenseSperrePlaneA' | 'licenseSperrePlaneB' | 'licenseSperreTransport' | 'licenseSperreHunting';
interface LicenseDef {
  column: LicenseCol;
  sperre: SperreCol;
  /** Name in der Sperr-Meldung */
  typeName: string;
  /** "den PKW Führerschein" usw. */
  title: string;
  minRank: number;
  /** Phase 3: Einzelrecht (ab minRank automatisch, darunter per Vergabe der Leitung) */
  right: MemberRightKey;
}
/** Lizenz-ID der DMV-App (1–8) → Spalte, Sperre, Texte, Mindestrang (8 = Jagdschein, V052 13.12.2026) */
export const DMV_LICENSES: Record<number, LicenseDef> = {
  1: { column: 'car', sperre: 'licenseSperreCar', typeName: 'PKW', title: 'den PKW Führerschein', minRank: 1, right: 'dmvCar' },
  2: { column: 'truck', sperre: 'licenseSperreTruck', typeName: 'LKW', title: 'den LKW Führerschein', minRank: 3, right: 'dmvTruck' },
  3: { column: 'bike', sperre: 'licenseSperreBike', typeName: 'Motorrad', title: 'den Motorrad Führerschein', minRank: 2, right: 'dmvBike' },
  4: { column: 'boat', sperre: 'licenseSperreBoat', typeName: 'Boot', title: 'den Bootsschein', minRank: 4, right: 'dmvBoat' },
  5: { column: 'planeA', sperre: 'licenseSperrePlaneA', typeName: 'Flugschein A', title: 'den Flugschein A', minRank: 6, right: 'dmvPlaneA' },
  6: { column: 'planeB', sperre: 'licenseSperrePlaneB', typeName: 'Flugschein B', title: 'den Flugschein B', minRank: 7, right: 'dmvPlaneB' },
  7: { column: 'transport', sperre: 'licenseSperreTransport', typeName: 'Personenbeförderung', title: 'den Personen Beförderungsschein', minRank: 5, right: 'dmvTransport' },
  8: { column: 'hunting', sperre: 'licenseSperreHunting', typeName: 'Jagd', title: 'den Jagdschein', minRank: 2, right: 'dmvHunting' },
};

/** laptop_driving_givelicense(playerName, license): an alle Online-Charaktere mit diesem Namen (wie im Bestand) */
export async function giveLicense(p: IvPlayer, c: Character, playerName: string, license: number): Promise<void> {
  if (c.fractionId !== DRIVING || !c.duty) return; // Audit 12.12.2026: nur im Dienst
  const wanted = playerName.toLowerCase();
  const def = Object.prototype.hasOwnProperty.call(DMV_LICENSES, license) ? DMV_LICENSES[license] : undefined;
  for (const t of [...characters.values()]) {
    if (fullName(t).toLowerCase() !== wanted) continue;
    // Betreiberentscheidung (OPEN-L3): keine Selbstausstellung
    if (t.characterId === c.characterId && !allowSelfTarget()) { // Testserver: Selbstausstellung erlaubt
      notify(p, 'red', 'Führerschein', 'Du kannst dir selbst keinen Führerschein ausstellen!');
      continue;
    }
    const sperre = def ? t[def.sperre] : null;
    if (def && sperre && sperre.getTime() > Date.now()) {
      notify(t.player, 'red', 'Führerschein', `Du hast eine ${def.typeName}-Sperre bis ${shortTime(sperre)}!`);
      notify(p, 'red', 'Führerschein', `${fullName(t)} hat eine aktive ${def.typeName}-Sperre!`);
      return;
    }
    if (!def) continue;
    if (!(await hasMemberRight(c, def.right))) {
      notify(p, 'green', 'Führerschein', 'Du kannst den Führerschein nicht ausstellen!');
      continue;
    }
    notify(t.player, 'green', 'Führerschein', `Du hast ${def.title} bekommen!`);
    notify(p, 'green', 'Führerschein', `Du hast ${def.title} ausgestellt!`);
    t[def.column] = true;
    await db().execute(`UPDATE \`characters\` SET \`${def.column}\` = 1 WHERE \`id\` = ?`, [t.characterId]);
    logService(c, 'driving_license', def.typeName, fullName(t)); // LAPSTAFF 14.12.2026: Dienstprotokoll
    for (const o of characters.values()) {
      if (o.characterId !== c.characterId && o.fractionId === DRIVING) {
        notify(o.player, 'yellow', 'Führerschein', `${fullName(c)} hat ${fullName(t)} einen Führerschein ausgestellt!`);
      }
    }
  }
}

export function registerLaptopDriving(): void {
  registerLaptopInvites();
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  const id = arg.int(0, 2_147_483_647);
  const name = arg.str(128);
  onClient('laptop_driving_homeActive', [], withChar(drivingHome));
  onClient('laptop_driving_addMember', [arg.optional(name, '')] as const, withChar((p, c, n) => inviteMember(p, c, DRIVING, n)));
  onClient('laptop_driving_kick', [id] as const, withChar(kick));
  onClient('laptop_driving_acceptRequest', [id] as const, withChar(acceptRequest));
  onClient('laptop_lsmv_removeRequest', [id, arg.optional(arg.any(), '')] as const, withChar((p, c, requestId) => removeRequest(p, c, requestId)));
  onClient('laptop_driving_downrank', [id] as const, withChar(downrank));
  onClient('laptop_driving_uprank', [id] as const, withChar(uprank));
  onClient('laptop_driving_manageActive', [], withChar(drivingManage));
  onClient('laptop_driving_servicesActive', [], withChar(drivingServices));
  onClient('laptop_driving_givelicense', [arg.optional(name, ''), arg.int()] as const, withChar(giveLicense));
  onClient('laptop_driving_sendNotification', [arg.str(RUNDMELDUNG_MAX_TEXT)] as const, (p, text) => sendNotification(p, text, 'driving'));
}
