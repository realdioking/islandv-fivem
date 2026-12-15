import { allowSelfTarget } from '../core/self-target';
import { stateCrossView } from './state-cross';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { notify } from '../core/notify';
import { scaledSetting, SECONDS_MS } from '../core/tuning';
import type { IvPlayer } from '../core/player';
import { world } from '../core/world';
import { endCivilduty } from '../fraction/core';
import {
  actorOf,
  applySuspension,
  cleanReason,
  isAllowedSelfSuspension,
  isSuspendRank,
  liftSuspension,
  loadSuspensionTarget,
  MSG as SUSPEND_MSG,
  suspendRightError,
  targetError,
} from '../fraction/suspension';
import { registerFibSuspension } from './fib-suspension';
import { denyManage } from './staff';
import { clearanceView, setManualClearance } from '../fraction/army-patrol';
import { canSetDefconInApp } from '../fraction/defcon';
import { medicCalls } from '../death/medic-calls';
import { onServiceCallsChanged, serviceCalls, serviceCallsChanged } from '../phone/service';
import { arg } from '../../shared/validation';
import { parseDbDate } from '../../shared/datetime';
import { isSuspended } from '../../shared/suspension';
import { logService } from '../fraction/service-log';
import * as akte from './akte';
import { registerLaptopInvites } from './invites';
import { wantedList, type WantedData } from './wanted';
import { searchVehicle } from './kennzeichen';
import * as rund from './rundmeldung';
import { Fraction } from '../../shared/fractions';
import {
  FIB,
  LEAD_RANK,
  LSPD,
  acceptLspdCall,
  addMember,
  bool,
  callEntry,
  closeLspdCall,
  downrank,
  fmtSuspend,
  fullName,
  kick,
  leitstelleName,
  lspdCallList,
  manageData,
  num,
  officerEntry,
  prisonList,
  toggleFmedic,
  toggleGtf,
  uprank,
  type MemberData,
  type OverviewData,
  type ServiceCallData,
  type StateFractionConfig,
} from './lspd';

/**
 * PLY-11 Laptop – FIB (RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs). `laptop_getUserFractionID` liegt in core.ts.
 * Die Suspendierung (laptop_fib_getSuspend/setSuspend) wurde von allen Staatsfraktions-Apps benutzt (LSPD, LSMC, DMV,
 * DOJ, Army senden refreshFractionId 2/1/4/6/7); berechtigt ist nur die FIB-Leitung (Rang ≥ fib.suspendMinRank, Standard 10).
 * Wünsche Runde 7 (13.12.2026): Die Oberfläche nutzt laptop_fib_getSuspend/setSuspend NICHT mehr – der Verwalten-Dialog
 * aller Apps (SuspendDialog.vue) sendet laptop_fib_suspension_set/_lift (laptop/fib-suspension.ts, mit Dauer in Stunden,
 * unbefristet und Auffrischen der App-Liste). Die beiden Handler bleiben als Schnittstelle bestehen (gleiche Prüfungen).
 * Kern, Protokoll, FIB-Verwaltung „Suspendierungen“: fraction/suspension.ts, laptop/fib-suspension.ts (13.12.2026).
 *
 * Nicht hier registriert (Client biegt um): laptop_fib_streifenActive / laptop_fib_streifen_* (→ laptop_streifen_*),
 * laptop_fib_einsatzActive (→ laptop_einsatz_loadFor).
 *
 * Abweichungen mit Grund:
 * - SICHERHEIT gtf/fmedic: Keine Fraktionsprüfung – jeder Spieler ab Rang 11 irgendeiner Fraktion (gtf zusätzlich jeder
 *   HRT-Chief) konnte jedem Spieler (online/offline, per Account-ID) HRT bzw. Feldmedic geben/nehmen. Jetzt nur FIB,
 *   Ziel im FIB.
 * - SICHERHEIT kick/uprank/downrank: Ziel ohne Fraktionsprüfung (siehe lspd.ts); Kick jetzt nur niedrigere Ränge.
 * - SICHERHEIT setSuspend: Jede Charakter-ID (auch Gangs/Zivilisten, auch nicht existierende) konnte suspendiert
 *   werden. Jetzt nur existierende Mitglieder staatlicher Fraktionen (1, 2, 3, 4, 6, 7) – die Apps, die es anbieten.
 * - BUG removeCrime: FIB.vue sendet (characterId, paragraph_id, reason_id), der Bestand reichte das unverändert als
 *   (reason_id, paragraph_id) weiter – gelöscht wurde nie die gewählte Akte. Jetzt getauscht wie im LSPD-Laptop.
 * - BUG fibmanageActive: `rankname` war für alle Mitglieder der Rang des Betrachters. Jetzt der Rang des Mitglieds.
 * - BUG prisonActive: FIB.vue/fib.js fordern die Häftlingsliste an, der Bestand hatte keinen Handler (Tab leer).
 *   Jetzt wie im LSPD-Laptop, Antwort laptop_fib_setPrisonActive.
 * - BUG downrank (offline): Rang 1 konnte auf 0 gesetzt werden – jetzt wie online „bereits im niedrigsten Rang“.
 * - fmedic: Cap-Prüfung nach der Fraktion des Ziels (= FIB nach der Fraktionsprüfung).
 * - Ortungs-Cooldown (CharacterHandler.locateTime, 60 Sekunden) liegt hier als Ablaufzeit je Charakter.
 * - Alle Queries parametrisiert.
 */
