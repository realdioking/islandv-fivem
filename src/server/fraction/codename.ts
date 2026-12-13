import { characters, type Character } from '../character/character';
import { db } from '../core/db';
import { createLogger } from '../core/logger';
import { defineSetting } from '../core/server-settings';
import { CODENAME_FIELD_BY_FRACTION, type CodenameField } from './service-identity';

/**
 * Codenamen der Sondereinheiten (SWAT/HRT/Secret Service/Special Forces) – EIN gemeinsamer Weg für /codename
 * (admin/commands/fraction-ranks.ts) und die Verwaltung in der Laptop-App „Special Units“ (laptop/special.ts).
 * Betreiberwunsch 13.12.2026: „R10+ oder chief von den special units sollen die eigenen member der fraktion verwalten
 * können und darüber den codename für die person einstellen, dabei soll der prefix immer festgelegt sein für die
 * jeweilige fraktion.“
 *
 * Festlegungen:
 * - Unit-Mitglied = Charakter der Fraktion mit `gtf` = 1 (Bestand /codename: „ist kein GTF-Mitglied“; der Spezialdienst
 *   setzt ebenfalls gtf voraus). Chief der Unit = swatchief/hrtchief/secrservchief/sfchief der eigenen Fraktion.
 * - Berechtigt: Fraktionsrang ≥ `specialUnit.codenameMinRank` (Standard 10 wie im Bestand) ODER Chief der eigenen Unit.
 *   Ziel nur in der EIGENEN Fraktion und in der Unit – geprüft beim Speichern in der WHERE-Bedingung (DB-Stand).
 * - Präfix fest je Fraktion (SWAT_, HRT_, SECRSERV_, SF_ wie im Bestand). Eingegeben wird nur der Namensteil; tippt
 *   jemand den Präfix mit, wird er entfernt. Namensteil: nur Buchstaben (Bestand: char.IsLetter), gespeichert in
 *   Großbuchstaben. Länge höchstens Spaltenbreite (varchar(50)) minus Präfix – der Bestand prüfte keine Länge, ein
 *   zu langer Wert scheiterte erst an der Datenbank.
 * - Eindeutig je Unit-Spalte ohne Groß-/Kleinschreibung über Online-Charaktere UND Datenbank (auch Offline-Inhaber).
 *   Prüfung und Speichern laufen je Spalte nacheinander (Sperre im Prozess), damit zwei gleichzeitige Vergaben
 *   desselben Namens nicht beide durchgehen (es gibt keinen UNIQUE-Index auf den Codename-Spalten).
 * - Unverändert (gleicher Wert wie bisher) wird nicht gespeichert und als Hinweis gemeldet (Bestand meldete hier
 *   „bereits vergeben“, weil auch das Ziel selbst mitgezählt wurde).
 * - Speichern: erst DB, dann Speicher (scheitert die DB, bleibt beides beim alten Wert). '' = kein Codename (Spalten
 *   NOT NULL). Protokoll im Serverlog (log_service_number hat für Codenamen zu kurze Spalten, siehe service-identity.ts).
 */
const log = createLogger('codename');

type ChiefField = 'swatchief' | 'hrtchief' | 'secrservchief' | 'sfchief';
export interface CodenameUnit {
  fractionId: number;
  prefix: string;
  field: CodenameField;
  /** Kopfzeile der Meldungen (Fraktion) */
  title: string;
  /** Bezeichnung des Codenamens in Meldungen */
  name: string;
  chief: ChiefField;
}
/** Fraktion → Sondereinheit (Präfixe und Texte wie im Bestand ChatEvent /codename) */
export const CODENAME_UNITS: Readonly<Record<number, CodenameUnit>> = {
  2: { fractionId: 2, prefix: 'SWAT_', field: CODENAME_FIELD_BY_FRACTION[2]!, title: 'LSPD', name: 'SWAT-Codename', chief: 'swatchief' },
  3: { fractionId: 3, prefix: 'HRT_', field: CODENAME_FIELD_BY_FRACTION[3]!, title: 'FIB', name: 'HRT-Codename', chief: 'hrtchief' },
  6: { fractionId: 6, prefix: 'SECRSERV_', field: CODENAME_FIELD_BY_FRACTION[6]!, title: 'GOV', name: 'Secret Service Codename', chief: 'secrservchief' },
  7: { fractionId: 7, prefix: 'SF_', field: CODENAME_FIELD_BY_FRACTION[7]!, title: 'ARMY', name: 'SF-Codename', chief: 'sfchief' },
};
export const codenameUnitOf = (fractionId: number): CodenameUnit | undefined => CODENAME_UNITS[fractionId];

const S_MIN_RANK = defineSetting({
  key: 'specialUnit.codenameMinRank',
  label: 'Special Units: Mindestrang für Codenamen',
  category: 'Fraktionen',
  hint: 'Ab diesem Fraktionsrang Codenamen der eigenen Unit vergeben (/codename und Laptop „Special Units“); der Chief der Unit darf immer. Bestand: 10',
  type: 'int',
  default: 10,
  min: 1,
  max: 12,
});
export const codenameMinRank = (): number => S_MIN_RANK.get();

/** Spaltenbreite der Codename-Spalten (characters.swatcn … varchar(50)) */
export const CODENAME_COLUMN_LENGTH = 50;
/** Längster erlaubter Namensteil (ohne Präfix) */
export const codenameMaxLength = (unit: CodenameUnit): number => CODENAME_COLUMN_LENGTH - unit.prefix.length;

