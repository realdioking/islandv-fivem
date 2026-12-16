import { characterOf, characters, type Character } from '../character/character';
import { onClient } from '../core/events';
import type { IvPlayer } from '../core/player';
import { world } from '../core/world';
import { clearanceView, onDefconChanged, onPatrolClearanceChanged, setManualClearance } from '../fraction/army-patrol';
import { canSetDefcon } from '../fraction/defcon';
import { isConnected } from '../core/player';
import { arg } from '../../shared/validation';
import { leitstelleNumberText } from '../fraction/core';
import { memberRight } from '../fraction/member-rights';
import { APP_RIGHTS } from './app-rights';
import { Fraction } from '../../shared/fractions';
import { STREIFEN_APP_FRACTIONS, STREIFEN_APP_LABEL, inStreifenService } from './streifen';

/**
 * STREIFENOVERVIEW (Betreiberwunsch 16.12.2026): Reiter „Übersicht“ in der Streifen-App mit
 * - Streifendienstfreigabe (Army-Streife, fraction/army-patrol.ts: aktiv, durch wen/welche DEFCON-Stufe, seit wann),
 * - DEFCON-Stufe (world.defconLevel),
 * - je Behörde: Leitstelle aktiv/inaktiv (mit Nummer) und Anzahl im Dienst.
 *
 * Sichtbarkeit (Betreiber, Änderung 16.12.2026): Alle sehen alle Behörden mit Leitstellen-Status. Nur die Anzahl im
 * Dienst von FIB und Special Units ist ausgenommen – die sehen nur FIB-Mitglieder und Special-Unit-Mitglieder (gtf oder
 * Special Duty); alle anderen bekommen dort keine Zahl (null, Anzeige „–“). Ergänzung 16.12.2026: jede Leitung sieht
 * die FIB-Zahl, nur die Leitung von SAPD, FIB, GOV und Army die Special-Units-Zahl; Special-Unit-Mitglieder nur im
 * Special Duty (seesDutyCount). Vorher: FIB/Special Units ganz ausgeblendet
 * außer für Special Duty und Leitung; Spalte „Online“ (entfernt, Betreiber: „nur die Anzahl, die im Dienst sind“).
 * Zugriff nur im Streifendienst (inStreifenService, wie die App selbst). Die Liste berechnet ausschließlich der Server.
 *
 * Zählweise: Fraktionen = Charaktere der Fraktion im Dienst; Special Units = Charaktere im Special Duty. Leitstelle einer
 * Fraktion = jemand dieser Fraktion hält die Leitstelle außerhalb des Special Duty; Leitstelle Special Units = jemand im
 * Special Duty hält sie (wie fraction/leitstelle.ts toggleLeitstelle).
 */

/** Kennung der Zeile „Special Units“ (wie die Leitstelle 999 und die Streifen-Ansicht 99) */
export const OVERVIEW_SPECIAL = 99;
/** Reihenfolge der Zeilen: Behörden der Streifen-App, dann Special Units */
export const OVERVIEW_ROWS: readonly number[] = [...STREIFEN_APP_FRACTIONS, OVERVIEW_SPECIAL];
/** Anzahl im Dienst nur für FIB- und Special-Unit-Mitglieder sichtbar */
export const OVERVIEW_RESTRICTED: readonly number[] = [Fraction.FIB, OVERVIEW_SPECIAL];

type Viewer = Pick<Character, 'characterId' | 'fractionId' | 'fracRank' | 'specialduty' | 'gtf'> & Partial<Pick<Character, 'suspend'>>;

/** Leitungen, die zusätzlich die Dienstzahl der Special Units sehen (Betreiber 16.12.2026: PD, FIB, GOV, Army) */
export const OVERVIEW_SPECIAL_LEADERS: readonly number[] = [Fraction.SAPD, Fraction.FIB, Fraction.DOJ, Fraction.ARMY];
type Counted = Pick<Character, 'fractionId' | 'duty' | 'specialduty' | 'isLeitstelle'>;

/**
 * Darf der Betrachter die Dienstzahl dieser Zeile sehen? (Betreiber 16.12.2026)
 * - FIB: FIB-Mitglieder, Spieler im Special Duty (Unit-Mitgliedschaft allein reicht nicht) und jede Leitung (Rang ≥ 10)
 * - Special Units: Spieler im Special Duty, FIB-Mitglieder und die Leitung von SAPD, FIB, GOV und Army
 * - alle anderen Behörden: jeder
 */
export function seesDutyCount(c: Viewer, row: number): boolean {
  if (!OVERVIEW_RESTRICTED.includes(row)) return true;
  if (c.fractionId === Fraction.FIB || c.specialduty) return true;
  if (!memberRight(c, APP_RIGHTS.overviewHiddenCounts)) return false; // FRAKRECHTE 16.12.2026: Vorgabe Leitung (Rang 10)
  return row === Fraction.FIB || OVERVIEW_SPECIAL_LEADERS.includes(c.fractionId);
}