const ID = arg.int(0, 2_147_483_647);
const DENIED = 'Du bist dazu nicht berechtigt!';
/** 13.12.2026: Sperre je georteter Person als Einstellung (Standard 60 s) */
const locateCooldownMs = scaledSetting('fib.locateCooldownSeconds', 'FIB-Laptop: Orten derselben Person erst wieder nach', 'Laptop', SECONDS_MS, 60_000, { min: 0, max: 3600 }, '0 = ohne Sperre');
const PHONE_ITEM = 4;

export const FIB_CONFIG: StateFractionConfig = {
  fractionId: FIB,
  manageEvent: 'laptop_fib_setManageActive',
  unit: 'HRT',
  chief: (c) => c.hrtchief,
  civilduty: true,
  floorMessage: true,
  fmedicCapText: 'Das FMEDIC-Cap ist bereits erreicht!',
};

const onlineByCharacterId = (id: number) => [...characters.values()].find((c) => c.characterId === id);

/* ------------------------------------------------------------------ */
/*  Übersicht                                                           */
/* ------------------------------------------------------------------ */

/** laptop_fib_fibhomeActive: FIB oder Leitung (10+) von LSPD/DOJ/Army; die Beamtenliste nur für das FIB. null = kein Zugriff */
export function fibOverview(c: Character): OverviewData | null {
  const own = c.fractionId === FIB;
  const cross = (c.fractionId === LSPD || c.fractionId === Fraction.DOJ || c.fractionId === Fraction.ARMY) && c.fracRank >= LEAD_RANK;
  // Staatsleitung ab Rang 10 im Dienst sieht auch, wer da ist (Betreiberwunsch 12.12.2026; Spezialdienst bleibt verborgen)
  const crossView = stateCrossView(c, FIB);
  if (!own && !cross && !crossView) return null;
  const officers: MemberData[] = [];
  let duty = 0;
  let specialduty = 0;
  let offduty = 0;
  for (const t of characters.values()) {
    if (!t.aduty && !t.specialduty && t.fractionId === FIB) {
      if (own || crossView) officers.push(officerEntry(t));
      if (t.duty) duty++;
      else offduty++;
    }
    if (t.fractionId === FIB && t.specialduty) specialduty++;
  }
  return { duty, specialduty, offduty, officers, leitstelle: leitstelleName(FIB), defconLevel: world.defconLevel, patrolClearance: clearanceView(c), canSetDefcon: canSetDefconInApp(c, FIB) }; // ARMYPAT 14.12.2026; DEFCON per Laptop 14.12.2026; UI-Layoutprüfung 15.12.2026: nur eigene App
}

/* ------------------------------------------------------------------ */
/*  Notrufe                                                             */
/* ------------------------------------------------------------------ */

/** Dispatch-Liste: LSPD-Notrufe; ab Rang 9 zusätzlich LSMC, GOV, ARMY, DRIVING */
export function fibCallList(c: Character): ServiceCallData[] {
  if (c.fractionId !== FIB) return [];
  const list = lspdCallList();
  if (c.fracRank >= 9) {
    for (const m of medicCalls()) list.push(callEntry(m, m.reason, '(LSMC)'));
    for (const g of serviceCalls('gov').values()) list.push(callEntry(g, g.text, '(GOV)'));
    for (const a of serviceCalls('army').values()) list.push(callEntry(a, a.text, '(ARMY)'));
    for (const d of serviceCalls('driving').values()) list.push(callEntry(d, d.text, '(DRIVING)'));
  }
  return list;
}