export const MSG_LETTERS = 'Der Codename darf nur Buchstaben enthalten (A-Z).';
export const MSG_NOT_UNIT = 'Du kannst Codenamen nur für Mitglieder der Sondereinheit deiner eigenen Fraktion vergeben.';
export const msgTooLong = (max: number) => `Der Codename darf höchstens ${max} Buchstaben lang sein (ohne Präfix).`;
export const msgCodenameTaken = (full: string) => `Der Codename ${full} ist bereits vergeben.`;

type ManagerLike = Pick<Character, 'fractionId' | 'fracRank' | ChiefField>;
/** Darf `c` Codenamen der Unit seiner Fraktion vergeben? (Rang ≥ Einstellung oder Chief der eigenen Unit) */
export function canManageCodenames(c: ManagerLike): boolean {
  const unit = codenameUnitOf(c.fractionId);
  return !!unit && (c.fracRank >= codenameMinRank() || c[unit.chief] === true);
}

/** Namensteil prüfen → { value } (vollständiger Codename mit Präfix, '' = entfernen) oder { error } */
export function parseCodename(unit: CodenameUnit, raw: string): { value: string } | { error: string } {
  let s = raw.trim();
  if (s === '' || s.toLowerCase() === 'none') return { value: '' };
  if (s.toUpperCase().startsWith(unit.prefix)) s = s.slice(unit.prefix.length);
  if (s === '' || !/^\p{L}+$/u.test(s)) return { error: MSG_LETTERS };
  const max = codenameMaxLength(unit);
  if ([...s].length > max) return { error: msgTooLong(max) };
  return { value: unit.prefix + s.toUpperCase() };
}

/** Namensteil eines gespeicherten Codenamens (ohne Präfix) – für das Eingabefeld */
export const codenameNamePart = (unit: CodenameUnit, full: string): string => (full.toUpperCase().startsWith(unit.prefix) ? full.slice(unit.prefix.length) : full);

/** Ist der Codename schon an einen ANDEREN Charakter vergeben (online oder in der DB)? */
export async function codenameTaken(field: CodenameField, full: string, exceptCharacterId: number): Promise<boolean> {
  const lower = full.toLowerCase();
  if ([...characters.values()].some((x) => x.characterId !== exceptCharacterId && x[field] !== '' && x[field].toLowerCase() === lower)) return true;
  const rows = await db().query(`SELECT 1 FROM \`characters\` WHERE LOWER(\`${field}\`) = ? AND \`id\` <> ? LIMIT 1`, [lower, exceptCharacterId]);
  return rows.length > 0;
}

export interface CodenameTarget {
  characterId: number;
  accountId: number;
  fractionId: number;
  name: string;
  /** aktueller Codename ('' = keiner) */
  current: string;
}
export interface CodenameActor {
  characterId: number;
  name: string;
}
export type CodenameSource = 'command' | 'laptop';
export type CodenameResult = { ok: true; changed: boolean; old: string; value: string } | { ok: false; error: string };

/** Ziel aus einem Online-Charakter (Codename der Unit seiner Fraktion) */
export const onlineCodenameTarget = (t: Character, unit: CodenameUnit): CodenameTarget => ({
  characterId: t.characterId,
  accountId: t.accountId,
  fractionId: t.fractionId,
  name: `${t.firstname} ${t.lastname}`,
  current: t[unit.field],
});

/* Prüfen + Speichern je Spalte nacheinander (Eindeutigkeit ohne UNIQUE-Index) */
const locks = new Map<CodenameField, Promise<unknown>>();
function serialized<T>(field: CodenameField, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(field) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  const tail = next.catch(() => undefined);
  locks.set(field, tail);
  void tail.then(() => {
    if (locks.get(field) === tail) locks.delete(field);
  });
  return next;
}

/**
 * Codename setzen (`value` vollständig mit Präfix aus parseCodename, '' = entfernen). Speichert nur, wenn das Ziel in
 * der DB noch in `target.fractionId` und in der Unit (gtf) ist. Online-Charakter danach aktuell. Berechtigung des
 * Ausführenden prüft der Aufrufer (canManageCodenames).
 */
export async function changeCodename(actor: CodenameActor, target: CodenameTarget, value: string, source: CodenameSource): Promise<CodenameResult> {
  const unit = codenameUnitOf(target.fractionId);
  if (!unit) return { ok: false, error: MSG_NOT_UNIT };
  if (value !== '' && !value.startsWith(unit.prefix)) return { ok: false, error: MSG_LETTERS };
  const old = target.current;
  if (value === old) return { ok: true, changed: false, old, value };
  return serialized(unit.field, async (): Promise<CodenameResult> => {
    if (value !== '' && (await codenameTaken(unit.field, value, target.characterId))) return { ok: false, error: msgCodenameTaken(value) };
    const r = await db().execute(`UPDATE \`characters\` SET \`${unit.field}\` = ? WHERE \`id\` = ? AND \`fractionID\` = ? AND \`gtf\` = 1`, [
      value,
      target.characterId,
      target.fractionId,
    ]);
    if (r.affectedRows === 0) return { ok: false, error: MSG_NOT_UNIT };
    // Speicher erst nach dem Speichern – auch wenn das Ziel sich inzwischen eingeloggt hat
    const live = characters.get(target.accountId);
    if (live && live.characterId === target.characterId) live[unit.field] = value;
    log.info(`Fraktion ${target.fractionId}: ${actor.name} (${actor.characterId}) ändert ${unit.name} von ${target.name} (${target.characterId}) „${old || '–'}“ → „${value || '–'}“ (${source})`);
    return { ok: true, changed: true, old, value };
  });
}