export interface OverviewRow {
  id: number;
  label: string;
  /** im Dienst (Special Units: im Special Duty); null = für den Betrachter ausgeblendet */
  duty: number | null;
  leitstelle: boolean;
  number: string;
}
export interface OverviewData {
  defcon: number;
  /** STREIFENDEFCON 16.12.2026: Betrachter darf die DEFCON-Stufe ausrufen (fraction/defcon.ts, SAPD/FIB/GOV/Army ab Rang 10) */
  canSetDefcon: boolean;
  clearance: {
    active: boolean;
    by: string;
    since: string;
    /** Betrachter darf manuell erteilen/entziehen (army-patrol.ts: SAPD/FIB ab armyPatrol.manualMinRank) */
    canManage: boolean;
    /** Entzug gesperrt, weil DEFCON 1–3 die Freigabe hält */
    locked: boolean;
    minRank: number;
  };
  rows: OverviewRow[];
}

/** Zeile zählen (reine Funktion über die übergebenen Charaktere) */
export function overviewRow(id: number, list: readonly Counted[], showCount = true): OverviewRow {
  let duty = 0;
  let leitstelle = false;
  for (const o of list) {
    if (id === OVERVIEW_SPECIAL) {
      if (o.specialduty && o.duty) duty++;
      if (o.isLeitstelle && o.specialduty) leitstelle = true;
    } else if (o.fractionId === id) {
      if (o.duty && !o.specialduty) duty++;
      if (o.isLeitstelle && !o.specialduty) leitstelle = true;
    }
  }
  return { id, label: id === OVERVIEW_SPECIAL ? 'Special Units' : (STREIFEN_APP_LABEL[id] ?? `Fraktion ${id}`), duty: showCount ? duty : null, leitstelle, number: leitstelleNumberText(id) };
}

/** Daten der Übersicht für den Betrachter */
export function overviewData(c: Viewer, list: readonly Counted[] = [...characters.values()]): OverviewData {
  const v = clearanceView(c);
  return {
    defcon: world.defconLevel,
    canSetDefcon: canSetDefcon({ characterId: c.characterId, fractionId: c.fractionId, fracRank: c.fracRank, suspend: c.suspend ?? null }),
    clearance: { active: v.active, by: v.by, since: v.since, canManage: v.canManage, locked: v.locked, minRank: v.minRank },
    rows: OVERVIEW_ROWS.map((id) => overviewRow(id, list, seesDutyCount(c, id))),
  };
}

/** laptop_streifenapp_overview: Übersicht senden (nur im Streifendienst, sonst leer) */
export function sendStreifenOverview(p: IvPlayer, c: Character | undefined = characterOf(p)): void {
  if (!c || !inStreifenService(c)) return;
  p.triggerEvent('laptop_streifenapp_setOverview', JSON.stringify(overviewData(c)));
}

/**
 * STREIFENDEFCON 16.12.2026: nach jeder Änderung von DEFCON oder Freigabe (Streifen-App, /defcon, Uhrzeit-Automatik)
 * bekommen alle im Streifendienst die neue Übersicht (die App übernimmt sie nur, wenn sie offen ist). Beide Änderungen
 * kommen bei einer DEFCON-Ausrufung zusammen – daher gebündelt in einem Durchlauf.
 */
let pushPending = false;
export function pushStreifenOverviewToAll(): void {
  for (const o of characters.values()) if (o.loaded && isConnected(o.player) && inStreifenService(o)) sendStreifenOverview(o.player, o);
}
function schedulePush(): void {
  if (pushPending) return;
  pushPending = true;
  setTimeout(() => {
    pushPending = false;
    pushStreifenOverviewToAll();
  }, 0);
}

export function registerStreifenOverview(): void {
  onClient('laptop_streifenapp_overview', [] as const, (p) => sendStreifenOverview(p));
  // STREIFENDEFCON 16.12.2026: Army-Streifendienst manuell erteilen (true) / entziehen (false) – vorher in LSPD/FIB-App.
  // Prüfung in army-patrol.ts (SAPD/FIB ab armyPatrol.manualMinRank, im Dienst, nicht suspendiert, DEFCON-Vorrang).
  onClient(
    'laptop_streifenapp_clearance',
    [arg.bool()] as const,
    (p, on) => {
      const c = characterOf(p);
      if (!c || !inStreifenService(c)) return;
      setManualClearance(c, on);
      sendStreifenOverview(p, c);
    },
    { cost: 5 }, // schreibt in die Datenbank und meldet an alle Army im Dienst – kein Dauerumschalten
  );
  onDefconChanged(() => schedulePush());
  onPatrolClearanceChanged(() => schedulePush());
}