export function sendFibServices(p: IvPlayer, c: Character): void {
  p.triggerEvent('laptop_fib_setServiceActive', JSON.stringify(fibCallList(c)));
}

/** LaptopFIBEvent.UpdateAllFIBMembers: Liste an alle FIB-Mitglieder im Dienst */
export function updateAllFibMembers(): void {
  for (const o of characters.values()) {
    if (o.fractionId === FIB && o.duty) sendFibServices(o.player, o);
  }
}

/* ------------------------------------------------------------------ */
/*  Most Wanted / Ortung                                                */
/* ------------------------------------------------------------------ */

export type { WantedData } from './wanted';

/**
 * laptop_fib_fibMostWanted (Reiter „Gesucht“), Rechte wie im Bestand: nur FIB.
 * Bestand: nur Online-Spieler mit > 10 HE oder ≥ $50.000. Betreiberwunsch 13.12.2026: weiter nur online, Grenzen als
 * Einstellungen (wanted.minOpenJailUnits / wanted.minOpenFine), aktive Haftbefehle immer – siehe laptop/wanted.ts.
 */
export async function mostWanted(c: Character): Promise<WantedData[]> {
  // Gesamtprüfung 13.12.2026: nur im Dienst – wie die Ortung (mayLocate) und die App selbst (laptop/core.ts)
  if (c.fractionId !== FIB || !c.duty) return [];
  return wantedList();
}

const locateCooldown = new Map<number, number>();
/** Nur für Tests */
export function resetFibState(): void {
  locateCooldown.clear();
}

/** Orten erlaubt: FIB oder LSPD ab Rang 12, jeweils im Dienst (Audit 12.12.2026) */
const mayLocate = (c: Character) => (c.fractionId === FIB || (c.fractionId === LSPD && c.fracRank >= 12)) && c.duty;

/** laptop_fib_locatePlayer: Ortung per vollem Namen (Eingabe oben im Reiter „Gesucht“, bis 13.12.2026 eigener Reiter „Ortung“) */
export function locatePlayer(p: IvPlayer, c: Character, playerName: string): void {
  if (!mayLocate(c)) return;
  const wanted = playerName.toLowerCase();
  locateTarget(p, [...characters.values()].find((o) => fullName(o).toLowerCase() === wanted), c);
}

/**
 * laptop_fib_locateCharacter (13.12.2026): Ortung per Charakter-ID, nur online. Betreiberwunsch 13.12.2026: der Knopf
 * „Orten“ je Zeile der Gesucht-Liste ist entfernt – die UI ruft das Event nicht mehr auf; Schnittstelle bleibt bestehen.
 */
export function locateCharacter(p: IvPlayer, c: Character, characterId: number): void {
  if (!mayLocate(c)) return;
  locateTarget(p, onlineByCharacterId(characterId), c);
}

/** Gemeinsame Prüfungen und Ausführung. Gründe: 1 ok, 2 keine Verbindung, 4 Sperre, 5 Funkloch */
function locateTarget(p: IvPlayer, t: Character | undefined, by?: Character): void {
  if (!t || t.aduty || !t.inv.hasItem(PHONE_ITEM) || t.flightMode) return p.triggerEvent('laptop_fib_setLocateReason', 2);
  const until = locateCooldown.get(t.characterId) ?? 0;
  if (until > Date.now()) return p.triggerEvent('laptop_fib_setLocateReason', 4);
  if (t.player.dimension !== 0) return p.triggerEvent('laptop_fib_setLocateReason', 5);
  // Audit 12.12.2026: abgelaufene Sperren entfernen (Map wuchs mit jedem georteten Charakter)
  const now = Date.now();
  for (const [id, u] of locateCooldown) if (u <= now) locateCooldown.delete(id);
  locateCooldown.set(t.characterId, Date.now() + locateCooldownMs());
  const pos = t.player.position;
  logService(by, 'locate', '', fullName(t)); // LAPSTAFF 14.12.2026: Dienstprotokoll (nur erfolgreiche Ortungen)
  p.triggerEvent('laptop_fib_setLocateReason', 1);
  p.triggerEvent('laptop_fib_navigate', pos.x, pos.y);
}

/* ------------------------------------------------------------------ */
/*  Verwaltung                                                          */
/* ------------------------------------------------------------------ */

