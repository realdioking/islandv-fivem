import { characterOf, type Character } from '../character/character';
import { onClient } from '../core/events';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { arg } from '../../shared/validation';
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
  SEARCH_MIN,
  searchOfficers,
  suspendedList,
  suspendRightError,
  targetError,
  untilFromHours,
} from '../fraction/suspension';
import { Fraction } from '../../shared/fractions';
import { isSuspended } from '../../shared/suspension';

/**
 * FIB-Laptop › Verwaltung › Abschnitt „Suspendierungen“ (Betreiberwunsch 13.12.2026). Kern: fraction/suspension.ts.
 *
 * Events (Client → Server, alle Rechte serverseitig: FIB, Rang ≥ fib.suspendMinRank, selbst nicht suspendiert):
 * - laptop_fib_suspension_open()                                  → Liste der Suspendierten + letzte Protokolleinträge
 * - laptop_fib_suspension_search(name)                            → Beamte des öffentlichen Dienstes (max. 25)
 * - laptop_fib_suspension_set(characterId, grund, stunden)        → stunden 0 = unbefristet, Grund Pflicht
 * - laptop_fib_suspension_lift(characterId, grund?)               → Aufheben, Grund optional
 * Antwort: laptop_fib_suspension_setData(fenster, JSON) mit fenster 'list' | 'search'.
 * Die Fraktion kommt immer aus dem Charakter des Aufrufers, nie vom Client.
 */
const ID = arg.int(0, 2_147_483_647);
const LOG_ENTRIES = 15;
const TITLE = 'Suspendierung';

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

export async function openSuspensions(p: IvPlayer, c: Character): Promise<void> {
  if (c.fractionId !== Fraction.FIB) return; // nur der FIB-Laptop fragt an
  await sendList(p, c);
}

export async function searchSuspendable(p: IvPlayer, c: Character, query: string): Promise<void> {
  const err = suspendRightError(c);
  if (err) return notify(p, 'red', TITLE, err);
  if (query.trim().length < SEARCH_MIN) return notify(p, 'red', TITLE, `Bitte mindestens ${SEARCH_MIN} Zeichen eingeben.`);
  p.triggerEvent('laptop_fib_suspension_setData', 'search', JSON.stringify(await searchOfficers(c, query)));
}

export async function suspendOfficer(p: IvPlayer, c: Character, characterId: number, rawReason: string, hours: number): Promise<void> {
  const err = suspendRightError(c, isAllowedSelfSuspension(c, characterId));
  if (err) return notify(p, 'red', TITLE, err);
  const reason = cleanReason(rawReason, true);
  if (reason === null) return notify(p, 'red', TITLE, MSG.reason);
  const until = untilFromHours(hours);
  if (!until) return notify(p, 'red', TITLE, MSG.duration);
  const t = await loadSuspensionTarget(characterId);
  if (!t) return notify(p, 'red', TITLE, MSG.notFound);
  const terr = targetError(c, t, false);
  if (terr) return notify(p, 'red', TITLE, terr);
  notify(p, 'green', TITLE, await applySuspension(t, until, reason, actorOf(c), 'fib'));
  await sendList(p, c);
}

export async function liftOfficer(p: IvPlayer, c: Character, characterId: number, rawReason: string): Promise<void> {
  const err = suspendRightError(c, isAllowedSelfSuspension(c, characterId));
  if (err) return notify(p, 'red', TITLE, err);
  const reason = cleanReason(rawReason, false);
  if (reason === null) return notify(p, 'red', TITLE, MSG.reason);
  const t = await loadSuspensionTarget(characterId);
  if (!t) return notify(p, 'red', TITLE, MSG.notFound);
  const terr = targetError(c, t, true);
  if (terr) return notify(p, 'red', TITLE, terr);
  if (!isSuspended(t)) {
    notify(p, 'red', TITLE, MSG.notSuspended);
    return sendList(p, c);
  }
  await liftSuspension(t, reason, actorOf(c), 'fib');
  notify(p, 'green', TITLE, `Suspendierung von ${t.name} wurde aufgehoben.`);
  await sendList(p, c);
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
  onClient('laptop_fib_suspension_search', [arg.optional(arg.str(64), '')] as const, withChar(searchSuspendable));
  onClient('laptop_fib_suspension_set', [ID, reason, arg.int()] as const, withChar(suspendOfficer));
  onClient('laptop_fib_suspension_lift', [ID, reason] as const, withChar(liftOfficer));
}
