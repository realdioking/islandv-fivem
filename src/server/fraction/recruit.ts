/**
 * Rekrutenrang und Fraktionssperre nach Kündigung (Betreiberwunsch 12.12.2026, für alle Fraktionen).
 *
 * Neue Mitglieder werden mit Rang 0 („Rekrut“) eingestellt. Kündigung als Rekrut ist nur im öffentlichen Dienst
 * (SAMD, SAPD, FIB, DMV, DOJ, Army) sperrfrei; bei Gangs/Badfraks gilt die Staffel auch für Rang 0
 * (Betreiber 12.12.2026). Die Sperre richtet sich nach der Zeit seit der Einstellung:
 * - unter 3 Tagen → 7 Tage Sperre
 * - ab Tag 3 bis einschließlich Tag 7 → 3 Tage Sperre
 * - nach 7 Tagen → keine Sperre
 *
 * Vorher stand die Bestandsregel (≤ 7 Tage → 7, ≤ 14 Tage → 3; Einstellung mit Rang 1) dreifach im Code
 * (laptop/lspd.ts, laptop/staff.ts, laptop/state-app.ts); das Darknet sperrte pauschal 7 Tage.
 */
import { isBadFraction, PUBLIC_SERVICE_FRACTIONS } from '../../shared/fractions';
import { defineSetting } from '../core/server-settings';

export const RECRUIT_RANK = 0;
export const RECRUIT_RANK_NAME = 'Rekrut';

const DAY = 86_400_000;

/** Rang beim Annehmen einer Fraktionseinladung */
export const startRank = (_fractionId: number): number => RECRUIT_RANK;

/*
 * Mindest-Visum (Charakter-Level `level`) je Rang – Betreiberentscheidung 13.12.2026:
 * - Einladung als Rekrut (Rang 0) in JEDE Fraktion ab Visum 3,
 * - voller Beitritt (Rang ≥ 1): Staatsfraktionen (IDs 1–10) ab Visum 4, Bad-Fraktionen (Gangs/Darknet, ID ≥ 11) ab Visum 5.
 * Vorher: Einladung Staat ab Level 4 (staff.ts/lspd.ts), Darknet und Staats-Apps aus state-app.ts ab Level 7;
 * Rangänderungen prüften das Level gar nicht. Business-/Unternehmensmitgliedschaft ist keine Fraktion – keine Prüfung.
 * Die Werte sind im Einstellungs-Panel (/settings, Kategorie „Fraktionen“) änderbar; Rang ≥ 1 verlangt nie weniger
 * als die Einladung.
 */
const CATEGORY = 'Fraktionen';
export const FRACTION_LEVEL_SETTINGS = {
  invite: defineSetting({ key: 'fraction.recruitMinLevel', label: 'Einladung als Rekrut (Rang 0) ab Visum', category: CATEGORY, type: 'int', default: 3, min: 1, max: 100, hint: 'gilt für alle Fraktionen' }),
  state: defineSetting({ key: 'fraction.stateMinLevel', label: 'Staatsfraktion: Rang 1 und höher ab Visum', category: CATEGORY, type: 'int', default: 4, min: 1, max: 100, hint: 'Fraktions-IDs 1–10' }),
  bad: defineSetting({ key: 'fraction.badMinLevel', label: 'Bad-Fraktion: Rang 1 und höher ab Visum', category: CATEGORY, type: 'int', default: 5, min: 1, max: 100, hint: 'Gangs/Darknet, Fraktions-ID ab 11' }),
};
/**
 * Rang-0-Lohn (Betreiberentscheidung 13.12.2026): „minimal weniger als Rang 1“ – Lohn von Rang 1 × Faktor,
 * kaufmännisch gerundet (fraction_payday kennt nur die Ränge 1–12).
 */
export const RECRUIT_PAY_FACTOR = defineSetting({
  key: 'fraction.recruitPayFactor',
  label: 'Rekruten-Lohn (Anteil am Lohn von Rang 1)',
  category: CATEGORY,
  type: 'number',
  default: 0.9,
  min: 0,
  max: 1,
  hint: '0,9 = 90 % des Rang-1-Lohns, kaufmännisch gerundet',
});

/** Mindest-Visum, um in Fraktion `fractionId` den Rang `rank` zu haben (keine Fraktion → 0, keine Prüfung) */
export function minLevelForRank(fractionId: number, rank: number): number {
  if (fractionId < 1) return 0;
  const invite = FRACTION_LEVEL_SETTINGS.invite.get();
  if (rank <= RECRUIT_RANK) return invite;
  return Math.max(invite, (isBadFraction(fractionId) ? FRACTION_LEVEL_SETTINGS.bad : FRACTION_LEVEL_SETTINGS.state).get());
}

/** Meldung an den Ausführenden, wenn das Visum `level` von `name` für den Rang nicht reicht, sonst null */
export function rankLevelError(fractionId: number, rank: number, level: number, name: string): string | null {
  const min = minLevelForRank(fractionId, rank);
  if (level >= min) return null;
  if (rank <= RECRUIT_RANK) return `${name} braucht für eine Einladung mindestens Visum ${min} (aktuell Visum ${level}).`;
  const art = isBadFraction(fractionId) ? 'Bad-Fraktionen' : 'Staatsfraktionen';
  return `${name} braucht für Rang ${rank} in ${art} mindestens Visum ${min} (aktuell Visum ${level}).`;
}

/** Prüfung beim Einladen (Einstellungsrang `startRank`, derzeit Rekrut): Meldung an den Einladenden oder null */
export const inviteLevelError = (fractionId: number, level: number, name: string): string | null => rankLevelError(fractionId, startRank(fractionId), level, name);

/**
 * Fraktionssperre nach einer Kündigung (13.12.2026 live änderbar, Standard wie bisher): Mitgliedschaft unter 3 Tagen →
 * 7 Tage Sperre, bis 7 Tage → 3 Tage Sperre, danach keine.
 */
const KICK_LOCK = {
  newUntil: defineSetting({ key: 'fraction.kickLockNewUntilDays', label: 'Kündigungssperre: „neues Mitglied“ bis Mitgliedschaft (Tage)', category: CATEGORY, type: 'int', default: 3, min: 0, max: 365 }),
  newDays: defineSetting({ key: 'fraction.kickLockNewDays', label: 'Kündigungssperre für neue Mitglieder (Tage)', category: CATEGORY, type: 'int', default: 7, min: 0, max: 365 }),
  until: defineSetting({ key: 'fraction.kickLockUntilDays', label: 'Kündigungssperre: gilt bis Mitgliedschaft (Tage)', category: CATEGORY, type: 'int', default: 7, min: 0, max: 365 }),
  days: defineSetting({ key: 'fraction.kickLockDays', label: 'Kündigungssperre danach (Tage)', category: CATEGORY, type: 'int', default: 3, min: 0, max: 365 }),
};
/** Ende der Fraktionssperre nach einer Kündigung oder null (keine Sperre) */
export function kickSperre(fractionId: number, rank: number, frakInvite: Date | null, now: Date | number = Date.now()): Date | null {
  const t = typeof now === 'number' ? now : now.getTime();
  if (!frakInvite) return null;
  if (rank <= RECRUIT_RANK && PUBLIC_SERVICE_FRACTIONS.includes(fractionId)) return null; // Rekrut im Staatsdienst
  const days = (t - frakInvite.getTime()) / DAY;
  if (days < KICK_LOCK.newUntil.get()) return new Date(t + KICK_LOCK.newDays.get() * DAY);
  if (days <= KICK_LOCK.until.get()) return new Date(t + KICK_LOCK.days.get() * DAY);
  return null;
}