export async function sendFibManage(p: IvPlayer, c: Character): Promise<void> {
  if (c.fractionId !== FIB) return;
  p.triggerEvent('laptop_fib_setManageActive', JSON.stringify(await manageData(c, FIB, true)));
}

/** laptop_fib_civilduty: Zivildienst umschalten (FIB-Leitung, Ziel im FIB) */
export async function toggleCivilduty(p: IvPlayer, c: Character, accountId: number): Promise<void> {
  if (c.fractionId !== FIB || c.fracRank < LEAD_RANK) return;
  if (denyManage(p, c)) return; // Gesamtprüfung 13.12.2026: nur im Dienst, nicht suspendiert (staff.ts manageBlockError)
  const t = characters.get(accountId);
  if (t && t.fractionId === FIB) {
    t.civilduty = !t.civilduty;
    if (!t.civilduty) endCivilduty(t);
    logService(c, 'member_civilduty', t.civilduty ? 'Zivildienst erlaubt' : 'Zivildienst entzogen', fullName(t)); // LAPSTAFF 14.12.2026
    notify(p, 'green', 'Zivildienst', `Du hast ${fullName(t)}${t.civilduty ? ' zum Zivildienst hinzugefügt!' : ' aus dem Zivildienst entfernt!'}`);
    notify(t.player, t.civilduty ? 'green' : 'red', 'Zivildienst', t.civilduty ? 'Du kannst nun am Zivildienst-Punkt in den Undercover-Einsatz gehen.' : 'Du wurdest aus dem Zivildienst entfernt.');
    await db().execute('UPDATE `characters` SET `civilduty` = ?, `civilduty_active` = 0, `civilduty_firstname` = NULL, `civilduty_lastname` = NULL WHERE `id` = ?', [
      t.civilduty ? 1 : 0,
      t.characterId,
    ]);
  } else {
    const [r] = await db().query('SELECT `id`, `firstname`, `lastname`, `civilduty` FROM `characters` WHERE `account_id` = ? AND `fractionID` = ? LIMIT 1', [accountId, FIB]);
    if (!r) {
      if (t) return notify(p, 'red', 'Fehler', 'Nur FIB-Mitglieder können zum Zivildienst hinzugefügt werden!');
      return notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
    }
    const next = !bool(r.civilduty);
    await db().execute(
      'UPDATE `characters` SET `civilduty` = ?, `civilduty_active` = 0, `civilduty_firstname` = NULL, `civilduty_lastname` = NULL WHERE `id` = ? AND `fractionID` = ?',
      [next ? 1 : 0, num(r.id), FIB],
    );
    notify(p, 'green', 'Zivildienst', `Du hast ${String(r.firstname ?? '')} ${String(r.lastname ?? '')}${next ? ' zum Zivildienst hinzugefügt!' : ' aus dem Zivildienst entfernt!'}`);
    logService(c, 'member_civilduty', next ? 'Zivildienst erlaubt' : 'Zivildienst entzogen', `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}`); // LAPSTAFF 14.12.2026
  }
  await sendFibManage(p, c);
}

/* ------------------------------------------------------------------ */
/*  Suspendierung                                                       */
/* ------------------------------------------------------------------ */

/** 13.12.2026: Mindestrang als Einstellung fib.suspendMinRank (Standard 10 = Bestand), fraction/suspension.ts */
export async function getSuspend(p: IvPlayer, c: Character, characterId: number): Promise<void> {
  if (!isSuspendRank(c)) return notify(p, 'red', 'Berechtigung', DENIED);
  let suspend: Date | null;
  const t = onlineByCharacterId(characterId);
  if (t) suspend = t.suspend;
  else {
    const [r] = await db().query('SELECT `suspend` FROM `characters` WHERE `id` = ? LIMIT 1', [characterId]);
    suspend = r ? parseDbDate(r.suspend) : null;
  }
  p.triggerEvent('laptop_fib_setSuspendData', characterId, suspend && suspend.getTime() > Date.now() ? fmtSuspend(suspend) : '');
}

/**
 * DateTime.TryParse (de-DE) für die Formate der Apps: "yyyy-MM-dd HH:mm[:ss]" (ISO, auch mit T) und
 * "dd.MM.yyyy HH:mm[:ss]"; ohne Uhrzeit = Mitternacht. Ungültige Kalenderdaten → null.
 */
