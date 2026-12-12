import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { after, every } from '../core/timers';
import { formatGermanDateTime, parseDbDate } from '../../shared/datetime';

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
): Promise<number> {
  const where = match ? ' AND `category` = ? AND `paragraph` = ?' : '';
  const params = match ? [characterId, match.category, match.paragraph] : [characterId];
  const rows = await db().query(`SELECT \`id\` FROM \`character_crime\` WHERE \`character_id\` = ?${where} ORDER BY \`id\`${limitOne ? ' LIMIT 1' : ''}`, params);
  const ids = rows.map((r) => Number(r.id)).filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length === 0) return 0;
  const marks = ids.map(() => '?').join(', ');
  await db().execute(
    'INSERT INTO `character_crime_archive` (`character_id`, `category`, `paragraph`, `givenBy`, `dateTime`, `archivedBy`, `reason`) ' +
      `SELECT \`character_id\`, \`category\`, \`paragraph\`, \`givenBy\`, \`dateTime\`, ?, ? FROM \`character_crime\` WHERE \`id\` IN (${marks})`,
    [archivedBy.slice(0, 128), reason.slice(0, 255), ...ids],
  );
  await db().execute(`DELETE FROM \`character_crime\` WHERE \`id\` IN (${marks})`, ids);
  return ids.length;
}

/** Archiv einer Person (nur der letzte Monat, neueste zuerst) */
export async function loadArchive(characterId: number): Promise<ArchivedCrime[]> {
  const rows = await db().query(
    'SELECT `category`, `paragraph`, `givenBy`, `dateTime`, `archivedAt`, `archivedBy`, `reason` FROM `character_crime_archive` ' +
      `WHERE \`character_id\` = ? AND \`archivedAt\` >= NOW() - ${ARCHIVE_KEEP_SQL} ORDER BY \`archivedAt\` DESC, \`id\` DESC LIMIT ${ARCHIVE_SHOW_MAX}`,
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
