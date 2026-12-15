import { db, type Queryable } from '../core/db';
import { defineSetting } from '../core/server-settings';
import { formatGermanDateTime, parseDbDate } from '../../shared/datetime';

/**
 * AKTEFALL (Betreiberwunsch 15.12.2026, docs/specs/AKTEFALL-akten-faelle.md) – Fälle als Unterkategorie der Akte.
 *
 * Diese Datei enthält nur Daten, Prüfungen und SQL-Bausteine (keine Rechte, keine Events) und importiert nichts aus
 * laptop/akte.ts – so können Haftberechnung (fraction/prison.ts), Bußgeldzahlung (laptop/email.ts), Strafzettel-
 * Schalter (world/service-points.ts) und Gesucht-Liste (laptop/wanted.ts) dieselbe Regel nutzen, ohne Zirkelimport.
 *
 * Tabelle `character_crime_case` (V099): ein Fall je Einsatz/Vorgang einer Person mit Pflicht-Titel (Begründung),
 * Ersteller (Charakter-ID, Name bzw. Codename wie „Vergeben von“, Dienstnummer), Fraktion und Zeit. Akteneinträge
 * (`character_crime.case_id`) gehören zu höchstens einem Fall; NULL = „Ohne Fall“ (Einträge aus anderen Systemen wie
 * Blitzer oder Zwangsvollstreckung sowie Altbestand der seit 15.12.2026 abgeschalteten Schnittstelle giveCrime).
 *
 * „Akte in Klärung“ (Betreiberentscheidung 15.12.2026, vorher „Fallüberprüfung“): Einträge des Falls zählen beim
 * Inhaftieren weder zur Haftzeit noch zu den Einsatzkosten, werden dabei NICHT archiviert (bleiben offen und markiert),
 * ihre Bußgelder sind nicht zahlbar, sie sperren keine andere Bußgeldzahlung und zählen nicht für die
 * Zwangsvollstreckung. In der Gesucht-Liste zählen sie mit (Person bleibt sichtbar, Anzeige „in Klärung“).
 * Befristet: gilt nur bis `review_until` (V100, Dauer `akte.clarifyHours`) – danach ohne Tick wieder normal offen, weil
 * jede Abfrage die Frist selbst prüft (clarifyActiveSql). Je Fall höchstens `akte.clarifyMaxTimes`-mal, nicht verlängerbar.
 *
 * Interne Namen bleiben bewusst `review` (Spalten `review_*`, Ereignis `laptop_<p>_akteCaseReview`, Dienstprotokoll-
 * Schlüssel `akte_case_review_on/off`): Umbenennen hieße DB-Spalten, eine Client-Schnittstelle und bereits gespeicherte
 * Protokollschlüssel ändern – ohne Nutzen für Spieler. Sichtbar ist überall nur „Akte in Klärung“.
 */

/** Pflicht-Titel/Begründung eines Falls */
export const CASE_TITLE_MIN = 3;
export const CASE_TITLE_MAX = 80;
/** Pflicht-Begründung beim Setzen „in Klärung“ */
export const REVIEW_REASON_MIN = 3;
export const REVIEW_REASON_MAX = 120;
/** Höchstzahl angezeigter Fälle je Person */
export const CASES_SHOW_MAX = 100;

/** AKTEKLAERUNG 15.12.2026: Dauer einer Klärung (wird beim Setzen festgeschrieben; eine Änderung gilt für neue Klärungen) */
export const S_CLARIFY_HOURS = defineSetting({
  key: 'akte.clarifyHours',
  label: 'Akten-Fälle: Dauer „Akte in Klärung“ (Stunden)',
  category: 'Akten',
  hint: 'Danach ist der Fall automatisch wieder offen (zählt wieder bei Inhaftierung/Bußgeld). Gilt für neu gesetzte Klärungen.',
  type: 'int',
  default: 72,
  min: 1,
  max: 720,
});
/**
 * AKTEKLAERUNG 15.12.2026: Wie oft derselbe Fall in Klärung gesetzt werden darf (Standard 1). Eine laufende Klärung ist
 * nie verlängerbar – sonst könnte man einen Fall durch wiederholtes Setzen dauerhaft „entschärfen“.
 */
