import { allowSelfTarget } from '../core/self-target';
import { characterOf, characters, type Character } from '../character/character';
import { db, type Queryable, type Row } from '../core/db';
import { createLogger } from '../core/logger';
import { defineSetting } from '../core/server-settings';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { rankName } from '../interaction/documents';
import { addCrime } from '../records';
import { formatGermanDateTime, parseDbDate, toDbDateTime } from '../../shared/datetime';
import { archiveCrimes, loadArchive, type ArchivedCrime } from './akte-archive';
import { createCrimeRemovedEmail, createFineEmail as fineEmail } from './email';
import { Fraction } from '../../shared/fractions';
import { hasMemberRight } from '../fraction/member-rights';
import { fractionCodename } from '../fraction/service-identity';
import { logService, type ServiceAction } from '../fraction/service-log';
import { cachedLawyerLicense, lawyerValidity } from '../justice/lawyer-registry';

/** LaptopEmailEvent.createFineEmail mit der Argumentreihenfolge des Bestands */
const createFineEmail = (
  characterId: number,
  firstname: string,
  lastname: string,
  gender: boolean,
  fineAmount: number,
  paragraphText: string,
  crimeCategory: number,
  crimeParagraph: number,
  fractionId: number,
) => fineEmail({ characterId, firstname, lastname, gender }, fineAmount, paragraphText, crimeCategory, crimeParagraph, fractionId);

/**
 * PLY-11 Laptop – zentrale Akte (RemoteEvent/Laptop/Apps/LaptopAkteEvent.cs) plus Straftatenkatalog
 * (Load/LoadCrime.cs: Var.paragraph / Var.category).
 *
 * Die Klasse hatte im Bestand KEINE eigenen [RemoteEvent]s: die Fraktions-Apps (LSPD/FIB/DOJ/ARMY) rufen die
 * Funktionen mit ihrem Prefix auf ("lspd", "fib", "GOVERMENT", "army"); der Prefix bestimmt die Antwort-Events
 * `laptop_<prefix>_…` und die erlaubte Fraktion.
 *
 * Unterschiede zum Bestand (mit Grund):
 * - Alle Queries parametrisiert (Bestand: Stringverkettung, Executor-/Codename in SQL → Injection).
 * - Zusätzlich Dienstprüfung (die Apps sind nur im Dienst sichtbar, Laptop.getData; der Server prüfte es nicht).
 * - Akten liegen im Port nur in `character_crime` (kein Speicher-Abbild); online und offline lesen daher dieselbe Tabelle.
 * - Preise aus crime_paragraph werden exakt (double) geführt; der Bestand las sie mit GetInt32 (gerundet).
 * - RemoveLicense setzt keine Sperre mehr (Betreiberwunsch 12.12.2026); Sperren werden ausdrücklich verhängt
 *   (banLicense, Rang ≥ 3) und ab Rang 10 aufgehoben (liftLicenseBan). Alle Lizenzaktionen stehen in log_license_ban.
 * - GiveCrime nimmt die Kategorie des Paragraphen aus der Datenbank, nicht vom Client.
 */
const log = createLogger('laptop-akte');

/* ------------------------------------------------------------------ */
/*  Straftatenkatalog (LoadCrime)                                       */
/* ------------------------------------------------------------------ */

export interface CrimeParagraph {
  paragraph: number;
  paragraphText: string;
  category: number;
  categoryText: string;
  price: number;
  /** Hafteinheiten (jailtime) */
  time: number;
}
export interface CrimeCategory {
  category: number;
  text: string;
}

let paragraphs: CrimeParagraph[] = [];
let categories: CrimeCategory[] = [];

/** LoadCrime.startParagraph + startCategory (Var.paragraph / Var.category) */
export async function loadParagraphs(q: Queryable): Promise<void> {
  const pr = await q.query(
    'SELECT `crime_paragraph`.`paragraph_id`, `crime_paragraph`.`paragraph_text`, `crime_paragraph`.`category_id`, `crime_category`.`category`, `crime_paragraph`.`price`, `crime_paragraph`.`jailtime` FROM `crime_paragraph` INNER JOIN `crime_category` ON `crime_category`.`id` = `crime_paragraph`.`category_id` ORDER BY `crime_paragraph`.`category_id`, `crime_paragraph`.`paragraph_id`',
  );
  paragraphs = pr.map((r) => ({
    paragraph: Number(r.paragraph_id),
    paragraphText: String(r.paragraph_text ?? ''),
    category: Number(r.category_id),
    categoryText: String(r.category ?? ''),
    price: Number(r.price ?? 0),
    time: Number(r.jailtime ?? 0),
  }));
  const cr = await q.query('SELECT `id`, `category` FROM `crime_category` ORDER BY `id`');
  categories = cr.map((r) => ({ category: Number(r.id), text: String(r.category ?? '') }));
  log.info(`${paragraphs.length} Paragraphen, ${categories.length} Kategorien geladen`);
}

export const crimeParagraphs = (): readonly CrimeParagraph[] => paragraphs;
export const crimeCategories = (): readonly CrimeCategory[] => categories;
export const findParagraph = (category: number, paragraph: number) => paragraphs.find((p) => p.category === category && p.paragraph === paragraph);
const categoryById = (id: number) => categories.find((c) => c.category === id);
/** Bestand: Text nur über die Paragraphen-ID (ohne Kategorie) gesucht */
const paragraphTextById = (paragraph: number) => paragraphs.find((p) => p.paragraph === paragraph)?.paragraphText ?? '';

/* ------------------------------------------------------------------ */
/*  Hilfen                                                              */
/* ------------------------------------------------------------------ */

/** Prefix → erlaubte Fraktion (IsAllowedFractionForEvent, case-insensitive) */
export function isAllowedFractionForEvent(fractionId: number | null | undefined, eventPrefix: string): boolean {
  if (!fractionId) return false;
  switch (eventPrefix.toLowerCase()) {
    case 'lspd':
      return fractionId === Fraction.SAPD;
    case 'fib':
      return fractionId === Fraction.FIB;
    case 'goverment':
      return fractionId === Fraction.DOJ;
    case 'army':
      return fractionId === Fraction.ARMY;
    default:
      return false;
  }
}

/** Charakter des Spielers, wenn er die Akte mit diesem Prefix benutzen darf (Fraktion + Dienst). */
function allowedCharacter(p: IvPlayer, eventPrefix: string): Character | undefined {
  const c = characterOf(p);
  if (!c) return undefined;
  if (!isAllowedFractionForEvent(c.fractionId, eventPrefix)) return undefined;
  if (!c.duty) return undefined;
  return c;
}

const onlineByCharacterId = (characterId: number) => [...characters.values()].find((c) => c.characterId === characterId);
const isAuthority = (f: number) => f === 2 || f === 3 || f === 6 || f === 7;

/** Rang + Name bzw. Codename im Spezialdienst */
export function executorName(c: Character): string {
  const plain = `${rankName(c.fractionId, c.fracRank)} ${c.firstname} ${c.lastname}`;
  if (!c.specialduty) return plain;
  const codename = fractionCodename(c); // 13.12.2026: gemeinsame Quelle (fraction/service-identity.ts)
  return codename ? codename : plain;
}

