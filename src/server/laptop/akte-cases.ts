import { db, type Queryable } from '../core/db';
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
 * Blitzer oder Zwangsvollstreckung sowie die alte Schnittstelle giveCrime).
 *
 * Fallüberprüfung (`review` = 1): Einträge des Falls zählen beim Inhaftieren weder zur Haftzeit noch zu den
 * Einsatzkosten, werden dabei NICHT archiviert (bleiben offen und markiert), sperren keine Bußgeldzahlung und zählen
 * nicht für Gesucht-Liste und Zwangsvollstreckung. Grund: Ein Fall in Überprüfung ist (noch) nicht bestätigt.
 */

/** Pflicht-Titel/Begründung eines Falls */
export const CASE_TITLE_MIN = 3;
export const CASE_TITLE_MAX = 80;
/** Pflicht-Begründung beim Markieren als Fallüberprüfung */
export const REVIEW_REASON_MIN = 3;
export const REVIEW_REASON_MAX = 120;
/** Höchstzahl angezeigter Fälle je Person */
export const CASES_SHOW_MAX = 100;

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

/** Begründung der Fallüberprüfung prüfen */
export function validateReviewReason(raw: unknown): { reason: string } | { error: string } {
  const reason = clean(raw);
  if (reason.length < REVIEW_REASON_MIN) return { error: `Bitte begründen, warum der Fall überprüft wird (mind. ${REVIEW_REASON_MIN} Zeichen)!` };
  if (reason.length > REVIEW_REASON_MAX) return { error: `Die Begründung darf höchstens ${REVIEW_REASON_MAX} Zeichen lang sein!` };
  return { reason };
}

/**
 * SQL-Bedingung „Eintrag gehört zu keinem Fall in Überprüfung“ für eine Zeile aus `character_crime`.
 * `ref` = Tabellenalias (z. B. `cc`) oder der Tabellenname in Backticks. Ohne Parameter (nur feste Bezeichner).
 */
export function notInReviewSql(ref = '`character_crime`'): string {
  if (!/^(`[a-z_]+`|[a-z_]+)$/.test(ref)) throw new Error(`Ungültiger Tabellenbezug ${ref}`);
  return `NOT EXISTS (SELECT 1 FROM \`character_crime_case\` rk WHERE rk.\`id\` = ${ref}.\`case_id\` AND rk.\`review\` = 1 AND rk.\`deleted_at\` IS NULL)`;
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
  review: boolean;
  reviewByCharacterId: number | null;
  reviewByName: string;
  reviewReason: string;
  reviewAt: Date | null;
  reviewClearedBy: string;
  reviewClearedAt: Date | null;
}

const CASE_COLUMNS =
  'k.`id`, k.`character_id`, k.`title`, k.`legacy`, k.`creator_character_id`, k.`creator_name`, k.`creator_service_number`, k.`fraction_id`, k.`created_at`, ' +
  'k.`updated_at`, k.`updated_by`, k.`review`, k.`review_by_character_id`, k.`review_by_name`, k.`review_reason`, k.`review_at`, k.`review_cleared_by`, k.`review_cleared_at`';

const truthy = (v: unknown) => v === true || Number(v) === 1;
const optId = (v: unknown): number | null => (v === null || v === undefined || !Number.isInteger(Number(v)) || Number(v) <= 0 ? null : Number(v));

function toRecord(r: Record<string, unknown>): CaseRecord {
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
    review: truthy(r.review),
    reviewByCharacterId: optId(r.review_by_character_id),
    reviewByName: String(r.review_by_name ?? ''),
    reviewReason: String(r.review_reason ?? ''),
    reviewAt: parseDbDate(r.review_at),
    reviewClearedBy: String(r.review_cleared_by ?? ''),
    reviewClearedAt: parseDbDate(r.review_cleared_at),
  };
}

/**
 * Fälle einer Person für die Personenansicht: alle nicht gelöschten Fälle mit offenen Einträgen oder in Überprüfung,
 * dazu erledigte (alle Einträge archiviert) des letzten Monats – wie die Sichtbarkeit des Aktenarchivs.
 */
export async function loadCases(characterId: number, q: Queryable = db()): Promise<CaseRecord[]> {
  // LEFT JOIN statt Unterabfrage: nutzt idx_crime_case (V099); DISTINCT, weil ein Fall mehrere offene Einträge hat
  const rows = await q.query(
    `SELECT DISTINCT ${CASE_COLUMNS} FROM \`character_crime_case\` k LEFT JOIN \`character_crime\` oc ON oc.\`case_id\` = k.\`id\` ` +
      'WHERE k.`character_id` = ? AND k.`deleted_at` IS NULL AND (k.`review` = 1 OR k.`created_at` >= NOW() - INTERVAL 1 MONTH OR oc.`id` IS NOT NULL) ' +
      `ORDER BY k.\`id\` DESC LIMIT ${CASES_SHOW_MAX}`,
    [characterId],
  );
  return rows.map(toRecord);
}

/** Einzelner, nicht gelöschter Fall (null = unbekannt oder gelöscht) */
export async function caseById(caseId: number, q: Queryable = db()): Promise<CaseRecord | null> {
  const [row] = await q.query(`SELECT ${CASE_COLUMNS} FROM \`character_crime_case\` k WHERE k.\`id\` = ? AND k.\`deleted_at\` IS NULL LIMIT 1`, [caseId]);
  return row ? toRecord(row) : null;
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
  review: boolean;
  reviewBy: string;
  reviewAt: string;
  reviewReason: string;
  reviewClearedBy: string;
  reviewClearedAt: string;
  /** offene Einträge des Falls */
  openCount: number;
  /** Summen der offenen Einträge des Falls (auch in Überprüfung – zählen dann aber nicht zur Haft) */
  time: number;
  pay: number;
  /**
   * Nur serverintern (Rechte je Betrachter in detailActive); wird vor dem Senden entfernt, damit hinter einem Codename
   * (Spezialdienst) keine Charakter-ID sichtbar wird.
   */
  creatorCharacterId?: number | null;
  /** je Betrachter (detailActive): umbenennen + Überprüfung an/aus */
  canManage?: boolean;
  /** je Betrachter (detailActive): Fall löschen */
  canDelete?: boolean;
  /** je Betrachter: Ersteller des Falls */
  own?: boolean;
}

const fmt = (d: Date | null) => (d ? formatGermanDateTime(d) : '');

/** Fall → Anzeige; `open` = Summen der offenen Einträge dieses Falls */
export function caseView(k: CaseRecord, open: { count: number; time: number; pay: number }): CaseView {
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
    reviewBy: k.review ? k.reviewByName : '',
    reviewAt: k.review ? fmt(k.reviewAt) : '',
    reviewReason: k.review ? k.reviewReason : '',
    reviewClearedBy: k.review ? '' : k.reviewClearedBy,
    reviewClearedAt: k.review ? '' : fmt(k.reviewClearedAt),
    openCount: open.count,
    time: open.time,
    pay: open.pay,
    creatorCharacterId: k.creatorCharacterId,
  };
}
