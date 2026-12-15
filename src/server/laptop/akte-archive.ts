import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { after, every } from '../core/timers';
import { formatGermanDateTime, parseDbDate } from '../../shared/datetime';
import { notInReviewSql } from './akte-cases';

/**
 * Aktenarchiv (Betreiberwunsch 12.12.2026).
 *
 * Straftaten, die aus der Akte verschwinden (Inhaftierung, Löschen im Aktensystem, bezahltes Bußgeld), werden vorher
 * mit Grund und Ausführendem in `character_crime_archive` kopiert. Im Aktensystem sind sie einen Monat lang sichtbar;
 * ältere Einträge löscht ein stündlicher Lauf (und einer beim Start).
 *
 * Reihenfolge: erst archivieren, dann löschen. Fällt das Löschen aus, steht ein Eintrag schlimmstenfalls doppelt
 * (Akte + Archiv) – es geht nie eine Straftat verloren.
 */
const log = createLogger('akte-archive');

/** Sichtbarkeit/Aufbewahrung im Archiv */
export const ARCHIVE_KEEP_SQL = 'INTERVAL 1 MONTH';
/** Höchstzahl angezeigter Archiveinträge je Person */
export const ARCHIVE_SHOW_MAX = 200;
const PURGE_INTERVAL_MS = 60 * 60 * 1000;
const FIRST_PURGE_MS = 2 * 60 * 1000;

export interface ArchivedCrime {
  category: number;
  paragraph: number;
  givenBy: string;
  /** Datum der ursprünglichen Eintragung */
  date: string;
  archivedAt: string;
  archivedBy: string;
  reason: string;
  /** AKTEFALL 15.12.2026: Fall des Eintrags (null = ohne Fall) und sein Titel */
  caseId: number | null;
  caseTitle: string;
}

/** AKTEFALL 15.12.2026: Zusatzoptionen beim Archivieren */
export interface ArchiveOptions {
  /** Einträge einer Akte in Klärung auslassen (Inhaftierung) */
  skipReview?: boolean;
}

/**
 * Straftaten einer Person archivieren und aus der Akte löschen.
 * `match` grenzt auf Kategorie/Paragraf ein, `limitOne` nur den ältesten passenden Eintrag (wie die bisherigen
 * DELETE … LIMIT 1). Gibt die Anzahl archivierter Einträge zurück.
 */
export async function archiveCrimes(
  characterId: number,
  reason: string,
  archivedBy: string,
  match?: { category: number; paragraph: number },
  limitOne = false,
  opts: ArchiveOptions = {},
): Promise<number> {
  let where = match ? ' AND `category` = ? AND `paragraph` = ?' : '';
  // AKTEFALL 15.12.2026: Einträge einer Akte in Klärung bleiben offen (werden nicht abgesessen/bezahlt)
  if (opts.skipReview) where += ` AND ${notInReviewSql()}`;
  const params = match ? [characterId, match.category, match.paragraph] : [characterId];
  const rows = await db().query(`SELECT \`id\` FROM \`character_crime\` WHERE \`character_id\` = ?${where} ORDER BY \`id\`${limitOne ? ' LIMIT 1' : ''}`, params);
  const ids = rows.map((r) => Number(r.id)).filter((n) => Number.isInteger(n) && n > 0);
  return archiveIds(ids, reason, archivedBy);
}

/** Einträge per ID archivieren und löschen (erst kopieren, dann löschen); AKTEFALL 15.12.2026: case_id wird mitkopiert */
async function archiveIds(ids: readonly number[], reason: string, archivedBy: string): Promise<number> {
  if (ids.length === 0) return 0;
  const marks = ids.map(() => '?').join(', ');
  await db().execute(
    'INSERT INTO `character_crime_archive` (`character_id`, `category`, `paragraph`, `givenBy`, `dateTime`, `archivedBy`, `reason`, `case_id`) ' +
      `SELECT \`character_id\`, \`category\`, \`paragraph\`, \`givenBy\`, \`dateTime\`, ?, ?, \`case_id\` FROM \`character_crime\` WHERE \`id\` IN (${marks})`,
    [archivedBy.slice(0, 128), reason.slice(0, 255), ...ids],
  );
  await db().execute(`DELETE FROM \`character_crime\` WHERE \`id\` IN (${marks})`, ids);
  return ids.length;
}

/**
 * AKTEKLAERUNG 15.12.2026: Genau einen Eintrag als bezahlt archivieren – nur, wenn er noch existiert, der Person gehört
 * und nicht zu einer Akte in Klärung gehört (Bußgeldmail, Strafzettel-Schalter). 'gone' = schon weg, 'clarify' = in Klärung.
 */
