import { RECRUIT_RANK, RECRUIT_RANK_NAME } from './recruit';

/**
 * RANKNAMES 15.12.2026: Rangbezeichnungen ohne weitere Abhängigkeiten (von interaction/documents.ts genutzt, daher ohne
 * Import von Fraktion/DB). Eingebaute Bezeichnungen (PersonalID.getRank, bisher documents.ts) plus eigene Bezeichnungen aus
 * `fraction_rank_name` (fraction/rank-names.ts, /settings → Rangbezeichnungen). Eigene gehen vor.
 */
export const MIN_RANK = 0;
export const MAX_RANK_NUMBER = 12;
export const RANK_NAME_MAX = 40;

export const DEFAULT_RANKS: Readonly<Record<number, readonly string[]>> = {
  1: ['Aide', 'Ambulance EMT', 'Field Paramedic', 'Registered Nurse', 'Charge Nurse', 'Medical Supervisor', 'Assistant Chief Physician', 'Chief Physician', 'Hospital Administrator', 'Deputy Medical Director', 'Medical Director', 'Surgeon General'],
  2: ['Cadet', 'Probationary Officer', 'Officer', 'Senior Officer', 'Corporal', 'Senior Corporal', 'Sergeant', 'Lieutenant', 'Captain', 'Chief of Department', 'Deputy Chief', 'Chief of Police'],
  3: ['Agent in Training', 'Junior Agent', 'Agent', 'Special Agent', 'Senior Agent', 'Senior Special Agent', 'Agent in Charge', 'Deputy Executive Agent', 'Executive Agent', 'Bureau Director', 'Deputy Director', 'Acting Director'],
  4: ['Driving Trainee', 'Licensing Agent', 'Driving Instructor', 'Examiner Assistant', 'Driving Examiner', 'Senior Examiner', 'Supervisor of Training', 'Regional Coordinator', 'Deputy Director of Licensing', 'Director of Licensing', 'Deputy Inspector General', 'Chief Inspector'],
  6: ['Legal Clerk', 'Paralegal', 'Junior Attorney', 'Attorney', 'Senior Counsel', 'Supervising Attorney', 'Assistant Chief Prosecutor', 'Chief Prosecutor', 'Deputy Attorney General', 'Attorney General', 'Chief Justice', 'Solicitor General'],
  7: ['Private Firstclass', 'Private', 'Coporal', 'Senior Coporal', 'Sergeant', 'Master Sergeant', 'Lieutenant', 'Captain', 'Major', 'Major General', 'Lieutenant General', 'General'],
};

const overrides = new Map<number, Map<number, string>>();

/** Eingebaute Bezeichnung (ohne eigene) */
export function defaultRankName(fractionId: number, rank: number): string {
  if (rank === RECRUIT_RANK && fractionId > 0) return RECRUIT_RANK_NAME; // Rekrutenrang (12.12.2026)
  return DEFAULT_RANKS[fractionId]?.[rank - 1] ?? '';
}

/** PersonalID.getRank – eigene Bezeichnung, sonst eingebaute, sonst leer */
export function rankName(fractionId: number, rank: number): string {
  return overrides.get(fractionId)?.get(rank) ?? defaultRankName(fractionId, rank);
}

/** „Rang 5 · Sergeant“ bzw. „Rang 5“ ohne Bezeichnung */
export function rankLabel(fractionId: number, rank: number): string {
  const n = rankName(fractionId, rank);
  return n ? `Rang ${rank} · ${n}` : `Rang ${rank}`;
}

export function customRankNames(fractionId: number): ReadonlyMap<number, string> {
  return overrides.get(fractionId) ?? new Map();
}

/** Eigene Bezeichnungen einer Fraktion ersetzen (leere Map = alle entfernt) */
export function setCustomRankNames(fractionId: number, names: ReadonlyMap<number, string>): void {
  if (names.size === 0) overrides.delete(fractionId);
  else overrides.set(fractionId, new Map(names));
}

export function clearCustomRankNames(): void {
  overrides.clear();
}
