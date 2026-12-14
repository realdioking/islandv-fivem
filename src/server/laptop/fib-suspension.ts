import { characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { arg, ValidationError, type ArgSpec } from '../../shared/validation';
import {
  actorOf,
  applySuspension,
  cleanReason,
  isAllowedSelfSuspension,
  isSuspendRank,
  liftSuspension,
  loadSuspensionTarget,
  MAX_SUSPEND_HOURS,
  MSG,
  REASON_MAX,
  recentSuspensionLog,
  registerSuspensionLoginNotice,
  S_SUSPEND_MIN_RANK,
  suspendedList,
  suspendRightError,
  targetError,
  untilFromHours,
} from '../fraction/suspension';
import { Fraction } from '../../shared/fractions';
import { isSuspended } from '../../shared/suspension';
import { logService } from '../fraction/service-log';
import { sendFibManage } from './fib';
import { denyManage } from './staff';
import { sendLspdManage } from './lspd';
import { lsmcManage } from './lsmc';
import { drivingManage } from './driving';
import { govApp } from './gov';
import { armyApp } from './army';

/**
 * FIB-Laptop: Suspendierung von Beamten (Betreiberwunsch 13.12.2026). Kern: fraction/suspension.ts.
 *
 * Wünsche Runde 7 (13.12.2026): „Suspendierungen soll mit in den Verwalten button rein im Verwaltung tab so das man den
 * spieler von dort aus suspendiert und nicht mit name eingeben in einem feld“. Suspendiert/aufgehoben wird seitdem im
 * Verwalten-Dialog des Mitglieds aller Staats-Apps (ui SuspendDialog.vue); die Namenssuche
 * (laptop_fib_suspension_search) ist entfernt. Im FIB-Verwaltungsreiter bleibt die Übersicht (aktuell Suspendierte mit
 * Aufheben, letzte Vorgänge).
 *
 * Events (Client → Server, alle Rechte serverseitig: FIB, Rang ≥ fib.suspendMinRank, selbst nicht suspendiert):
 * - laptop_fib_suspension_open()                                         → Übersicht: Suspendierte + letzte Protokolleinträge
 * - laptop_fib_suspension_set(characterId, grund, stunden, app?)         → stunden 0 = unbefristet, Grund Pflicht
 * - laptop_fib_suspension_lift(characterId, grund?, app?)                → Aufheben, Grund optional
 * `app` (optional, Standard 0): Fraktions-ID der offenen Laptop-App, deren Verwaltungsliste nach Erfolg neu gesendet
 * wird (REFRESH_APPS; 0 = nur die Übersicht). Nur diese Werte sind erlaubt, alles andere verwirft der Validator.
 * Antwort: laptop_fib_suspension_setData('list', JSON) – nach jeder Änderung, dazu ggf. laptop_<app>_setManageActive.
 * Die Fraktion des Handelnden kommt immer aus seinem Charakter, nie vom Client.
 */
const ID = arg.int(0, 2_147_483_647);
const LOG_ENTRIES = 15;
const TITLE = 'Suspendierung';

/**
 * Verwaltungslisten, die nach einer Änderung neu gesendet werden können (je App die Funktion ihres manageActive-Events;
 * jede prüft selbst, ob der Aufrufer die Liste sehen darf – FIB ab fib.suspendMinRank darf alle).
 */
const REFRESH_APPS: Readonly<Record<number, (p: IvPlayer, c: Character) => Promise<void>>> = {
  [Fraction.SAMD]: (p, c) => lsmcManage(p, c),
  [Fraction.SAPD]: (p, c) => sendLspdManage(p, c),
  [Fraction.FIB]: (p, c) => sendFibManage(p, c),
  [Fraction.DMV]: (p, c) => drivingManage(p, c),
  [Fraction.DOJ]: (p, c) => govApp.manageActive(p, c),
  [Fraction.ARMY]: (p, c) => armyApp.manageActive(p, c),
};
export const REFRESH_APP_IDS: readonly number[] = Object.keys(REFRESH_APPS).map(Number);

/** Optionales letztes Argument: 0 (keine App) oder eine Fraktions-ID aus REFRESH_APPS */
export const REFRESH_ARG: ArgSpec<number> = arg.optional(
  {
    name: 'refreshApp',
    parse: (v) => {
      const n = arg.int(0, 99).parse(v);
      if (n !== 0 && !REFRESH_APP_IDS.includes(n)) throw new ValidationError('Unbekannte App');
      return n;
    },
  },
  0,
);

export interface SuspensionWindow {
  /** Abschnitt sichtbar (FIB ab Mindestrang) */
  visible: boolean;
  /** Darf jetzt suspendieren/aufheben (nicht selbst suspendiert); sonst Hinweis `blocked` */
  canSuspend: boolean;
  blocked: string;
  minRank: number;
  maxHours: number;
  reasonMax: number;
  suspended: Awaited<ReturnType<typeof suspendedList>>;
  log: Awaited<ReturnType<typeof recentSuspensionLog>>;
}

/** Daten für den Abschnitt; ohne Rang nur `visible: false` (z. B. nach Herabstufung bei offenem Laptop) */
export async function suspensionWindow(c: Character): Promise<SuspensionWindow> {
  const base = { minRank: S_SUSPEND_MIN_RANK.get(), maxHours: MAX_SUSPEND_HOURS, reasonMax: REASON_MAX };
  if (!isSuspendRank(c)) return { visible: false, canSuspend: false, blocked: '', ...base, suspended: [], log: [] };
  const err = suspendRightError(c);
  return { visible: true, canSuspend: err === null, blocked: err ?? '', ...base, suspended: await suspendedList(c), log: await recentSuspensionLog(LOG_ENTRIES) };
}

async function sendList(p: IvPlayer, c: Character): Promise<void> {
  p.triggerEvent('laptop_fib_suspension_setData', 'list', JSON.stringify(await suspensionWindow(c)));
}

/** Nach einer Änderung: Übersicht im FIB-Laptop immer, dazu die Verwaltungsliste der App, aus der gehandelt wurde */
async function refreshAfter(p: IvPlayer, c: Character, app: number): Promise<void> {
  await sendList(p, c);
  const refresh = REFRESH_APPS[app];
  if (refresh) await refresh(p, c);
}

export async function openSuspensions(p: IvPlayer, c: Character): Promise<void> {
  if (c.fractionId !== Fraction.FIB) return; // nur der FIB-Laptop fragt an
  await sendList(p, c);
}

export async function suspendOfficer(p: IvPlayer, c: Character, characterId: number, rawReason: string, hours: number, app = 0): Promise<void> {
  const selfTest = isAllowedSelfSuspension(c, characterId);
  const err = suspendRightError(c, selfTest);
  if (err) return notify(p, 'red', TITLE, err);
  // Gesamtprüfung 13.12.2026: nur im Dienst (wie alle Verwaltungsaktionen, staff.ts manageBlockError)
  if (denyManage(p, c, selfTest)) return;
  const reason = cleanReason(rawReason, true);
  if (reason === null) return notify(p, 'red', TITLE, MSG.reason);
  const until = untilFromHours(hours);
  if (!until) return notify(p, 'red', TITLE, MSG.duration);
  const t = await loadSuspensionTarget(characterId);
  if (!t) return notify(p, 'red', TITLE, MSG.notFound);
  const terr = targetError(c, t, false);
  if (terr) return notify(p, 'red', TITLE, terr);
  notify(p, 'green', TITLE, await applySuspension(t, until, reason, actorOf(c), 'fib'));
  logService(c, 'suspend_set', `${hours} Std.`, t.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
  await refreshAfter(p, c, app);
}

export async function liftOfficer(p: IvPlayer, c: Character, characterId: number, rawReason: string, app = 0): Promise<void> {
  const selfTest = isAllowedSelfSuspension(c, characterId);
  const err = suspendRightError(c, selfTest);
  if (err) return notify(p, 'red', TITLE, err);
  // Gesamtprüfung 13.12.2026: nur im Dienst (wie alle Verwaltungsaktionen, staff.ts manageBlockError)
  if (denyManage(p, c, selfTest)) return;
  const reason = cleanReason(rawReason, false);
  if (reason === null) return notify(p, 'red', TITLE, MSG.reason);
  const t = await loadSuspensionTarget(characterId);
  if (!t) return notify(p, 'red', TITLE, MSG.notFound);
  const terr = targetError(c, t, true);
  if (terr) return notify(p, 'red', TITLE, terr);
  if (!isSuspended(t)) {
    notify(p, 'red', TITLE, MSG.notSuspended);
    return refreshAfter(p, c, app); // Anzeige war veraltet
  }
  await liftSuspension(t, reason, actorOf(c), 'fib');
  logService(c, 'suspend_lift', '', t.name); // LAPSTAFF 14.12.2026: Dienstprotokoll
  notify(p, 'green', TITLE, `Suspendierung von ${t.name} wurde aufgehoben.`);
  await refreshAfter(p, c, app);
}

export function registerFibSuspension(): void {
  const withChar =
    <A extends unknown[]>(fn: (p: IvPlayer, c: Character, ...a: A) => unknown) =>
    async (p: IvPlayer, ...a: A) => {
      const c = characterOf(p);
      if (c) await fn(p, c, ...a);
    };
  // Offline Suspendierte erfahren es beim nächsten Login (gilt für alle Wege der Suspendierung)
  registerSuspensionLoginNotice();
  const reason = arg.optional(arg.str(512), '');
  onClient('laptop_fib_suspension_open', [], withChar(openSuspensions));
  onClient('laptop_fib_suspension_set', [ID, reason, arg.int(), REFRESH_ARG] as const, withChar(suspendOfficer));
  onClient('laptop_fib_suspension_lift', [ID, reason, REFRESH_ARG] as const, withChar(liftOfficer));
}
