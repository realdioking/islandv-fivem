import { characterOf, characters, type Character } from '../character/character';
import { onClient } from '../core/events';
import type { IvPlayer } from '../core/player';
import { world } from '../core/world';
import { clearanceView } from '../fraction/army-patrol';
import { leitstelleNumberText } from '../fraction/core';
import { isLeader } from '../fraction/member-rights';
import { Fraction } from '../../shared/fractions';
import { STREIFEN_APP_FRACTIONS, STREIFEN_APP_LABEL, inStreifenService } from './streifen';

/**
 * STREIFENOVERVIEW (Betreiberwunsch 16.12.2026): Reiter „Übersicht“ in der Streifen-App mit
 * - Streifendienstfreigabe (Army-Streife, fraction/army-patrol.ts: aktiv, durch wen/welche DEFCON-Stufe, seit wann),
 * - DEFCON-Stufe (world.defconLevel),
 * - je Behörde: Leitstelle aktiv/inaktiv (mit Nummer) und Mitglieder online (davon im Dienst).
 *
 * Sichtbarkeit (Betreiber): „alle sehen alle bis auf FIB und Special Units – nur Special Duty und Leader sehen auch FIB
 * und Special Units“. Leader = Fraktionsleitung (member-rights.ts isLeader, Rang ≥ 10). Zusätzlich sieht jeder die eigene
 * Fraktion (ein FIB-Mitglied seine eigene Zeile) – sonst würde der Betrachter seine eigene Behörde nicht finden.
 * Zugriff nur im Streifendienst (inStreifenService, wie die App selbst). Die Liste berechnet ausschließlich der Server.
 *
 * Zählweise: Fraktionen = online Charaktere mit dieser Fraktion (davon im Dienst); Special Units = online Unit-Mitglieder
 * (gtf) (davon im Special Duty). Leitstelle einer Fraktion = jemand dieser Fraktion hält die Leitstelle außerhalb des
 * Special Duty; Leitstelle Special Units = jemand im Special Duty hält sie (wie fraction/leitstelle.ts toggleLeitstelle).
 */

/** Kennung der Zeile „Special Units“ (wie die Leitstelle 999 und die Streifen-Ansicht 99) */
export const OVERVIEW_SPECIAL = 99;
/** Reihenfolge der Zeilen: Behörden der Streifen-App, dann Special Units */
export const OVERVIEW_ROWS: readonly number[] = [...STREIFEN_APP_FRACTIONS, OVERVIEW_SPECIAL];
/** Nur für Special Duty und Leitung sichtbar */
export const OVERVIEW_RESTRICTED: readonly number[] = [Fraction.FIB, OVERVIEW_SPECIAL];

type Viewer = Pick<Character, 'fractionId' | 'fracRank' | 'specialduty'>;
type Counted = Pick<Character, 'fractionId' | 'duty' | 'specialduty' | 'gtf' | 'isLeitstelle'>;

/** Darf der Betrachter FIB und Special Units sehen? */
export const seesRestricted = (c: Viewer): boolean => c.specialduty || isLeader(c);

/** Sichtbare Zeilen für den Betrachter */
export function overviewRowsFor(c: Viewer): number[] {
  return OVERVIEW_ROWS.filter((id) => !OVERVIEW_RESTRICTED.includes(id) || seesRestricted(c) || id === c.fractionId);
}

export interface OverviewRow {
  id: number;
  label: string;
  /** Mitglieder online (Special Units: Unit-Mitglieder) */
  online: number;
  /** davon im Dienst (Special Units: im Special Duty) */
  duty: number;
  leitstelle: boolean;
  number: string;
}
export interface OverviewData {
  defcon: number;
  clearance: { active: boolean; by: string; since: string };
  rows: OverviewRow[];
}

/** Zeile zählen (reine Funktion über die übergebenen Charaktere) */
export function overviewRow(id: number, list: readonly Counted[]): OverviewRow {
  let online = 0;
  let duty = 0;
  let leitstelle = false;
  for (const o of list) {
    if (id === OVERVIEW_SPECIAL) {
      if (o.gtf) online++;
      if (o.specialduty && o.duty) duty++;
      if (o.isLeitstelle && o.specialduty) leitstelle = true;
    } else if (o.fractionId === id) {
      online++;
      if (o.duty) duty++;
      if (o.isLeitstelle && !o.specialduty) leitstelle = true;
    }
  }
  return { id, label: id === OVERVIEW_SPECIAL ? 'Special Units' : (STREIFEN_APP_LABEL[id] ?? `Fraktion ${id}`), online, duty, leitstelle, number: leitstelleNumberText(id) };
}

/** Daten der Übersicht für den Betrachter */
export function overviewData(c: Viewer, list: readonly Counted[] = [...characters.values()]): OverviewData {
  const v = clearanceView();
  return {
    defcon: world.defconLevel,
    clearance: { active: v.active, by: v.by, since: v.since },
    rows: overviewRowsFor(c).map((id) => overviewRow(id, list)),
  };
}

/** laptop_streifenapp_overview: Übersicht senden (nur im Streifendienst, sonst leer) */
export function sendStreifenOverview(p: IvPlayer, c: Character | undefined = characterOf(p)): void {
  if (!c || !inStreifenService(c)) return;
  p.triggerEvent('laptop_streifenapp_setOverview', JSON.stringify(overviewData(c)));
}

export function registerStreifenOverview(): void {
  onClient('laptop_streifenapp_overview', [] as const, (p) => sendStreifenOverview(p));
}
