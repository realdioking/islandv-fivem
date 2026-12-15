import type { Character } from '../character/character';
import { formatGermanDate } from '../../shared/datetime';
import { RECRUIT_RANK, RECRUIT_RANK_NAME } from '../fraction/recruit';
import { CODENAME_FIELD_BY_FRACTION } from '../fraction/service-identity';
import { cachedLawyerLicense, lawyerExpiry } from '../justice/lawyer-registry';

/**
 * Ausweise (Objects/PersonalID.cs, Objects/License.cs): JSON für die HUD-Fenster PersonalID, DutyID und Licenses.
 * Im Zivildienst (Undercover) zeigen Ausweis und Lizenzen einmal pro Eintritt erzeugte Tarndaten.
 */
export interface CivildutyFake {
  birthDate: string;
  enterDate: string;
  house: number;
  taxId: number;
  level: number;
  car: boolean;
  truck: boolean;
  bike: boolean;
  boat: boolean;
  planeA: boolean;
  planeB: boolean;
  firstAid: boolean;
  transport: boolean;
  weapon: boolean;
  /** Jagdschein (V052, 13.12.2026) */
  hunting: boolean;
}

const fakes = new WeakMap<Character, CivildutyFake>();
/** Beim Eintritt in den Zivildienst neu würfeln (FRA-05 ruft das auf) */
export function resetCivildutyFake(c: Character): void {
  fakes.delete(c);
}

const pad = (n: number) => String(n).padStart(2, '0');
const daysIn = (y: number, m: number) => new Date(y, m, 0).getDate();
/** Random.Next(min, max): max exklusiv; Next(a, a) liefert a */
const next = (rand: () => number, min: number, max: number) => (max <= min ? min : min + Math.floor(rand() * (max - min)));

/** PersonalID.GenerateCivildutyFakeData */
export function civildutyFake(c: Character, rand: () => number = Math.random): CivildutyFake {
  let f = fakes.get(c);
  if (f) return f;
  const yb = next(rand, 1970, 2001);
  const mb = next(rand, 1, 13);
  const db = next(rand, 1, daysIn(yb, mb) + 1);
  const ye = next(rand, 2026, 2026);
  const me = next(rand, 1, 13);
  const de = next(rand, 1, daysIn(ye, me) + 1);
  f = {
    birthDate: `${pad(db)}.${pad(mb)}.${yb}`,
    enterDate: `${pad(de)}.${pad(me)}.${ye}`,
    house: next(rand, 0, 10) < 3 ? 0 : next(rand, 1, 1000),
    taxId: next(rand, 10, 2000),
    level: next(rand, 1, 100),
    car: next(rand, 0, 2) === 0,
    truck: next(rand, 0, 2) === 0,
    bike: next(rand, 0, 2) === 0,
    boat: next(rand, 0, 2) === 0,
    planeA: next(rand, 0, 2) === 0,
    planeB: next(rand, 0, 2) === 0,
    firstAid: next(rand, 0, 2) === 0,
    transport: next(rand, 0, 2) === 0,
    weapon: next(rand, 0, 2) === 0,
    hunting: next(rand, 0, 2) === 0,
  };
  fakes.set(c, f);
  return f;
}

const hasCoverName = (c: Character) => c.civildutyActive && !!c.civildutyFirstName && !!c.civildutyLastName;

/** PersonalID.getInformation */
export function personalIdJson(c: Character): string {
  const name = hasCoverName(c) ? `${c.civildutyFirstName} ${c.civildutyLastName}` : `${c.firstname} ${c.lastname}`;
  let v = { id: c.characterId, level: c.level, house: c.ownHouse !== -1 ? c.ownHouse : 0, enterDate: c.createdDate, birthDate: c.birthDate };
  if (c.civildutyActive) {
    const f = civildutyFake(c);
    v = { id: f.taxId, level: f.level, house: f.house, enterDate: f.enterDate, birthDate: f.birthDate };
  }
  // 15.12.2026: Einreisedatum kam als DB-Datum (2026-12-15) – beide Daten deutsch TT.MM.JJJJ
  return JSON.stringify({ id: v.id, name, birthDate: formatGermanDate(v.birthDate), enterDate: formatGermanDate(v.enterDate), house: v.house, level: v.level });
}