export const S_CLARIFY_MAX_TIMES = defineSetting({
  key: 'akte.clarifyMaxTimes',
  label: 'Akten-Fälle: „Akte in Klärung“ höchstens so oft je Fall',
  category: 'Akten',
  hint: 'Laufende Klärungen sind nicht verlängerbar; nach Ablauf/Aufheben nur erneut, solange diese Zahl nicht erreicht ist',
  type: 'int',
  default: 1,
  min: 1,
  max: 10,
});

/** Steuerzeichen raus, Leerraum zusammenfassen, trimmen */
const clean = (raw: unknown): string =>
  String(raw ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Fall-Titel prüfen (serverseitig maßgeblich; die UI begrenzt nur zur Bequemlichkeit) */
export function validateCaseTitle(raw: unknown): { title: string } | { error: string } {
  const title = clean(raw);
  if (title.length < CASE_TITLE_MIN) return { error: `Bitte eine Begründung/Titel für den Fall angeben (mind. ${CASE_TITLE_MIN} Zeichen, z. B. „Raubüberfall Juwelier“)!` };
  if (title.length > CASE_TITLE_MAX) return { error: `Der Fall-Titel darf höchstens ${CASE_TITLE_MAX} Zeichen lang sein!` };
  return { title };
}

/** Begründung für „Akte in Klärung“ prüfen */
export function validateReviewReason(raw: unknown): { reason: string } | { error: string } {
  const reason = clean(raw);
  if (reason.length < REVIEW_REASON_MIN) return { error: `Bitte begründen, warum die Akte in Klärung gesetzt wird (mind. ${REVIEW_REASON_MIN} Zeichen)!` };
  if (reason.length > REVIEW_REASON_MAX) return { error: `Die Begründung darf höchstens ${REVIEW_REASON_MAX} Zeichen lang sein!` };
  return { reason };
}

const checkRef = (ref: string) => {
  if (!/^(`[a-z_]+`|[a-z_]+)$/.test(ref)) throw new Error(`Ungültiger Tabellenbezug ${ref}`);
};

/**
 * AKTEKLAERUNG 15.12.2026: SQL-Bedingung „Fall ist jetzt in Klärung“ für eine Zeile aus `character_crime_case` (Alias
 * `ref`). Die Frist `review_until` wird hier geprüft – abgelaufene Klärungen gelten ohne Tick/Schreibzugriff nicht mehr.
 */
export function clarifyActiveSql(ref = 'k'): string {
  checkRef(ref);
  return `${ref}.\`review\` = 1 AND ${ref}.\`review_until\` > NOW() AND ${ref}.\`deleted_at\` IS NULL`;
}

/**
 * SQL-Bedingung „Eintrag gehört zu keinem Fall in Klärung“ für eine Zeile aus `character_crime`.
 * `ref` = Tabellenalias (z. B. `cc`) oder der Tabellenname in Backticks. Ohne Parameter (nur feste Bezeichner).
 */
export function notInReviewSql(ref = '`character_crime`'): string {
  checkRef(ref);
  return `NOT EXISTS (SELECT 1 FROM \`character_crime_case\` rk WHERE rk.\`id\` = ${ref}.\`case_id\` AND ${clarifyActiveSql('rk')})`;
}

/** Zeile aus `character_crime_case` */
export interface CaseRecord {
  id: number;
  characterId: number;
  title: string;
  legacy: boolean;
  creatorCharacterId: number | null;
  creatorName: string;
  creatorServiceNumber: string;
  fractionId: number;
  createdAt: Date | null;
  updatedAt: Date | null;
  updatedBy: string;
  /** AKTEKLAERUNG: jetzt in Klärung (gesetzt UND Frist nicht abgelaufen) */
  review: boolean;
  /** AKTEKLAERUNG: gesetzt, aber die Frist ist abgelaufen (Fall wieder normal offen) */
  reviewExpired: boolean;
  reviewUntil: Date | null;
  /** AKTEKLAERUNG: wie oft der Fall schon in Klärung gesetzt wurde */
  reviewCount: number;
  reviewByCharacterId: number | null;
  reviewByName: string;
  reviewReason: string;
  reviewAt: Date | null;
  reviewClearedBy: string;
  reviewClearedAt: Date | null;
}

const CASE_COLUMNS =
  'k.`id`, k.`character_id`, k.`title`, k.`legacy`, k.`creator_character_id`, k.`creator_name`, k.`creator_service_number`, k.`fraction_id`, k.`created_at`, ' +
  'k.`updated_at`, k.`updated_by`, k.`review`, k.`review_by_character_id`, k.`review_by_name`, k.`review_reason`, k.`review_at`, k.`review_cleared_by`, k.`review_cleared_at`, ' +
  'k.`review_until`, k.`review_count`';

const truthy = (v: unknown) => v === true || Number(v) === 1;
const optId = (v: unknown): number | null => (v === null || v === undefined || !Number.isInteger(Number(v)) || Number(v) <= 0 ? null : Number(v));

function toRecord(r: Record<string, unknown>, now: Date): CaseRecord {
  // AKTEKLAERUNG 15.12.2026: Frist beim Lesen prüfen (gleiche Regel wie clarifyActiveSql, ohne Tick)
  const flagged = truthy(r.review);
  const reviewUntil = parseDbDate(r.review_until);
  const active = flagged && !!reviewUntil && reviewUntil.getTime() > now.getTime();
  return {
    id: Number(r.id),
    characterId: Number(r.character_id),
    title: String(r.title ?? ''),
    legacy: truthy(r.legacy),
    creatorCharacterId: optId(r.creator_character_id),
    creatorName: String(r.creator_name ?? ''),
    creatorServiceNumber: String(r.creator_service_number ?? ''),
    fractionId: Number(r.fraction_id ?? 0) || 0,
    createdAt: parseDbDate(r.created_at),
    updatedAt: parseDbDate(r.updated_at),
    updatedBy: String(r.updated_by ?? ''),
    review: active,
    reviewExpired: flagged && !active,
    reviewUntil,
    reviewCount: Math.max(0, Number(r.review_count ?? 0) || 0),
    reviewByCharacterId: optId(r.review_by_character_id),
    reviewByName: String(r.review_by_name ?? ''),
    reviewReason: String(r.review_reason ?? ''),
    reviewAt: parseDbDate(r.review_at),
    reviewClearedBy: String(r.review_cleared_by ?? ''),
    reviewClearedAt: parseDbDate(r.review_cleared_at),
  };
}

/**
 * Fälle einer Person für die Personenansicht: alle nicht gelöschten Fälle mit offenen Einträgen oder in Klärung,
 * dazu erledigte (alle Einträge archiviert) des letzten Monats – wie die Sichtbarkeit des Aktenarchivs.
 */
export async function loadCases(characterId: number, q: Queryable = db(), now = new Date()): Promise<CaseRecord[]> {
  // LEFT JOIN statt Unterabfrage: nutzt idx_crime_case (V099); DISTINCT, weil ein Fall mehrere offene Einträge hat
  const rows = await q.query(
    `SELECT DISTINCT ${CASE_COLUMNS} FROM \`character_crime_case\` k LEFT JOIN \`character_crime\` oc ON oc.\`case_id\` = k.\`id\` ` +
      `WHERE k.\`character_id\` = ? AND k.\`deleted_at\` IS NULL AND ((${clarifyActiveSql('k')}) OR k.\`created_at\` >= NOW() - INTERVAL 1 MONTH OR oc.\`id\` IS NOT NULL) ` +
      `ORDER BY k.\`id\` DESC LIMIT ${CASES_SHOW_MAX}`,
    [characterId],
  );
  return rows.map((r) => toRecord(r, now));
}

/** Einzelner, nicht gelöschter Fall (null = unbekannt oder gelöscht) */
export async function caseById(caseId: number, q: Queryable = db(), now = new Date()): Promise<CaseRecord | null> {
  const [row] = await q.query(`SELECT ${CASE_COLUMNS} FROM \`character_crime_case\` k WHERE k.\`id\` = ? AND k.\`deleted_at\` IS NULL LIMIT 1`, [caseId]);
  return row ? toRecord(row, now) : null;
}

/** Status für die Anzeige */
export type CaseStatus = 'open' | 'review' | 'closed';

/** Fall in der Personenansicht (JSON an AKTE.vue) */
export interface CaseView {
  id: number;
  title: string;
  legacy: boolean;
  createdBy: string;
  createdByServiceNumber: string;
  fractionId: number;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  status: CaseStatus;
  /** AKTEKLAERUNG: jetzt „in Klärung“ */
  review: boolean;
  /** AKTEKLAERUNG: Klärung bis (laufend) bzw. abgelaufen am (reviewExpired) */
  reviewUntil: string;
  reviewExpired: boolean;
  /** AKTEKLAERUNG: wie oft schon in Klärung gesetzt */
  reviewCount: number;
  /** wer/wann/warum – bei laufender und abgelaufener Klärung */
  reviewBy: string;
  reviewAt: string;
  reviewReason: string;
  reviewClearedBy: string;
  reviewClearedAt: string;
  /** offene Einträge des Falls */
  openCount: number;
  /** Summen der offenen Einträge des Falls (auch in Klärung – zählen dann aber nicht zur Haft) */
  time: number;
  pay: number;
  /**
   * Nur serverintern (Rechte je Betrachter in detailActive); wird vor dem Senden entfernt, damit hinter einem Codename
   * (Spezialdienst) keine Charakter-ID sichtbar wird.
   */
  creatorCharacterId?: number | null;
  /** je Betrachter (detailActive): umbenennen */
  canManage?: boolean;
  /** je Betrachter (detailActive, AKTEKLAERUNG): in Klärung setzen (review = false) bzw. aufheben (review = true) */
  canClarify?: boolean;
  /** je Betrachter (detailActive): Fall löschen */
  canDelete?: boolean;
  /** je Betrachter: Ersteller des Falls */
  own?: boolean;
}

const fmt = (d: Date | null) => (d ? formatGermanDateTime(d) : '');

/** Fall → Anzeige; `open` = Summen der offenen Einträge dieses Falls */
export function caseView(k: CaseRecord, open: { count: number; time: number; pay: number }): CaseView {
  // AKTEKLAERUNG: wer/wann/warum auch nach Ablauf zeigen; „aufgehoben von“ nur ohne spätere Klärung (sonst veraltet)
  const shown = k.review || k.reviewExpired;
  return {
    id: k.id,
    title: k.title,
    legacy: k.legacy,
    createdBy: k.creatorName,
    createdByServiceNumber: k.creatorServiceNumber,
    fractionId: k.fractionId,
    createdAt: fmt(k.createdAt),
    updatedAt: fmt(k.updatedAt),
    updatedBy: k.updatedBy,
    status: k.review ? 'review' : open.count > 0 ? 'open' : 'closed',
    review: k.review,
    reviewUntil: shown ? fmt(k.reviewUntil) : '',
    reviewExpired: k.reviewExpired,
    reviewCount: k.reviewCount,
    reviewBy: shown ? k.reviewByName : '',
    reviewAt: shown ? fmt(k.reviewAt) : '',
    reviewReason: shown ? k.reviewReason : '',
    reviewClearedBy: shown ? '' : k.reviewClearedBy,
    reviewClearedAt: shown ? '' : fmt(k.reviewClearedAt),
    openCount: open.count,
    time: open.time,
    pay: open.pay,
    creatorCharacterId: k.creatorCharacterId,
  };
}