/** Log.logLspdAkten */
export function logLspdAkten(characterId: number, lspdCharacterId: number, category: number, paragraph: number, added: boolean): void {
  db()
    .execute('INSERT INTO `log_lspd_akten` (`characterID`, `category`, `paragraph`, `lspdCharacterID`, `added`) VALUES (?, ?, ?, ?, ?)', [
      characterId,
      category,
      paragraph,
      lspdCharacterId,
      added ? 1 : 0,
    ])
    .catch((e) => log.error('log_lspd_akten fehlgeschlagen', e));
}

/** LIKE-Muster mit maskierten Platzhaltern */
export const likeContains = (s: string) => `%${s.replace(/[\\%_]/g, (m) => '\\' + m)}%`;

const two = (n: number) => String(n).padStart(2, '0');
/** DateTime.ToString("dd.MM.yyyy HH:mm") */
const fmtShort = (d: Date) => `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`;
const activeBan = (d: Date | null, now: Date) => (d && d > now ? fmtShort(d) : null);
const truthy = (v: unknown) => v === true || Number(v) === 1 || v === '1';

/** Lizenz-ID → Spalte, Sperrspalte, Anzeigename (Bestand: id 0–7; 8 = Erste-Hilfe nicht entziehbar) */
const LICENSES = [
  { column: 'car', ban: 'licenseSperreCar', name: 'PKW' },
  { column: 'truck', ban: 'licenseSperreTruck', name: 'LKW' },
  { column: 'bike', ban: 'licenseSperreBike', name: 'Motorrad' },
  { column: 'boat', ban: 'licenseSperreBoat', name: 'Boot' },
  { column: 'planeA', ban: 'licenseSperrePlaneA', name: 'Flugschein A' },
  { column: 'planeB', ban: 'licenseSperrePlaneB', name: 'Flugschein B' },
  { column: 'weapon', ban: 'licenseSperreWeapon', name: 'Waffenschein' },
  { column: 'transport', ban: 'licenseSperreTransport', name: 'Personenbeförderung' },
] as const;
/**
 * 13.12.2026 Jagdschein (V052, economy/hunting.ts): ID 9 – nach dem Erste-Hilfe-Kurs (8), damit alle bisherigen IDs
 * gleich bleiben. Entziehen/Sperren/Aufheben wie die Lizenzen 0–7; ausgestellt wird er von der DMV (laptop/driving.ts).
 */
export const HUNTING_LICENSE_ID = 9;
const HUNTING_LICENSE = { column: 'hunting', ban: 'licenseSperreHunting', name: 'Jagd' } as const;
/**
 * 14.12.2026 Anwaltszulassung (Betreiberwunsch „Anwalt unter Lizenzen“): nur Anzeige mit Gültigkeit, ID 10.
 * Erteilt/entzogen wird sie ausschließlich vom DOJ (justice/lawyers.ts) – licenseById kennt die ID nicht, deshalb
 * lehnen Entziehen/Sperren/Ausstellen im Akte-Laptop sie serverseitig ab (AKTE.vue zeigt dafür keine Knöpfe).
 */
export const LAWYER_LICENSE_ID = 10;
function lawyerLicenseEntry(characterId: number, now: Date): LicenseData {
  const lic = cachedLawyerLicense(characterId, now);
  return { id: LAWYER_LICENSE_ID, name: 'Anwaltszulassung', hasLicense: !!lic, licenseSperre: null, ...(lic ? { validUntil: lawyerValidity(lic, true) } : {}) };
}
type LicenseDef = (typeof LICENSES)[number] | typeof HUNTING_LICENSE;
type LicenseColumn = LicenseDef['column'];
type BanColumn = LicenseDef['ban'];

const LICENSE_TITLES = ['PKW Führerschein', 'LKW Führerschein', 'Motorrad Führerschein', 'Boots Führerschein', 'Flugschein A', 'Flugschein B', 'Waffenschein', 'Personenbeförderung'];

/* ------------------------------------------------------------------ */
/*  JSON-Formen (Eigenschaftsnamen/-reihenfolge wie die C#-Klassen)     */
/* ------------------------------------------------------------------ */

export interface SearchData {
  id: number;
  name: string;
}
export interface CrimeData {
  id: number;
  paragraph_id: number;
  reason_id: number;
  name: string;
  reason: string;
  price: number;
  he: number;
  date: string;
  givenBy: string;
}
export interface LicenseData {
  id: number;
  name: string;
  hasLicense: boolean;
  licenseSperre: string | null;
  /** Phase 3: Behörde kann diese Lizenz im Laptop ausstellen (Knopf „Ausstellen“) */
  issuable?: boolean;
  /** 14.12.2026: Gültigkeit („bis …“ / „unbefristet“) – nur bei vorhandener Anwaltszulassung */
  validUntil?: string;
}
export interface PlayerDetailData {
  id: number;
  crimeTime: number;
  crimePay: number;
  firstname: string;
  lastname: string;
  house: string;
  belong: string;
  note: string;
  fingerprint: string | null;
  crime: CrimeData[] | null;
  license: LicenseData[];
  /** Nur detailActive (je Betrachter): darf entziehen / Sperre verhängen bzw. verlängern (Rang ≥ 3) */
  canBanLicense?: boolean;
  /** Nur detailActive (je Betrachter): darf Sperren aufheben (Rang ≥ 10) */
  canLiftLicenseBan?: boolean;
  /** Nur detailActive: Aktenarchiv des letzten Monats (12.12.2026) */
  archive?: ArchivedCrimeView[];
}

export interface ArchivedCrimeView extends ArchivedCrime {
  name: string;
  reasonText: string;
  price: number;
  he: number;
}

/* ------------------------------------------------------------------ */
/*  Personensuche                                                       */
/* ------------------------------------------------------------------ */