const RANKS: Record<number, string[]> = {
  1: ['Aide', 'Ambulance EMT', 'Field Paramedic', 'Registered Nurse', 'Charge Nurse', 'Medical Supervisor', 'Assistant Chief Physician', 'Chief Physician', 'Hospital Administrator', 'Deputy Medical Director', 'Medical Director', 'Surgeon General'],
  2: ['Cadet', 'Probationary Officer', 'Officer', 'Senior Officer', 'Corporal', 'Senior Corporal', 'Sergeant', 'Lieutenant', 'Captain', 'Chief of Department', 'Deputy Chief', 'Chief of Police'],
  3: ['Agent in Training', 'Junior Agent', 'Agent', 'Special Agent', 'Senior Agent', 'Senior Special Agent', 'Agent in Charge', 'Deputy Executive Agent', 'Executive Agent', 'Bureau Director', 'Deputy Director', 'Acting Director'],
  4: ['Driving Trainee', 'Licensing Agent', 'Driving Instructor', 'Examiner Assistant', 'Driving Examiner', 'Senior Examiner', 'Supervisor of Training', 'Regional Coordinator', 'Deputy Director of Licensing', 'Director of Licensing', 'Deputy Inspector General', 'Chief Inspector'],
  6: ['Legal Clerk', 'Paralegal', 'Junior Attorney', 'Attorney', 'Senior Counsel', 'Supervising Attorney', 'Assistant Chief Prosecutor', 'Chief Prosecutor', 'Deputy Attorney General', 'Attorney General', 'Chief Justice', 'Solicitor General'],
  7: ['Private Firstclass', 'Private', 'Coporal', 'Senior Coporal', 'Sergeant', 'Master Sergeant', 'Lieutenant', 'Captain', 'Major', 'Major General', 'Lieutenant General', 'General'],
};
/** PersonalID.getRank */
export function rankName(fractionId: number, rank: number): string {
  if (rank === RECRUIT_RANK && fractionId > 0) return RECRUIT_RANK_NAME; // Rekrutenrang (12.12.2026)
  return RANKS[fractionId]?.[rank - 1] ?? '';
}

/** PersonalID.getSecurityRank (ab Rang 10) */
export function clearance(fractionId: number, rank: number): string {
  if (rank < 10) return '';
  const table: Record<number, string[]> = { 3: ['C', 'B', 'A'], 6: ['C', 'B', 'A'], 1: ['E', 'D', 'C'], 4: ['E', 'D', 'C'], 2: ['D', 'C', 'B'], 7: ['D', 'C', 'B'] };
  const l = table[fractionId]?.[rank - 10];
  return l ? `Sicherheitsfreigabe ${l}` : '';
}

const DUTY_NAMES: Record<number, string> = { 1: 'San Andreas Medical Department', 2: 'San Andreas Police Department', 3: 'Federal Investigation Bureau', 4: 'Department of Motor Vehicles', 6: 'Department of Justice', 7: 'United States Army' };
const SPECIAL_NAMES: Record<number, string> = { 2: 'Special Weapons And Tactics', 3: 'Hostage Rescue Team', 6: 'Secret Service', 7: 'Special Forces' };

/** PersonalID.getDutyInformation(Player) – im Zivildienst leer (kein Dienstausweis) */
export function dutyIdJson(c: Character): string {
  if (c.civildutyActive) return '';
  let id: string;
  let name: string;
  let rank: string;
  if (c.specialduty) {
    name = SPECIAL_NAMES[c.fractionId] ?? 'Special Unit';
    const field = CODENAME_FIELD_BY_FRACTION[c.fractionId]; // 13.12.2026: gemeinsame Zuordnung (fraction/service-identity.ts)
    id = field ? c[field] : String(c.characterId);
    if (c.swatchief) rank = 'Chief of SWAT';
    else if (c.hrtchief) rank = 'HRT Unit Chief';
    else if (c.secrservchief) rank = 'Secret Service Director';
    else if (c.sfchief) rank = 'Special Forces Commander';
    else rank = 'Unknown';
  } else {
    name = DUTY_NAMES[c.fractionId] ?? 'Unknown';
    id = c.dienstnummer;
    rank = rankName(c.fractionId, c.fracRank);
  }
  return JSON.stringify({ name, id, rank, clearance: clearance(c.fractionId, c.fracRank) });
}

/** License.getInformation */
export function licensesJson(c: Character): string {
  let name: string;
  if (hasCoverName(c)) name = `${c.civildutyFirstName} ${c.civildutyLastName}`;
  else if (c.civildutyActive) name = 'Unbekannt';
  else if (c.fractionId >= 1 && c.fractionId <= 10 && c.duty) name = 'Unbekannt';
  else name = `${c.firstname} ${c.lastname}`;
  let l = { car: c.car, truck: c.truck, bike: c.bike, boat: c.boat, planeA: c.planeA, planeB: c.planeB, weapon: c.weapon, firstAid: c.firstAid, transport: c.transport, hunting: c.hunting };
  if (c.civildutyActive) {
    const f = civildutyFake(c);
    l = { car: f.car, truck: f.truck, bike: f.bike, boat: f.boat, planeA: f.planeA, planeB: f.planeB, weapon: f.weapon, firstAid: f.firstAid, transport: f.transport, hunting: f.hunting };
  }
  // 14.12.2026 Anwaltszulassung (Betreiberwunsch): gültig mit Datum (lawyerUntil, null = unbefristet) oder nicht vorhanden.
  // Im Zivildienst (Tarndaten) keine echte Zulassung zeigen; im Staatsdienst wie die übrigen Lizenzen echt (Name „Unbekannt“).
  const lic = c.civildutyActive ? null : cachedLawyerLicense(c.characterId);
  const lawyer = { lawyer: !!lic, lawyerUntil: lic ? lawyerExpiry(lic) : null };
  return JSON.stringify({ name, ...l, ...lawyer });
}