export async function archivePayableEntry(characterId: number, crimeId: number, reason: string, archivedBy: string): Promise<'ok' | 'gone' | 'clarify'> {
  const [row] = await db().query(`SELECT cc.\`id\`, (${notInReviewSql('cc')}) AS \`payable\` FROM \`character_crime\` cc WHERE cc.\`id\` = ? AND cc.\`character_id\` = ? LIMIT 1`, [
    crimeId,
    characterId,
  ]);
  if (!row) return 'gone';
  if (!(row.payable === true || Number(row.payable) === 1)) return 'clarify';
  await archiveIds([crimeId], reason, archivedBy);
  return 'ok';
}

/** Archivierter Einzeleintrag (AKTEFALL: bestimmter Eintrag bzw. alle Einträge eines Falls) */
export interface ArchivedEntry {
  id: number;
  category: number;
  paragraph: number;
  caseId: number | null;
}

/**
 * AKTEFALL 15.12.2026: Bestimmte Einträge einer Person archivieren – per Eintrags-ID (`crimeId`) oder alle offenen
 * Einträge eines Falls (`caseId`). Nur Zeilen dieser Person; liefert die archivierten Einträge (leer = nichts gefunden).
 */
export async function archiveEntries(characterId: number, sel: { crimeId: number } | { caseId: number }, reason: string, archivedBy: string): Promise<ArchivedEntry[]> {
  const byCrime = 'crimeId' in sel;
  const rows = await db().query(
    `SELECT \`id\`, \`category\`, \`paragraph\`, \`case_id\` FROM \`character_crime\` WHERE \`character_id\` = ? AND ${byCrime ? '`id`' : '`case_id`'} = ? ORDER BY \`id\``,
    [characterId, byCrime ? sel.crimeId : sel.caseId],
  );
  const entries = rows
    .map((r) => ({ id: Number(r.id), category: Number(r.category), paragraph: Number(r.paragraph), caseId: r.case_id === null || r.case_id === undefined ? null : Number(r.case_id) }))
    .filter((e) => Number.isInteger(e.id) && e.id > 0);
  await archiveIds(
    entries.map((e) => e.id),
    reason,
    archivedBy,
  );
  return entries;
}

/** Archiv einer Person (nur der letzte Monat, neueste zuerst) */
export async function loadArchive(characterId: number): Promise<ArchivedCrime[]> {
  // AKTEFALL 15.12.2026: Fall-Titel dazu (gelöschte Fälle behalten ihre Zeile, V099)
  const rows = await db().query(
    'SELECT a.`category`, a.`paragraph`, a.`givenBy`, a.`dateTime`, a.`archivedAt`, a.`archivedBy`, a.`reason`, a.`case_id`, k.`title` AS `case_title` ' +
      'FROM `character_crime_archive` a LEFT JOIN `character_crime_case` k ON k.`id` = a.`case_id` ' +
      `WHERE a.\`character_id\` = ? AND a.\`archivedAt\` >= NOW() - ${ARCHIVE_KEEP_SQL} ORDER BY a.\`archivedAt\` DESC, a.\`id\` DESC LIMIT ${ARCHIVE_SHOW_MAX}`,
    [characterId],
  );
  const fmt = (v: unknown) => {
    const d = parseDbDate(v);
    return d ? formatGermanDateTime(d) : '';
  };
  return rows.map((r) => ({
    category: Number(r.category),
    paragraph: Number(r.paragraph),
    givenBy: String(r.givenBy ?? ''),
    date: fmt(r.dateTime),
    archivedAt: fmt(r.archivedAt),
    archivedBy: String(r.archivedBy ?? ''),
    reason: String(r.reason ?? ''),
    caseId: r.case_id === null || r.case_id === undefined ? null : Number(r.case_id),
    caseTitle: String(r.case_title ?? ''),
  }));
}

/** Einträge älter als einen Monat endgültig löschen */
export async function purgeArchive(): Promise<number> {
  const r = await db().execute(`DELETE FROM \`character_crime_archive\` WHERE \`archivedAt\` < NOW() - ${ARCHIVE_KEEP_SQL}`);
  return r.affectedRows;
}

export function registerAkteArchive(): void {
  const run = () =>
    purgeArchive()
      .then((n) => {
        if (n > 0) log.info(`${n} archivierte Akteneinträge (älter als 1 Monat) gelöscht`);
      })
      .catch((e) => log.error('Aktenarchiv bereinigen fehlgeschlagen', e));
  // erster Lauf kurz nach dem Start (die DB ist bei der Registrierung noch nicht verbunden), danach stündlich
  after(FIRST_PURGE_MS, run);
  every('akte-archive-purge', PURGE_INTERVAL_MS, run);
}