export function parseSuspendDate(s: string): Date | null {
  const t = s.trim();
  let y: number, mo: number, d: number, h = 0, mi = 0, se = 0;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t);
  if (m) {
    [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (m[4] !== undefined) [h, mi, se] = [Number(m[4]), Number(m[5]), Number(m[6] ?? 0)];
  } else {
    m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t);
    if (!m) return null;
    [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (m[4] !== undefined) [h, mi, se] = [Number(m[4]), Number(m[5]), Number(m[6] ?? 0)];
  }
  if (h > 23 || mi > 59 || se > 59) return null;
  const date = new Date(y, mo - 1, d, h, mi, se);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return date;
}
/**
 * Verwalten-Tab der Staats-Apps (Bestand: Enddatum, leer = aufheben). 13.12.2026: über den gemeinsamen Kern
 * fraction/suspension.ts – dieselben Prüfungen wie die FIB-Verwaltung (Mindestrang als Einstellung, selbst suspendierte
 * Leitung gesperrt, Testserver-Selbstziel), Grund optional (4. Argument; die Apps außer FIB haben kein Grundfeld),
 * Protokoll log_suspension, Hinweis an die Leitung der Zielfraktion, Zivildienst endet mit.
 */
export async function setSuspend(p: IvPlayer, c: Character, characterId: number, value: string, refreshFractionId: number, rawReason = ''): Promise<void> {
  const selfTest = isAllowedSelfSuspension(c, characterId);
  const rightErr = suspendRightError(c, selfTest);
  if (rightErr) return notify(p, 'red', 'Berechtigung', rightErr);
  // Gesamtprüfung 13.12.2026: Suspendieren/Aufheben nur im Dienst (wie alle Verwaltungsaktionen, staff.ts manageBlockError)
  if (denyManage(p, c, selfTest)) return;
  if (characterId === c.characterId && !allowSelfTarget()) return notify(p, 'red', 'Suspendierung', SUSPEND_MSG.self);

  const t = await loadSuspensionTarget(characterId);
  if (!t) return notify(p, 'red', 'Fehler', SUSPEND_MSG.notFound);
  const lifting = value.trim() === '';
  const targetErr = targetError(c, t, lifting);
  if (targetErr) return notify(p, 'red', 'Suspendierung', targetErr);
  const reason = cleanReason(rawReason, false);
  if (reason === null) return notify(p, 'red', 'Suspendierung', SUSPEND_MSG.reason);

  if (lifting) {
    // Gesamtprüfung 13.12.2026: ohne aktive Suspendierung nichts aufheben – sonst entstanden ein log_suspension-Eintrag
    // und Mails an die Leitung, obwohl sich nichts änderte (wie liftOfficer in laptop/fib-suspension.ts)
    if (!isSuspended(t)) {
      notify(p, 'red', 'Suspendierung', SUSPEND_MSG.notSuspended);
      if (refreshFractionId === FIB) await sendFibManage(p, c);
      return;
    }
    await liftSuspension(t, reason, actorOf(c), 'app');
    logService(c, 'suspend_lift', '', t.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
    notify(p, 'green', 'Suspendierung', 'Suspendierung wurde aufgehoben.');
    if (refreshFractionId === FIB) await sendFibManage(p, c);
    return;
  }

  const until = parseSuspendDate(value);
  if (!until) return notify(p, 'red', 'Fehler', 'Ungültiges Datum/Zeit-Format!');
  if (until.getTime() <= Date.now()) return notify(p, 'red', 'Fehler', 'Das Datum muss in der Zukunft liegen!');

  notify(p, 'green', 'Suspendierung', await applySuspension(t, until, reason, actorOf(c), 'app'));
  logService(c, 'suspend_set', `bis ${value.trim()}`, t.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
  if (refreshFractionId === FIB) await sendFibManage(p, c);
}

/* ------------------------------------------------------------------ */
/*  Registrierung                                                       */
/* ------------------------------------------------------------------ */

export function registerLaptopFib(): void {
  registerLaptopInvites();
  // 13.12.2026: Abschnitt „Suspendierungen“ in der Verwaltung (laptop/fib-suspension.ts)
  registerFibSuspension();
  // Audit 12.12.2026: Orten-Sperre beim Verlassen des Servers verwerfen
  hooks.playerLeaving.add('laptop-fib-locate', (p) => {
    const c = characterOf(p);
    if (c) locateCooldown.delete(c.characterId);
  });
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  const name = arg.optional(arg.str(128), '');
  const tag = arg.optional(arg.str(32), '');
  const isLspdTag = (t: string) => t === '(SAPD)' || t === '';

  // Bestand: UpdateAllFIBMembers nach neuem/angenommenem/abgeschlossenem Notruf (Telefon, LSPD-, Special-Laptop)
  onServiceCallsChanged(() => updateAllFibMembers());

  onClient(
    'laptop_fib_fibhomeActive',
    [],
    withChar((p, c) => {
      const data = fibOverview(c);
      if (data) p.triggerEvent('laptop_fib_setHomeActiveData', JSON.stringify(data));
    }),
  );
  // ARMYPAT 14.12.2026: Streifendienst-Freigabe der Army erteilen (true) / entziehen (false) – Prüfung in army-patrol.ts
  // (FIB ab armyPatrol.manualMinRank, im Dienst, nicht suspendiert, DEFCON-Vorrang); danach Übersicht neu senden
  onClient(
    'laptop_fib_patrolClearance',
    [arg.bool()] as const,
    withChar((p, c, on) => {
      if (c.fractionId !== FIB) return;
      setManualClearance(c, on);
      const data = fibOverview(c);
      if (data) p.triggerEvent('laptop_fib_setHomeActiveData', JSON.stringify(data));
    }),
    { cost: 5 }, // schreibt in die Datenbank und meldet an alle Army im Dienst – kein Dauerumschalten
  );
  onClient('laptop_fib_fibMostWanted', [], withChar(async (p, c) => p.triggerEvent('laptop_fib_setfibMostWanted', JSON.stringify(await mostWanted(c)))));
  onClient('laptop_fib_locatePlayer', [name] as const, withChar(locatePlayer));
  onClient('laptop_fib_locateCharacter', [ID] as const, withChar(locateCharacter));

  // Verwaltung
  const refresh = (p: IvPlayer, c: Character) => () => sendFibManage(p, c);
  // fib.js reicht ein (ungenutztes) Argument mit
  onClient('laptop_fib_fibmanageActive', [], withChar(sendFibManage));
  onClient('laptop_fib_addMember', [name] as const, withChar((p, c, n) => addMember(p, c, n, FIB)));
  onClient('laptop_fib_kick', [ID] as const, withChar((p, c, a) => kick(p, c, a, FIB_CONFIG, refresh(p, c))));
  // Gesamtprüfung 13.12.2026: nach Rangänderung die Liste neu senden – die App zählt den Rang nicht mehr lokal
  onClient(
    'laptop_fib_downrank',
    [ID] as const,
    withChar(async (p, c, a) => {
      await downrank(p, c, a, FIB_CONFIG);
      await sendFibManage(p, c);
    }),
  );
  onClient(
    'laptop_fib_uprank',
    [ID] as const,
    withChar(async (p, c, a) => {
      await uprank(p, c, a, FIB_CONFIG);
      await sendFibManage(p, c);
    }),
  );
  onClient('laptop_fib_gtf', [ID] as const, withChar((p, c, a) => toggleGtf(p, c, a, FIB_CONFIG)));
  onClient('laptop_fib_fmedic', [ID] as const, withChar((p, c, a) => toggleFmedic(p, c, a, FIB_CONFIG)));
  onClient('laptop_fib_civilduty', [ID] as const, withChar(toggleCivilduty));
  // getSuspend/setSuspend: alte Schnittstelle (Datum als Text), seit Wünsche Runde 7 ohne Aufrufer in der UI
  onClient('laptop_fib_getSuspend', [ID] as const, withChar(getSuspend));
  // Schnittstelle bleibt (Wünsche Runde 7: von der UI nicht mehr benutzt, siehe Kopfkommentar); 4. Argument optionaler Grund
  onClient('laptop_fib_setSuspend', [ID, arg.optional(arg.str(64), ''), arg.optional(arg.int(), FIB), arg.optional(arg.str(512), '')] as const, withChar(setSuspend));

  // Häftlinge (Bestand: kein Handler)
  onClient(
    'laptop_fib_prisonActive',
    [],
    withChar((p, c) => {
      if (c.fractionId !== FIB) return;
      p.triggerEvent('laptop_fib_setPrisonActive', JSON.stringify(prisonList()));
    }),
  );

  // Akte / Kennzeichen (zentral)
  onClient('laptop_fib_searchPlayer', [arg.optional(arg.str(128), '')] as const, (p, s) => akte.searchPlayer(p, s, 'fib'));
  onClient('laptop_fib_extra_detailActive', [ID] as const, (p, id) => akte.detailActive(p, id, 'fib'));
  onClient('laptop_fib_extra_createcaseActive', [ID] as const, (p, id) => akte.createCaseActive(p, id, 'fib'));
  onClient('laptop_fib_requestParagraph', [arg.int()] as const, (p, cat) => akte.requestParagraph(p, cat, 'fib'));
  // AKTEKLAERUNG 15.12.2026: laptop_fib_giveCrime abgeschaltet – Akten nur über Fälle
  onClient('laptop_fib_saveDetails', [ID, arg.optional(arg.str(1000), ''), arg.optional(arg.str(1000), ''), arg.optional(arg.str(20_000), '')] as const, (p, id, h, b, n) =>
    akte.saveDetails(p, id, h, b, n, 'fib'),
  );
  // FIB.vue sendet (characterId, paragraph_id, reason_id) – getauscht an die Akte (reason_id = Kategorie)
  onClient('laptop_fib_removeCrime', [ID, arg.int(), arg.int()] as const, (p, id, paragraphId, reasonId) => akte.removeCrime(p, id, reasonId, paragraphId, 'fib'));
  onClient('laptop_fib_removeLicense', [ID, arg.int()] as const, (p, id, l) => akte.removeLicense(p, id, l, 'fib'));
  onClient('laptop_fib_issueLicense', [ID, arg.int()] as const, (p, id, l) => akte.issueLicenseAndRefresh(p, id, l, 'fib'));
  onClient('laptop_fib_extendLicenseBan', [ID, arg.int()] as const, (p, id, l) => akte.extendLicenseBan(p, id, l, 'fib'));
  onClient('laptop_fib_banLicense', [ID, arg.int()] as const, (p, id, l) => akte.banLicenseAndRefresh(p, id, l, 'fib'));
  onClient('laptop_fib_liftLicenseBan', [ID, arg.int()] as const, (p, id, l) => akte.liftLicenseBanAndRefresh(p, id, l, 'fib'));
  onClient('laptop_fib_requestVehicleData', [arg.optional(arg.str(64), '')] as const, (p, v) => searchVehicle(p, v, 'fib'));

  // Rundmeldungen (zentral)
  onClient('laptop_fib_sendMessage', [arg.optional(arg.str(64), '')] as const, (p, t) => rund.sendMessage(p, t, 'fib'));
  onClient('laptop_fib_sendNotification', [arg.optional(arg.str(1000), '')] as const, (p, t) => rund.sendNotification(p, t, 'fib'));
  onClient('laptop_fib_announceZone', rund.ZONE_ANNOUNCE_ARGS, (p, z, r, mx, my) => rund.announceZone(p, z, r, 'fib', mx, my));
  onClient('laptop_fib_cancelZone', [arg.optional(arg.int(), 0)] as const, (p, z) => rund.cancelZone(p, z, 'fib'));
  onClient('laptop_fib_getZones', [], (p) => rund.getZones(p, 'fib'));

  // Notrufe
  onClient('laptop_fib_servicesActive', [], withChar(sendFibServices));
  onClient(
    'laptop_fib_acceptRequest',
    [ID, tag] as const,
    withChar((p, c, id, t) => {
      if (c.fractionId !== FIB || !isLspdTag(t)) return; // weitere Fraktionen: im Bestand nicht umgesetzt
      if (!c.duty) return notify(p, 'red', 'Fehler', 'Du musst im Dienst sein!'); // Audit 12.12.2026: Notrufe nur im Dienst
      if (!acceptLspdCall(p, c, id)) return;
      sendFibServices(p, c);
      serviceCallsChanged('lspd'); // → updateAllFibMembers
    }),
  );
  onClient(
    'laptop_fib_removeRequest',
    [ID, name, tag] as const,
    withChar((p, c, id, _n, t) => {
      if (c.fractionId !== FIB || !isLspdTag(t)) return;
      if (!c.duty) return notify(p, 'red', 'Fehler', 'Du musst im Dienst sein!'); // Audit 12.12.2026: Notrufe nur im Dienst
      if (!closeLspdCall(p, c, id, true)) return;
      sendFibServices(p, c);
      serviceCallsChanged('lspd'); // → updateAllFibMembers + Special
    }),
  );
}