/** LaptopAkteEvent.SearchPlayer → laptop_<prefix>_setSearchActive */
export async function searchPlayer(p: IvPlayer, searchText: string, eventPrefix: string): Promise<void> {
  if (!allowedCharacter(p, eventPrefix)) return;
  const result: SearchData[] = [];
  const raw = searchText ?? '';
  if (raw.trim() === '') {
    p.triggerEvent(`laptop_${eventPrefix}_setSearchActive`, JSON.stringify(result));
    return;
  }
  const searchLower = raw.toLowerCase().trim();
  const words = searchLower.split(' ').filter((w) => w !== '');

  // 1) Online
  for (const c of characters.values()) {
    const fullName = `${c.firstname} ${c.lastname}`;
    const fullLower = fullName.toLowerCase();
    const fn = c.firstname.toLowerCase();
    const ln = c.lastname.toLowerCase();
    let matches: boolean;
    if (words.length === 1) matches = fn.includes(searchLower) || ln.includes(searchLower) || fullLower.includes(searchLower);
    else if (words.length === 2)
      matches = (fn.includes(words[0]) && ln.includes(words[1])) || (fn.includes(words[1]) && ln.includes(words[0])) || fullLower.includes(searchLower);
    else matches = fullLower.includes(searchLower);
    if (matches) result.push({ id: c.characterId, name: fullName });
  }

  // 2) Offline (Bestand: der Suchtext ging untrimmed in das LIKE, die Wörter getrimmt/kleingeschrieben)
  let where: string;
  let params: string[];
  if (words.length === 1) {
    where = "(LOWER(`firstname`) LIKE LOWER(?) OR LOWER(`lastname`) LIKE LOWER(?) OR LOWER(CONCAT(`firstname`, ' ', `lastname`)) LIKE LOWER(?))";
    params = [likeContains(raw), likeContains(raw), likeContains(raw)];
  } else if (words.length === 2) {
    where =
      "((LOWER(`firstname`) LIKE LOWER(?) AND LOWER(`lastname`) LIKE LOWER(?)) OR (LOWER(`firstname`) LIKE LOWER(?) AND LOWER(`lastname`) LIKE LOWER(?)) OR LOWER(CONCAT(`firstname`, ' ', `lastname`)) LIKE LOWER(?))";
    params = [likeContains(words[0]), likeContains(words[1]), likeContains(words[1]), likeContains(words[0]), likeContains(raw)];
  } else {
    where = "LOWER(CONCAT(`firstname`, ' ', `lastname`)) LIKE LOWER(?)";
    params = [likeContains(raw)];
  }
  const rows = await db().query(`SELECT \`id\`, \`firstname\`, \`lastname\` FROM \`characters\` WHERE ${where} ORDER BY \`id\` DESC LIMIT 50`, params);

  // Fingerabdruck (8 Zeichen) – im Bestand vor den Namenstreffern aus der DB eingefügt
  const fp = raw.trim();
  if (fp.length === 8) {
    const fpRows = await db().query(
      'SELECT c.`id`, c.`firstname`, c.`lastname` FROM `characters` c INNER JOIN `character_lspd_information` i ON i.`character_id` = c.`id` WHERE i.`fingerprint` = ? AND (i.`fingerprint_expires_at` IS NULL OR i.`fingerprint_expires_at` > NOW()) LIMIT 20',
      [fp],
    );
    for (const r of fpRows) {
      const id = Number(r.id);
      if (!result.some((x) => x.id === id)) result.push({ id, name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}` });
    }
  }
  for (const r of rows) {
    const id = Number(r.id);
    if (!result.some((x) => x.id === id)) result.push({ id, name: `${String(r.firstname ?? '')} ${String(r.lastname ?? '')}` });
  }
  p.triggerEvent(`laptop_${eventPrefix}_setSearchActive`, JSON.stringify(result));
}

/** LaptopAkteEvent.SearchActive (Alias) */
export const searchActive = searchPlayer;

/* ------------------------------------------------------------------ */
/*  Detailansicht                                                       */
/* ------------------------------------------------------------------ */

interface CrimeRow extends Row {
  category: number;
  paragraph: number;
  givenBy: string | null;
  dateTime: string | null;
}

function buildCrimes(rows: CrimeRow[], indexPerRow: boolean): { crimes: CrimeData[]; time: number; pay: number } {
  const crimes: CrimeData[] = [];
  let time = 0;
  let pay = 0;
  let i = 0;
  for (const r of rows) {
    const para = findParagraph(Number(r.category), Number(r.paragraph));
    const cat = para ? categoryById(para.category) : undefined;
    if (para && cat) {
      pay += para.price;
      time += para.time;
      const d = parseDbDate(r.dateTime);
      crimes.push({
        id: i,
        paragraph_id: para.paragraph,
        reason_id: para.category,
        name: para.paragraphText,
        reason: cat.text,
        price: para.price,
        he: para.time,
        date: d ? formatGermanDateTime(d) : '',
        givenBy: String(r.givenBy ?? ''),
      });
      if (!indexPerRow) i++;
    }
    // Bestand (online): Index zählt jede Akte, auch ohne Katalogtreffer
    if (indexPerRow) i++;
  }
  return { crimes, time, pay };
}

/** Detaildaten bauen (ohne Senden); null = Spieler nicht gefunden */
export async function buildDetail(characterId: number, now = new Date()): Promise<PlayerDetailData | null> {
  const crimeRows = () =>
    db().query<CrimeRow>('SELECT `category`, `paragraph`, `givenBy`, `dateTime` FROM `character_crime` WHERE `character_id` = ? ORDER BY `id`', [characterId]);
  const target = onlineByCharacterId(characterId);
  if (target) {
    const { crimes, time, pay } = buildCrimes(await crimeRows(), true);
    const flags = [target.car, target.truck, target.bike, target.boat, target.planeA, target.planeB, target.weapon, target.transport];
    const license: LicenseData[] = LICENSES.map((l, id) => ({
      id,
      name: LICENSE_TITLES[id],
      hasLicense: flags[id],
      licenseSperre: activeBan(target[l.ban], now),
    }));
    for (const x of license) if (ISSUABLE_LICENSES[x.id]) x.issuable = true;
    license.push({ id: 8, name: 'Erste-Hilfe-Kurs', hasLicense: target.firstAid, licenseSperre: null });
    license.push({ id: HUNTING_LICENSE_ID, name: 'Jagdschein', hasLicense: target.hunting, licenseSperre: activeBan(target.licenseSperreHunting, now) });
    license.push(lawyerLicenseEntry(target.characterId, now));
    return {
      id: target.characterId,
      crimeTime: time,
      crimePay: pay,
      firstname: target.firstname,
      lastname: target.lastname,
      house: target.pdInformation.house,
      belong: target.pdInformation.belong,
      note: target.pdInformation.note,
      fingerprint: target.pdInformation.validFingerprint(now),
      crime: crimes.length > 0 ? crimes : null,
      license,
    };
  }

  const [row] = await db().query(
    'SELECT c.`firstname`, c.`lastname`, c.`car`, c.`truck`, c.`bike`, c.`boat`, c.`planeA`, c.`planeB`, c.`weapon`, c.`transport`, c.`firstAid`, c.`hunting`, c.`licenseSperreCar`, c.`licenseSperreTruck`, c.`licenseSperreBike`, c.`licenseSperreBoat`, c.`licenseSperrePlaneA`, c.`licenseSperrePlaneB`, c.`licenseSperreWeapon`, c.`licenseSperreTransport`, c.`licenseSperreHunting`, info.`house`, info.`belong`, info.`note`, info.`fingerprint`, info.`fingerprint_expires_at` FROM `characters` c LEFT JOIN `character_lspd_information` info ON info.`character_id` = c.`id` WHERE c.`id` = ? LIMIT 1',
    [characterId],
  );
  if (!row) return null;
  const license: LicenseData[] = LICENSES.map((l, id) => ({
    id,
    name: LICENSE_TITLES[id],
    hasLicense: truthy(row[l.column]),
    licenseSperre: activeBan(parseDbDate(row[l.ban]), now),
  }));
  for (const x of license) if (ISSUABLE_LICENSES[x.id]) x.issuable = true;
  license.push({ id: 8, name: 'Erste-Hilfe-Kurs', hasLicense: truthy(row.firstAid), licenseSperre: null });
  license.push({ id: HUNTING_LICENSE_ID, name: 'Jagdschein', hasLicense: truthy(row.hunting), licenseSperre: activeBan(parseDbDate(row.licenseSperreHunting), now) });
  license.push(lawyerLicenseEntry(characterId, now));
  const { crimes, time, pay } = buildCrimes(await crimeRows(), false);
  let fingerprint: string | null = null;
  if (row.fingerprint != null && String(row.fingerprint) !== '') {
    const exp = parseDbDate(row.fingerprint_expires_at);
    if (exp && exp > now) fingerprint = String(row.fingerprint);
  }
  return {
    id: characterId,
    crimeTime: time,
    crimePay: pay,
    firstname: String(row.firstname ?? ''),
    lastname: String(row.lastname ?? ''),
    house: row.house != null ? String(row.house) : '',
    belong: row.belong != null ? String(row.belong) : '',
    note: row.note != null ? String(row.note) : '',
    fingerprint,
    crime: crimes.length > 0 ? crimes : null,
    license,
  };
}

/** LaptopAkteEvent.DetailActive → laptop_<prefix>_setdetailActive */
export async function detailActive(p: IvPlayer, characterId: number, eventPrefix: string): Promise<void> {
  const viewer = allowedCharacter(p, eventPrefix);
  if (!viewer) return;
  const data = await buildDetail(characterId);
  if (!data) {
    notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
    return;
  }
  // Nur Anzeige der Knöpfe – jede Aktion prüft den Rang erneut serverseitig
  data.canBanLicense = viewer.fracRank >= LICENSE_RANK_REMOVE;
  data.canLiftLicenseBan = viewer.fracRank >= LICENSE_RANK_LIFT;
  data.archive = (await loadArchive(characterId)).map((a) => {
    const para = findParagraph(a.category, a.paragraph);
    return { ...a, name: para?.paragraphText ?? `§ ${a.paragraph}`, reasonText: (para && categoryById(para.category)?.text) || '', price: para?.price ?? 0, he: para?.time ?? 0 };
  });
  p.triggerEvent(`laptop_${eventPrefix}_setdetailActive`, JSON.stringify(data));
}

/* ------------------------------------------------------------------ */
/*  Akte anlegen: Kategorien / Paragraphen                              */
/* ------------------------------------------------------------------ */

/** LaptopAkteEvent.CreateCaseActive → laptop_<prefix>_setcreatecaseActive (lspdCatalog) */
export function createCaseActive(p: IvPlayer, accID: number, eventPrefix: string): void {
  if (!allowedCharacter(p, eventPrefix)) return;
  const category = categories.map((c) => ({ text: c.text, category: c.category }));
  p.triggerEvent(`laptop_${eventPrefix}_setcreatecaseActive`, JSON.stringify({ accID, category, paragraph: null }));
}

/** LaptopAkteEvent.RequestParagraph → laptop_<prefix>_setParagraph (lspdParagraph[]) */
export function requestParagraph(p: IvPlayer, category: number, eventPrefix: string): void {
  if (!allowedCharacter(p, eventPrefix)) return;
  const list = paragraphs
    .filter((x) => x.category === category)
    .map((x) => ({ category: x.category, paragraph: x.paragraph, text: x.paragraphText, he: x.time, price: x.price }));
  p.triggerEvent(`laptop_${eventPrefix}_setParagraph`, JSON.stringify(list));
}

/* ------------------------------------------------------------------ */
/*  Akte bearbeiten (Haus / Zugehörigkeit / Notiz)                      */
/* ------------------------------------------------------------------ */

/** Spaltenlängen character_lspd_information (house varchar(64), belong varchar(126), note mediumtext) */
const HOUSE_MAX = 64;
const BELONG_MAX = 126;
const NOTE_MAX = 16_000;

/** LaptopAkteEvent.SaveDetails */
export async function saveDetails(p: IvPlayer, characterId: number, house: string, belong: string, note: string, eventPrefix: string): Promise<void> {
  const c = allowedCharacter(p, eventPrefix);
  if (!c) return;
  house = String(house ?? '').slice(0, HOUSE_MAX);
  belong = String(belong ?? '').slice(0, BELONG_MAX);
  note = String(note ?? '').slice(0, NOTE_MAX);

  const target = onlineByCharacterId(characterId);
  if (target) {
    target.pdInformation.house = house;
    target.pdInformation.belong = belong;
    target.pdInformation.note = note;
    await target.pdInformation.save(db(), target.characterId);
    logService(c, 'akte_edit', `Akte #${characterId}`, `${target.firstname} ${target.lastname}`); // LAPSTAFF 14.12.2026 (ohne Notiztext)
    for (const o of characters.values()) {
      if (o.fractionId !== Fraction.SAPD && o.fractionId !== Fraction.FIB && o.fractionId !== Fraction.DOJ) continue;
      if (o.player !== p) {
        const text = `Die Akte von ${target.firstname} ${target.lastname} wurde von ${c.firstname} ${c.lastname} bearbeitet!`;
        if (o.fractionId === Fraction.SAPD) notify(o.player, 'blue', 'San Andreas Police Department', text);
        else if (o.fractionId === Fraction.FIB) notify(o.player, 'black', 'Federal Investigation Bureau', text);
      } else {
        notify(p, 'green', 'San Andreas Police Department', 'Du hast die Akte bearbeitet!');
      }
    }
    return;
  }

  const [row] = await db().query('SELECT `id`, `firstname`, `lastname` FROM `characters` WHERE `id` = ? LIMIT 1', [characterId]);
  if (!row) {
    notify(p, 'red', 'Fehler', 'Spieler wurde nicht gefunden!');
    return;
  }
  const info = await db().query('SELECT `character_id` FROM `character_lspd_information` WHERE `character_id` = ? LIMIT 1', [characterId]);
  if (info.length > 0) {
    await db().execute('UPDATE `character_lspd_information` SET `house` = ?, `belong` = ?, `note` = ? WHERE `character_id` = ?', [house, belong, note, characterId]);
  } else {
    await db().execute('INSERT INTO `character_lspd_information` (`character_id`, `house`, `belong`, `note`) VALUES (?, ?, ?, ?)', [characterId, house, belong, note]);
  }
  const first = String(row.firstname ?? '');
  const last = String(row.lastname ?? '');
  logService(c, 'akte_edit', `Akte #${characterId}`, `${first} ${last}`); // LAPSTAFF 14.12.2026 (ohne Notiztext)
  for (const o of characters.values()) {
    if (o.fractionId !== Fraction.SAPD && o.fractionId !== Fraction.FIB && o.fractionId !== Fraction.DOJ) continue;
    // Bestand: alles außer LSPD erhält den FIB-Kopf (auch DOJ)
    const name = o.fractionId === Fraction.SAPD ? 'San Andreas Police Department' : 'Federal Investigation Bureau';
    const color = o.fractionId === Fraction.SAPD ? 'blue' : 'black';
    notify(o.player, color, name, `Die Akte von ${first} ${last} wurde von ${c.firstname} ${c.lastname} bearbeitet!`);
  }
}

/* ------------------------------------------------------------------ */
/*  Akte löschen                                                        */
/* ------------------------------------------------------------------ */

const NOTIFY_NAME_CRIME: Record<number, string> = { 2: 'San Andreas Police Department', 3: 'Federal Investigation Bureau', 6: 'Department of Justice', 7: 'United States Army' };
const NOTIFY_COLOR_CRIME: Record<number, string> = { 2: 'lightblue', 3: 'black', 6: 'darkred', 7: 'green' };
const NOTIFY_NAME_LICENSE: Record<number, string> = { 2: 'San Andreas Police Department', 3: 'Federal Investigation Bureu', 6: 'Department of Justice', 7: 'United States Army' };
const NOTIFY_COLOR_LICENSE: Record<number, string> = { 2: 'blue', 3: 'black', 6: 'darkblue', 7: 'green' };

/** LaptopAkteEvent.RemoveCrime(player, characterId, reason_id (=Kategorie), paragraph_id, prefix) */
export async function removeCrime(p: IvPlayer, characterId: number, reasonId: number, paragraphId: number, eventPrefix: string): Promise<void> {
  const executor = allowedCharacter(p, eventPrefix);
  if (!executor) return;
  // Audit 12.12.2026: eigene Akte nicht selbst bereinigen
  if (characterId === executor.characterId && !allowSelfTarget()) {
    notify(p, 'red', 'Fehler', 'Du kannst deine eigene Akte nicht bearbeiten!');
    return;
  }
  const exName = executorName(executor);
  const target = onlineByCharacterId(characterId);

  // Bestand: Rangprüfung "< 0" griff nie. 12.12.2026: Rekruten (Rang 0, seit Einstellung als Rekrut) dürfen nicht
  // löschen; ab Rang 1 unverändert wie im Bestand (Betreiber bestätigt 13.12.2026)
  if (isAuthority(executor.fractionId) && executor.fracRank < 1) {
    notify(p, 'red', 'Fehler', 'Dein Rang reicht nicht aus, um Akten zu löschen!');
    return;
  }

  let first: string;
  let last: string;
  let removed: number;
  if (target) {
    // CharacterHandler.removeCrime: genau ein Eintrag (12.12.2026: vorher ins Aktenarchiv)
    removed = await archiveCrimes(target.characterId, 'Aus der Akte gelöscht', exName, { category: reasonId, paragraph: paragraphId }, true);
    first = target.firstname;
    last = target.lastname;
  } else {
    const [row] = await db().query('SELECT `firstname`, `lastname` FROM `characters` WHERE `id` = ? LIMIT 1', [characterId]);
    if (!row) return;
    first = String(row.firstname ?? '');
    last = String(row.lastname ?? '');
    // Bestand (offline): alle passenden Einträge (12.12.2026: vorher ins Aktenarchiv)
    removed = await archiveCrimes(characterId, 'Aus der Akte gelöscht', exName, { category: reasonId, paragraph: paragraphId });
  }
  // Audit 12.12.2026: nichts gelöscht (Eintrag schon weg) → keine Meldung, keine Mail, kein Log
  if (removed === 0) {
    notify(p, 'red', 'Fehler', 'Dieser Akteneintrag existiert nicht mehr!');
    return;
  }

  logLspdAkten(characterId, executor.characterId, reasonId, paragraphId, false);

  const paragraphText = paragraphTextById(paragraphId);
  logService(executor, 'akte_crime_remove', paragraphText || `§${paragraphId}`, `${first} ${last}`); // LAPSTAFF 14.12.2026: Dienstprotokoll
  for (const o of characters.values()) {
    if (!isAuthority(o.fractionId)) continue;
    notify(o.player, NOTIFY_COLOR_CRIME[o.fractionId], NOTIFY_NAME_CRIME[o.fractionId], `${exName} hat die Akte ${paragraphText} von ${first} ${last} gelöscht!`);
  }

  if (paragraphText) {
    // Audit 12.12.2026: passende „Akte erlassen“-Mail statt Bußgeldmail über 0 $.
    // 13.12.2026 (Betreiberwunsch): nur bei reinem Bußgeld (Preis > 0, keine Hafteinheiten) – wie die Bußgeldmail bei der Vergabe
    const para = paragraphs.find((x) => x.paragraph === paragraphId);
    if (para && para.price > 0 && para.time === 0) {
      if (target) await createCrimeRemovedEmail(target, paragraphText, reasonId, paragraphId);
      else await createCrimeRemovedEmail({ characterId, firstname: first, lastname: last, gender: false }, paragraphText, reasonId, paragraphId);
    }
    // Audit 12.12.2026: nur so viele offene Bußgeldmails erledigen, wie Einträge archiviert wurden (älteste zuerst)
    await db().execute(
      `UPDATE \`character_emails\` SET \`paid\` = 1 WHERE \`character_id\` = ? AND \`crime_category\` = ? AND \`crime_paragraph\` = ? AND \`paid\` = 0 AND \`fine\` > 0 ORDER BY \`id\` LIMIT ${Math.trunc(removed)}`,
      [characterId, reasonId, paragraphId],
    );
  }
}

/* ------------------------------------------------------------------ */
/*  Lizenzen                                                            */
/* ------------------------------------------------------------------ */

const addHours = (d: Date, h: number) => new Date(d.getTime() + h * 3_600_000);

/** Mindestrang: Entziehen, Sperre verhängen und verlängern (Bestand: Rang 3 für Entziehen/Verlängern) */
export const LICENSE_RANK_REMOVE = 3;
/** Mindestrang: Sperre aufheben (Betreiberwunsch 12.12.2026: Rang 10+) */
export const LICENSE_RANK_LIFT = 10;
/** Dauer einer neu verhängten Sperre – wie die bisher beim Entziehen automatisch gesetzte Sperre */
export const LICENSE_BAN_HOURS = 4;
/** 13.12.2026: Dauer neuer Sperren und Verlängerung je Klick als Einstellungen (Standard 4 h bzw. 1 h wie bisher) */
const S_LICENSE_BAN_HOURS = defineSetting({ key: 'licenses.banHours', label: 'Lizenzsperre: Dauer einer neuen Sperre (Stunden)', category: 'Lizenzen', type: 'int', default: LICENSE_BAN_HOURS, min: 1, max: 8760 });
const S_LICENSE_EXTEND_HOURS = defineSetting({ key: 'licenses.extendHours', label: 'Lizenzsperre: Verlängerung je Vorgang (Stunden)', category: 'Lizenzen', type: 'int', default: 1, min: 1, max: 8760 });
const hoursText = (h: number) => (h === 1 ? '1 Stunde' : `${h} Stunden`);

type LicenseAction = 'remove' | 'ban' | 'extend' | 'lift';

/** Lizenzstand einer Person (online aus dem Speicher, sonst aus der DB); null = Person unbekannt */
async function licenseState(characterId: number, l: LicenseDef): Promise<{ target: Character | undefined; first: string; last: string; has: boolean; ban: Date | null } | null> {
  const target = onlineByCharacterId(characterId);
  if (target) {
    return { target, first: target.firstname, last: target.lastname, has: (target as unknown as Record<LicenseColumn, boolean>)[l.column], ban: target[l.ban] };
  }
  const [row] = await db().query(`SELECT \`firstname\`, \`lastname\`, \`${l.column}\` AS has_license, \`${l.ban}\` AS ban FROM \`characters\` WHERE \`id\` = ? LIMIT 1`, [characterId]);
  if (!row) return null;
  return { target: undefined, first: String(row.firstname ?? ''), last: String(row.lastname ?? ''), has: truthy(row.has_license), ban: parseDbDate(row.ban) };
}

/** Sperre im Speicher (online) und in der DB setzen bzw. löschen (null) */
async function writeLicenseBan(characterId: number, target: Character | undefined, l: LicenseDef, ban: Date | null): Promise<void> {
  if (target) (target as unknown as Record<BanColumn, Date | null>)[l.ban] = ban;
  await db().execute(`UPDATE \`characters\` SET \`${l.ban}\` = ? WHERE \`id\` = ?`, [ban ? toDbDateTime(ban) : null, characterId]);
}

/** Protokoll (log_license_ban, Migration V027); Fehler blockieren die Aktion nicht – wie logLspdAkten */
function logLicenseAction(action: LicenseAction, l: LicenseDef, characterId: number, executor: Character, banUntil: Date | null): void {
  db()
    .execute('INSERT INTO `log_license_ban` (`action`, `license`, `character_id`, `executor_character_id`, `fraction_id`, `ban_until`) VALUES (?, ?, ?, ?, ?, ?)', [
      action,
      l.column,
      characterId,
      executor.characterId,
      executor.fractionId,
      banUntil ? toDbDateTime(banUntil) : null,
    ])
    .catch((e) => log.error('log_license_ban fehlgeschlagen', e));
  // LAPSTAFF 14.12.2026: Dienstprotokoll (Lizenzname, Sperre bis; Ziel als Akte-ID)
  const SERVICE: Record<LicenseAction, ServiceAction> = { remove: 'license_remove', ban: 'license_ban', extend: 'license_extend', lift: 'license_lift' };
  logService(executor, SERVICE[action], `${l.name}${banUntil ? ` bis ${formatGermanDateTime(banUntil).slice(0, 16)}` : ''}`, `Akte #${characterId}`);
}

/** Meldung an alle Behörden (SAPD/FIB/DOJ/Army) wie beim Entziehen im Bestand */
function notifyAuthorities(text: string): void {
  for (const o of characters.values()) {
    if (!isAuthority(o.fractionId)) continue;
    notify(o.player, NOTIFY_COLOR_LICENSE[o.fractionId], NOTIFY_NAME_LICENSE[o.fractionId], text);
  }
}

const licenseById = (id: number): LicenseDef | undefined => (id === HUNTING_LICENSE_ID ? HUNTING_LICENSE : Number.isInteger(id) ? LICENSES[id] : undefined);

/**
 * LaptopAkteEvent.RemoveLicense – Lizenz entziehen. Betreiberwunsch 12.12.2026: das Entziehen setzt KEINE Sperre
 * mehr (Bestand: automatisch 4 h bzw. +4 h); danach steht „Nicht vorhanden“ mit dem Knopf „Sperre verhängen“
 * (banLicense, gleiche Dauer). Eine laufende Sperre bleibt unverändert. Danach wird die Detailansicht neu gesendet.
 */
export async function removeLicense(p: IvPlayer, characterId: number, id: number, eventPrefix: string): Promise<void> {
  const c = allowedCharacter(p, eventPrefix);
  if (!c) return;
  const online = !!onlineByCharacterId(characterId);
  if (c.fracRank < LICENSE_RANK_REMOVE) {
    // Bestand: online stillschweigend nichts getan (die UI zeigte trotzdem „entzogen“) – Meldung ergänzt
    notify(p, 'red', 'Fehler', online ? 'Du bist dazu nicht berechtigt!' : 'Dein Rang reicht nicht aus, um Lizenzen offline zu entziehen!');
    return;
  }
  const l = licenseById(id);
  if (!l) {
    notify(p, 'red', 'Fehler', 'Ungültige Lizenz-ID!');
    return;
  }
  const s = await licenseState(characterId, l);
  if (!s) {
    notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
    return;
  }
  if (!s.has) {
    notify(p, 'red', 'Fehler', `${s.first} ${s.last} hat keinen ${l.name}-Schein!`);
    await detailActive(p, characterId, eventPrefix);
    return;
  }
  if (s.target) (s.target as unknown as Record<LicenseColumn, boolean>)[l.column] = false;
  await db().execute(`UPDATE \`characters\` SET \`${l.column}\` = 0 WHERE \`id\` = ?`, [characterId]);
  logLicenseAction('remove', l, characterId, c, s.ban);
  notify(p, 'green', 'Lizenz entzogen', `Du hast ${s.first} ${s.last} den ${l.name}-Schein entzogen!`);
  notifyAuthorities(`Der Beamte ${executorName(c)} hat ${s.first} ${s.last} den ${l.name}-Schein entzogen!`);
  await detailActive(p, characterId, eventPrefix);
}

/**
 * Sperre verhängen (Betreiberwunsch 12.12.2026): nur wenn die Lizenz nicht vorhanden und nicht schon gesperrt ist;
 * gleiche Berechtigung wie Entziehen (Behörde des Prefix, im Dienst, Rang ≥ 3). Dauer LICENSE_BAN_HOURS; verlängern
 * weiter über extendLicenseBan. Die Sperre blockiert das Erteilen (Fahrschule, Akte-Ausstellung, Waffenschein-Schalter).
 * Rückgabe: Fehlermeldung oder null.
 */
export async function banLicense(p: IvPlayer, characterId: number, id: number, eventPrefix: string, now = new Date()): Promise<string | null> {
  const c = allowedCharacter(p, eventPrefix);
  if (!c) return 'Nur im Dienst';
  if (c.fracRank < LICENSE_RANK_REMOVE) return 'Du bist dazu nicht berechtigt!';
  const l = licenseById(id);
  if (!l) return 'Ungültige Lizenz-ID!';
  const s = await licenseState(characterId, l);
  if (!s) return 'Spieler nicht gefunden!';
  if (s.has) return `${s.first} ${s.last} besitzt den ${l.name}-Schein – zuerst entziehen`;
  if (s.ban && s.ban > now) return `Es besteht bereits eine ${l.name}-Sperre bis ${fmtShort(s.ban)}`;
  const until = addHours(now, S_LICENSE_BAN_HOURS.get());
  await writeLicenseBan(characterId, s.target, l, until);
  logLicenseAction('ban', l, characterId, c, until);
  const exName = executorName(c);
  notify(p, 'green', 'Sperre verhängt', `Du hast gegen ${s.first} ${s.last} eine ${l.name}-Sperre bis ${fmtShort(until)} verhängt!`);
  if (s.target) notify(s.target.player, 'red', 'Lizenzsperre', `${exName} hat gegen dich eine ${l.name}-Sperre bis ${fmtShort(until)} verhängt.`);
  notifyAuthorities(`Der Beamte ${exName} hat gegen ${s.first} ${s.last} eine ${l.name}-Sperre verhängt!`);
  return null;
}

/**
 * Sperre aufheben (Betreiberwunsch 12.12.2026): nur Rang ≥ 10 der Behörde im Dienst, nur bei aktiver Sperre,
 * nicht die eigene. Rückgabe: Fehlermeldung oder null.
 */
export async function liftLicenseBan(p: IvPlayer, characterId: number, id: number, eventPrefix: string, now = new Date()): Promise<string | null> {
  const c = allowedCharacter(p, eventPrefix);
  if (!c) return 'Nur im Dienst';
  if (c.fracRank < LICENSE_RANK_LIFT) return `Sperren aufheben erst ab Rang ${LICENSE_RANK_LIFT}!`;
  const l = licenseById(id);
  if (!l) return 'Ungültige Lizenz-ID!';
  if (characterId === c.characterId && !allowSelfTarget()) return 'Du kannst deine eigene Sperre nicht aufheben';
  const s = await licenseState(characterId, l);
  if (!s) return 'Spieler nicht gefunden!';
  if (!s.ban || s.ban <= now) return 'Keine aktive Sperre vorhanden!';
  await writeLicenseBan(characterId, s.target, l, null);
  logLicenseAction('lift', l, characterId, c, null);
  const exName = executorName(c);
  notify(p, 'green', 'Sperre aufgehoben', `Du hast die ${l.name}-Sperre von ${s.first} ${s.last} aufgehoben!`);
  if (s.target) notify(s.target.player, 'green', 'Lizenzsperre', `${exName} hat deine ${l.name}-Sperre aufgehoben.`);
  notifyAuthorities(`Der Beamte ${exName} hat die ${l.name}-Sperre von ${s.first} ${s.last} aufgehoben!`);
  return null;
}

/** Lizenzen, die Behörden ausstellen dürfen (Phase 3: Waffenschein nicht mehr kaufbar) → nötiges Einzelrecht */
export const ISSUABLE_LICENSES: Readonly<Record<number, 'weaponLicense'>> = { 6: 'weaponLicense' };

/**
 * Phase 3 – Lizenz ausstellen (Betreiberwunsch 12.12.2026): SAPD/FIB/DOJ/Army im Dienst mit Einzelrecht
 * (Leitung immer). Nicht an sich selbst, nicht bei aktiver Sperre, nicht doppelt. Online sofort, offline in der DB.
 * Jede Ausstellung steht in `log_license_issue` und wird allen Behörden gemeldet.
 */
export async function issueLicense(p: IvPlayer, characterId: number, id: number, eventPrefix: string, now = new Date()): Promise<string | null> {
  const c = allowedCharacter(p, eventPrefix);
  if (!c) return 'Nur im Dienst';
  const right = ISSUABLE_LICENSES[id];
  const l = Number.isInteger(id) ? LICENSES[id] : undefined;
  if (!right || !l) return 'Diese Lizenz kann hier nicht ausgestellt werden';
  if (!(await hasMemberRight(c, right))) return 'Dir fehlt das Recht, diese Lizenz auszustellen';
  if (characterId === c.characterId && !allowSelfTarget()) return 'Du kannst dir selbst keine Lizenz ausstellen'; // Testserver: erlaubt
  const target = onlineByCharacterId(characterId);
  let first: string;
  let last: string;
  if (target) {
    if ((target as unknown as Record<LicenseColumn, boolean>)[l.column]) return 'Die Person hat diese Lizenz bereits';
    const ban = target[l.ban];
    if (ban && ban > now) return `Lizenzsperre bis ${formatGermanDateTime(ban)}`;
    (target as unknown as Record<LicenseColumn, boolean>)[l.column] = true;
    first = target.firstname;
    last = target.lastname;
  } else {
    const [row] = await db().query(`SELECT \`firstname\`, \`lastname\`, \`${l.column}\` AS has_license, \`${l.ban}\` AS ban FROM \`characters\` WHERE \`id\` = ? LIMIT 1`, [characterId]);
    if (!row) return 'Person nicht gefunden';
    if (Number(row.has_license) === 1) return 'Die Person hat diese Lizenz bereits';
    const ban = parseDbDate(row.ban);
    if (ban && ban > now) return `Lizenzsperre bis ${formatGermanDateTime(ban)}`;
    first = String(row.firstname ?? '');
    last = String(row.lastname ?? '');
  }
  await db().execute(`UPDATE \`characters\` SET \`${l.column}\` = 1 WHERE \`id\` = ?`, [characterId]);
  await db().execute('INSERT INTO `log_license_issue` (`license`, `character_id`, `issuer_character_id`, `fraction_id`) VALUES (?, ?, ?, ?)', [l.column, characterId, c.characterId, c.fractionId]);
  logService(c, 'license_issue', l.name, `${first} ${last}`); // LAPSTAFF 14.12.2026: Dienstprotokoll
  const exName = executorName(c);
  if (target) notify(target.player, 'green', l.name, `${exName} hat dir den ${l.name} ausgestellt.`);
  notify(p, 'green', 'Lizenz ausgestellt', `Du hast ${first} ${last} den ${l.name} ausgestellt!`);
  for (const o of characters.values()) {
    if (!isAuthority(o.fractionId) || o === c) continue;
    notify(o.player, NOTIFY_COLOR_LICENSE[o.fractionId], NOTIFY_NAME_LICENSE[o.fractionId], `Der Beamte ${exName} hat ${first} ${last} den ${l.name} ausgestellt!`);
  }
  return null;
}

/** LaptopAkteEvent.ExtendLicenseBan – laufende Sperre um 1 h verlängern, danach Detailansicht neu senden */
export async function extendLicenseBan(p: IvPlayer, characterId: number, id: number, eventPrefix: string, now = new Date()): Promise<void> {
  const c = allowedCharacter(p, eventPrefix);
  if (!c) return;
  if (c.fracRank < LICENSE_RANK_REMOVE) {
    notify(p, 'red', 'Fehler', 'Du bist dazu nicht berechtigt!');
    return;
  }
  const l = licenseById(id);
  if (!l) {
    notify(p, 'red', 'Fehler', 'Ungültige Lizenz-ID!');
    return;
  }
  const target = onlineByCharacterId(characterId);
  let current: Date | null;
  if (target) {
    current = target[l.ban];
  } else {
    const [row] = await db().query(`SELECT \`${l.ban}\` FROM \`characters\` WHERE \`id\` = ? LIMIT 1`, [characterId]);
    if (!row) {
      notify(p, 'red', 'Fehler', 'Spieler nicht gefunden!');
      return;
    }
    current = parseDbDate(row[l.ban]);
  }
  if (current === null || current <= now) {
    notify(p, 'red', 'Fehler', 'Keine aktive Sperre vorhanden!');
    return;
  }
  const extendHours = S_LICENSE_EXTEND_HOURS.get();
  const finalBan = addHours(current, extendHours);
  await writeLicenseBan(characterId, target, l, finalBan);
  logLicenseAction('extend', l, characterId, c, finalBan);
  notify(p, 'green', 'Sperre verlängert', `Du hast die ${l.name}-Sperre um ${hoursText(extendHours)} verlängert!`);
  await detailActive(p, characterId, eventPrefix);
}

/* ------------------------------------------------------------------ */
/*  Akte vergeben                                                       */
/* ------------------------------------------------------------------ */

/** Eintrag aus crimeData (lspdParagraph); nur category/paragraph werden verwendet */
function parseCrimeList(crimeData: string): { category: number; paragraph: number }[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(crimeData);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const out: { category: number; paragraph: number }[] = [];
  for (const e of parsed) {
    if (!e || typeof e !== 'object') continue;
    const cat = Number((e as Record<string, unknown>).category);
    const par = Number((e as Record<string, unknown>).paragraph);
    if (!Number.isInteger(cat) || !Number.isInteger(par)) continue;
    out.push({ category: cat, paragraph: par });
  }
  return out;
}

const MAX_CRIMES_PER_GIVE = 25;

/** LaptopAkteEvent.GiveCrime(player, characterId, crimeData-JSON, prefix) */
export async function giveCrime(p: IvPlayer, accID: number, crimeData: string, eventPrefix: string): Promise<void> {
  const executor = allowedCharacter(p, eventPrefix);
  if (!executor) return;
  const crimes = parseCrimeList(String(crimeData ?? ''));
  if (!crimes) return;
  // Audit 12.12.2026: Obergrenze je Vergabe (UI-Liste hat nur wenige Einträge; schützt DB und Mail-Flut)
  if (crimes.length > MAX_CRIMES_PER_GIVE) {
    notify(p, 'red', 'Fehler', `Höchstens ${MAX_CRIMES_PER_GIVE} Akteneinträge auf einmal!`);
    return;
  }
  const exName = executorName(executor);

  const target = onlineByCharacterId(accID);
  let offline: Row | undefined;
  if (!target) {
    [offline] = await db().query('SELECT `id`, `firstname`, `lastname`, `gender` FROM `characters` WHERE `id` = ? LIMIT 1', [accID]);
    if (!offline) {
      notify(p, 'red', 'LSPD', 'Spieler nicht gefunden!');
      return;
    }
  }
  const targetId = target ? target.characterId : Number(offline!.id);
  const targetName = target ? `${target.firstname} ${target.lastname}` : `${String(offline!.firstname ?? '')} ${String(offline!.lastname ?? '')}`;

  for (const crime of crimes) {
    const [row] = await db().query('SELECT `paragraph_text`, `category_id`, `price`, `jailtime` FROM `crime_paragraph` WHERE `paragraph_id` = ? LIMIT 1', [crime.paragraph]);
    if (!row) continue;
    const paragraphText = String(row.paragraph_text ?? '');
    const price = Number(row.price ?? 0);
    const jailtime = Number(row.jailtime ?? 0);
    // Sicherheitskorrektur: Kategorie aus dem Katalog statt vom Client
    const category = Number(row.category_id);

    if (target) {
      await addCrime(target.characterId, category, crime.paragraph, exName);
    } else {
      await db().execute('INSERT INTO `character_crime` (`character_id`, `category`, `paragraph`, `givenBy`, `dateTime`) VALUES (?, ?, ?, ?, NOW())', [targetId, category, crime.paragraph, exName]);
    }
    logLspdAkten(targetId, executor.characterId, category, crime.paragraph, true);
    // LAPSTAFF 14.12.2026: reines Bußgeld (Preis > 0, keine Haft) als „Strafe/Bußgeld“, sonst als Akteneintrag
    logService(executor, price > 0 && jailtime === 0 ? 'fine_issue' : 'akte_crime_add', `${paragraphText}${price > 0 ? ` (${price} $)` : ''}${jailtime > 0 ? ` (${jailtime} HE)` : ''}`, targetName);
    await checkAndAddZwangsvollstreckung(targetId);

    // Mail nur bei reinem Bußgeld
    if (price > 0 && jailtime === 0) {
      if (target) await createFineEmail(target.characterId, target.firstname, target.lastname, target.gender, price, paragraphText, category, crime.paragraph, executor.fractionId);
      else
        await createFineEmail(
          targetId,
          String(offline!.firstname ?? ''),
          String(offline!.lastname ?? ''),
          offline!.gender != null ? truthy(offline!.gender) : false,
          price,
          paragraphText,
          category,
          crime.paragraph,
          executor.fractionId,
        );
    }

    for (const o of characters.values()) {
      if (!isAuthority(o.fractionId)) continue;
      notify(o.player, NOTIFY_COLOR_CRIME[o.fractionId], NOTIFY_NAME_CRIME[o.fractionId], `${exName} hat ${targetName} die Akte ${paragraphText} vergeben!`);
    }
  }
}

/** LaptopAkteEvent.CheckAndAddZwangsvollstreckung – ab $60.000 offener Bußgelder Akte §999 (Kategorie 10) vergeben */
export async function checkAndAddZwangsvollstreckung(characterId: number): Promise<void> {
  const exists = await db().query('SELECT 1 FROM `character_crime` WHERE `character_id` = ? AND `paragraph` = 999 LIMIT 1', [characterId]);
  if (exists.length > 0) return;
  const [sum] = await db().query(
    'SELECT IFNULL(SUM(cp.`price`), 0) AS total FROM `character_crime` cc JOIN `crime_paragraph` cp ON cc.`paragraph` = cp.`paragraph_id` WHERE cc.`character_id` = ? AND cp.`price` > 0',
    [characterId],
  );
  const total = Number(sum?.total ?? 0);
  if (total >= 60000) {
    await db().execute("INSERT INTO `character_crime` (`character_id`, `category`, `paragraph`, `givenBy`, `dateTime`) VALUES (?, 10, 999, 'System', NOW())", [characterId]);
  }
}

/**
 * LaptopAkteEvent hatte keine eigenen [RemoteEvent]s – die Fraktions-Apps registrieren `laptop_<prefix>_…` und
 * rufen die Funktionen oben auf. Der Katalog wird über loadParagraphs() beim Start geladen.
 */
export function registerLaptopAkte(): void {
  /* bewusst leer */
}

/** Lizenzaktion mit Fehlermeldung und neuer Detailansicht (die UI zeigt erst den bestätigten Stand) */
async function licenseActionAndRefresh(
  action: (p: IvPlayer, characterId: number, id: number, eventPrefix: string) => Promise<string | null>,
  failText: string,
  p: IvPlayer,
  characterId: number,
  id: number,
  eventPrefix: string,
): Promise<void> {
  try {
    const error = await action(p, characterId, id, eventPrefix);
    if (error) notify(p, 'red', 'Lizenz', error);
  } catch (e) {
    log.error(`Lizenz: ${failText}`, e);
    notify(p, 'red', 'Lizenz', failText);
  }
  if (allowedCharacter(p, eventPrefix)) await detailActive(p, characterId, eventPrefix);
}

/** Ausstellen mit Meldung und neuer Detailansicht (Laptop-Ereignis) */
export const issueLicenseAndRefresh = (p: IvPlayer, characterId: number, id: number, eventPrefix: string) =>
  licenseActionAndRefresh(issueLicense, 'Ausstellen fehlgeschlagen', p, characterId, id, eventPrefix);
/** Sperre verhängen mit Meldung und neuer Detailansicht (laptop_<prefix>_banLicense) */
export const banLicenseAndRefresh = (p: IvPlayer, characterId: number, id: number, eventPrefix: string) =>
  licenseActionAndRefresh(banLicense, 'Sperre verhängen fehlgeschlagen', p, characterId, id, eventPrefix);
/** Sperre aufheben mit Meldung und neuer Detailansicht (laptop_<prefix>_liftLicenseBan) */
export const liftLicenseBanAndRefresh = (p: IvPlayer, characterId: number, id: number, eventPrefix: string) =>
  licenseActionAndRefresh(liftLicenseBan, 'Sperre aufheben fehlgeschlagen', p, characterId, id, eventPrefix);
